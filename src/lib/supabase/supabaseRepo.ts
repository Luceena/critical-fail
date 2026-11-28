import { createDemoCampaignScenes } from "@/engine/demoScenes";
import { createDemoCampaignCharacters } from "@/engine/presets55e";
import {
  PARTICIPANT_PALETTE,
  ensureCampaignSummary,
  loadCampaignEncounter,
  loadCampaignLogs,
} from "@/lib/realtime/localStorageRepo";
import type {
  CampaignCharacter,
  CampaignSummary,
  CharacterSheetData,
  CombatEncounterState,
  DistanceUnit,
  FogStateData,
  LogEntryKind,
  MemberRole,
  RollLogPayload,
  RollVisibility,
  RoomLogEntry,
  RoomStateSnapshot,
  TacticalScene,
  TokensStateData,
} from "@/types";
import { getRuntimeMode, getSupabaseBrowserClient } from "./client";

interface CampaignDbRow {
  id: string;
  name: string;
  invite_code: string;
  default_unit: DistanceUnit;
  active_scene_id: string | null;
  encounter_state: CombatEncounterState | null;
  created_at: string;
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

interface RollLogDbRow {
  id: string;
  campaign_id: string;
  author_name: string;
  author_role: MemberRole;
  visibility: RollVisibility;
  kind: LogEntryKind;
  payload: RollLogPayload;
  created_at: string;
}

const EMPTY_ENCOUNTER: CombatEncounterState = {
  active: false,
  sceneId: null,
  round: 1,
  activeTurnIndex: 0,
  combatants: [],
};

const ensuredCampaignIds = new Set<string>();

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
    authorId: row.payload.authorId ?? row.author_name,
    authorName: row.author_name,
    authorRole: row.author_role,
    authorColor: row.payload.authorColor ?? defaultColor,
    visibility: row.visibility,
    kind: row.kind,
    payload: row.payload,
    createdAt: row.created_at,
  };
}

async function ensureCampaignExistsRemote(campaignId: string): Promise<void> {
  if (ensuredCampaignIds.has(campaignId)) {
    return;
  }
  const supabase = getSupabaseBrowserClient();
  if (!supabase || getRuntimeMode() !== "supabase") {
    return;
  }

  const localSummary = ensureCampaignSummary(campaignId);
  const { error } = await supabase.from("campaigns").upsert(
    {
      id: localSummary.id,
      name: localSummary.name,
      invite_code: localSummary.inviteCode,
      default_unit: localSummary.defaultUnit,
      active_scene_id: localSummary.activeSceneId,
    },
    { onConflict: "id", ignoreDuplicates: true },
  );

  if (!error) {
    ensuredCampaignIds.add(campaignId);
  }
}

/**
 * Busca uma campanha no Supabase pelo `id` exato ou pelo `invite_code` (ex.: `CRIPTA55`).
 */
export async function fetchCampaignByIdOrInviteFromSupabase(
  query: string,
): Promise<CampaignSummary | null> {
  const clean = query.trim();
  if (!clean || getRuntimeMode() !== "supabase") {
    return null;
  }
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return null;
  }

  try {
    const byCode = await supabase
      .from("campaigns")
      .select("*")
      .eq("invite_code", clean.toUpperCase())
      .maybeSingle<CampaignDbRow>();
    if (byCode.data) {
      ensuredCampaignIds.add(byCode.data.id);
      return mapCampaignRow(byCode.data);
    }

    const byId = await supabase
      .from("campaigns")
      .select("*")
      .eq("id", clean.toLowerCase())
      .maybeSingle<CampaignDbRow>();
    if (byId.data) {
      ensuredCampaignIds.add(byId.data.id);
      return mapCampaignRow(byId.data);
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Lê o estado completo da campanha no Supabase Postgres ao entrar na sala (ou semeia a campanha
 * inicial caso ela ainda não exista no banco).
 */
export async function hydrateCampaignFromSupabase(
  campaignId: string,
): Promise<RoomStateSnapshot | null> {
  if (getRuntimeMode() !== "supabase") {
    return null;
  }
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return null;
  }

  try {
    const campaignRes = await supabase
      .from("campaigns")
      .select("*")
      .eq("id", campaignId)
      .maybeSingle<CampaignDbRow>();

    if (campaignRes.error) {
      return null;
    }

    // Se a campanha ainda não existe no Postgres, semeia com os dados iniciais / demo
    if (!campaignRes.data) {
      const summary = ensureCampaignSummary(campaignId);
      const seededScenes = createDemoCampaignScenes(campaignId);
      const seededCharacters = createDemoCampaignCharacters(campaignId);
      const initialActiveSceneId =
        summary.activeSceneId ?? seededScenes[0]?.id ?? null;
      const initialEncounter = loadCampaignEncounter(campaignId);
      const initialLogs = loadCampaignLogs(campaignId);

      const seededSummary: CampaignSummary = {
        ...summary,
        activeSceneId: initialActiveSceneId,
      };

      const insertCamp = await supabase.from("campaigns").upsert(
        {
          id: seededSummary.id,
          name: seededSummary.name,
          invite_code: seededSummary.inviteCode,
          default_unit: seededSummary.defaultUnit,
          active_scene_id: initialActiveSceneId,
          encounter_state: initialEncounter,
          created_at: seededSummary.createdAt,
        },
        { onConflict: "id" },
      );

      if (!insertCamp.error) {
        ensuredCampaignIds.add(campaignId);

        await Promise.all([
          supabase.from("characters").upsert(
            seededCharacters.map((ch) => ({
              id: ch.id,
              campaign_id: ch.campaignId,
              owner_member_id: ch.ownerMemberId,
              name: ch.sheet.name,
              sheet_data: ch.sheet,
              updated_at: ch.updatedAt,
            })),
            { onConflict: "id" },
          ),
          supabase.from("scenes").upsert(
            seededScenes.map((sc) => ({
              id: sc.id,
              campaign_id: sc.campaignId,
              name: sc.name,
              map_image_url: sc.mapImageUrl,
              grid_size_px: sc.gridSizePx,
              grid_offset_x: sc.gridOffsetX,
              grid_offset_y: sc.gridOffsetY,
              fog_state: sc.fogState,
              tokens_state: sc.tokensState,
            })),
            { onConflict: "id" },
          ),
        ]);
      }

      return {
        campaign: seededSummary,
        characters: seededCharacters,
        scenes: seededScenes,
        activeSceneId: initialActiveSceneId,
        encounter: initialEncounter,
        logs: initialLogs,
      };
    }

    ensuredCampaignIds.add(campaignId);
    const campaign = mapCampaignRow(campaignRes.data);

    const [charsRes, scenesRes, logsRes] = await Promise.all([
      supabase
        .from("characters")
        .select("*")
        .eq("campaign_id", campaignId)
        .returns<CharacterDbRow[]>(),
      supabase
        .from("scenes")
        .select("*")
        .eq("campaign_id", campaignId)
        .returns<SceneDbRow[]>(),
      supabase
        .from("roll_logs")
        .select("*")
        .eq("campaign_id", campaignId)
        .order("created_at", { ascending: false })
        .limit(150)
        .returns<RollLogDbRow[]>(),
    ]);

    let characters = (charsRes.data ?? []).map(mapCharacterRow);
    if (characters.length === 0) {
      characters = createDemoCampaignCharacters(campaignId);
      await supabase.from("characters").upsert(
        characters.map((ch) => ({
          id: ch.id,
          campaign_id: ch.campaignId,
          owner_member_id: ch.ownerMemberId,
          name: ch.sheet.name,
          sheet_data: ch.sheet,
          updated_at: ch.updatedAt,
        })),
        { onConflict: "id" },
      );
    }

    let scenes = (scenesRes.data ?? []).map(mapSceneRow);
    if (scenes.length === 0) {
      scenes = createDemoCampaignScenes(campaignId);
      await supabase.from("scenes").upsert(
        scenes.map((sc) => ({
          id: sc.id,
          campaign_id: sc.campaignId,
          name: sc.name,
          map_image_url: sc.mapImageUrl,
          grid_size_px: sc.gridSizePx,
          grid_offset_x: sc.gridOffsetX,
          grid_offset_y: sc.gridOffsetY,
          fog_state: sc.fogState,
          tokens_state: sc.tokensState,
        })),
        { onConflict: "id" },
      );
    }

    const activeSceneId =
      scenes.find((s) => s.id === campaign.activeSceneId)?.id ??
      scenes[0]?.id ??
      null;

    const rawEncounter = campaignRes.data.encounter_state;
    const encounter: CombatEncounterState =
      rawEncounter &&
      typeof rawEncounter === "object" &&
      Array.isArray(rawEncounter.combatants)
        ? rawEncounter
        : EMPTY_ENCOUNTER;

    const logs = (logsRes.data ?? []).slice().reverse().map(mapRollLogRow);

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

export async function upsertCampaignToSupabase(
  campaign: CampaignSummary,
  encounter?: CombatEncounterState,
): Promise<void> {
  if (getRuntimeMode() !== "supabase") {
    return;
  }
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return;
  }

  try {
    const { error } = await supabase.from("campaigns").upsert(
      {
        id: campaign.id,
        name: campaign.name,
        invite_code: campaign.inviteCode,
        default_unit: campaign.defaultUnit,
        active_scene_id: campaign.activeSceneId,
        ...(encounter !== undefined ? { encounter_state: encounter } : {}),
      },
      { onConflict: "id" },
    );
    if (!error) {
      ensuredCampaignIds.add(campaign.id);
    }
  } catch {
    // Ignora falha de rede silenciosamente para não travar a sessão
  }
}

export async function updateCampaignActiveSceneInSupabase(
  campaignId: string,
  activeSceneId: string | null,
): Promise<void> {
  if (getRuntimeMode() !== "supabase") {
    return;
  }
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return;
  }

  try {
    await ensureCampaignExistsRemote(campaignId);
    await supabase
      .from("campaigns")
      .update({ active_scene_id: activeSceneId })
      .eq("id", campaignId);
  } catch {
    // Fallback silencioso
  }
}

export async function updateCampaignEncounterInSupabase(
  campaignId: string,
  encounter: CombatEncounterState,
): Promise<void> {
  if (getRuntimeMode() !== "supabase") {
    return;
  }
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return;
  }

  try {
    await ensureCampaignExistsRemote(campaignId);
    await supabase
      .from("campaigns")
      .update({ encounter_state: encounter })
      .eq("id", campaignId);
  } catch {
    // Fallback silencioso
  }
}

export async function upsertCharacterToSupabase(
  character: CampaignCharacter,
): Promise<void> {
  if (getRuntimeMode() !== "supabase") {
    return;
  }
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return;
  }

  try {
    await ensureCampaignExistsRemote(character.campaignId);
    await supabase.from("characters").upsert(
      {
        id: character.id,
        campaign_id: character.campaignId,
        owner_member_id: character.ownerMemberId,
        name: character.sheet.name,
        sheet_data: character.sheet,
        updated_at: character.updatedAt,
      },
      { onConflict: "id" },
    );
  } catch {
    // Fallback silencioso
  }
}

export async function deleteCharacterFromSupabase(
  characterId: string,
): Promise<void> {
  if (getRuntimeMode() !== "supabase") {
    return;
  }
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return;
  }

  try {
    await supabase.from("characters").delete().eq("id", characterId);
  } catch {
    // Fallback silencioso
  }
}

export async function upsertSceneToSupabase(
  scene: TacticalScene,
): Promise<void> {
  if (getRuntimeMode() !== "supabase") {
    return;
  }
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return;
  }

  try {
    await ensureCampaignExistsRemote(scene.campaignId);
    await supabase.from("scenes").upsert(
      {
        id: scene.id,
        campaign_id: scene.campaignId,
        name: scene.name,
        map_image_url: scene.mapImageUrl,
        grid_size_px: scene.gridSizePx,
        grid_offset_x: scene.gridOffsetX,
        grid_offset_y: scene.gridOffsetY,
        fog_state: scene.fogState,
        tokens_state: scene.tokensState,
      },
      { onConflict: "id" },
    );
  } catch {
    // Fallback silencioso
  }
}

export async function deleteSceneFromSupabase(sceneId: string): Promise<void> {
  if (getRuntimeMode() !== "supabase") {
    return;
  }
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return;
  }

  try {
    await supabase.from("scenes").delete().eq("id", sceneId);
  } catch {
    // Fallback silencioso
  }
}

export async function insertRollLogToSupabase(
  entry: RoomLogEntry,
): Promise<void> {
  if (getRuntimeMode() !== "supabase") {
    return;
  }
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return;
  }

  try {
    await ensureCampaignExistsRemote(entry.campaignId);
    await supabase.from("roll_logs").upsert(
      {
        id: entry.id,
        campaign_id: entry.campaignId,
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
      },
      { onConflict: "id" },
    );
  } catch {
    // Fallback silencioso
  }
}

export async function updateRollLogInSupabase(
  entry: RoomLogEntry,
): Promise<void> {
  if (getRuntimeMode() !== "supabase") {
    return;
  }
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return;
  }

  try {
    await supabase
      .from("roll_logs")
      .update({
        payload: {
          ...entry.payload,
          authorId: entry.authorId,
          authorColor: entry.authorColor,
        },
      })
      .eq("id", entry.id);
  } catch {
    // Fallback silencioso
  }
}
