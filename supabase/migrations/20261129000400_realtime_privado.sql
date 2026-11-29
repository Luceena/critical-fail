-- ============================================================================
-- PR (b): canais privados do Realtime
-- ============================================================================
-- O broadcast não tem identidade verificada do remetente: quem pode publicar
-- em cada canal é decidido só pelas policies de `realtime.messages`. Tudo que
-- é autoritativo trafega como NOTIFICAÇÃO (ids); quem recebe relê do banco,
-- onde a RLS entrega a versão projetada.
--
-- Canais (todos com `private: true`), id da campanha = 2ª parte do tópico:
--
--   vtt-room:{id}    SELECT membro   INSERT membro   broadcast + presence
--   vtt-gm-out:{id}  SELECT membro   INSERT gm       broadcast
--   vtt-gm-in:{id}   SELECT gm       INSERT membro   broadcast
--   vtt-gm:{id}      SELECT gm       INSERT gm       broadcast
--
-- O id de campanha não contém ':' (restrição `campaigns_id_no_colon`, 000100).
-- Não apaga dados.
--
-- Depois do deploy: Realtime → Settings → desligar "Allow public access".

-- ----------------------------------------------------------------------------
-- 1. Id da campanha a partir do tópico do canal
-- ----------------------------------------------------------------------------
-- Devolve o id quando o tópico atual é exatamente `<prefixo>:<id>`; senão null
-- (e `is_campaign_member(null)` / `is_campaign_gm(null)` são falsos).
create or replace function public.realtime_topic_campaign(p_prefix text)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when split_part(t.topic, ':', 1) = p_prefix
      and split_part(t.topic, ':', 2) <> ''
      and split_part(t.topic, ':', 3) = ''
    then split_part(t.topic, ':', 2)
  end
  from (select (select realtime.topic()) as topic) t
$$;

revoke execute on function public.realtime_topic_campaign(text) from public, anon;
grant execute on function public.realtime_topic_campaign(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Policies de realtime.messages
-- ----------------------------------------------------------------------------
-- RLS já vem ativa em realtime.messages (tabela do Supabase, não nossa).

-- vtt-room: presença, chat/rolagens públicas, efêmeros e notificações de membros
drop policy if exists "vtt_room_select_member" on realtime.messages;
create policy "vtt_room_select_member" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and public.is_campaign_member(public.realtime_topic_campaign('vtt-room'))
  );
drop policy if exists "vtt_room_insert_member" on realtime.messages;
create policy "vtt_room_insert_member" on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension in ('broadcast', 'presence')
    and public.is_campaign_member(public.realtime_topic_campaign('vtt-room'))
  );

-- vtt-gm-out: o Mestre publica, todos os membros recebem
drop policy if exists "vtt_gm_out_select_member" on realtime.messages;
create policy "vtt_gm_out_select_member" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.is_campaign_member(public.realtime_topic_campaign('vtt-gm-out'))
  );
drop policy if exists "vtt_gm_out_insert_gm" on realtime.messages;
create policy "vtt_gm_out_insert_gm" on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and public.is_campaign_gm(public.realtime_topic_campaign('vtt-gm-out'))
  );

-- vtt-gm-in: qualquer membro publica, só o Mestre recebe
drop policy if exists "vtt_gm_in_select_gm" on realtime.messages;
create policy "vtt_gm_in_select_gm" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.is_campaign_gm(public.realtime_topic_campaign('vtt-gm-in'))
  );
drop policy if exists "vtt_gm_in_insert_member" on realtime.messages;
create policy "vtt_gm_in_insert_member" on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and public.is_campaign_member(public.realtime_topic_campaign('vtt-gm-in'))
  );

-- vtt-gm: só entre Mestres
drop policy if exists "vtt_gm_select_gm" on realtime.messages;
create policy "vtt_gm_select_gm" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.is_campaign_gm(public.realtime_topic_campaign('vtt-gm'))
  );
drop policy if exists "vtt_gm_insert_gm" on realtime.messages;
create policy "vtt_gm_insert_gm" on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and public.is_campaign_gm(public.realtime_topic_campaign('vtt-gm'))
  );

-- ----------------------------------------------------------------------------
-- 3. fetch_room_log: relê UMA linha com a projeção de fetch_room_logs
-- ----------------------------------------------------------------------------
-- Quem não é gm: `blind` vem mascarada e `gm_only` só aparece para o autor.
create or replace function public.fetch_room_log(p_log_id text)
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
  with target as (
    select l.* from public.roll_logs l where l.id = p_log_id
  ),
  viewer as (
    select public.my_member_id(t.campaign_id) as member_id,
           public.is_campaign_gm(t.campaign_id) as is_gm
    from target t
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
  from target l
  cross join viewer v
  where v.member_id is not null
    and (
      v.is_gm
      or l.visibility in ('public', 'blind')
      or (l.visibility = 'gm_only' and l.author_member_id = v.member_id)
    )
$$;

revoke execute on function public.fetch_room_log(text) from public, anon;
grant execute on function public.fetch_room_log(text) to authenticated;
