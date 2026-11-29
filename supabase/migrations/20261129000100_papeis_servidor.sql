-- ============================================================================
-- TableTop VTT · PR (a) — Identidade anônima, papéis no servidor e RLS
-- ============================================================================
-- Pré-requisitos no painel do Supabase:
--   * Authentication → Sign In / Providers → "Allow anonymous sign-ins" ATIVADO.
--
-- O que esta migração faz:
--   1. APAGA todos os dados de teste existentes (ver bloco ⚠️ abaixo).
--   2. Vincula `campaign_members` a `auth.users` (`user_id not null`).
--   3. Move tokens ocultos para `scene_gm_layers` e o encontro completo para
--      `campaign_gm_private` (tabelas legíveis só pelo Mestre).
--   4. Cria RPCs `security definer` para criar/entrar em campanhas, promover
--      membros e para as escritas permitidas a jogadores.
--   5. Substitui as políticas `*_public_all` por RLS baseada em papel.
--
-- Convenção de segurança: toda função criada aqui recebe
--   revoke execute ... from public, anon;  grant execute ... to authenticated;
-- (ou nenhum grant, quando é de uso interno). O Postgres concede EXECUTE a
-- PUBLIC por padrão e, com `security definer`, isso seria uma escalada.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- ⚠️ DESTRUTIVO: apaga TODOS os dados existentes das tabelas do VTT.
-- Campanhas criadas antes desta migração não têm dono identificável (não havia
-- autenticação) e ficariam inacessíveis pela RLS. O `cascade` leva junto
-- campaign_members, characters, scenes e roll_logs.
-- Para preservar uma campanha, comente o `truncate` e siga o procedimento
-- "Preservar uma campanha existente" em supabase/README.md.
-- ----------------------------------------------------------------------------
truncate table public.campaigns cascade;

-- ============================================================================
-- 1. Schema
-- ============================================================================

-- campaigns: id gerado no servidor, sem ':' (reservado para tópicos Realtime
-- `vtt-room:{id}` / `vtt-gm-out:{id}` / `vtt-gm-in:{id}` do PR (b)).
alter table public.campaigns
  alter column id set default gen_random_uuid()::text;
alter table public.campaigns
  add column if not exists is_demo boolean not null default false;
alter table public.campaigns drop constraint if exists campaigns_id_no_colon;
alter table public.campaigns
  add constraint campaigns_id_no_colon check (id !~ ':');
-- Código de convite: >= 8 caracteres de alfabeto sem ambíguos (sem 0/O/1/I/L).
alter table public.campaigns drop constraint if exists campaigns_invite_code_format;
alter table public.campaigns
  add constraint campaigns_invite_code_format
  check (invite_code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8,}$');

-- campaign_members: vínculo obrigatório com auth.users.
-- Linhas sem user_id não podem existir após esta migração. O truncate acima já
-- esvaziou a tabela; o delete abaixo é explícito para o caso de alguém comentar
-- o truncate: membros legados (sem identidade) são descartados.
alter table public.campaign_members add column if not exists user_id uuid;
delete from public.campaign_members where user_id is null;
alter table public.campaign_members alter column user_id set not null;
alter table public.campaign_members
  drop constraint if exists campaign_members_user_id_fkey;
-- on delete cascade: apagar um usuário anônimo no painel remove seus vínculos
-- (inclusive o de Mestre). Ver aviso em supabase/README.md.
alter table public.campaign_members
  add constraint campaign_members_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete cascade;
alter table public.campaign_members
  drop constraint if exists campaign_members_campaign_user_key;
alter table public.campaign_members
  add constraint campaign_members_campaign_user_key unique (campaign_id, user_id);
create index if not exists idx_campaign_members_user_id
  on public.campaign_members(user_id);
alter table public.campaign_members
  drop constraint if exists campaign_members_display_name_len;
alter table public.campaign_members
  add constraint campaign_members_display_name_len
  check (char_length(display_name) between 1 and 28);
alter table public.campaign_members
  drop constraint if exists campaign_members_color_format;
alter table public.campaign_members
  add constraint campaign_members_color_format
  check (color ~ '^#[0-9a-fA-F]{6}$');

-- roll_logs: autoria verificável.
alter table public.roll_logs
  add column if not exists author_member_id text
  references public.campaign_members(id) on delete set null;
create index if not exists idx_roll_logs_author_member
  on public.roll_logs(author_member_id);

-- Camada secreta do Mestre por cena: tokens com hiddenFromPlayers = true.
create table if not exists public.scene_gm_layers (
  scene_id text primary key references public.scenes(id) on delete cascade,
  campaign_id text not null references public.campaigns(id) on delete cascade,
  hidden_tokens jsonb not null default '[]'::jsonb
    check (jsonb_typeof(hidden_tokens) = 'array')
);
create index if not exists idx_scene_gm_layers_campaign
  on public.scene_gm_layers(campaign_id);

-- Estado privado do Mestre por campanha. Neste PR: encontro completo.
-- O PR (c) acrescenta notes, bestiary e handouts.
create table if not exists public.campaign_gm_private (
  campaign_id text primary key references public.campaigns(id) on delete cascade,
  encounter_full jsonb not null default '{"active": false, "sceneId": null, "round": 1, "activeTurnIndex": 0, "combatants": []}'::jsonb
);

-- ============================================================================
-- 2. Funções auxiliares (usadas pelas policies e, no PR (b), por realtime.messages)
-- ============================================================================

create or replace function public.my_member_id(p_campaign_id text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.id
  from public.campaign_members m
  where m.campaign_id = p_campaign_id
    and m.user_id = (select auth.uid())
  limit 1
$$;

create or replace function public.my_campaign_role(p_campaign_id text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.campaign_members m
  where m.campaign_id = p_campaign_id
    and m.user_id = (select auth.uid())
  limit 1
$$;

create or replace function public.is_campaign_member(p_campaign_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.campaign_members m
    where m.campaign_id = p_campaign_id
      and m.user_id = (select auth.uid())
  )
$$;

create or replace function public.is_campaign_gm(p_campaign_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.campaign_members m
    where m.campaign_id = p_campaign_id
      and m.user_id = (select auth.uid())
      and m.role = 'gm'
  )
$$;

-- Personagem pertence ao membro informado?
create or replace function public.member_owns_character(
  p_campaign_id text,
  p_character_id text,
  p_member_id text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_character_id is not null and p_member_id is not null and exists (
    select 1 from public.characters c
    where c.id = p_character_id
      and c.campaign_id = p_campaign_id
      and c.owner_member_id = p_member_id
  )
$$;

-- Token (jsonb) pertence ao membro: pelo personagem vinculado ou ownerMemberId.
create or replace function public.member_owns_token(
  p_campaign_id text,
  p_token jsonb,
  p_member_id text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_member_id is not null and (
    coalesce(p_token->>'ownerMemberId', '') = p_member_id
    or public.member_owns_character(p_campaign_id, p_token->>'characterId', p_member_id)
  )
$$;

-- Gerador de código de convite: 8 caracteres, alfabeto sem 0/O/1/I/L.
-- Usa os bits aleatórios de gen_random_uuid() (v4) para não depender do
-- schema onde o pgcrypto foi instalado.
create or replace function public.generate_invite_code(p_length integer default 8)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_code text := '';
  v_i integer;
begin
  if p_length < 8 then
    raise exception 'invite code length must be >= 8';
  end if;
  v_bytes := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
  for v_i in 0 .. p_length - 1 loop
    v_code := v_code || substr(
      v_alphabet,
      1 + (get_byte(v_bytes, v_i) % length(v_alphabet)),
      1
    );
  end loop;
  return v_code;
end;
$$;

-- Projeção do encontro para jogadores (espelha projectEncounterForPlayers em
-- src/engine/secrecy.ts — paridade verificada em tests/integration).
--  * remove combatentes com hiddenFromPlayers ou cujo token está oculto;
--  * se o turno ativo é de um oculto: activeTurnIndex = -1, hiddenTurnActive = true.
create or replace function public.project_encounter(
  p_full jsonb,
  p_hidden_token_ids text[] default '{}'
)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_combatants jsonb := coalesce(p_full->'combatants', '[]'::jsonb);
  v_visible jsonb;
  v_active jsonb;
  v_active_index integer := coalesce((p_full->>'activeTurnIndex')::integer, 0);
  v_active_hidden boolean := false;
  v_new_index integer;
begin
  select coalesce(jsonb_agg(c order by ord), '[]'::jsonb)
    into v_visible
  from jsonb_array_elements(v_combatants) with ordinality as e(c, ord)
  where not (
    coalesce((c->>'hiddenFromPlayers')::boolean, false)
    or (c->>'tokenId' is not null and (c->>'tokenId') = any(p_hidden_token_ids))
  );

  v_active := v_combatants->v_active_index;
  if v_active is not null and v_active_index >= 0 then
    v_active_hidden :=
      coalesce((v_active->>'hiddenFromPlayers')::boolean, false)
      or (v_active->>'tokenId' is not null and (v_active->>'tokenId') = any(p_hidden_token_ids));
  end if;

  if v_active is null or v_active_index < 0 then
    v_new_index := 0;
  elsif v_active_hidden then
    v_new_index := -1;
  else
    select (ord - 1)::integer into v_new_index
    from jsonb_array_elements(v_visible) with ordinality as e(c, ord)
    where c->>'id' = v_active->>'id'
    limit 1;
    v_new_index := coalesce(v_new_index, 0);
  end if;

  return (p_full - 'hiddenTurnActive')
    || jsonb_build_object(
      'combatants', v_visible,
      'activeTurnIndex', v_new_index
    )
    || case when v_active_hidden
         then jsonb_build_object('hiddenTurnActive', true)
         else '{}'::jsonb
       end;
end;
$$;

-- Ids dos tokens ocultos de uma campanha (todas as cenas).
create or replace function public.campaign_hidden_token_ids(p_campaign_id text)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(t->>'id'), '{}')
  from public.scene_gm_layers l
  cross join lateral jsonb_array_elements(l.hidden_tokens) as t
  where l.campaign_id = p_campaign_id
$$;

-- Regrava campaigns.encounter_state com a projeção do encounter_full atual.
create or replace function public.refresh_encounter_projection(p_campaign_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_full jsonb;
  v_projected jsonb;
begin
  select encounter_full into v_full
  from public.campaign_gm_private
  where campaign_id = p_campaign_id;
  if v_full is null then
    return null;
  end if;
  v_projected := public.project_encounter(
    v_full,
    public.campaign_hidden_token_ids(p_campaign_id)
  );
  update public.campaigns
    set encounter_state = v_projected
  where id = p_campaign_id;
  return v_projected;
end;
$$;

-- Reduz condições no início do turno (espelha tickConditionsAtTurnStart).
create or replace function public.tick_conditions(p_conditions jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_remaining jsonb := '[]'::jsonb;
  v_expired jsonb := '[]'::jsonb;
  v_cond jsonb;
  v_next integer;
begin
  for v_cond in
    select c from jsonb_array_elements(coalesce(p_conditions, '[]'::jsonb)) as e(c)
  loop
    if v_cond->'remainingRounds' is null
       or jsonb_typeof(v_cond->'remainingRounds') = 'null' then
      v_remaining := v_remaining || jsonb_build_array(v_cond);
    else
      v_next := (v_cond->>'remainingRounds')::integer - 1;
      if v_next <= 0 then
        v_expired := v_expired || jsonb_build_array(v_cond->'key');
      else
        v_remaining := v_remaining || jsonb_build_array(
          jsonb_build_object('key', v_cond->'key', 'remainingRounds', v_next)
        );
      end if;
    end if;
  end loop;
  return jsonb_build_object('remaining', v_remaining, 'expired', v_expired);
end;
$$;

-- Avanço de turno puro (espelha advanceCombatTurn em src/engine/combat.ts).
-- Retorna { state, activeCombatant, expiredConditions }.
create or replace function public.advance_encounter_turn(p_state jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_combatants jsonb := coalesce(p_state->'combatants', '[]'::jsonb);
  v_count integer := jsonb_array_length(coalesce(p_state->'combatants', '[]'::jsonb));
  v_index integer := coalesce((p_state->>'activeTurnIndex')::integer, 0);
  v_next integer;
  v_round integer := coalesce((p_state->>'round')::integer, 1);
  v_target jsonb;
  v_ticked jsonb;
  v_updated jsonb;
begin
  if not coalesce((p_state->>'active')::boolean, false) or v_count = 0 then
    return jsonb_build_object(
      'state', p_state,
      'activeCombatant', null,
      'expiredConditions', '[]'::jsonb
    );
  end if;

  v_next := ((v_index + 1) % v_count + v_count) % v_count;
  if v_next = 0 then
    v_round := v_round + 1;
  end if;

  v_target := v_combatants->v_next;
  v_ticked := public.tick_conditions(v_target->'conditions');
  v_updated := v_target || jsonb_build_object('conditions', v_ticked->'remaining');

  return jsonb_build_object(
    'state', p_state || jsonb_build_object(
      'round', v_round,
      'activeTurnIndex', v_next,
      'combatants', jsonb_set(v_combatants, array[v_next::text], v_updated)
    ),
    'activeCombatant', v_updated,
    'expiredConditions', v_ticked->'expired'
  );
end;
$$;

-- ============================================================================
-- 3. RPCs de campanha e papel
-- ============================================================================

create or replace function public.assert_member_fields(p_display_name text, p_color text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_display_name is null or char_length(trim(p_display_name)) not between 1 and 28 then
    raise exception 'invalid_display_name' using errcode = '22023';
  end if;
  if p_color is null or p_color !~ '^#[0-9a-fA-F]{6}$' then
    raise exception 'invalid_color' using errcode = '22023';
  end if;
end;
$$;

-- Insere a campanha com código único (retry em colisão) e o criador como gm.
create or replace function public.insert_campaign_with_gm(
  p_name text,
  p_default_unit text,
  p_display_name text,
  p_color text,
  p_is_demo boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_campaign public.campaigns;
  v_member public.campaign_members;
  v_attempt integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_name is null or char_length(trim(p_name)) not between 1 and 80 then
    raise exception 'invalid_campaign_name' using errcode = '22023';
  end if;
  if p_default_unit not in ('ft', 'm') then
    raise exception 'invalid_default_unit' using errcode = '22023';
  end if;
  perform public.assert_member_fields(p_display_name, p_color);

  loop
    v_attempt := v_attempt + 1;
    begin
      insert into public.campaigns (name, invite_code, default_unit, is_demo)
      values (trim(p_name), public.generate_invite_code(8), p_default_unit, p_is_demo)
      returning * into v_campaign;
      exit;
    exception when unique_violation then
      if v_attempt >= 10 then
        raise exception 'invite_code_exhausted' using errcode = '23505';
      end if;
    end;
  end loop;

  insert into public.campaign_members (campaign_id, user_id, display_name, role, color)
  values (v_campaign.id, v_uid, trim(p_display_name), 'gm', p_color)
  returning * into v_member;

  insert into public.campaign_gm_private (campaign_id) values (v_campaign.id);

  return jsonb_build_object(
    'campaign', to_jsonb(v_campaign),
    'member', to_jsonb(v_member),
    'created', true
  );
end;
$$;

create or replace function public.create_campaign(
  p_name text,
  p_default_unit text,
  p_display_name text,
  p_color text
)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select public.insert_campaign_with_gm(p_name, p_default_unit, p_display_name, p_color, false)
$$;

-- "Mesa demo": reabre a campanha demo em que o usuário já é gm, ou cria uma.
create or replace function public.open_or_create_demo_campaign(
  p_display_name text,
  p_color text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_campaign public.campaigns;
  v_member public.campaign_members;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select c.* into v_campaign
  from public.campaigns c
  join public.campaign_members m on m.campaign_id = c.id
  where c.is_demo
    and m.user_id = v_uid
    and m.role = 'gm'
  order by c.created_at desc
  limit 1;

  if found then
    select m.* into v_member
    from public.campaign_members m
    where m.campaign_id = v_campaign.id and m.user_id = v_uid;
    return jsonb_build_object(
      'campaign', to_jsonb(v_campaign),
      'member', to_jsonb(v_member),
      'created', false
    );
  end if;

  return public.insert_campaign_with_gm(
    'A Cripta do Rei Cinzento', 'ft', p_display_name, p_color, true
  );
end;
$$;

create or replace function public.join_campaign(
  p_invite_code text,
  p_display_name text,
  p_color text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_campaign public.campaigns;
  v_member public.campaign_members;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  perform public.assert_member_fields(p_display_name, p_color);

  select * into v_campaign
  from public.campaigns
  where invite_code = upper(trim(coalesce(p_invite_code, '')));
  if not found then
    raise exception 'campaign_not_found' using errcode = 'P0002';
  end if;

  select * into v_member
  from public.campaign_members
  where campaign_id = v_campaign.id and user_id = v_uid;

  if not found then
    insert into public.campaign_members (campaign_id, user_id, display_name, role, color)
    values (v_campaign.id, v_uid, trim(p_display_name), 'player', p_color)
    returning * into v_member;
  end if;

  return jsonb_build_object(
    'campaign', to_jsonb(v_campaign),
    'member', to_jsonb(v_member),
    'created', false
  );
end;
$$;

-- Vínculo do usuário atual com a campanha (null se não for membro).
create or replace function public.get_my_membership(p_campaign_id text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('campaign', to_jsonb(c), 'member', to_jsonb(m))
  from public.campaign_members m
  join public.campaigns c on c.id = m.campaign_id
  where m.campaign_id = p_campaign_id
    and m.user_id = (select auth.uid())
$$;

create or replace function public.set_member_role(p_member_id text, p_role text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_target public.campaign_members;
  v_gm_count integer;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_role not in ('gm', 'player') then
    raise exception 'invalid_role' using errcode = '22023';
  end if;

  select * into v_target
  from public.campaign_members
  where id = p_member_id
  for update;
  if not found or not public.is_campaign_gm(v_target.campaign_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_target.role = 'gm' and p_role = 'player' then
    -- trava as linhas de gm da campanha para evitar dois rebaixamentos simultâneos
    perform 1 from public.campaign_members
      where campaign_id = v_target.campaign_id and role = 'gm'
      for update;
    select count(*) into v_gm_count
    from public.campaign_members
    where campaign_id = v_target.campaign_id and role = 'gm';
    if v_gm_count <= 1 then
      raise exception 'last_gm' using errcode = '23514';
    end if;
  end if;

  update public.campaign_members
    set role = p_role
  where id = p_member_id
  returning * into v_target;

  return to_jsonb(v_target);
end;
$$;

-- ============================================================================
-- 4. Logs projetados (rolagens cegas mascaradas para quem não é gm)
-- ============================================================================

create or replace function public.fetch_room_logs(
  p_campaign_id text,
  p_limit integer default 150
)
returns table (
  id text,
  campaign_id text,
  author_name text,
  author_role text,
  visibility text,
  kind text,
  payload jsonb,
  created_at timestamptz,
  author_member_id text
)
language sql
stable
security definer
set search_path = ''
as $$
  with viewer as (
    select public.my_member_id(p_campaign_id) as member_id,
           public.is_campaign_gm(p_campaign_id) as is_gm
  )
  select
    l.id,
    l.campaign_id,
    l.author_name,
    l.author_role,
    l.visibility,
    l.kind,
    case
      when l.visibility = 'blind' and not v.is_gm then
        jsonb_strip_nulls(jsonb_build_object(
          'text', l.payload->'text',
          'authorId', l.payload->'authorId',
          'authorColor', l.payload->'authorColor',
          'masked', true
        ))
      else l.payload
    end,
    l.created_at,
    l.author_member_id
  from public.roll_logs l
  cross join viewer v
  where v.member_id is not null
    and l.campaign_id = p_campaign_id
    and (
      v.is_gm
      or l.visibility in ('public', 'blind')
      or (l.visibility = 'gm_only' and l.author_member_id = v.member_id)
    )
  order by l.created_at desc
  limit least(greatest(coalesce(p_limit, 150), 1), 500)
$$;

-- ============================================================================
-- 5. Escritas do Mestre (atômicas)
-- ============================================================================

-- Grava a cena completa separando tokens ocultos em scene_gm_layers.
create or replace function public.gm_save_scene(p_scene jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_scene_id text := p_scene->>'id';
  v_campaign_id text := p_scene->>'campaignId';
  v_existing_campaign text;
  v_tokens_state jsonb := coalesce(p_scene->'tokensState', '{}'::jsonb);
  v_visible jsonb;
  v_hidden jsonb;
begin
  if v_scene_id is null or v_campaign_id is null then
    raise exception 'invalid_scene' using errcode = '22023';
  end if;
  if not public.is_campaign_gm(v_campaign_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select campaign_id into v_existing_campaign
  from public.scenes where id = v_scene_id for update;
  if v_existing_campaign is not null and v_existing_campaign <> v_campaign_id then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select
    coalesce(jsonb_agg(t order by ord) filter (
      where not coalesce((t->>'hiddenFromPlayers')::boolean, false)
    ), '[]'::jsonb),
    coalesce(jsonb_agg(t order by ord) filter (
      where coalesce((t->>'hiddenFromPlayers')::boolean, false)
    ), '[]'::jsonb)
  into v_visible, v_hidden
  from jsonb_array_elements(coalesce(v_tokens_state->'tokens', '[]'::jsonb))
    with ordinality as e(t, ord);

  insert into public.scenes (
    id, campaign_id, name, map_image_url, grid_size_px, grid_offset_x,
    grid_offset_y, fog_state, tokens_state
  ) values (
    v_scene_id,
    v_campaign_id,
    coalesce(p_scene->>'name', 'Cena'),
    p_scene->>'mapImageUrl',
    coalesce((p_scene->>'gridSizePx')::integer, 52),
    coalesce((p_scene->>'gridOffsetX')::integer, 0),
    coalesce((p_scene->>'gridOffsetY')::integer, 0),
    coalesce(p_scene->'fogState', '{"enabled": false, "revealedCells": []}'::jsonb),
    jsonb_set(v_tokens_state, '{tokens}', v_visible)
  )
  on conflict (id) do update set
    name = excluded.name,
    map_image_url = excluded.map_image_url,
    grid_size_px = excluded.grid_size_px,
    grid_offset_x = excluded.grid_offset_x,
    grid_offset_y = excluded.grid_offset_y,
    fog_state = excluded.fog_state,
    tokens_state = excluded.tokens_state;

  insert into public.scene_gm_layers (scene_id, campaign_id, hidden_tokens)
  values (v_scene_id, v_campaign_id, v_hidden)
  on conflict (scene_id) do update set hidden_tokens = excluded.hidden_tokens;

  perform public.refresh_encounter_projection(v_campaign_id);

  return jsonb_build_object('visibleTokens', v_visible, 'hiddenTokens', v_hidden);
end;
$$;

-- Mostra/oculta um token movendo-o entre scenes.tokens_state e
-- scene_gm_layers.hidden_tokens na mesma transação.
create or replace function public.set_token_hidden(
  p_scene_id text,
  p_token_id text,
  p_hidden boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_scene public.scenes;
  v_layer public.scene_gm_layers;
  v_visible jsonb;
  v_hidden jsonb;
  v_token jsonb;
begin
  select * into v_scene from public.scenes where id = p_scene_id for update;
  if not found then
    raise exception 'scene_not_found' using errcode = 'P0002';
  end if;
  if not public.is_campaign_gm(v_scene.campaign_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.scene_gm_layers (scene_id, campaign_id)
  values (p_scene_id, v_scene.campaign_id)
  on conflict (scene_id) do nothing;
  select * into v_layer from public.scene_gm_layers where scene_id = p_scene_id for update;

  v_visible := coalesce(v_scene.tokens_state->'tokens', '[]'::jsonb);
  v_hidden := v_layer.hidden_tokens;

  select t into v_token
  from jsonb_array_elements(v_visible || v_hidden) as e(t)
  where t->>'id' = p_token_id
  limit 1;
  if v_token is null then
    raise exception 'token_not_found' using errcode = 'P0002';
  end if;

  v_token := v_token || jsonb_build_object('hiddenFromPlayers', p_hidden);

  select coalesce(jsonb_agg(t order by ord), '[]'::jsonb) into v_visible
  from jsonb_array_elements(v_visible) with ordinality as e(t, ord)
  where t->>'id' <> p_token_id;
  select coalesce(jsonb_agg(t order by ord), '[]'::jsonb) into v_hidden
  from jsonb_array_elements(v_hidden) with ordinality as e(t, ord)
  where t->>'id' <> p_token_id;

  if p_hidden then
    v_hidden := v_hidden || jsonb_build_array(v_token);
  else
    v_visible := v_visible || jsonb_build_array(v_token);
  end if;

  update public.scenes
    set tokens_state = jsonb_set(tokens_state, '{tokens}', v_visible)
  where id = p_scene_id;
  update public.scene_gm_layers
    set hidden_tokens = v_hidden
  where scene_id = p_scene_id;

  perform public.refresh_encounter_projection(v_scene.campaign_id);

  return jsonb_build_object('visibleTokens', v_visible, 'hiddenTokens', v_hidden);
end;
$$;

-- Grava o encontro completo (gm) e a projeção para jogadores.
create or replace function public.gm_save_encounter(
  p_campaign_id text,
  p_full jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.is_campaign_gm(p_campaign_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(p_full->'combatants') is distinct from 'array' then
    raise exception 'invalid_encounter' using errcode = '22023';
  end if;
  insert into public.campaign_gm_private (campaign_id, encounter_full)
  values (p_campaign_id, p_full - 'hiddenTurnActive')
  on conflict (campaign_id) do update set encounter_full = excluded.encounter_full;
  return public.refresh_encounter_projection(p_campaign_id);
end;
$$;

-- ============================================================================
-- 6. Escritas permitidas a jogadores
-- ============================================================================

-- Operações de cena validadas no servidor. `p_op.kind`:
--   move_token            {tokenId, xFeet, yFeet}
--   add_own_token         {token}
--   place_template        {template}
--   remove_own_template   {templateId}
--   set_own_concentration {characterId, isConcentrating}
create or replace function public.player_scene_op(p_scene_id text, p_op jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_scene public.scenes;
  v_member text;
  v_is_gm boolean;
  v_kind text := p_op->>'kind';
  v_tokens jsonb;
  v_templates jsonb;
  v_token jsonb;
  v_template jsonb;
  v_token_id text;
  v_character_id text;
  v_x numeric;
  v_y numeric;
  v_size numeric;
  v_flag boolean;
  v_char_token_ids text[];
begin
  select * into v_scene from public.scenes where id = p_scene_id for update;
  if not found then
    raise exception 'scene_not_found' using errcode = 'P0002';
  end if;
  v_member := public.my_member_id(v_scene.campaign_id);
  if v_member is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_is_gm := public.is_campaign_gm(v_scene.campaign_id);
  v_tokens := coalesce(v_scene.tokens_state->'tokens', '[]'::jsonb);
  v_templates := coalesce(v_scene.tokens_state->'templates', '[]'::jsonb);

  if v_kind = 'move_token' then
    v_token_id := p_op->>'tokenId';
    -- Tokens ocultos não estão em scenes.tokens_state: não são encontrados aqui.
    select t into v_token from jsonb_array_elements(v_tokens) as e(t)
    where t->>'id' = v_token_id limit 1;
    if v_token is null then
      raise exception 'token_not_found' using errcode = 'P0002';
    end if;
    if not (v_is_gm or public.member_owns_token(v_scene.campaign_id, v_token, v_member)) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if jsonb_typeof(p_op->'xFeet') is distinct from 'number' or jsonb_typeof(p_op->'yFeet') is distinct from 'number' then
      raise exception 'invalid_position' using errcode = '22023';
    end if;
    v_x := (p_op->>'xFeet')::numeric;
    v_y := (p_op->>'yFeet')::numeric;
    if abs(v_x) > 100000 or abs(v_y) > 100000 then
      raise exception 'invalid_position' using errcode = '22023';
    end if;
    v_size := coalesce((v_token->>'sizeFeet')::numeric, 5);

    select coalesce(jsonb_agg(
      case when t->>'id' = v_token_id
        then t || jsonb_build_object('position', jsonb_build_object('xFeet', v_x, 'yFeet', v_y))
        else t end
      order by ord), '[]'::jsonb)
    into v_tokens
    from jsonb_array_elements(v_tokens) with ordinality as e(t, ord);

    select coalesce(jsonb_agg(
      case when tp->>'attachedTokenId' = v_token_id
        then tp || jsonb_build_object('originFeet', jsonb_build_object(
          'xFeet', round(v_x + v_size / 2, 6),
          'yFeet', round(v_y + v_size / 2, 6)))
        else tp end
      order by ord), '[]'::jsonb)
    into v_templates
    from jsonb_array_elements(v_templates) with ordinality as e(tp, ord);

  elsif v_kind = 'add_own_token' then
    v_token := p_op->'token';
    v_character_id := v_token->>'characterId';
    if jsonb_typeof(v_token) is distinct from 'object' or v_token->>'id' is null or v_character_id is null then
      raise exception 'invalid_token' using errcode = '22023';
    end if;
    if not (v_is_gm or public.member_owns_character(v_scene.campaign_id, v_character_id, v_member)) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if exists (
      select 1 from jsonb_array_elements(v_tokens) as e(t)
      where t->>'id' = v_token->>'id' or t->>'characterId' = v_character_id
    ) or exists (
      select 1 from public.scene_gm_layers l, jsonb_array_elements(l.hidden_tokens) as e(t)
      where l.scene_id = p_scene_id
        and (t->>'id' = v_token->>'id' or t->>'characterId' = v_character_id)
    ) then
      raise exception 'token_exists' using errcode = '23505';
    end if;
    v_token := v_token || jsonb_build_object(
      'hiddenFromPlayers', false,
      'ownerMemberId', (
        select c.owner_member_id from public.characters c where c.id = v_character_id
      )
    );
    v_tokens := v_tokens || jsonb_build_array(v_token);

  elsif v_kind = 'place_template' then
    v_template := p_op->'template';
    v_character_id := v_template->>'casterCharacterId';
    if jsonb_typeof(v_template) is distinct from 'object' or v_template->>'id' is null then
      raise exception 'invalid_template' using errcode = '22023';
    end if;
    if not v_is_gm then
      -- Sem conjurador: marcador de área livre. Com conjurador: precisa ser seu.
      if v_character_id is not null
         and not public.member_owns_character(v_scene.campaign_id, v_character_id, v_member) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
      if v_template->>'attachedTokenId' is not null and not exists (
        select 1 from jsonb_array_elements(v_tokens) as e(t)
        where t->>'id' = v_template->>'attachedTokenId'
          and public.member_owns_token(v_scene.campaign_id, t, v_member)
      ) then
        raise exception 'forbidden' using errcode = '42501';
      end if;
    end if;
    v_flag := coalesce((p_op->>'replaceExisting')::boolean, false);
    if (coalesce((v_template->>'concentrationLinked')::boolean, false) or v_flag)
       and v_character_id is not null then
      select coalesce(jsonb_agg(tp order by ord), '[]'::jsonb) into v_templates
      from jsonb_array_elements(v_templates) with ordinality as e(tp, ord)
      where not (
        tp->>'casterCharacterId' = v_character_id
        and coalesce((tp->>'concentrationLinked')::boolean, false)
      );
    end if;
    -- Emanation presa a token: com replaceExisting, substitui a anterior do mesmo token.
    if v_flag and v_template->>'kind' = 'Emanation' and v_template->>'attachedTokenId' is not null then
      select coalesce(jsonb_agg(tp order by ord), '[]'::jsonb) into v_templates
      from jsonb_array_elements(v_templates) with ordinality as e(tp, ord)
      where not (
        tp->>'attachedTokenId' = v_template->>'attachedTokenId'
        and tp->>'kind' = 'Emanation'
      );
    end if;
    v_template := v_template || jsonb_build_object('placedByMemberId', v_member);
    v_templates := v_templates || jsonb_build_array(v_template);

  elsif v_kind = 'remove_own_template' then
    select tp into v_template from jsonb_array_elements(v_templates) as e(tp)
    where tp->>'id' = p_op->>'templateId' limit 1;
    if v_template is null then
      raise exception 'template_not_found' using errcode = 'P0002';
    end if;
    if not (
      v_is_gm
      or public.member_owns_character(
        v_scene.campaign_id, v_template->>'casterCharacterId', v_member)
      or coalesce(v_template->>'placedByMemberId', '') = v_member
    ) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    select coalesce(jsonb_agg(tp order by ord), '[]'::jsonb) into v_templates
    from jsonb_array_elements(v_templates) with ordinality as e(tp, ord)
    where tp->>'id' <> p_op->>'templateId';

  elsif v_kind = 'set_own_concentration' then
    v_character_id := p_op->>'characterId';
    v_flag := coalesce((p_op->>'isConcentrating')::boolean, false);
    if not (v_is_gm or public.member_owns_character(v_scene.campaign_id, v_character_id, v_member)) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    select coalesce(array_agg(t->>'id'), '{}') into v_char_token_ids
    from jsonb_array_elements(v_tokens) as e(t)
    where t->>'characterId' = v_character_id;

    select coalesce(jsonb_agg(
      case when t->>'characterId' = v_character_id
        then t || jsonb_build_object('isConcentrating', v_flag)
        else t end
      order by ord), '[]'::jsonb)
    into v_tokens
    from jsonb_array_elements(v_tokens) with ordinality as e(t, ord);

    if not v_flag then
      select coalesce(jsonb_agg(tp order by ord), '[]'::jsonb) into v_templates
      from jsonb_array_elements(v_templates) with ordinality as e(tp, ord)
      where not (
        (tp->>'casterCharacterId' = v_character_id
          and coalesce((tp->>'concentrationLinked')::boolean, false))
        or (tp->>'attachedTokenId' = any(v_char_token_ids)
          and coalesce((tp->>'concentrationLinked')::boolean, true))
      );
    end if;

  else
    raise exception 'invalid_op' using errcode = '22023';
  end if;

  update public.scenes
    set tokens_state = jsonb_set(
      jsonb_set(tokens_state, '{tokens}', v_tokens),
      '{templates}', v_templates
    )
  where id = p_scene_id
  returning * into v_scene;

  return v_scene.tokens_state;
end;
$$;

-- Registra/atualiza a iniciativa de um personagem do próprio jogador.
create or replace function public.upsert_own_initiative(
  p_campaign_id text,
  p_character_id text,
  p_initiative_total integer,
  p_dex_modifier integer,
  p_token_id text default null,
  p_scene_id text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_member text := public.my_member_id(p_campaign_id);
  v_is_gm boolean := public.is_campaign_gm(p_campaign_id);
  v_full jsonb;
  v_combatants jsonb;
  v_character_name text;
  v_token jsonb;
  v_token_hidden boolean := false;
  v_active_id text;
  v_existing_index integer;
  v_sorted jsonb;
  v_new_index integer;
begin
  if v_member is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not (v_is_gm or public.member_owns_character(p_campaign_id, p_character_id, v_member)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select c.sheet_data->>'name' into v_character_name
  from public.characters c
  where c.id = p_character_id and c.campaign_id = p_campaign_id;
  if v_character_name is null then
    raise exception 'character_not_found' using errcode = 'P0002';
  end if;

  insert into public.campaign_gm_private (campaign_id) values (p_campaign_id)
  on conflict (campaign_id) do nothing;
  select encounter_full into v_full
  from public.campaign_gm_private
  where campaign_id = p_campaign_id
  for update;
  v_combatants := coalesce(v_full->'combatants', '[]'::jsonb);

  -- Token vinculado: busca primeiro entre os visíveis, depois na camada oculta.
  if p_scene_id is not null then
    select t into v_token
    from public.scenes s, jsonb_array_elements(s.tokens_state->'tokens') as e(t)
    where s.id = p_scene_id and s.campaign_id = p_campaign_id
      and (t->>'id' = p_token_id or t->>'characterId' = p_character_id)
    limit 1;
    if v_token is null then
      select t into v_token
      from public.scene_gm_layers l, jsonb_array_elements(l.hidden_tokens) as e(t)
      where l.scene_id = p_scene_id and l.campaign_id = p_campaign_id
        and (t->>'id' = p_token_id or t->>'characterId' = p_character_id)
      limit 1;
      v_token_hidden := v_token is not null;
    end if;
  end if;

  if coalesce((v_full->>'active')::boolean, false) and jsonb_array_length(v_combatants) > 0 then
    v_active_id := v_combatants->(coalesce((v_full->>'activeTurnIndex')::integer, 0))->>'id';
  end if;

  select (ord - 1)::integer into v_existing_index
  from jsonb_array_elements(v_combatants) with ordinality as e(c, ord)
  where c->>'characterId' = p_character_id
     or (v_token is not null and c->>'tokenId' = v_token->>'id')
  limit 1;

  if v_existing_index is not null then
    v_combatants := jsonb_set(
      v_combatants,
      array[v_existing_index::text],
      (v_combatants->v_existing_index) || jsonb_build_object(
        'tokenId', coalesce(v_token->'id', to_jsonb(p_token_id), v_combatants->v_existing_index->'tokenId'),
        'characterId', p_character_id,
        'name', v_character_name,
        'dexModifier', p_dex_modifier,
        'initiativeTotal', p_initiative_total,
        'conditions', coalesce(v_token->'conditions', v_combatants->v_existing_index->'conditions', '[]'::jsonb),
        'hiddenFromPlayers', v_token_hidden
          or coalesce((v_combatants->v_existing_index->>'hiddenFromPlayers')::boolean, false)
      )
    );
  else
    v_combatants := v_combatants || jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid()::text,
      'tokenId', coalesce(v_token->'id', to_jsonb(p_token_id), 'null'::jsonb),
      'characterId', p_character_id,
      'name', v_character_name,
      'disposition', coalesce(v_token->'disposition', '"ally"'::jsonb),
      'initiativeTotal', p_initiative_total,
      'dexModifier', p_dex_modifier,
      'tieBreakerOrder', jsonb_array_length(v_combatants),
      'conditions', coalesce(v_token->'conditions', '[]'::jsonb),
      'hiddenFromPlayers', v_token_hidden
    ));
  end if;

  select coalesce(jsonb_agg(c order by
      (c->>'initiativeTotal')::numeric desc,
      (c->>'dexModifier')::numeric desc,
      (c->>'tieBreakerOrder')::numeric asc,
      (c->>'id') collate "C" asc
    ), '[]'::jsonb)
  into v_sorted
  from jsonb_array_elements(v_combatants) as e(c);

  if v_active_id is not null then
    select greatest((ord - 1)::integer, 0) into v_new_index
    from jsonb_array_elements(v_sorted) with ordinality as e(c, ord)
    where c->>'id' = v_active_id;
  end if;

  v_full := jsonb_build_object(
    'active', true,
    'sceneId', coalesce(to_jsonb(p_scene_id), v_full->'sceneId'),
    'round', case when coalesce((v_full->>'active')::boolean, false)
               then coalesce((v_full->>'round')::integer, 1) else 1 end,
    'activeTurnIndex', coalesce(v_new_index, 0),
    'combatants', v_sorted
  );

  update public.campaign_gm_private
    set encounter_full = v_full
  where campaign_id = p_campaign_id;

  if v_is_gm then
    perform public.refresh_encounter_projection(p_campaign_id);
    return v_full;
  end if;
  return public.refresh_encounter_projection(p_campaign_id);
end;
$$;

-- Encerra o turno do personagem ativo, se ele pertence ao jogador.
-- Também renova a Economia de Ação do próximo personagem e sincroniza as
-- condições expiradas no token, como o nextTurn do cliente faz para o gm.
create or replace function public.end_own_turn(p_campaign_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_member text := public.my_member_id(p_campaign_id);
  v_is_gm boolean := public.is_campaign_gm(p_campaign_id);
  v_full jsonb;
  v_current jsonb;
  v_outcome jsonb;
  v_next_state jsonb;
  v_active jsonb;
  v_active_hidden boolean;
  v_projected jsonb;
  v_token_id text;
  v_scene_id text;
begin
  if v_member is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select encounter_full into v_full
  from public.campaign_gm_private
  where campaign_id = p_campaign_id
  for update;
  if v_full is null
     or not coalesce((v_full->>'active')::boolean, false)
     or jsonb_array_length(coalesce(v_full->'combatants', '[]'::jsonb)) = 0 then
    raise exception 'encounter_inactive' using errcode = '22023';
  end if;

  v_current := v_full->'combatants'->(coalesce((v_full->>'activeTurnIndex')::integer, 0));
  if not (v_is_gm or public.member_owns_character(
    p_campaign_id, v_current->>'characterId', v_member
  )) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  v_outcome := public.advance_encounter_turn(v_full);
  v_next_state := v_outcome->'state';
  v_active := v_outcome->'activeCombatant';

  update public.campaign_gm_private
    set encounter_full = v_next_state
  where campaign_id = p_campaign_id;

  -- Renova a Economia de Ação do personagem que assume o turno.
  if v_active->>'characterId' is not null then
    update public.characters
      set sheet_data = jsonb_set(sheet_data, '{actionEconomy}', jsonb_build_object(
            'actionUsed', false, 'bonusActionUsed', false,
            'reactionUsed', false, 'nickUsed', false)),
          updated_at = now()
    where id = v_active->>'characterId' and campaign_id = p_campaign_id;
  end if;

  -- Sincroniza condições expiradas no token (visível ou oculto).
  v_token_id := v_active->>'tokenId';
  if v_token_id is not null and jsonb_array_length(v_outcome->'expiredConditions') > 0 then
    v_scene_id := coalesce(
      v_next_state->>'sceneId',
      (select active_scene_id from public.campaigns where id = p_campaign_id)
    );
    update public.scenes s
      set tokens_state = jsonb_set(s.tokens_state, '{tokens}', (
        select coalesce(jsonb_agg(
          case when t->>'id' = v_token_id
            then t || jsonb_build_object('conditions', v_active->'conditions')
            else t end
          order by ord), '[]'::jsonb)
        from jsonb_array_elements(s.tokens_state->'tokens') with ordinality as e(t, ord)
      ))
    where s.id = v_scene_id and s.campaign_id = p_campaign_id;
    update public.scene_gm_layers l
      set hidden_tokens = (
        select coalesce(jsonb_agg(
          case when t->>'id' = v_token_id
            then t || jsonb_build_object('conditions', v_active->'conditions')
            else t end
          order by ord), '[]'::jsonb)
        from jsonb_array_elements(l.hidden_tokens) with ordinality as e(t, ord)
      )
    where l.scene_id = v_scene_id and l.campaign_id = p_campaign_id;
  end if;

  v_projected := public.refresh_encounter_projection(p_campaign_id);

  if v_is_gm then
    return jsonb_build_object(
      'encounter', v_next_state,
      'activeCombatant', v_active,
      'expiredConditions', v_outcome->'expiredConditions'
    );
  end if;

  v_active_hidden := coalesce((v_projected->>'hiddenTurnActive')::boolean, false);
  return jsonb_build_object(
    'encounter', v_projected,
    'activeCombatant', case when v_active_hidden then null else v_active end,
    'expiredConditions', case when v_active_hidden then '[]'::jsonb
                              else v_outcome->'expiredConditions' end
  );
end;
$$;

-- ============================================================================
-- 7. Permissões de EXECUTE
-- ============================================================================
-- Internas (só chamadas por outras funções security definer / policies):
revoke execute on function public.generate_invite_code(integer) from public, anon, authenticated;
revoke execute on function public.insert_campaign_with_gm(text, text, text, text, boolean) from public, anon, authenticated;
revoke execute on function public.assert_member_fields(text, text) from public, anon, authenticated;
revoke execute on function public.refresh_encounter_projection(text) from public, anon, authenticated;
revoke execute on function public.campaign_hidden_token_ids(text) from public, anon, authenticated;
revoke execute on function public.member_owns_character(text, text, text) from public, anon, authenticated;
revoke execute on function public.member_owns_token(text, jsonb, text) from public, anon, authenticated;

-- Auxiliares usadas pelas policies (executadas com o papel do chamador):
revoke execute on function public.my_member_id(text) from public, anon;
revoke execute on function public.my_campaign_role(text) from public, anon;
revoke execute on function public.is_campaign_member(text) from public, anon;
revoke execute on function public.is_campaign_gm(text) from public, anon;
grant execute on function public.my_member_id(text) to authenticated;
grant execute on function public.my_campaign_role(text) to authenticated;
grant execute on function public.is_campaign_member(text) to authenticated;
grant execute on function public.is_campaign_gm(text) to authenticated;

-- Puras (sem acesso a dados), expostas para os testes de paridade TS × SQL:
revoke execute on function public.project_encounter(jsonb, text[]) from public, anon;
revoke execute on function public.tick_conditions(jsonb) from public, anon;
revoke execute on function public.advance_encounter_turn(jsonb) from public, anon;
grant execute on function public.project_encounter(jsonb, text[]) to authenticated;
grant execute on function public.tick_conditions(jsonb) to authenticated;
grant execute on function public.advance_encounter_turn(jsonb) to authenticated;

-- RPCs públicos da aplicação:
revoke execute on function public.create_campaign(text, text, text, text) from public, anon;
revoke execute on function public.open_or_create_demo_campaign(text, text) from public, anon;
revoke execute on function public.join_campaign(text, text, text) from public, anon;
revoke execute on function public.get_my_membership(text) from public, anon;
revoke execute on function public.set_member_role(text, text) from public, anon;
revoke execute on function public.fetch_room_logs(text, integer) from public, anon;
revoke execute on function public.gm_save_scene(jsonb) from public, anon;
revoke execute on function public.set_token_hidden(text, text, boolean) from public, anon;
revoke execute on function public.gm_save_encounter(text, jsonb) from public, anon;
revoke execute on function public.player_scene_op(text, jsonb) from public, anon;
revoke execute on function public.upsert_own_initiative(text, text, integer, integer, text, text) from public, anon;
revoke execute on function public.end_own_turn(text) from public, anon;
grant execute on function public.create_campaign(text, text, text, text) to authenticated;
grant execute on function public.open_or_create_demo_campaign(text, text) to authenticated;
grant execute on function public.join_campaign(text, text, text) to authenticated;
grant execute on function public.get_my_membership(text) to authenticated;
grant execute on function public.set_member_role(text, text) to authenticated;
grant execute on function public.fetch_room_logs(text, integer) to authenticated;
grant execute on function public.gm_save_scene(jsonb) to authenticated;
grant execute on function public.set_token_hidden(text, text, boolean) to authenticated;
grant execute on function public.gm_save_encounter(text, jsonb) to authenticated;
grant execute on function public.player_scene_op(text, jsonb) to authenticated;
grant execute on function public.upsert_own_initiative(text, text, integer, integer, text, text) to authenticated;
grant execute on function public.end_own_turn(text) to authenticated;

-- ============================================================================
-- 8. Privilégios de tabela (column-level onde a escrita é parcial)
-- ============================================================================
revoke all on table
  public.campaigns, public.campaign_members, public.characters, public.scenes,
  public.roll_logs, public.scene_gm_layers, public.campaign_gm_private
from anon, authenticated;

grant select on public.campaigns to authenticated;
grant update (name, default_unit, active_scene_id) on public.campaigns to authenticated;

grant select on public.campaign_members to authenticated;
grant update (display_name, color) on public.campaign_members to authenticated;

grant select, insert, delete on public.characters to authenticated;
grant update (name, sheet_data, updated_at) on public.characters to authenticated;

grant select, delete on public.scenes to authenticated;

grant select, insert on public.roll_logs to authenticated;
grant update (payload) on public.roll_logs to authenticated;

grant select on public.scene_gm_layers to authenticated;
grant select on public.campaign_gm_private to authenticated;

-- ============================================================================
-- 9. Row Level Security
-- ============================================================================
alter table public.scene_gm_layers enable row level security;
alter table public.campaign_gm_private enable row level security;

drop policy if exists "campaigns_public_all" on public.campaigns;
drop policy if exists "campaign_members_public_all" on public.campaign_members;
drop policy if exists "characters_public_all" on public.characters;
drop policy if exists "scenes_public_all" on public.scenes;
drop policy if exists "roll_logs_public_all" on public.roll_logs;

-- campaigns
drop policy if exists "campaigns_select_member" on public.campaigns;
create policy "campaigns_select_member" on public.campaigns
  for select to authenticated
  using (public.is_campaign_member(id));
drop policy if exists "campaigns_update_gm" on public.campaigns;
create policy "campaigns_update_gm" on public.campaigns
  for update to authenticated
  using (public.is_campaign_gm(id))
  with check (public.is_campaign_gm(id));

-- campaign_members
drop policy if exists "campaign_members_select_member" on public.campaign_members;
create policy "campaign_members_select_member" on public.campaign_members
  for select to authenticated
  using (public.is_campaign_member(campaign_id));
drop policy if exists "campaign_members_update_self" on public.campaign_members;
create policy "campaign_members_update_self" on public.campaign_members
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- characters
drop policy if exists "characters_select_member" on public.characters;
create policy "characters_select_member" on public.characters
  for select to authenticated
  using (public.is_campaign_member(campaign_id));
drop policy if exists "characters_insert_owner_or_gm" on public.characters;
create policy "characters_insert_owner_or_gm" on public.characters
  for insert to authenticated
  with check (
    owner_member_id = public.my_member_id(campaign_id)
    or (
      public.is_campaign_gm(campaign_id)
      and (
        owner_member_id is null
        or exists (
          select 1 from public.campaign_members m
          where m.id = owner_member_id and m.campaign_id = characters.campaign_id
        )
      )
    )
  );
drop policy if exists "characters_update_owner_or_gm" on public.characters;
create policy "characters_update_owner_or_gm" on public.characters
  for update to authenticated
  using (
    public.is_campaign_gm(campaign_id)
    or owner_member_id = public.my_member_id(campaign_id)
  )
  with check (
    public.is_campaign_gm(campaign_id)
    or owner_member_id = public.my_member_id(campaign_id)
  );
drop policy if exists "characters_delete_owner_or_gm" on public.characters;
create policy "characters_delete_owner_or_gm" on public.characters
  for delete to authenticated
  using (
    public.is_campaign_gm(campaign_id)
    or owner_member_id = public.my_member_id(campaign_id)
  );

-- scenes (escrita só via gm_save_scene / set_token_hidden / player_scene_op)
drop policy if exists "scenes_select_member" on public.scenes;
create policy "scenes_select_member" on public.scenes
  for select to authenticated
  using (public.is_campaign_member(campaign_id));
drop policy if exists "scenes_delete_gm" on public.scenes;
create policy "scenes_delete_gm" on public.scenes
  for delete to authenticated
  using (public.is_campaign_gm(campaign_id));

-- scene_gm_layers / campaign_gm_private: só o Mestre lê (escrita via RPC)
drop policy if exists "scene_gm_layers_select_gm" on public.scene_gm_layers;
create policy "scene_gm_layers_select_gm" on public.scene_gm_layers
  for select to authenticated
  using (public.is_campaign_gm(campaign_id));
drop policy if exists "campaign_gm_private_select_gm" on public.campaign_gm_private;
create policy "campaign_gm_private_select_gm" on public.campaign_gm_private
  for select to authenticated
  using (public.is_campaign_gm(campaign_id));

-- roll_logs
drop policy if exists "roll_logs_select_by_visibility" on public.roll_logs;
create policy "roll_logs_select_by_visibility" on public.roll_logs
  for select to authenticated
  using (
    public.is_campaign_gm(campaign_id)
    or (visibility = 'public' and public.is_campaign_member(campaign_id))
    or (visibility = 'gm_only' and author_member_id = public.my_member_id(campaign_id))
  );
drop policy if exists "roll_logs_insert_as_self" on public.roll_logs;
create policy "roll_logs_insert_as_self" on public.roll_logs
  for insert to authenticated
  with check (
    author_member_id = public.my_member_id(campaign_id)
    and author_role = public.my_campaign_role(campaign_id)
  );
drop policy if exists "roll_logs_update_author_or_gm" on public.roll_logs;
create policy "roll_logs_update_author_or_gm" on public.roll_logs
  for update to authenticated
  using (
    public.is_campaign_gm(campaign_id)
    or author_member_id = public.my_member_id(campaign_id)
  )
  with check (
    public.is_campaign_gm(campaign_id)
    or author_member_id = public.my_member_id(campaign_id)
  );
