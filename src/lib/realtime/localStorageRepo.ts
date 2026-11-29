import { SRD_BESTIARY_PRESETS } from "@/engine/bestiary55e";
import { createDemoCampaignScenes } from "@/engine/demoScenes";
import { createDemoCampaignCharacters } from "@/engine/presets55e";
import type {
  CampaignCharacter,
  CampaignHandout,
  CampaignSummary,
  CombatEncounterState,
  DistanceUnit,
  MemberRole,
  MonsterStatBlock,
  RoomLogEntry,
  RoomParticipant,
  TacticalScene,
} from "@/types";

export const DEMO_CAMPAIGN_ID = "mesa-demo-55e";

export const DEMO_CAMPAIGN: CampaignSummary = {
  id: DEMO_CAMPAIGN_ID,
  name: "A Cripta do Rei Cinzento",
  inviteCode: "CRIPTA55",
  defaultUnit: "ft",
  activeSceneId: null,
  createdAt: "2026-11-27T00:00:00.000Z",
};

const CAMPAIGNS_KEY = "tabletop-vtt:campaigns";
const LOGS_PREFIX = "tabletop-vtt:logs:";
const CHARACTERS_PREFIX = "tabletop-vtt:characters:";
const SCENES_PREFIX = "tabletop-vtt:scenes:";
const ACTIVE_SCENE_PREFIX = "tabletop-vtt:active-scene:";
const ENCOUNTER_PREFIX = "tabletop-vtt:encounter:";
const BESTIARY_PREFIX = "tabletop-vtt:bestiary:";
const GM_NOTES_PREFIX = "tabletop-vtt:gm-notes:";
const HANDOUTS_PREFIX = "tabletop-vtt:handouts:";
const PRESENCE_SNAPSHOT_PREFIX = "tabletop-vtt:presence:";
const TAB_PARTICIPANT_PREFIX = "tabletop-vtt:tab-member:";
const TAB_ACTIVE_CHARACTER_PREFIX = "tabletop-vtt:tab-active-char:";
const MAX_STORED_LOGS = 150;

/**
 * Prefixo de TODO o cache de campanha (localStorage e sessionStorage). As
 * preferências neutras ficam em `tabletop-vtt-preferences` (sem `:`) e não
 * entram na limpeza.
 */
export const CAMPAIGN_CACHE_PREFIX = "tabletop-vtt:";

/**
 * Apaga o cache de campanha deste navegador (campanhas, cenas, fichas, logs,
 * encontro, bestiário, notas, handouts, presença e participante da aba).
 * Usado ao sair da conta, para que a próxima pessoa no mesmo computador não
 * veja nada da mesa anterior. Preserva as preferências (unidade ft/m).
 */
export function clearLocalCampaignCache(storages?: readonly Storage[]): void {
  const targets =
    storages ??
    (typeof window === "undefined"
      ? []
      : [window.localStorage, window.sessionStorage]);
  for (const storage of targets) {
    const doomed: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key?.startsWith(CAMPAIGN_CACHE_PREFIX)) {
        doomed.push(key);
      }
    }
    for (const key of doomed) {
      storage.removeItem(key);
    }
  }
}

export const PARTICIPANT_PALETTE: readonly string[] = [
  "#f59e0b",
  "#10b981",
  "#38bdf8",
  "#a78bfa",
  "#fb7185",
  "#2dd4bf",
] as const;

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

export function generateInviteCode(seed?: string): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  if (seed) {
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i += 1) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    let out = "";
    let state = Math.abs(hash) || 1234567;
    for (let i = 0; i < 6; i += 1) {
      out += alphabet[state % alphabet.length];
      state = Math.floor(state / alphabet.length) + i * 17 + 7;
    }
    return out;
  }

  let code = "";
  for (let i = 0; i < 6; i += 1) {
    const idx = Math.floor(Math.random() * alphabet.length);
    code += alphabet[idx];
  }
  return code;
}

function createInitialDemoLogs(): RoomLogEntry[] {
  return [
    {
      id: "demo-welcome-msg",
      campaignId: DEMO_CAMPAIGN_ID,
      authorId: "system-gm",
      authorName: "Mestre da Cripta",
      authorRole: "gm",
      authorColor: "#f59e0b",
      visibility: "public",
      kind: "chat",
      payload: {
        text: "Tochas arcanas iluminam o salão subterrâneo. Abra uma segunda aba nesta mesma URL e alterne entre Mestre ↔ Jogador no topo para testar presença e rolagens sincronizadas em tempo real!",
      },
      createdAt: "2026-11-27T12:00:00.000Z",
    },
  ];
}

export function loadSavedCampaigns(): CampaignSummary[] {
  if (!isBrowser()) {
    return [DEMO_CAMPAIGN];
  }

  try {
    const raw = window.localStorage.getItem(CAMPAIGNS_KEY);
    if (!raw) {
      window.localStorage.setItem(
        CAMPAIGNS_KEY,
        JSON.stringify([DEMO_CAMPAIGN]),
      );
      return [DEMO_CAMPAIGN];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [DEMO_CAMPAIGN];
    }
    const valid = parsed.filter(
      (item): item is CampaignSummary =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as Record<string, unknown>).id === "string" &&
        typeof (item as Record<string, unknown>).name === "string" &&
        typeof (item as Record<string, unknown>).inviteCode === "string",
    );
    const hasDemo = valid.some((c) => c.id === DEMO_CAMPAIGN_ID);
    return hasDemo ? valid : [DEMO_CAMPAIGN, ...valid];
  } catch {
    return [DEMO_CAMPAIGN];
  }
}

export function saveCampaignSummary(campaign: CampaignSummary): void {
  if (!isBrowser()) {
    return;
  }
  const existing = loadSavedCampaigns();
  const filtered = existing.filter((c) => c.id !== campaign.id);
  const updated = [campaign, ...filtered];
  window.localStorage.setItem(CAMPAIGNS_KEY, JSON.stringify(updated));
}

export function findCampaignByIdOrCode(query: string): CampaignSummary | null {
  const clean = query.trim();
  if (!clean) {
    return null;
  }
  const upper = clean.toUpperCase();
  const list = loadSavedCampaigns();
  return (
    list.find(
      (c) =>
        c.id === clean ||
        c.id.toLowerCase() === clean.toLowerCase() ||
        c.inviteCode.toUpperCase() === upper,
    ) ?? null
  );
}

export function ensureCampaignSummary(
  campaignId: string,
  preferredUnit: DistanceUnit = "ft",
): CampaignSummary {
  const existing = findCampaignByIdOrCode(campaignId);
  if (existing) {
    return existing;
  }

  const humanized = campaignId
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());

  const synthesized: CampaignSummary = {
    id: campaignId,
    name: humanized.length > 2 ? humanized : `Campanha ${campaignId}`,
    inviteCode: generateInviteCode(campaignId),
    defaultUnit: preferredUnit,
    activeSceneId: null,
    createdAt: new Date().toISOString(),
  };

  saveCampaignSummary(synthesized);
  return synthesized;
}

export function loadCampaignLogs(campaignId: string): RoomLogEntry[] {
  if (!isBrowser()) {
    return campaignId === DEMO_CAMPAIGN_ID ? createInitialDemoLogs() : [];
  }

  const storageKey = `${LOGS_PREFIX}${campaignId}`;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      const initial =
        campaignId === DEMO_CAMPAIGN_ID ? createInitialDemoLogs() : [];
      if (initial.length > 0) {
        window.localStorage.setItem(storageKey, JSON.stringify(initial));
      }
      return initial;
    }
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RoomLogEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveCampaignLogs(
  campaignId: string,
  logs: readonly RoomLogEntry[],
): void {
  if (!isBrowser()) {
    return;
  }
  const trimmed = logs.slice(-MAX_STORED_LOGS);
  window.localStorage.setItem(
    `${LOGS_PREFIX}${campaignId}`,
    JSON.stringify(trimmed),
  );
}

export function readPresenceSnapshot(
  campaignId: string,
  maxAgeMs = 25000,
): RoomParticipant[] {
  if (!isBrowser()) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(
      `${PRESENCE_SNAPSHOT_PREFIX}${campaignId}`,
    );
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const now = Date.now();
    return (parsed as RoomParticipant[]).filter(
      (p) => now - p.lastSeenAt < maxAgeMs,
    );
  } catch {
    return [];
  }
}

export function writePresenceSnapshot(
  campaignId: string,
  participants: readonly RoomParticipant[],
): void {
  if (!isBrowser()) {
    return;
  }
  window.localStorage.setItem(
    `${PRESENCE_SNAPSHOT_PREFIX}${campaignId}`,
    JSON.stringify(participants),
  );
}

export function saveTabParticipant(
  campaignId: string,
  participant: RoomParticipant,
): void {
  if (!isBrowser()) {
    return;
  }
  window.sessionStorage.setItem(
    `${TAB_PARTICIPANT_PREFIX}${campaignId}`,
    JSON.stringify(participant),
  );
}

export function getOrCreateTabParticipant(campaignId: string): RoomParticipant {
  if (!isBrowser()) {
    return {
      memberId: "ssr-placeholder",
      displayName: "Aventureiro",
      role: "player",
      color: PARTICIPANT_PALETTE[1]!,
      lastSeenAt: 0,
    };
  }

  const key = `${TAB_PARTICIPANT_PREFIX}${campaignId}`;
  try {
    const existingRaw = window.sessionStorage.getItem(key);
    if (existingRaw) {
      const parsed = JSON.parse(existingRaw) as RoomParticipant;
      if (parsed && typeof parsed.memberId === "string") {
        const refreshed: RoomParticipant = {
          ...parsed,
          lastSeenAt: Date.now(),
        };
        window.sessionStorage.setItem(key, JSON.stringify(refreshed));
        return refreshed;
      }
    }
  } catch {
    // Continua e recria identidade desta aba
  }

  const activePeers = readPresenceSnapshot(campaignId);
  const gmAlreadyOnline = activePeers.some((peer) => peer.role === "gm");
  const role: MemberRole = gmAlreadyOnline ? "player" : "gm";
  const playerNumber =
    activePeers.filter((peer) => peer.role === "player").length + 1;
  const displayName =
    role === "gm"
      ? "Mestre"
      : playerNumber === 1
        ? "Aventureiro"
        : `Aventureiro ${playerNumber}`;
  const color =
    role === "gm"
      ? PARTICIPANT_PALETTE[0]!
      : PARTICIPANT_PALETTE[playerNumber % PARTICIPANT_PALETTE.length]!;

  const created: RoomParticipant = {
    memberId: crypto.randomUUID(),
    displayName,
    role,
    color,
    lastSeenAt: Date.now(),
  };

  saveTabParticipant(campaignId, created);
  return created;
}

export function loadCampaignCharacters(
  campaignId: string,
): CampaignCharacter[] {
  if (!isBrowser()) {
    return createDemoCampaignCharacters(campaignId);
  }

  const key = `${CHARACTERS_PREFIX}${campaignId}`;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      const seeded = createDemoCampaignCharacters(campaignId);
      window.localStorage.setItem(key, JSON.stringify(seeded));
      return seeded;
    }
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as CampaignCharacter[];
    }
    const seeded = createDemoCampaignCharacters(campaignId);
    window.localStorage.setItem(key, JSON.stringify(seeded));
    return seeded;
  } catch {
    return createDemoCampaignCharacters(campaignId);
  }
}

export function saveCampaignCharacters(
  campaignId: string,
  characters: readonly CampaignCharacter[],
): void {
  if (!isBrowser()) {
    return;
  }
  window.localStorage.setItem(
    `${CHARACTERS_PREFIX}${campaignId}`,
    JSON.stringify(characters),
  );
}

export function loadTabActiveCharacterId(campaignId: string): string | null {
  if (!isBrowser()) {
    return null;
  }
  return window.sessionStorage.getItem(
    `${TAB_ACTIVE_CHARACTER_PREFIX}${campaignId}`,
  );
}

export function saveTabActiveCharacterId(
  campaignId: string,
  characterId: string,
): void {
  if (!isBrowser()) {
    return;
  }
  window.sessionStorage.setItem(
    `${TAB_ACTIVE_CHARACTER_PREFIX}${campaignId}`,
    characterId,
  );
}

export function loadCampaignScenes(campaignId: string): TacticalScene[] {
  if (!isBrowser()) {
    return createDemoCampaignScenes(campaignId);
  }

  const key = `${SCENES_PREFIX}${campaignId}`;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      const seeded = createDemoCampaignScenes(campaignId);
      window.localStorage.setItem(key, JSON.stringify(seeded));
      return seeded;
    }
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as TacticalScene[];
    }
    const seeded = createDemoCampaignScenes(campaignId);
    window.localStorage.setItem(key, JSON.stringify(seeded));
    return seeded;
  } catch {
    return createDemoCampaignScenes(campaignId);
  }
}

export function saveCampaignScenes(
  campaignId: string,
  scenes: readonly TacticalScene[],
): void {
  if (!isBrowser()) {
    return;
  }
  window.localStorage.setItem(
    `${SCENES_PREFIX}${campaignId}`,
    JSON.stringify(scenes),
  );
}

export function loadCampaignActiveSceneId(campaignId: string): string | null {
  if (!isBrowser()) {
    return null;
  }
  return window.localStorage.getItem(`${ACTIVE_SCENE_PREFIX}${campaignId}`);
}

export function saveCampaignActiveSceneId(
  campaignId: string,
  sceneId: string,
): void {
  if (!isBrowser()) {
    return;
  }
  window.localStorage.setItem(`${ACTIVE_SCENE_PREFIX}${campaignId}`, sceneId);
}

export function loadCampaignEncounter(
  campaignId: string,
): CombatEncounterState {
  const empty: CombatEncounterState = {
    active: false,
    sceneId: null,
    round: 1,
    activeTurnIndex: 0,
    combatants: [],
  };
  if (!isBrowser()) {
    return empty;
  }
  try {
    const raw = window.localStorage.getItem(`${ENCOUNTER_PREFIX}${campaignId}`);
    if (!raw) {
      return empty;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null) {
      return parsed as CombatEncounterState;
    }
    return empty;
  } catch {
    return empty;
  }
}

export function saveCampaignEncounter(
  campaignId: string,
  encounter: CombatEncounterState,
): void {
  if (!isBrowser()) {
    return;
  }
  window.localStorage.setItem(
    `${ENCOUNTER_PREFIX}${campaignId}`,
    JSON.stringify(encounter),
  );
}

export function loadCampaignBestiary(campaignId: string): MonsterStatBlock[] {
  if (!isBrowser()) {
    return [...SRD_BESTIARY_PRESETS];
  }
  const key = `${BESTIARY_PREFIX}${campaignId}`;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      const seeded = [...SRD_BESTIARY_PRESETS];
      window.localStorage.setItem(key, JSON.stringify(seeded));
      return seeded;
    }
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0
      ? (parsed as MonsterStatBlock[])
      : [...SRD_BESTIARY_PRESETS];
  } catch {
    return [...SRD_BESTIARY_PRESETS];
  }
}

export function saveCampaignBestiary(
  campaignId: string,
  monsters: readonly MonsterStatBlock[],
): void {
  if (!isBrowser()) {
    return;
  }
  window.localStorage.setItem(
    `${BESTIARY_PREFIX}${campaignId}`,
    JSON.stringify(monsters),
  );
}

export function loadCampaignGmNotes(campaignId: string): string {
  if (!isBrowser()) {
    return "";
  }
  const existing = window.localStorage.getItem(
    `${GM_NOTES_PREFIX}${campaignId}`,
  );
  if (existing !== null) {
    return existing;
  }
  return "• Segredo da Cripta: O Guardião de Ossos desperta se qualquer criatura cruzar os pilares orientais sem portar o símbolo solar.\n• Tesouro oculto no altar (Investigação CD 15): Pergaminho de Revivificar e 120 PO.";
}

export function saveCampaignGmNotes(campaignId: string, notes: string): void {
  if (!isBrowser()) {
    return;
  }
  window.localStorage.setItem(`${GM_NOTES_PREFIX}${campaignId}`, notes);
}

export function loadCampaignHandouts(campaignId: string): CampaignHandout[] {
  if (!isBrowser()) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(`${HANDOUTS_PREFIX}${campaignId}`);
    if (!raw) {
      const demoHandout: CampaignHandout = {
        id: "demo-handout-decree",
        title: "Inscrição no Altar do Rei Cinzento",
        content:
          "\"Aquele que erguer a chama consagrada diante do trono partido herdará a guarda da fortaleza ancestral — mas quem profanar o selo com aço nu despertará a Vigília Eterna.\"",
        imageUrl: null,
        sharedAt: "2026-11-27T12:00:00.000Z",
        sharedBy: "Mestre",
      };
      window.localStorage.setItem(
        `${HANDOUTS_PREFIX}${campaignId}`,
        JSON.stringify([demoHandout]),
      );
      return [demoHandout];
    }
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CampaignHandout[]) : [];
  } catch {
    return [];
  }
}

export function saveCampaignHandouts(
  campaignId: string,
  handouts: readonly CampaignHandout[],
): void {
  if (!isBrowser()) {
    return;
  }
  window.localStorage.setItem(
    `${HANDOUTS_PREFIX}${campaignId}`,
    JSON.stringify(handouts),
  );
}

export const STORAGE_EVENTS = {
  logsPrefix: LOGS_PREFIX,
  charactersPrefix: CHARACTERS_PREFIX,
  scenesPrefix: SCENES_PREFIX,
  activeScenePrefix: ACTIVE_SCENE_PREFIX,
  encounterPrefix: ENCOUNTER_PREFIX,
} as const;
