-- ============================================================================
-- TableTop VTT · Revisão do PR #3 (papéis no servidor)
-- ============================================================================
-- Migração nova (a 20261129000100 não é alterada):
--   1. Templates presos a tokens ocultos vão para scene_gm_layers.hidden_templates.
--   2. Jogador só lê a cena ativa (campaigns.active_scene_id); Mestre lê todas.
--   3. roll_logs: update direto só para gm; reroll com Heroic Inspiration via RPC
--      reroll_die_with_inspiration (o dado é rolado no servidor, uma vez por
--      rolagem para jogadores, consumindo a Inspiration do personagem).
--   4. player_scene_op/place_template: id do template gerado no servidor.
--   5. upsert_own_initiative: jogador não escolhe o token (só o do próprio personagem).
--   6. Storage vtt-media: upload só para usuários autenticados; sem update
--      (o app só faz upload com upsert: false — ninguém sobrescreve objetos).
-- Não apaga dados.
-- ============================================================================

-- ============================================================================
-- 1. Templates presos a tokens ocultos
-- ============================================================================
alter table public.scene_gm_layers
  add column if not exists hidden_templates jsonb not null default '[]'::jsonb;
alter table public.scene_gm_layers
  drop constraint if exists scene_gm_layers_hidden_templates_array;
alter table public.scene_gm_layers
  add constraint scene_gm_layers_hidden_templates_array
  check (jsonb_typeof(hidden_templates) = 'array');

-- Move para a camada do Mestre os templates já gravados presos a tokens ocultos.
create temporary table _tpl_split as
select
  s.id as scene_id,
  coalesce(jsonb_agg(tp order by ord) filter (
    where tp->>'attachedTokenId' is null
       or not (tp->>'attachedTokenId' = any(hidden.ids))
  ), '[]'::jsonb) as visible_tpl,
  coalesce(jsonb_agg(tp order by ord) filter (
    where tp->>'attachedTokenId' = any(hidden.ids)
  ), '[]'::jsonb) as hidden_tpl
from public.scenes s
join public.scene_gm_layers l on l.scene_id = s.id
cross join lateral (
  select coalesce(array_agg(t->>'id'), '{}') as ids
  from jsonb_array_elements(l.hidden_tokens) as t
) as hidden
cross join lateral jsonb_array_elements(
  coalesce(s.tokens_state->'templates', '[]'::jsonb)
) with ordinality as e(tp, ord)
group by s.id;

update public.scenes s
  set tokens_state = jsonb_set(s.tokens_state, '{templates}', x.visible_tpl)
from _tpl_split x
where s.id = x.scene_id;

update public.scene_gm_layers l
  set hidden_templates = l.hidden_templates || x.hidden_tpl
from _tpl_split x
where l.scene_id = x.scene_id;

drop table _tpl_split;

-- Grava a cena completa separando tokens ocultos e os templates presos a eles.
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
  v_hidden_ids text[];
  v_visible_tpl jsonb;
  v_hidden_tpl jsonb;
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
    ), '[]'::jsonb),
    coalesce(array_agg(t->>'id') filter (
      where coalesce((t->>'hiddenFromPlayers')::boolean, false)
    ), '{}')
  into v_visible, v_hidden, v_hidden_ids
  from jsonb_array_elements(coalesce(v_tokens_state->'tokens', '[]'::jsonb))
    with ordinality as e(t, ord);

  select
    coalesce(jsonb_agg(tp order by ord) filter (
      where tp->>'attachedTokenId' is null
         or not (tp->>'attachedTokenId' = any(v_hidden_ids))
    ), '[]'::jsonb),
    coalesce(jsonb_agg(tp order by ord) filter (
      where tp->>'attachedTokenId' = any(v_hidden_ids)
    ), '[]'::jsonb)
  into v_visible_tpl, v_hidden_tpl
  from jsonb_array_elements(coalesce(v_tokens_state->'templates', '[]'::jsonb))
    with ordinality as e(tp, ord);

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
    jsonb_set(jsonb_set(v_tokens_state, '{tokens}', v_visible), '{templates}', v_visible_tpl)
  )
  on conflict (id) do update set
    name = excluded.name,
    map_image_url = excluded.map_image_url,
    grid_size_px = excluded.grid_size_px,
    grid_offset_x = excluded.grid_offset_x,
    grid_offset_y = excluded.grid_offset_y,
    fog_state = excluded.fog_state,
    tokens_state = excluded.tokens_state;

  insert into public.scene_gm_layers (scene_id, campaign_id, hidden_tokens, hidden_templates)
  values (v_scene_id, v_campaign_id, v_hidden, v_hidden_tpl)
  on conflict (scene_id) do update set
    hidden_tokens = excluded.hidden_tokens,
    hidden_templates = excluded.hidden_templates;

  perform public.refresh_encounter_projection(v_campaign_id);

  return jsonb_build_object(
    'visibleTokens', v_visible,
    'hiddenTokens', v_hidden,
    'hiddenTemplates', v_hidden_tpl
  );
end;
$$;

-- Mostra/oculta um token e os templates presos a ele, na mesma transação.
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
  v_visible_tpl jsonb;
  v_hidden_tpl jsonb;
  v_moving_tpl jsonb;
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
  v_visible_tpl := coalesce(v_scene.tokens_state->'templates', '[]'::jsonb);
  v_hidden_tpl := v_layer.hidden_templates;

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

  -- Templates presos ao token acompanham a visibilidade dele.
  select coalesce(jsonb_agg(tp order by ord), '[]'::jsonb) into v_moving_tpl
  from jsonb_array_elements(v_visible_tpl || v_hidden_tpl) with ordinality as e(tp, ord)
  where tp->>'attachedTokenId' = p_token_id;
  select coalesce(jsonb_agg(tp order by ord), '[]'::jsonb) into v_visible_tpl
  from jsonb_array_elements(v_visible_tpl) with ordinality as e(tp, ord)
  where tp->>'attachedTokenId' is distinct from p_token_id;
  select coalesce(jsonb_agg(tp order by ord), '[]'::jsonb) into v_hidden_tpl
  from jsonb_array_elements(v_hidden_tpl) with ordinality as e(tp, ord)
  where tp->>'attachedTokenId' is distinct from p_token_id;

  if p_hidden then
    v_hidden := v_hidden || jsonb_build_array(v_token);
    v_hidden_tpl := v_hidden_tpl || v_moving_tpl;
  else
    v_visible := v_visible || jsonb_build_array(v_token);
    v_visible_tpl := v_visible_tpl || v_moving_tpl;
  end if;

  update public.scenes
    set tokens_state = jsonb_set(
      jsonb_set(tokens_state, '{tokens}', v_visible),
      '{templates}', v_visible_tpl
    )
  where id = p_scene_id;
  update public.scene_gm_layers
    set hidden_tokens = v_hidden,
        hidden_templates = v_hidden_tpl
  where scene_id = p_scene_id;

  perform public.refresh_encounter_projection(v_scene.campaign_id);

  return jsonb_build_object(
    'visibleTokens', v_visible,
    'hiddenTokens', v_hidden,
    'hiddenTemplates', v_hidden_tpl
  );
end;
$$;

-- ============================================================================
-- 2. Jogador lê só a cena ativa
-- ============================================================================
drop policy if exists "scenes_select_member" on public.scenes;
drop policy if exists "scenes_select_gm_or_active" on public.scenes;
create policy "scenes_select_gm_or_active" on public.scenes
  for select to authenticated
  using (
    public.is_campaign_gm(campaign_id)
    or (
      public.is_campaign_member(campaign_id)
      and id = (
        select c.active_scene_id from public.campaigns c
        where c.id = scenes.campaign_id
      )
    )
  );

-- ============================================================================
-- 3/4. Operações de cena do jogador: só na cena ativa; id de template do servidor.
-- Retorno: { tokensState, templateId } (templateId só em place_template).
-- ============================================================================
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
  v_new_template_id text;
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
  if not v_is_gm and p_scene_id is distinct from (
    select c.active_scene_id from public.campaigns c where c.id = v_scene.campaign_id
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_tokens := coalesce(v_scene.tokens_state->'tokens', '[]'::jsonb);
  v_templates := coalesce(v_scene.tokens_state->'templates', '[]'::jsonb);

  if v_kind = 'move_token' then
    v_token_id := p_op->>'tokenId';
    select t into v_token from jsonb_array_elements(v_tokens) as e(t)
    where t->>'id' = v_token_id limit 1;
    if v_token is null then
      raise exception 'token_not_found' using errcode = 'P0002';
    end if;
    if not (v_is_gm or public.member_owns_token(v_scene.campaign_id, v_token, v_member)) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if jsonb_typeof(p_op->'xFeet') is distinct from 'number'
       or jsonb_typeof(p_op->'yFeet') is distinct from 'number' then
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
    if jsonb_typeof(v_token) is distinct from 'object'
       or v_token->>'id' is null or v_character_id is null then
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
    if jsonb_typeof(v_template) is distinct from 'object' then
      raise exception 'invalid_template' using errcode = '22023';
    end if;
    if not v_is_gm then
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
    if v_flag and v_template->>'kind' = 'Emanation' and v_template->>'attachedTokenId' is not null then
      select coalesce(jsonb_agg(tp order by ord), '[]'::jsonb) into v_templates
      from jsonb_array_elements(v_templates) with ordinality as e(tp, ord)
      where not (
        tp->>'attachedTokenId' = v_template->>'attachedTokenId'
        and tp->>'kind' = 'Emanation'
      );
    end if;
    -- O id enviado pelo cliente é ignorado.
    v_new_template_id := gen_random_uuid()::text;
    v_template := v_template || jsonb_build_object(
      'id', v_new_template_id,
      'placedByMemberId', v_member
    );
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

  return jsonb_build_object(
    'tokensState', v_scene.tokens_state,
    'templateId', v_new_template_id
  );
end;
$$;

-- ============================================================================
-- 5. upsert_own_initiative: jogador não escolhe o token
-- ============================================================================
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
  -- Só o Mestre pode indicar o token; jogador: apenas o token do próprio personagem.
  v_token_id text := case when public.is_campaign_gm(p_campaign_id) then p_token_id else null end;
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

  if p_scene_id is not null then
    select t into v_token
    from public.scenes s, jsonb_array_elements(s.tokens_state->'tokens') as e(t)
    where s.id = p_scene_id and s.campaign_id = p_campaign_id
      and (
        (v_token_id is not null and t->>'id' = v_token_id)
        or t->>'characterId' = p_character_id
      )
    order by (t->>'id' = v_token_id) desc nulls last
    limit 1;
    if v_token is null then
      select t into v_token
      from public.scene_gm_layers l, jsonb_array_elements(l.hidden_tokens) as e(t)
      where l.scene_id = p_scene_id and l.campaign_id = p_campaign_id
        and (
          (v_token_id is not null and t->>'id' = v_token_id)
          or t->>'characterId' = p_character_id
        )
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
        'tokenId', coalesce(v_token->'id', to_jsonb(v_token_id), v_combatants->v_existing_index->'tokenId'),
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
      'tokenId', coalesce(v_token->'id', to_jsonb(v_token_id), 'null'::jsonb),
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

-- ============================================================================
-- 3. roll_logs: update direto só para gm; reroll com Heroic Inspiration no servidor
-- ============================================================================
drop policy if exists "roll_logs_update_author_or_gm" on public.roll_logs;
drop policy if exists "roll_logs_update_gm" on public.roll_logs;
create policy "roll_logs_update_gm" on public.roll_logs
  for update to authenticated
  using (public.is_campaign_gm(campaign_id))
  with check (public.is_campaign_gm(campaign_id));

-- Dado de 1..p_sides com bytes aleatórios do servidor.
create or replace function public.roll_server_die(p_sides integer)
returns integer
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_bytes bytea := uuid_send(gen_random_uuid());
  v_value bigint;
begin
  if p_sides is null or p_sides < 1 or p_sides > 1000 then
    raise exception 'invalid_die' using errcode = '22023';
  end if;
  -- 4 bytes (32 bits) → viés desprezível para dados de até 1000 faces.
  v_value := (get_byte(v_bytes, 0)::bigint << 24)
           | (get_byte(v_bytes, 1)::bigint << 16)
           | (get_byte(v_bytes, 2)::bigint << 8)
           |  get_byte(v_bytes, 3)::bigint;
  return (v_value % p_sides)::integer + 1;
end;
$$;

-- Recalcula um grupo de dados após trocar o valor de um dado
-- (espelha finalizeDiceGroup em src/engine/dice.ts).
create or replace function public.finalize_dice_group(p_group jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_sides integer := (p_group->>'sides')::integer;
  v_sign integer := coalesce((p_group->>'sign')::integer, 1);
  v_keep jsonb := p_group->'keep';
  v_kept integer[];
  v_rolls jsonb;
  v_sum integer;
begin
  if v_keep is null or jsonb_typeof(v_keep) = 'null' then
    select coalesce(array_agg((ord - 1)::integer), '{}') into v_kept
    from jsonb_array_elements(p_group->'rolls') with ordinality as e(r, ord);
  else
    select coalesce(array_agg(idx), '{}') into v_kept
    from (
      select (ord - 1)::integer as idx
      from jsonb_array_elements(p_group->'rolls') with ordinality as e(r, ord)
      order by
        case when v_keep->>'mode' = 'kh' then -(r->>'value')::integer
             else (r->>'value')::integer end,
        ord
      limit (v_keep->>'count')::integer
    ) as kept;
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'value', (r->>'value')::integer,
      'discarded', not ((ord - 1)::integer = any(v_kept)),
      'isMax', (r->>'value')::integer = v_sides,
      'isMin', (r->>'value')::integer = 1,
      'rerolledCount', coalesce((r->>'rerolledCount')::integer, 0)
    ) order by ord), '[]'::jsonb),
    coalesce(sum((r->>'value')::integer) filter (where (ord - 1)::integer = any(v_kept)), 0)
  into v_rolls, v_sum
  from jsonb_array_elements(p_group->'rolls') with ordinality as e(r, ord);

  return p_group || jsonb_build_object(
    'rolls', v_rolls,
    'subtotal', v_sign * v_sum
  );
end;
$$;

-- Recalcula total, dano por rótulo e críticos (espelha finalizeRollResult).
create or replace function public.finalize_roll_result(p_result jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select p_result || jsonb_build_object(
    'total',
      coalesce((select sum((g->>'subtotal')::integer)
                from jsonb_array_elements(p_result->'groups') as e(g)), 0)
      + coalesce((p_result->>'modifier')::integer, 0),
    'damageByLabel',
      coalesce((select jsonb_object_agg(label, subtotal)
                from (
                  select g->>'label' as label, sum((g->>'subtotal')::integer) as subtotal
                  from jsonb_array_elements(p_result->'groups') as e(g)
                  where g->>'label' is not null
                  group by g->>'label'
                ) as labels), '{}'::jsonb),
    'isCriticalSuccess',
      exists (
        select 1 from jsonb_array_elements(p_result->'groups') as e(g),
          jsonb_array_elements(g->'rolls') as r(d)
        where (g->>'sides')::integer = 20
          and not (d->>'discarded')::boolean
          and (d->>'value')::integer = 20
      ),
    'isCriticalFailure',
      exists (
        select 1 from jsonb_array_elements(p_result->'groups') as e(g),
          jsonb_array_elements(g->'rolls') as r(d)
        where (g->>'sides')::integer = 20
          and not (d->>'discarded')::boolean
          and (d->>'value')::integer = 1
      )
  )
$$;

-- Heroic Inspiration: rerrola UM dado no servidor. Só o autor da rolagem (ou o gm).
-- Rolagem cega: só o gm (o autor não pode ver o resultado).
-- Jogador: uma vez por rolagem (recusa se já houver heroicInspirationUsedBy).
-- Se a rolagem é de um personagem do autor, exige sheet_data.heroicInspiration
-- = true e a consome (grava false) na mesma transação. Personagem da rolagem:
--   1) payload.characterId, se pertence ao autor;
--   2) senão, personagem do autor com o nome exibido na rolagem (author_name);
--   3) senão, o único personagem do autor, se houver exatamente um.
-- Retorno: { log, consumedCharacterId }.
create or replace function public.reroll_die_with_inspiration(
  p_log_id text,
  p_group_index integer,
  p_die_index integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_log public.roll_logs;
  v_member text;
  v_is_gm boolean;
  v_display_name text;
  v_result jsonb;
  v_group jsonb;
  v_die jsonb;
  v_d20 jsonb;
  v_total integer;
  v_target integer;
  v_succeeded boolean;
  v_character_id text;
  v_has_inspiration boolean;
begin
  select * into v_log from public.roll_logs where id = p_log_id for update;
  if not found then
    raise exception 'log_not_found' using errcode = 'P0002';
  end if;
  v_member := public.my_member_id(v_log.campaign_id);
  v_is_gm := public.is_campaign_gm(v_log.campaign_id);
  if v_member is null
     or not (v_is_gm or v_log.author_member_id = v_member)
     or (v_log.visibility = 'blind' and not v_is_gm) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not v_is_gm and v_log.payload->>'heroicInspirationUsedBy' is not null then
    raise exception 'inspiration_already_used' using errcode = '42501';
  end if;

  -- Personagem do autor ligado à rolagem (se houver)
  if v_log.author_member_id is not null then
    select c.id into v_character_id
    from public.characters c
    where c.id = v_log.payload->>'characterId'
      and c.campaign_id = v_log.campaign_id
      and c.owner_member_id = v_log.author_member_id;
    if v_character_id is null then
      select c.id into v_character_id
      from public.characters c
      where c.campaign_id = v_log.campaign_id
        and c.owner_member_id = v_log.author_member_id
        and (c.name = v_log.author_name or c.sheet_data->>'name' = v_log.author_name)
      order by c.id
      limit 1;
    end if;
    if v_character_id is null then
      select min(c.id) into v_character_id
      from public.characters c
      where c.campaign_id = v_log.campaign_id
        and c.owner_member_id = v_log.author_member_id
      having count(*) = 1;
    end if;
  end if;

  if v_character_id is not null then
    select coalesce((c.sheet_data->>'heroicInspiration')::boolean, false)
      into v_has_inspiration
    from public.characters c
    where c.id = v_character_id
    for update;
    if not v_has_inspiration then
      raise exception 'no_heroic_inspiration' using errcode = '42501';
    end if;
    update public.characters
      set sheet_data = jsonb_set(sheet_data, '{heroicInspiration}', 'false'::jsonb),
          updated_at = now()
    where id = v_character_id;
  end if;

  v_result := v_log.payload->'rollResult';
  if v_result is null or jsonb_typeof(v_result->'groups') is distinct from 'array' then
    raise exception 'not_a_roll' using errcode = '22023';
  end if;
  v_group := v_result->'groups'->p_group_index;
  if p_group_index is null or p_group_index < 0 or v_group is null then
    raise exception 'invalid_group' using errcode = '22023';
  end if;
  v_die := v_group->'rolls'->p_die_index;
  if p_die_index is null or p_die_index < 0 or v_die is null then
    raise exception 'invalid_die' using errcode = '22023';
  end if;

  v_die := v_die || jsonb_build_object(
    'value', public.roll_server_die((v_group->>'sides')::integer),
    'rerolledCount', coalesce((v_die->>'rerolledCount')::integer, 0) + 1
  );
  v_group := public.finalize_dice_group(
    jsonb_set(v_group, array['rolls', p_die_index::text], v_die)
  );
  v_result := public.finalize_roll_result(
    jsonb_set(v_result, array['groups', p_group_index::text], v_group)
  );

  -- Recalcula sucesso do D20 Test quando há CD/CA alvo (espelha o cliente).
  v_d20 := v_log.payload->'d20Test';
  if v_d20 is not null and v_d20->'target' is not null
     and jsonb_typeof(v_d20->'target') = 'number' then
    v_total := (v_result->>'total')::integer;
    v_target := (v_d20->>'target')::integer;
    if v_d20->>'kind' = 'attack' then
      v_succeeded := case
        when (v_result->>'isCriticalSuccess')::boolean then true
        when (v_result->>'isCriticalFailure')::boolean then false
        else v_total >= v_target end;
    else
      v_succeeded := v_total >= v_target;
    end if;
    v_d20 := v_d20 || jsonb_build_object('succeeded', v_succeeded);
  end if;

  select display_name into v_display_name
  from public.campaign_members where id = v_member;

  update public.roll_logs
    set payload = payload
      || jsonb_build_object(
        'rollResult', v_result,
        'heroicInspirationUsedBy', v_display_name
      )
      || case when v_d20 is not null
           then jsonb_build_object('d20Test', v_d20)
           else '{}'::jsonb end
  where id = p_log_id
  returning * into v_log;

  return jsonb_build_object(
    'log', to_jsonb(v_log),
    'consumedCharacterId', v_character_id
  );
end;
$$;

revoke execute on function public.roll_server_die(integer) from public, anon, authenticated;
revoke execute on function public.finalize_dice_group(jsonb) from public, anon;
revoke execute on function public.finalize_roll_result(jsonb) from public, anon;
grant execute on function public.finalize_dice_group(jsonb) to authenticated;
grant execute on function public.finalize_roll_result(jsonb) to authenticated;
revoke execute on function public.reroll_die_with_inspiration(text, integer, integer) from public, anon;
grant execute on function public.reroll_die_with_inspiration(text, integer, integer) to authenticated;

-- `create or replace` preserva privilégios, mas reafirmamos para as funções recriadas:
revoke execute on function public.gm_save_scene(jsonb) from public, anon;
revoke execute on function public.set_token_hidden(text, text, boolean) from public, anon;
revoke execute on function public.player_scene_op(text, jsonb) from public, anon;
revoke execute on function public.upsert_own_initiative(text, text, integer, integer, text, text) from public, anon;
grant execute on function public.gm_save_scene(jsonb) to authenticated;
grant execute on function public.set_token_hidden(text, text, boolean) to authenticated;
grant execute on function public.player_scene_op(text, jsonb) to authenticated;
grant execute on function public.upsert_own_initiative(text, text, integer, integer, text, text) to authenticated;

-- ============================================================================
-- 6. Storage vtt-media: upload só para usuários autenticados; sem update
-- ============================================================================
drop policy if exists "vtt_media_anon_insert" on storage.objects;
drop policy if exists "vtt_media_authenticated_insert" on storage.objects;
create policy "vtt_media_authenticated_insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'vtt-media');

-- Sem policy de update: nenhum papel sobrescreve objetos do bucket.
drop policy if exists "vtt_media_anon_update" on storage.objects;
drop policy if exists "vtt_media_authenticated_update" on storage.objects;
