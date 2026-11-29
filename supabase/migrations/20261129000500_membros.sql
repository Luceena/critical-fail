-- ============================================================================
-- TableTop VTT · Membros: remover, sair da mesa e novo código de convite
-- ============================================================================
-- * remove_member(member_id): só gm; não remove o último gm.
-- * leave_campaign(campaign_id): o próprio membro sai; o último gm não sai.
--   Nos dois casos, as fichas do membro ficam sem dono e os tokens delas
--   acompanham (como em set_character_owner).
-- * regenerate_invite_code(campaign_id): só gm; o código antigo deixa de valer.
--
-- Efeitos de chaves já existentes: roll_logs.author_member_id vira null
-- (on delete set null); o cartão mantém o nome gravado na rolagem.
-- Não apaga dados além do vínculo removido.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Interna: fichas do membro ficam sem dono (tokens acompanham)
-- ----------------------------------------------------------------------------
create or replace function public.release_member_characters(
  p_campaign_id text,
  p_member_id text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_character_id text;
begin
  for v_character_id in
    select c.id from public.characters c
    where c.campaign_id = p_campaign_id and c.owner_member_id = p_member_id
    for update
  loop
    update public.characters
      set owner_member_id = null,
          updated_at = now()
    where id = v_character_id;

    update public.scenes s
      set tokens_state = jsonb_set(
        s.tokens_state,
        '{tokens}',
        public.retag_character_tokens(s.tokens_state->'tokens', v_character_id, null)
      )
    where s.campaign_id = p_campaign_id
      and exists (
        select 1 from jsonb_array_elements(coalesce(s.tokens_state->'tokens', '[]'::jsonb)) as e(t)
        where t->>'characterId' = v_character_id
      );

    update public.scene_gm_layers l
      set hidden_tokens = public.retag_character_tokens(l.hidden_tokens, v_character_id, null)
    where l.campaign_id = p_campaign_id
      and exists (
        select 1 from jsonb_array_elements(l.hidden_tokens) as e(t)
        where t->>'characterId' = v_character_id
      );
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Interna: apaga o vínculo, protegendo o último gm
-- ----------------------------------------------------------------------------
create or replace function public.delete_member_guarded(p_member public.campaign_members)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_gm_count integer;
begin
  if p_member.role = 'gm' then
    -- trava as linhas de gm para evitar duas saídas/remoções simultâneas
    perform 1 from public.campaign_members
      where campaign_id = p_member.campaign_id and role = 'gm'
      for update;
    select count(*) into v_gm_count
    from public.campaign_members
    where campaign_id = p_member.campaign_id and role = 'gm';
    if v_gm_count <= 1 then
      raise exception 'last_gm' using errcode = '23514';
    end if;
  end if;

  perform public.release_member_characters(p_member.campaign_id, p_member.id);
  delete from public.campaign_members where id = p_member.id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. remove_member: o Mestre remove alguém da mesa
-- ----------------------------------------------------------------------------
create or replace function public.remove_member(p_member_id text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_target public.campaign_members;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select * into v_target
  from public.campaign_members
  where id = p_member_id
  for update;
  if not found or not public.is_campaign_gm(v_target.campaign_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  perform public.delete_member_guarded(v_target);
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. leave_campaign: o próprio membro sai
-- ----------------------------------------------------------------------------
create or replace function public.leave_campaign(p_campaign_id text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_member public.campaign_members;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select * into v_member
  from public.campaign_members
  where campaign_id = p_campaign_id and user_id = v_uid
  for update;
  if not found then
    raise exception 'not_member' using errcode = 'P0002';
  end if;

  perform public.delete_member_guarded(v_member);
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. regenerate_invite_code: o Mestre troca o código de convite
-- ----------------------------------------------------------------------------
create or replace function public.regenerate_invite_code(p_campaign_id text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_attempt integer := 0;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not public.is_campaign_gm(p_campaign_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  loop
    v_attempt := v_attempt + 1;
    begin
      update public.campaigns
        set invite_code = public.generate_invite_code(8)
      where id = p_campaign_id
      returning invite_code into v_code;
      return v_code;
    exception when unique_violation then
      if v_attempt >= 5 then
        raise exception 'invite_code_exhausted' using errcode = '23505';
      end if;
    end;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Permissões de EXECUTE
-- ----------------------------------------------------------------------------
revoke execute on function public.release_member_characters(text, text) from public, anon, authenticated;
revoke execute on function public.delete_member_guarded(public.campaign_members) from public, anon, authenticated;

revoke execute on function public.remove_member(text) from public, anon;
revoke execute on function public.leave_campaign(text) from public, anon;
revoke execute on function public.regenerate_invite_code(text) from public, anon;
grant execute on function public.remove_member(text) to authenticated;
grant execute on function public.leave_campaign(text) to authenticated;
grant execute on function public.regenerate_invite_code(text) to authenticated;
