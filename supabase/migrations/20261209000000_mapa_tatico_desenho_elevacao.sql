-- ============================================================================
-- TableTop VTT · Mapa Tático: Elevação de Tokens e Camada de Desenho Livre
-- ============================================================================
-- Estende `public.player_scene_op` (definida em 20261129000200_revisao_pr3.sql)
-- preservando todas as operações existentes e adicionando:
--   1. `set_token_elevation`: altera `elevationFeet` de token próprio (ou qualquer para Mestre).
--   2. `add_drawing`: adiciona desenho (`freehand`, `arrow`, `text`) com ID e autor carimbados.
--   3. `remove_own_drawing`: remove desenho apenas se for o autor ou o Mestre.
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
  v_drawings jsonb;
  v_token jsonb;
  v_template jsonb;
  v_drawing jsonb;
  v_drawing_kind text;
  v_token_id text;
  v_character_id text;
  v_x numeric;
  v_y numeric;
  v_elevation numeric;
  v_size numeric;
  v_flag boolean;
  v_char_token_ids text[];
  v_new_template_id text;
  v_new_drawing_id text;
  v_color text;
  v_stroke numeric;
  v_font_size numeric;
  v_text text;
  v_x2 numeric;
  v_y2 numeric;
  v_clean_drawing jsonb;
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
  v_drawings := coalesce(v_scene.tokens_state->'drawings', '[]'::jsonb);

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

  elsif v_kind = 'set_token_elevation' then
    v_token_id := p_op->>'tokenId';
    select t into v_token from jsonb_array_elements(v_tokens) as e(t)
    where t->>'id' = v_token_id limit 1;
    if v_token is null then
      raise exception 'token_not_found' using errcode = 'P0002';
    end if;
    if not (v_is_gm or public.member_owns_token(v_scene.campaign_id, v_token, v_member)) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if jsonb_typeof(p_op->'elevationFeet') is distinct from 'number' then
      raise exception 'invalid_elevation' using errcode = '22023';
    end if;
    v_elevation := round((p_op->>'elevationFeet')::numeric);
    if v_elevation < -500 or v_elevation > 500 then
      raise exception 'invalid_elevation' using errcode = '22023';
    end if;

    select coalesce(jsonb_agg(
      case when t->>'id' = v_token_id
        then t || jsonb_build_object('elevationFeet', v_elevation)
        else t end
      order by ord), '[]'::jsonb)
    into v_tokens
    from jsonb_array_elements(v_tokens) with ordinality as e(t, ord);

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

  elsif v_kind = 'add_drawing' then
    v_drawing := p_op->'drawing';
    if jsonb_typeof(v_drawing) is distinct from 'object' then
      raise exception 'invalid_drawing' using errcode = '22023';
    end if;
    v_drawing_kind := v_drawing->>'kind';
    if v_drawing_kind not in ('freehand', 'arrow', 'text') then
      raise exception 'invalid_drawing' using errcode = '22023';
    end if;
    if jsonb_array_length(v_drawings) >= 200 then
      raise exception 'drawings_limit_reached' using errcode = '22023';
    end if;

    v_color := coalesce(nullif(btrim(v_drawing->>'color'), ''), '#f59e0b');
    if length(v_color) > 32 then
      raise exception 'invalid_drawing' using errcode = '22023';
    end if;

    v_new_drawing_id := gen_random_uuid()::text;

    if v_drawing_kind = 'freehand' then
      if jsonb_typeof(v_drawing->'pointsFeet') is distinct from 'array'
         or jsonb_array_length(v_drawing->'pointsFeet') < 4
         or jsonb_array_length(v_drawing->'pointsFeet') > 500
         or (jsonb_array_length(v_drawing->'pointsFeet') % 2) <> 0 then
        raise exception 'invalid_drawing' using errcode = '22023';
      end if;
      if exists (
        select 1 from jsonb_array_elements(v_drawing->'pointsFeet') as pt
        where jsonb_typeof(pt) is distinct from 'number'
           or abs((pt#>>'{}')::numeric) > 100000
      ) then
        raise exception 'invalid_drawing' using errcode = '22023';
      end if;
      if v_drawing->'strokeWidthPx' is null or jsonb_typeof(v_drawing->'strokeWidthPx') = 'null' then
        v_stroke := 3;
      elsif jsonb_typeof(v_drawing->'strokeWidthPx') = 'number' then
        v_stroke := (v_drawing->>'strokeWidthPx')::numeric;
      else
        raise exception 'invalid_drawing' using errcode = '22023';
      end if;
      if v_stroke < 1 or v_stroke > 24 then
        raise exception 'invalid_drawing' using errcode = '22023';
      end if;
      v_clean_drawing := jsonb_build_object(
        'id', v_new_drawing_id,
        'kind', 'freehand',
        'color', v_color,
        'strokeWidthPx', v_stroke,
        'pointsFeet', v_drawing->'pointsFeet',
        'authorMemberId', v_member
      );
    elsif v_drawing_kind = 'arrow' then
      if jsonb_typeof(v_drawing->'fromFeet') is distinct from 'object'
         or jsonb_typeof(v_drawing->'toFeet') is distinct from 'object'
         or jsonb_typeof(v_drawing->'fromFeet'->'xFeet') is distinct from 'number'
         or jsonb_typeof(v_drawing->'fromFeet'->'yFeet') is distinct from 'number'
         or jsonb_typeof(v_drawing->'toFeet'->'xFeet') is distinct from 'number'
         or jsonb_typeof(v_drawing->'toFeet'->'yFeet') is distinct from 'number' then
        raise exception 'invalid_drawing' using errcode = '22023';
      end if;
      v_x := (v_drawing->'fromFeet'->>'xFeet')::numeric;
      v_y := (v_drawing->'fromFeet'->>'yFeet')::numeric;
      v_x2 := (v_drawing->'toFeet'->>'xFeet')::numeric;
      v_y2 := (v_drawing->'toFeet'->>'yFeet')::numeric;
      if abs(v_x) > 100000 or abs(v_y) > 100000 or abs(v_x2) > 100000 or abs(v_y2) > 100000 then
        raise exception 'invalid_drawing' using errcode = '22023';
      end if;
      if v_drawing->'strokeWidthPx' is null or jsonb_typeof(v_drawing->'strokeWidthPx') = 'null' then
        v_stroke := 3;
      elsif jsonb_typeof(v_drawing->'strokeWidthPx') = 'number' then
        v_stroke := (v_drawing->>'strokeWidthPx')::numeric;
      else
        raise exception 'invalid_drawing' using errcode = '22023';
      end if;
      if v_stroke < 1 or v_stroke > 24 then
        raise exception 'invalid_drawing' using errcode = '22023';
      end if;
      v_clean_drawing := jsonb_build_object(
        'id', v_new_drawing_id,
        'kind', 'arrow',
        'color', v_color,
        'strokeWidthPx', v_stroke,
        'fromFeet', jsonb_build_object('xFeet', v_x, 'yFeet', v_y),
        'toFeet', jsonb_build_object('xFeet', v_x2, 'yFeet', v_y2),
        'authorMemberId', v_member
      );
    elsif v_drawing_kind = 'text' then
      if jsonb_typeof(v_drawing->'positionFeet') is distinct from 'object'
         or jsonb_typeof(v_drawing->'positionFeet'->'xFeet') is distinct from 'number'
         or jsonb_typeof(v_drawing->'positionFeet'->'yFeet') is distinct from 'number' then
        raise exception 'invalid_drawing' using errcode = '22023';
      end if;
      v_x := (v_drawing->'positionFeet'->>'xFeet')::numeric;
      v_y := (v_drawing->'positionFeet'->>'yFeet')::numeric;
      if abs(v_x) > 100000 or abs(v_y) > 100000 then
        raise exception 'invalid_drawing' using errcode = '22023';
      end if;
      v_text := btrim(coalesce(v_drawing->>'text', ''));
      if length(v_text) = 0 or length(v_text) > 120 then
        raise exception 'invalid_drawing' using errcode = '22023';
      end if;
      if v_drawing->'fontSizePx' is null or jsonb_typeof(v_drawing->'fontSizePx') = 'null' then
        v_font_size := 16;
      elsif jsonb_typeof(v_drawing->'fontSizePx') = 'number' then
        v_font_size := (v_drawing->>'fontSizePx')::numeric;
      else
        raise exception 'invalid_drawing' using errcode = '22023';
      end if;
      if v_font_size < 8 or v_font_size > 72 then
        raise exception 'invalid_drawing' using errcode = '22023';
      end if;
      v_clean_drawing := jsonb_build_object(
        'id', v_new_drawing_id,
        'kind', 'text',
        'color', v_color,
        'positionFeet', jsonb_build_object('xFeet', v_x, 'yFeet', v_y),
        'text', v_text,
        'fontSizePx', v_font_size,
        'authorMemberId', v_member
      );
    end if;

    v_drawings := v_drawings || jsonb_build_array(v_clean_drawing);

  elsif v_kind = 'remove_own_drawing' then
    select d into v_drawing from jsonb_array_elements(v_drawings) as e(d)
    where d->>'id' = p_op->>'drawingId' limit 1;
    if v_drawing is null then
      raise exception 'drawing_not_found' using errcode = 'P0002';
    end if;
    if not (
      v_is_gm
      or coalesce(v_drawing->>'authorMemberId', '') = v_member
    ) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    select coalesce(jsonb_agg(d order by ord), '[]'::jsonb) into v_drawings
    from jsonb_array_elements(v_drawings) with ordinality as e(d, ord)
    where d->>'id' <> p_op->>'drawingId';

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
      jsonb_set(
        jsonb_set(tokens_state, '{tokens}', v_tokens),
        '{templates}', v_templates
      ),
      '{drawings}', v_drawings
    )
  where id = p_scene_id
  returning * into v_scene;

  return jsonb_build_object(
    'tokensState', v_scene.tokens_state,
    'templateId', v_new_template_id,
    'drawingId', v_new_drawing_id
  );
end;
$$;

revoke execute on function public.player_scene_op(text, jsonb) from public, anon;
grant execute on function public.player_scene_op(text, jsonb) to authenticated;
