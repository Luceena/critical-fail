-- ============================================================================
-- TableTop VTT · Dono das fichas
-- ============================================================================
-- O Mestre entrega (ou retoma) uma ficha a um membro da campanha.
-- `characters.owner_member_id` continua SEM grant de update direto: a troca de
-- dono passa só por esta RPC, que também atualiza o `ownerMemberId` dos tokens
-- da ficha em todas as cenas (visíveis e na camada do Mestre), na mesma
-- transação. Não apaga dados.
-- ============================================================================

-- Troca o ownerMemberId dos tokens de um personagem num array jsonb de tokens.
create or replace function public.retag_character_tokens(
  p_tokens jsonb,
  p_character_id text,
  p_member_id text
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(
    case when t->>'characterId' = p_character_id
      then t || jsonb_build_object('ownerMemberId', p_member_id)
      else t end
    order by ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(p_tokens, '[]'::jsonb)) with ordinality as e(t, ord)
$$;

-- Mestre define o dono de uma ficha (p_member_id null = sem dono).
create or replace function public.set_character_owner(
  p_character_id text,
  p_member_id text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_character public.characters;
begin
  select * into v_character
  from public.characters
  where id = p_character_id
  for update;
  if not found then
    raise exception 'character_not_found' using errcode = 'P0002';
  end if;
  if not public.is_campaign_gm(v_character.campaign_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_member_id is not null and not exists (
    select 1 from public.campaign_members m
    where m.id = p_member_id and m.campaign_id = v_character.campaign_id
  ) then
    raise exception 'invalid_member' using errcode = '22023';
  end if;

  update public.characters
    set owner_member_id = p_member_id,
        updated_at = now()
  where id = p_character_id
  returning * into v_character;

  -- Tokens da ficha acompanham o novo dono (cenas visíveis e camada do Mestre)
  update public.scenes s
    set tokens_state = jsonb_set(
      s.tokens_state,
      '{tokens}',
      public.retag_character_tokens(s.tokens_state->'tokens', p_character_id, p_member_id)
    )
  where s.campaign_id = v_character.campaign_id
    and exists (
      select 1 from jsonb_array_elements(coalesce(s.tokens_state->'tokens', '[]'::jsonb)) as e(t)
      where t->>'characterId' = p_character_id
    );

  update public.scene_gm_layers l
    set hidden_tokens = public.retag_character_tokens(l.hidden_tokens, p_character_id, p_member_id)
  where l.campaign_id = v_character.campaign_id
    and exists (
      select 1 from jsonb_array_elements(l.hidden_tokens) as e(t)
      where t->>'characterId' = p_character_id
    );

  return to_jsonb(v_character);
end;
$$;

revoke execute on function public.retag_character_tokens(jsonb, text, text) from public, anon, authenticated;
revoke execute on function public.set_character_owner(text, text) from public, anon;
grant execute on function public.set_character_owner(text, text) to authenticated;
