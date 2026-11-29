import type { SupabaseClient } from "@supabase/supabase-js";
import { createDemoCampaignScenes } from "@/engine/demoScenes";
import { createDemoCampaignCharacters } from "@/engine/presets55e";
import { mergeHiddenTokens } from "@/engine/secrecy";
import { PARTICIPANT_PALETTE } from "@/lib/realtime/localStorageRepo";
import type {
  CampaignCharacter,
  CampaignMemberSummary,
  CampaignSummary,
  CharacterSheetData,
  CombatEncounterState,
  CombatantEntry,
  ConditionKey,
  DistanceUnit,
  FogStateData,
  LogEntryKind,
  MemberRole,
  PlacedAreaTemplate,
  PlayerSceneOp,
  RollLogPayload,
  RollVisibility,
  RoomLogEntry,
  RoomStateSnapshot,
  SceneToken,
  TacticalScene,
  TokensStateData,
} from "@/types";
import { getRuntimeMode, getSupabaseBrowserClient } from "./client";

/**
 * Acesso ao Postgres do Supabase. Toda escrita sensível passa por RPCs
 * `security definer` (ver supabase/migrations/20261129000100_papeis_servidor.sql);
 * leituras diretas são filtradas pela RLS de acordo com o papel em
 * `campaign_members`.
 */

interface CampaignDbRow {
  id: string;
  name: string;
  invite_code: string;
  default_unit: DistanceUnit;
  active_scene_id: string | null;
  encounter_state: CombatEncounterState | null;
  created_at: string;
  is_demo?: boolean;
}

interface MemberDbRow {
  id: string;
  campaign_id: string;
  user_id: string;
  display_name: string;
  role: MemberRole;
  color: string;
}

interface CharacterDbRow {
  id: string;
  campaign_id: string;
  owner_member_id: string | null;
  name: string;
  sheet_data: CharacterSheetData;
  updated_at: string;
}

interface SceneDbRow {
  id: string;
  campaign_id: string;
  name: string;
  map_image_url: string | null;
  grid_size_px: number;
  grid_offset_x: number;
  grid_offset_y: number;
  fog_state: FogStateData;
  tokens_state: TokensStateData;
}

interface SceneGmLayerDbRow {
  scene_id: string;
  hidden_tokens: SceneToken[];
  hidden_templates: PlacedAreaTemplate[] | null;
}

interface RollLogDbRow {
  id: string;
  campaign_id: string;
  author_name: string;
  author_role: MemberRole;
  visibility: RollVisibility;
  kind: LogEntryKind;
  payload: RollLogPayload;
  created_at: string;
  author_member_id: string | null;
}

interface MembershipRpcResult {
  campaign: CampaignDbRow;
  member: MemberDbRow;
  created?: boolean;
}

export interface RemoteMembership {
  campaign: CampaignSummary;
  member: CampaignMemberSummary;
  /** `true` quando a RPC acabou de criar a campanha (o Mestre deve semeá-la). */
  created: boolean;
}

export type RemoteResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code: string | null };

export const EMPTY_ENCOUNTER: CombatEncounterState = {
  active: false,
  sceneId: null,
  round: 1,
  activeTurnIndex: 0,
  combatants: [],
};

const ERROR_MESSAGES_PT_BR: Readonly<Record<string, string>> = {
  not_authenticated: "Sessão expirada. Recarregue a página.",
  forbidden: "Ação restrita ao Mestre.",
  log_not_found: "Rolagem não encontrada.",
  inspiration_already_used: "Heroic Inspiration já foi usada nesta rolagem.",
  no_heroic_inspiration: "Este personagem não tem Heroic Inspiration.",
  campaign_not_found: "Nenhuma campanha encontrada com este código de convite.",
  last_gm: "A mesa precisa de pelo menos um Mestre.",
  invalid_display_name: "Apelido inválido (1 a 28 caracteres).",
  invalid_campaign_name: "Nome de campanha inválido (1 a 80 caracteres).",
  token_not_found: "Token não encontrado (pode ter sido ocultado pelo Mestre).",
  token_exists: "Este personagem já tem um token na cena.",
  invalid_member: "Esse membro não faz parte desta mesa.",
  character_not_found: "Ficha não encontrada.",
  encounter_inactive: "Não há encontro ativo.",
  not_member: "Você não faz parte desta mesa.",
  invite_code_exhausted: "Não foi possível gerar um código novo. Tente de novo.",
};

function describeError(error: {
  message?: string;
  code?: string;
}): { error: string; code: string | null } {
  const raw = error.message ?? "";
  const known = Object.keys(ERROR_MESSAGES_PT_BR).find((key) =>
    raw.includes(key),
  );
  if (known) {
    return { error: ERROR_MESSAGES_PT_BR[known]!, code: known };
  }
  if (error.code === "42501") {
    return { error: ERROR_MESSAGES_PT_BR.forbidden!, code: "forbidden" };
  }
  return {
    error: "Falha ao sincronizar com o servidor.",
    code: error.code ?? null,
  };
}

function remoteClient(): SupabaseClient | null {
  if (getRuntimeMode() !== "supabase") {
    return null;
  }
  return getSupabaseBrowserClient();
}

const OFFLINE: RemoteResult<never> = {
  ok: false,
  error: "Supabase não configurado.",
  code: "offline",
};

async function callRpc<T>(
  fn: string,
  args: Record<string, unknown>,
): Promise<RemoteResult<T>> {
  const supabase = remoteClient();
  if (!supabase) {
    return OFFLINE;
  }
  try {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) {
      return { ok: false, ...describeError(error) };
    }
    return { ok: true, data: data as T };
  } catch {
    return {
      ok: false,
      error: "Sem conexão com o servidor.",
      code: "network",
    };
  }
}

// ---------------------------------------------------------------------------
// Mapeamentos
// ---------------------------------------------------------------------------

function mapCampaignRow(row: CampaignDbRow): CampaignSummary {
  return {
    id: row.id,
    name: row.name,
    inviteCode: row.invite_code,
    defaultUnit: row.default_unit === "m" ? "m" : "ft",
    activeSceneId: row.active_scene_id,
    createdAt: row.created_at,
  };
}

export function mapMemberRow(row: MemberDbRow): CampaignMemberSummary {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    userId: row.user_id,
    displayName: row.display_name,
    role: row.role === "gm" ? "gm" : "player",
    color: row.color,
  };
}

function mapMembership(result: MembershipRpcResult): RemoteMembership {
  return {
    campaign: mapCampaignRow(result.campaign),
    member: mapMemberRow(result.member),
    created: Boolean(result.created),
  };
}

function mapCharacterRow(row: CharacterDbRow): CampaignCharacter {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    ownerMemberId: row.owner_member_id,
    sheet: row.sheet_data,
    updatedAt: row.updated_at,
  };
}

function mapSceneRow(row: SceneDbRow): TacticalScene {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    name: row.name,
    mapImageUrl: row.map_image_url,
    gridSizePx: row.grid_size_px,
    gridOffsetX: row.grid_offset_x,
    gridOffsetY: row.grid_offset_y,
    fogState: row.fog_state,
    tokensState: row.tokens_state,
  };
}

function mapRollLogRow(row: RollLogDbRow): RoomLogEntry {
  const defaultColor =
    row.author_role === "gm"
      ? PARTICIPANT_PALETTE[0]!
      : PARTICIPANT_PALETTE[1]!;
  return {
    id: row.id,
    campaignId: row.campaign_id,
    authorId: row.author_member_id ?? row.payload.authorId ?? row.author_name,
    authorName: row.author_name,
    authorRole: row.author_role,
    authorColor: row.payload.authorColor ?? defaultColor,
    visibility: row.visibility,
    kind: row.kind,
    payload: row.payload,
    createdAt: row.created_at,
  };
}

function isEncounterState(value: unknown): value is CombatEncounterState {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as { combatants?: unknown }).combatants)
  );
}

function toCharacterInsert(character: CampaignCharacter) {
  return {
    id: character.id,
    campaign_id: character.campaignId,
    owner_member_id: character.ownerMemberId,
    name: character.sheet.name,
    sheet_data: character.sheet,
    updated_at: character.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// Campanha, vínculo e papéis
// ---------------------------------------------------------------------------

export async function createCampaignRemote(params: {
  name: string;
  defaultUnit: DistanceUnit;
  displayName: string;
  color: string;
}): Promise<RemoteResult<RemoteMembership>> {
  const result = await callRpc<MembershipRpcResult>("create_campaign", {
    p_name: params.name,
    p_default_unit: params.defaultUnit,
    p_display_name: params.displayName,
    p_color: params.color,
  });
  return result.ok ? { ok: true, data: mapMembership(result.data) } : result;
}

export async function openOrCreateDemoCampaignRemote(params: {
  displayName: string;
  color: string;
}): Promise<RemoteResult<RemoteMembership>> {
  const result = await callRpc<MembershipRpcResult>(
    "open_or_create_demo_campaign",
    { p_display_name: params.displayName, p_color: params.color },
  );
  return result.ok ? { ok: true, data: mapMembership(result.data) } : result;
}

export async function joinCampaignRemote(params: {
  inviteCode: string;
  displayName: string;
  color: string;
}): Promise<RemoteResult<RemoteMembership>> {
  const result = await callRpc<MembershipRpcResult>("join_campaign", {
    p_invite_code: params.inviteCode,
    p_display_name: params.displayName,
    p_color: params.color,
  });
  return result.ok ? { ok: true, data: mapMembership(result.data) } : result;
}

/** Vínculo do usuário atual; `data: null` quando não é membro da campanha. */
export async function getMyMembershipRemote(
  campaignId: string,
): Promise<RemoteResult<RemoteMembership | null>> {
  const result = await callRpc<MembershipRpcResult | null>(
    "get_my_membership",
    { p_campaign_id: campaignId },
  );
  if (!result.ok) {
    return result;
  }
  return { ok: true, data: result.data ? mapMembership(result.data) : null };
}

export async function fetchCampaignMembersRemote(
  campaignId: string,
): Promise<RemoteResult<CampaignMemberSummary[]>> {
  const supabase = remoteClient();
  if (!supabase) {
    return OFFLINE;
  }
  const { data, error } = await supabase
    .from("campaign_members")
    .select("id, campaign_id, user_id, display_name, role, color")
    .eq("campaign_id", campaignId)
    .order("created_at", { ascending: true })
    .returns<MemberDbRow[]>();
  if (error) {
    return { ok: false, ...describeError(error) };
  }
  return { ok: true, data: (data ?? []).map(mapMemberRow) };
}

export async function setMemberRoleRemote(
  memberId: string,
  role: MemberRole,
): Promise<RemoteResult<CampaignMemberSummary>> {
  const result = await callRpc<MemberDbRow>("set_member_role", {
    p_member_id: memberId,
    p_role: role,
  });
  return result.ok ? { ok: true, data: mapMemberRow(result.data) } : result;
}

/** Mestre remove um membro; as fichas dele ficam sem dono. */
export async function removeMemberRemote(
  memberId: string,
): Promise<RemoteResult<null>> {
  const result = await callRpc<unknown>("remove_member", {
    p_member_id: memberId,
  });
  return result.ok ? { ok: true, data: null } : result;
}

/** O próprio membro sai da mesa; as fichas dele ficam sem dono. */
export async function leaveCampaignRemote(
  campaignId: string,
): Promise<RemoteResult<null>> {
  const result = await callRpc<unknown>("leave_campaign", {
    p_campaign_id: campaignId,
  });
  return result.ok ? { ok: true, data: null } : result;
}

/** Mestre gera um novo código de convite; o antigo deixa de funcionar. */
export async function regenerateInviteCodeRemote(
  campaignId: string,
): Promise<RemoteResult<string>> {
  const result = await callRpc<string>("regenerate_invite_code", {
    p_campaign_id: campaignId,
  });
  if (!result.ok) {
    return result;
  }
  return typeof result.data === "string"
    ? { ok: true, data: result.data }
    : { ok: false, error: "Resposta inesperada do servidor.", code: null };
}

export interface MyCampaignEntry {
  campaign: CampaignSummary;
  role: MemberRole;
  displayName: string;
}

interface MyCampaignRow {
  role: string;
  display_name: string;
  campaign: CampaignDbRow | CampaignDbRow[] | null;
}

/**
 * "Minhas mesas": campanhas em que o usuário atual é membro (consulta comum
 * sob a RLS), da mais recente para a mais antiga.
 */
export async function fetchMyCampaignsRemote(): Promise<
  RemoteResult<MyCampaignEntry[]>
> {
  const supabase = remoteClient();
  if (!supabase) {
    return OFFLINE;
  }
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id;
  if (!userId) {
    return { ok: true, data: [] };
  }
  const { data, error } = await supabase
    .from("campaign_members")
    .select("role, display_name, campaign:campaigns(*)")
    .eq("user_id", userId)
    .returns<MyCampaignRow[]>();
  if (error) {
    return { ok: false, ...describeError(error) };
  }
  const entries: MyCampaignEntry[] = [];
  for (const row of data ?? []) {
    const campaignRow = Array.isArray(row.campaign) ? row.campaign[0] : row.campaign;
    if (!campaignRow) {
      continue;
    }
    entries.push({
      campaign: mapCampaignRow(campaignRow),
      role: row.role === "gm" ? "gm" : "player",
      displayName: row.display_name,
    });
  }
  entries.sort((a, b) => b.campaign.createdAt.localeCompare(a.campaign.createdAt));
  return { ok: true, data: entries };
}

export async function updateMyMemberProfileRemote(
  memberId: string,
  patch: { displayName?: string; color?: string },
): Promise<void> {
  const supabase = remoteClient();
  if (!supabase) {
    return;
  }
  const update: Record<string, string> = {};
  if (patch.displayName !== undefined) {
    update.display_name = patch.displayName;
  }
  if (patch.color !== undefined) {
    update.color = patch.color;
  }
  if (Object.keys(update).length === 0) {
    return;
  }
  try {
    await supabase.from("campaign_members").update(update).eq("id", memberId);
  } catch {
    // Perfil é cosmético; falha de rede não deve travar a sessão
  }
}

// ---------------------------------------------------------------------------
// Hidratação da sala
// ---------------------------------------------------------------------------

/**
 * Lê o estado da campanha visível para o usuário atual.
 * - Mestre: cenas recompostas com `scene_gm_layers` e encontro completo.
 * - Jogador: só o que a RLS entrega (sem tokens/combatentes ocultos) e logs
 *   projetados por `fetch_room_logs`.
 * Se o Mestre entra numa campanha vazia, semeia cenas e fichas iniciais.
 */
export async function hydrateCampaignFromSupabase(
  campaignId: string,
  role: MemberRole,
): Promise<RoomStateSnapshot | null> {
  const supabase = remoteClient();
  if (!supabase) {
    return null;
  }

  try {
    const campaignRes = await supabase
      .from("campaigns")
      .select("*")
      .eq("id", campaignId)
      .maybeSingle<CampaignDbRow>();
    if (campaignRes.error || !campaignRes.data) {
      return null;
    }
    const campaign = mapCampaignRow(campaignRes.data);
    const isGm = role === "gm";

    const [charsRes, scenesRes, logsRes, layersRes, privateRes] =
      await Promise.all([
        supabase
          .from("characters")
          .select("*")
          .eq("campaign_id", campaignId)
          .returns<CharacterDbRow[]>(),
        // Jogador: só a cena ativa (a RLS também restringe); Mestre: todas.
        (isGm
          ? supabase.from("scenes").select("*").eq("campaign_id", campaignId)
          : supabase
              .from("scenes")
              .select("*")
              .eq("campaign_id", campaignId)
              .eq("id", campaign.activeSceneId ?? "")
        ).returns<SceneDbRow[]>(),
        supabase.rpc("fetch_room_logs", {
          p_campaign_id: campaignId,
          p_limit: 150,
        }),
        isGm
          ? supabase
              .from("scene_gm_layers")
              .select("scene_id, hidden_tokens, hidden_templates")
              .eq("campaign_id", campaignId)
              .returns<SceneGmLayerDbRow[]>()
          : Promise.resolve({ data: [] as SceneGmLayerDbRow[], error: null }),
        isGm
          ? supabase
              .from("campaign_gm_private")
              .select("encounter_full")
              .eq("campaign_id", campaignId)
              .maybeSingle<{ encounter_full: CombatEncounterState }>()
          : Promise.resolve({ data: null, error: null }),
      ]);

    let characters = (charsRes.data ?? []).map(mapCharacterRow);
    if (isGm && characters.length === 0) {
      characters = createDemoCampaignCharacters(campaignId);
      await supabase
        .from("characters")
        .insert(characters.map(toCharacterInsert));
    }

    const hiddenByScene = new Map<string, SceneGmLayerDbRow>();
    for (const layer of layersRes.data ?? []) {
      hiddenByScene.set(layer.scene_id, layer);
    }

    let scenes = (scenesRes.data ?? []).map((row) =>
      mapSceneRow(row),
    );
    if (isGm) {
      scenes = scenes.map((scene) => {
        const layer = hiddenByScene.get(scene.id);
        return mergeHiddenTokens(
          scene,
          layer?.hidden_tokens ?? [],
          layer?.hidden_templates ?? [],
        );
      });
      if (scenes.length === 0) {
        scenes = createDemoCampaignScenes(campaignId);
        for (const scene of scenes) {
          await supabase.rpc("gm_save_scene", { p_scene: scene });
        }
      }
    }

    const activeSceneId =
      scenes.find((s) => s.id === campaign.activeSceneId)?.id ??
      scenes[0]?.id ??
      null;
    if (isGm && activeSceneId !== campaign.activeSceneId && activeSceneId) {
      await supabase
        .from("campaigns")
        .update({ active_scene_id: activeSceneId })
        .eq("id", campaignId);
    }

    const rawEncounter = isGm
      ? privateRes.data?.encounter_full
      : campaignRes.data.encounter_state;
    const encounter = isEncounterState(rawEncounter)
      ? rawEncounter
      : EMPTY_ENCOUNTER;

    const logRows: RollLogDbRow[] = Array.isArray(logsRes.data)
      ? (logsRes.data as RollLogDbRow[])
      : [];
    const logs = logRows.slice().reverse().map(mapRollLogRow);

    return {
      campaign: { ...campaign, activeSceneId },
      characters,
      scenes,
      activeSceneId,
      encounter,
      logs,
    };
  } catch {
    return null;
  }
}

/** Mestre: relê o encontro completo (após escrita de um jogador via RPC). */
export async function fetchGmEncounterRemote(
  campaignId: string,
): Promise<CombatEncounterState | null> {
  const supabase = remoteClient();
  if (!supabase) {
    return null;
  }
  const { data } = await supabase
    .from("campaign_gm_private")
    .select("encounter_full")
    .eq("campaign_id", campaignId)
    .maybeSingle<{ encounter_full: CombatEncounterState }>();
  return isEncounterState(data?.encounter_full) ? data.encounter_full : null;
}

/** Jogador: relê o encontro projetado (`campaigns.encounter_state`). */
export async function fetchPlayerEncounterRemote(
  campaignId: string,
): Promise<CombatEncounterState | null> {
  const supabase = remoteClient();
  if (!supabase) {
    return null;
  }
  const { data } = await supabase
    .from("campaigns")
    .select("encounter_state")
    .eq("id", campaignId)
    .maybeSingle<{ encounter_state: unknown }>();
  return isEncounterState(data?.encounter_state) ? data.encounter_state : null;
}

/** Relê uma cena; para o Mestre, já recomposta com os tokens ocultos. */
export async function fetchSceneRemote(
  sceneId: string,
  role: MemberRole,
): Promise<TacticalScene | null> {
  const supabase = remoteClient();
  if (!supabase) {
    return null;
  }
  const { data } = await supabase
    .from("scenes")
    .select("*")
    .eq("id", sceneId)
    .maybeSingle<SceneDbRow>();
  if (!data) {
    return null;
  }
  const scene = mapSceneRow(data);
  if (role !== "gm") {
    return scene;
  }
  const layer = await supabase
    .from("scene_gm_layers")
    .select("scene_id, hidden_tokens, hidden_templates")
    .eq("scene_id", sceneId)
    .maybeSingle<SceneGmLayerDbRow>();
  return mergeHiddenTokens(
    scene,
    layer.data?.hidden_tokens ?? [],
    layer.data?.hidden_templates ?? [],
  );
}

// ---------------------------------------------------------------------------
// Campanha (Mestre)
// ---------------------------------------------------------------------------

export async function updateCampaignActiveSceneInSupabase(
  campaignId: string,
  activeSceneId: string | null,
): Promise<void> {
  const supabase = remoteClient();
  if (!supabase) {
    return;
  }
  try {
    await supabase
      .from("campaigns")
      .update({ active_scene_id: activeSceneId })
      .eq("id", campaignId);
  } catch {
    // Fallback silencioso
  }
}

/** Mestre: grava o encontro completo e a projeção para jogadores. */
export async function saveGmEncounterRemote(
  campaignId: string,
  encounter: CombatEncounterState,
): Promise<RemoteResult<CombatEncounterState>> {
  return callRpc<CombatEncounterState>("gm_save_encounter", {
    p_campaign_id: campaignId,
    p_full: encounter,
  });
}

/** Jogador: registra a iniciativa de um personagem próprio. Retorna o encontro visível. */
export async function upsertOwnInitiativeRemote(params: {
  campaignId: string;
  characterId: string;
  initiativeTotal: number;
  dexModifier: number;
  tokenId: string | null;
  sceneId: string | null;
}): Promise<RemoteResult<CombatEncounterState>> {
  return callRpc<CombatEncounterState>("upsert_own_initiative", {
    p_campaign_id: params.campaignId,
    p_character_id: params.characterId,
    p_initiative_total: Math.trunc(params.initiativeTotal),
    p_dex_modifier: Math.trunc(params.dexModifier),
    p_token_id: params.tokenId,
    p_scene_id: params.sceneId,
  });
}

export interface EndTurnRemoteResult {
  encounter: CombatEncounterState;
  activeCombatant: CombatantEntry | null;
  expiredConditions: ConditionKey[];
}

/** Jogador: encerra o turno do próprio personagem. */
export async function endOwnTurnRemote(
  campaignId: string,
): Promise<RemoteResult<EndTurnRemoteResult>> {
  return callRpc<EndTurnRemoteResult>("end_own_turn", {
    p_campaign_id: campaignId,
  });
}

// ---------------------------------------------------------------------------
// Fichas
// ---------------------------------------------------------------------------

export async function insertCharacterToSupabase(
  character: CampaignCharacter,
): Promise<void> {
  const supabase = remoteClient();
  if (!supabase) {
    return;
  }
  try {
    await supabase.from("characters").insert(toCharacterInsert(character));
  } catch {
    // Fallback silencioso
  }
}

export async function updateCharacterInSupabase(
  character: CampaignCharacter,
): Promise<void> {
  const supabase = remoteClient();
  if (!supabase) {
    return;
  }
  try {
    await supabase
      .from("characters")
      .update({
        name: character.sheet.name,
        sheet_data: character.sheet,
        updated_at: character.updatedAt,
      })
      .eq("id", character.id);
  } catch {
    // Fallback silencioso
  }
}

/**
 * Mestre entrega/retoma uma ficha (`memberId` null = sem dono). O servidor
 * também atualiza o `ownerMemberId` dos tokens da ficha em todas as cenas.
 */
export async function setCharacterOwnerRemote(
  characterId: string,
  memberId: string | null,
): Promise<RemoteResult<CampaignCharacter>> {
  const result = await callRpc<CharacterDbRow>("set_character_owner", {
    p_character_id: characterId,
    p_member_id: memberId,
  });
  return result.ok ? { ok: true, data: mapCharacterRow(result.data) } : result;
}

export async function deleteCharacterFromSupabase(
  characterId: string,
): Promise<void> {
  const supabase = remoteClient();
  if (!supabase) {
    return;
  }
  try {
    await supabase.from("characters").delete().eq("id", characterId);
  } catch {
    // Fallback silencioso
  }
}

/**
 * Relê uma ficha. `data: null` quando ela não existe mais (apagada) ou não é
 * visível; erro de rede/servidor vem como `ok: false` (não remover a ficha).
 */
export async function fetchCharacterRemote(
  characterId: string,
): Promise<RemoteResult<CampaignCharacter | null>> {
  const supabase = remoteClient();
  if (!supabase) {
    return OFFLINE;
  }
  try {
    const { data, error } = await supabase
      .from("characters")
      .select("*")
      .eq("id", characterId)
      .maybeSingle<CharacterDbRow>();
    if (error) {
      return { ok: false, ...describeError(error) };
    }
    return { ok: true, data: data ? mapCharacterRow(data) : null };
  } catch {
    return { ok: false, error: "Sem conexão com o servidor.", code: "network" };
  }
}

// ---------------------------------------------------------------------------
// Cenas
// ---------------------------------------------------------------------------

/** Mestre: grava a cena inteira (tokens ocultos vão para `scene_gm_layers`). */
export async function saveGmSceneRemote(
  scene: TacticalScene,
): Promise<RemoteResult<unknown>> {
  return callRpc<unknown>("gm_save_scene", { p_scene: scene });
}

/** Mestre: mostra/oculta um token de forma atômica. */
export async function setTokenHiddenRemote(
  sceneId: string,
  tokenId: string,
  hidden: boolean,
): Promise<RemoteResult<unknown>> {
  return callRpc<unknown>("set_token_hidden", {
    p_scene_id: sceneId,
    p_token_id: tokenId,
    p_hidden: hidden,
  });
}

export interface PlayerSceneOpResult {
  /** Parte visível da cena após a operação (fonte da verdade). */
  tokensState: TokensStateData;
  /** Id gerado pelo servidor em `place_template` (o do cliente é ignorado). */
  templateId: string | null;
}

/** Jogador: operação de cena validada no servidor (só na cena ativa). */
export async function playerSceneOpRemote(
  sceneId: string,
  op: PlayerSceneOp,
): Promise<RemoteResult<PlayerSceneOpResult>> {
  return callRpc<PlayerSceneOpResult>("player_scene_op", {
    p_scene_id: sceneId,
    p_op: op,
  });
}

export async function deleteSceneFromSupabase(sceneId: string): Promise<void> {
  const supabase = remoteClient();
  if (!supabase) {
    return;
  }
  try {
    await supabase.from("scenes").delete().eq("id", sceneId);
  } catch {
    // Fallback silencioso
  }
}

// ---------------------------------------------------------------------------
// Chat e rolagens
// ---------------------------------------------------------------------------

/**
 * Grava a rolagem/mensagem. O resultado permite ao autor exibir o cartão só
 * depois do insert e notificar os pares (que relêem com `fetch_room_log`).
 */
export async function insertRollLogToSupabase(
  entry: RoomLogEntry,
): Promise<RemoteResult<null>> {
  const supabase = remoteClient();
  if (!supabase) {
    return OFFLINE;
  }
  try {
    const { error } = await supabase.from("roll_logs").insert({
      id: entry.id,
      campaign_id: entry.campaignId,
      author_member_id: entry.authorId,
      author_name: entry.authorName,
      author_role: entry.authorRole,
      visibility: entry.visibility,
      kind: entry.kind,
      payload: {
        ...entry.payload,
        authorId: entry.authorId,
        authorColor: entry.authorColor,
      },
      created_at: entry.createdAt,
    });
    if (error) {
      return { ok: false, ...describeError(error) };
    }
    return { ok: true, data: null };
  } catch {
    return { ok: false, error: "Sem conexão com o servidor.", code: "network" };
  }
}

/**
 * Relê UMA entrada do log com a projeção do servidor (`fetch_room_log`):
 * para quem não é gm, `blind` vem mascarada e `gm_only` só para o autor.
 * `null` quando a entrada não existe ou não é visível.
 */
export async function fetchRoomLogRemote(
  logId: string,
): Promise<RoomLogEntry | null> {
  const result = await callRpc<RollLogDbRow[] | null>("fetch_room_log", {
    p_log_id: logId,
  });
  if (!result.ok || !Array.isArray(result.data)) {
    return null;
  }
  const row = result.data[0];
  return row ? mapRollLogRow(row) : null;
}

/**
 * Heroic Inspiration: o servidor rerrola UM dado e grava a rolagem.
 * Só o autor (ou o Mestre) pode; rolagem cega, só o Mestre.
 */
export interface RerollRemoteResult {
  entry: RoomLogEntry;
  /** Personagem cuja Heroic Inspiration foi consumida (ou `null`). */
  consumedCharacterId: string | null;
}

export async function rerollDieWithInspirationRemote(
  logId: string,
  groupIndex: number,
  dieIndex: number,
): Promise<RemoteResult<RerollRemoteResult>> {
  const result = await callRpc<{
    log: RollLogDbRow;
    consumedCharacterId: string | null;
  }>("reroll_die_with_inspiration", {
    p_log_id: logId,
    p_group_index: groupIndex,
    p_die_index: dieIndex,
  });
  return result.ok
    ? {
        ok: true,
        data: {
          entry: mapRollLogRow(result.data.log),
          consumedCharacterId: result.data.consumedCharacterId,
        },
      }
    : result;
}
