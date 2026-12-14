import { create } from "zustand";
import {
  calibrateGridFrom3x3Selection,
  getTokenCenterFeet,
  measurePolylineDistanceFeet,
  normalizeTokenSizeFeet,
  snapFeetToGrid,
  type AreaShapeKind,
  type CanvasPointPx,
  type DistanceMeasurementMode,
} from "@/engine";
import {
  loadCampaignActiveSceneId,
  loadCampaignScenes,
  saveCampaignActiveSceneId,
  saveCampaignScenes,
} from "@/lib/realtime";
import {
  deleteSceneFromSupabase,
  fetchSceneRemote,
  playerSceneOpRemote,
  saveGmSceneRemote,
  setTokenHiddenRemote,
  updateCampaignActiveSceneInSupabase,
} from "@/lib/supabase";
import type {
  CampaignCharacter,
  EphemeralRulerState,
  FogShapeOperation,
  FogStateData,
  MapDrawingItem,
  MapPingEvent,
  PlacedAreaTemplate,
  PlayerSceneOp,
  SceneBackdropTheme,
  SceneToken,
  TacticalPointFeet,
  TacticalScene,
  TokenDisposition,
} from "@/types";
import {
  broadcastMapPingToRoom,
  broadcastRulerMoveToRoom,
  broadcastSceneActivateToRoom,
  broadcastSceneDeleteToRoom,
  broadcastSceneUpdateToRoom,
  broadcastTokenDragToRoom,
  registerRoomSceneSyncHooks,
  useRoomStore,
} from "./useRoomStore";
import {
  currentRole,
  guardAction,
  isAllowed,
  isSupabaseSession,
} from "./roleGuard";

export type MapTool =
  | "select"
  | "pan"
  | "ruler"
  | "ping"
  | "template"
  | "calibrate3x3"
  | "fog_reveal_rect"
  | "fog_cover_rect"
  | "fog_polygon"
  | "fog_brush"
  | "draw_freehand"
  | "draw_arrow"
  | "draw_text"
  | "draw_eraser";

export interface DrawingDraftConfig {
  color: string;
  strokeWidthPx: number;
}

export interface TemplateDraftConfig {
  kind: AreaShapeKind;
  sizeFeet: number;
  widthFeet: number;
  rotationDeg: number;
  color: string;
  label: string;
  attachedTokenId: string | null;
  casterCharacterId?: string | null;
  concentrationLinked?: boolean;
}

export interface CameraFocusRequest {
  pointFeet: TacticalPointFeet;
  tick: number;
}

/**
 * Como uma alteração de cena é gravada.
 * - Mestre: cena inteira via `gm_save_scene` (tokens ocultos na camada do Mestre).
 * - Jogador no Supabase: só com `playerOp` (RPC `player_scene_op`, validada no servidor).
 */
export interface SceneWriteOptions {
  playerOp?: PlayerSceneOp;
  /** A ação chamadora já checou a permissão (efeito colateral de ação autorizada). */
  trusted?: boolean;
  /** Não grava no Supabase: a ação chamadora usa uma RPC própria. */
  skipRemote?: boolean;
}

export interface AttachEmanationOptions {
  casterCharacterId?: string | null;
  concentrationLinked?: boolean;
  replaceCasterConcentration?: boolean;
}

export interface SceneStoreState {
  campaignId: string | null;
  scenes: TacticalScene[];
  activeSceneId: string | null;
  /** Cena em pré-visualização exclusiva do Mestre (`null` = acompanha `activeSceneId`). */
  viewingSceneId: string | null;

  // Estados efêmeros (não gravados no banco)
  ephemeralTokenPositions: Record<string, TacticalPointFeet>;
  remoteRulers: Record<string, EphemeralRulerState>;
  pings: MapPingEvent[];
  turnMovementSpentFeet: Record<string, number>;
  turnMovementTrails: Record<string, TacticalPointFeet[]>;

  // Pilhas locais de Desfazer/Refazer da Névoa de Guerra por cena
  fogUndoStacks: Record<string, FogStateData[]>;
  fogRedoStacks: Record<string, FogStateData[]>;

  // Ferramentas e seleção local da UI
  activeTool: MapTool;
  selectedTokenId: string | null;
  distanceMode: DistanceMeasurementMode;
  templateDraft: TemplateDraftConfig;
  drawingDraft: DrawingDraftConfig;
  pendingSpellAreaPrompt: string | null;
  fogBrushRadiusFeet: number;
  cameraResetTick: number;
  cameraFocusRequest: CameraFocusRequest | null;

  initCampaignScenes: (campaignId: string) => void;
  setActiveTool: (tool: MapTool) => void;
  setSelectedTokenId: (tokenId: string | null) => void;
  focusOnToken: (tokenId: string) => void;
  setDistanceMode: (mode: DistanceMeasurementMode) => void;
  setTemplateDraft: (patch: Partial<TemplateDraftConfig>) => void;
  setDrawingDraft: (patch: Partial<DrawingDraftConfig>) => void;
  armSpellAreaTemplate: (params: {
    spellName: string;
    kind: AreaShapeKind;
    sizeFeet: number;
    color?: string;
    casterCharacterId: string;
    concentrationLinked: boolean;
  }) => void;
  cancelSpellAreaPrompt: () => void;
  setFogBrushRadiusFeet: (radiusFeet: number) => void;
  triggerCameraReset: () => void;

  // Cenas (Mestre)
  previewScene: (sceneId: string) => void;
  returnToActiveScene: () => void;
  activateScene: (sceneId: string) => void;
  createScene: (
    name: string,
    backdropTheme?: SceneBackdropTheme,
  ) => TacticalScene | null;
  deleteScene: (sceneId: string) => void;
  updateActiveScene: (
    updater: (scene: TacticalScene) => TacticalScene,
    options?: SceneWriteOptions,
  ) => TacticalScene | null;
  setSceneMapImage: (mapImageUrl: string | null) => void;
  setSceneBackdropTheme: (theme: SceneBackdropTheme) => void;
  applyGridCalibration3x3: (
    widthPx: number,
    heightPx: number,
    topLeftPx?: CanvasPointPx,
  ) => void;

  // Tokens
  addTokenFromCharacter: (
    character: CampaignCharacter,
    position?: TacticalPointFeet,
  ) => SceneToken | null;
  addCustomToken: (params: {
    name: string;
    sizeFeet: number;
    hpMax: number;
    disposition: TokenDisposition;
    color: string;
    hiddenFromPlayers?: boolean;
    avatarUrl?: string | null;
    position?: TacticalPointFeet;
  }) => void;
  previewTokenDrag: (tokenId: string, positionFeet: TacticalPointFeet) => void;
  commitTokenMove: (
    tokenId: string,
    rawPositionFeet: TacticalPointFeet,
    freeMoveAlt?: boolean,
    waypointsFeet?: readonly TacticalPointFeet[],
  ) => void;
  resetTurnMovement: () => void;
  setTokenElevation: (tokenId: string, elevationFeet: number) => void;
  toggleTokenHidden: (tokenId: string) => void;
  removeToken: (tokenId: string) => void;
  /** Reflete localmente a troca de dono de uma ficha nos tokens dela (o servidor já gravou). */
  syncCharacterOwnerOnTokens: (
    characterId: string,
    ownerMemberId: string | null,
  ) => void;

  // Régua, Ping e Templates 5.5e
  emitLocalRulerMove: (ruler: EphemeralRulerState | null) => void;
  sendMapPing: (pointFeet: TacticalPointFeet) => void;
  pruneExpiredPings: () => void;
  placeAreaTemplate: (originFeet: TacticalPointFeet) => void;
  attachEmanationToToken: (
    tokenId: string,
    radiusFeet: number,
    label?: string,
    color?: string,
    options?: AttachEmanationOptions,
  ) => void;
  removeAreaTemplate: (templateId: string) => void;
  syncCharacterConcentrationOnScene: (
    characterId: string,
    isConcentrating: boolean,
  ) => void;

  // Desenhos livres no mapa
  addMapDrawing: (
    drawing:
      | Omit<Extract<MapDrawingItem, { kind: "freehand" }>, "id" | "authorMemberId">
      | Omit<Extract<MapDrawingItem, { kind: "arrow" }>, "id" | "authorMemberId">
      | Omit<Extract<MapDrawingItem, { kind: "text" }>, "id" | "authorMemberId">,
  ) => void;
  removeMapDrawing: (drawingId: string) => void;
  clearMapDrawings: () => void;

  // Fog of War (Mestre)
  setFogEnabled: (enabled: boolean) => void;
  coverAllFog: () => void;
  revealAllFog: () => void;
  appendFogOperation: (operation: FogShapeOperation) => void;
  undoFog: () => void;
  redoFog: () => void;
}

const CLASS_TOKEN_COLORS: Readonly<Record<string, string>> = {
  fighter: "#f59e0b",
  wizard: "#38bdf8",
  rogue: "#10b981",
  cleric: "#eab308",
  paladin: "#facc15",
  ranger: "#22c55e",
  barbarian: "#ef4444",
  bard: "#ec4899",
  druid: "#84cc16",
  monk: "#14b8a6",
  sorcerer: "#a855f7",
  warlock: "#8b5cf6",
};

const MAX_FOG_HISTORY = 30;

/**
 * Seleciona a cena que o participante deve visualizar no mapa:
 * - Jogador: sempre `activeSceneId` (cena publicada para a mesa).
 * - Mestre: `viewingSceneId` se estiver pré-visualizando outra cena, senão `activeSceneId`.
 */
export function selectViewedScene(
  scenes: readonly TacticalScene[],
  activeSceneId: string | null,
  viewingSceneId: string | null,
  isGm: boolean,
): TacticalScene | null {
  const targetId = isGm ? (viewingSceneId ?? activeSceneId) : activeSceneId;
  return scenes.find((s) => s.id === targetId) ?? scenes[0] ?? null;
}

function getTargetSceneId(state: {
  activeSceneId: string | null;
  viewingSceneId: string | null;
}): string | null {
  return currentRole() === "gm"
    ? (state.viewingSceneId ?? state.activeSceneId)
    : state.activeSceneId;
}

function cloneFogState(fog: FogStateData): FogStateData {
  return {
    ...fog,
    operations: fog.operations ? fog.operations.map((op) => ({ ...op })) : [],
    revealedCells: [...fog.revealedCells],
  };
}

function pushFogHistorySnapshot(sceneId: string, fog: FogStateData): void {
  useSceneStore.setState((state) => {
    const prevStack = state.fogUndoStacks[sceneId] ?? [];
    const nextStack = [...prevStack, cloneFogState(fog)].slice(
      -MAX_FOG_HISTORY,
    );
    return {
      fogUndoStacks: { ...state.fogUndoStacks, [sceneId]: nextStack },
      fogRedoStacks: { ...state.fogRedoStacks, [sceneId]: [] },
    };
  });
}

function findActiveScene(
  scenes: readonly TacticalScene[],
  activeSceneId: string | null,
): TacticalScene | undefined {
  return scenes.find((s) => s.id === activeSceneId);
}

/** Substitui uma cena na store (e no cache local) mantendo a ordem. */
function replaceSceneInStore(scene: TacticalScene): void {
  useSceneStore.setState((state) => {
    if (!state.scenes.some((s) => s.id === scene.id)) {
      return state;
    }
    const nextScenes = state.scenes.map((s) => (s.id === scene.id ? scene : s));
    if (state.campaignId) {
      saveCampaignScenes(state.campaignId, nextScenes);
    }
    return { scenes: nextScenes };
  });
}

function notify(text: string): void {
  useRoomStore.getState().pushNotice(text);
}

/** Relê a cena do servidor depois de uma escrita recusada. */
function resyncSceneFromServer(sceneId: string): void {
  const role = currentRole();
  if (!role) {
    return;
  }
  void fetchSceneRemote(sceneId, role).then((fresh) => {
    if (fresh) {
      replaceSceneInStore(fresh);
    }
  });
}

/**
 * Grava a cena alterada conforme o papel e o modo, e propaga aos pares.
 * No modo demo, apenas o broadcast (o localStorage já foi salvo).
 * No Supabase, a notificação (`scene:changed`) só sai depois da gravação; com
 * `skipRemote`, quem chamou grava por outro caminho e notifica ao terminar.
 */
function persistSceneChange(
  scene: TacticalScene,
  options: SceneWriteOptions,
): void {
  const isPublishedScene =
    scene.id === useSceneStore.getState().activeSceneId;

  if (!isSupabaseSession()) {
    if (isPublishedScene) {
      broadcastSceneUpdateToRoom(scene);
    }
    return;
  }
  if (options.skipRemote) {
    return;
  }

  if (currentRole() === "gm") {
    void saveGmSceneRemote(scene).then((res) => {
      if (!res.ok) {
        notify(res.error);
        resyncSceneFromServer(scene.id);
        return;
      }
      if (isPublishedScene) {
        broadcastSceneUpdateToRoom(scene);
      }
    });
    return;
  }

  const op = options.playerOp;
  if (!op) {
    return;
  }
  void playerSceneOpRemote(scene.id, op).then((res) => {
    if (!res.ok) {
      notify(res.error);
      resyncSceneFromServer(scene.id);
      return;
    }
    // O servidor é a fonte da verdade da parte visível da cena.
    const current = useSceneStore
      .getState()
      .scenes.find((s) => s.id === scene.id);
    if (!current) {
      return;
    }
    const reconciled: TacticalScene = {
      ...current,
      tokensState: { ...current.tokensState, ...res.data.tokensState },
    };
    replaceSceneInStore(reconciled);
    broadcastSceneUpdateToRoom(reconciled);
  });
}

/**
 * Grava `campaigns.active_scene_id` e só então avisa os pares: no Supabase o
 * jogador só consegue ler a cena ativa, então ele busca a cena nova ao receber
 * o aviso. `pending` é uma escrita que precisa terminar antes (ex.: criar a cena).
 */
function commitActiveScene(
  campaignId: string,
  sceneId: string,
  pending?: Promise<unknown>,
): void {
  if (!isSupabaseSession()) {
    void updateCampaignActiveSceneInSupabase(campaignId, sceneId);
    broadcastSceneActivateToRoom(sceneId);
    return;
  }
  void (pending ?? Promise.resolve())
    .then(() => updateCampaignActiveSceneInSupabase(campaignId, sceneId))
    .then(() => broadcastSceneActivateToRoom(sceneId));
}

/** Jogador no Supabase: busca a cena recém-ativada (a RLS só libera a ativa). */
function fetchAndActivateScene(sceneId: string): void {
  const role = currentRole();
  if (!role) {
    return;
  }
  void fetchSceneRemote(sceneId, role).then((scene) => {
    if (!scene) {
      return;
    }
    useSceneStore.setState((state) => {
      if (state.campaignId !== scene.campaignId) {
        return state;
      }
      const nextScenes = state.scenes.some((s) => s.id === scene.id)
        ? state.scenes.map((s) => (s.id === scene.id ? scene : s))
        : [...state.scenes, scene];
      saveCampaignScenes(scene.campaignId, nextScenes);
      saveCampaignActiveSceneId(scene.campaignId, scene.id);
      return {
        scenes: nextScenes,
        activeSceneId: scene.id,
        viewingSceneId: null,
        selectedTokenId: null,
        ephemeralTokenPositions: {},
        remoteRulers: {},
        pings: [],
      };
    });
  });
}

/**
 * Mestre no Supabase recebendo a cena de um jogador (que não enxerga os
 * tokens ocultos): mantém os ocultos locais que não vieram no payload.
 */
function preserveLocalHiddenTokens(
  incoming: TacticalScene,
  local: TacticalScene | undefined,
): TacticalScene {
  if (!local) {
    return incoming;
  }
  const incomingIds = new Set(incoming.tokensState.tokens.map((t) => t.id));
  const missingHidden = local.tokensState.tokens.filter(
    (t) => t.hiddenFromPlayers && !incomingIds.has(t.id),
  );
  if (missingHidden.length === 0) {
    return incoming;
  }
  // Templates presos a esses tokens também não vêm na cena do jogador.
  const missingHiddenIds = new Set(missingHidden.map((t) => t.id));
  const incomingTemplates = incoming.tokensState.templates ?? [];
  const incomingTemplateIds = new Set(incomingTemplates.map((t) => t.id));
  const missingTemplates = (local.tokensState.templates ?? []).filter(
    (tpl) =>
      tpl.attachedTokenId &&
      missingHiddenIds.has(tpl.attachedTokenId) &&
      !incomingTemplateIds.has(tpl.id),
  );
  return {
    ...incoming,
    tokensState: {
      ...incoming.tokensState,
      tokens: [...incoming.tokensState.tokens, ...missingHidden],
      templates: [...incomingTemplates, ...missingTemplates],
    },
  };
}

export const useSceneStore = create<SceneStoreState>((set, get) => ({
  campaignId: null,
  scenes: [],
  activeSceneId: null,
  viewingSceneId: null,

  ephemeralTokenPositions: {},
  remoteRulers: {},
  pings: [],
  turnMovementSpentFeet: {},
  turnMovementTrails: {},
  fogUndoStacks: {},
  fogRedoStacks: {},

  activeTool: "select",
  selectedTokenId: null,
  distanceMode: "grid_5ft",
  templateDraft: {
    kind: "Sphere",
    sizeFeet: 20,
    widthFeet: 5,
    rotationDeg: 0,
    color: "#f59e0b",
    label: "Bola de Fogo",
    attachedTokenId: null,
    casterCharacterId: null,
    concentrationLinked: false,
  },
  drawingDraft: {
    color: "#f59e0b",
    strokeWidthPx: 3,
  },
  pendingSpellAreaPrompt: null,
  fogBrushRadiusFeet: 15,
  cameraResetTick: 0,
  cameraFocusRequest: null,

  initCampaignScenes: (campaignId: string) => {
    const loaded = loadCampaignScenes(campaignId);
    const savedActive = loadCampaignActiveSceneId(campaignId);
    const activeSceneId =
      loaded.find((s) => s.id === savedActive)?.id ?? loaded[0]?.id ?? null;

    if (activeSceneId) {
      saveCampaignActiveSceneId(campaignId, activeSceneId);
    }

    set({
      campaignId,
      scenes: loaded,
      activeSceneId,
      viewingSceneId: null,
      ephemeralTokenPositions: {},
      remoteRulers: {},
      pings: [],
      turnMovementSpentFeet: {},
      turnMovementTrails: {},
      fogUndoStacks: {},
      fogRedoStacks: {},
      selectedTokenId: null,
      pendingSpellAreaPrompt: null,
      cameraFocusRequest: null,
    });
  },

  setActiveTool: (activeTool) =>
    set((state) => ({
      activeTool,
      pendingSpellAreaPrompt:
        activeTool === "template" ? state.pendingSpellAreaPrompt : null,
    })),

  setSelectedTokenId: (selectedTokenId) => set({ selectedTokenId }),

  focusOnToken: (tokenId) => {
    const state = get();
    const targetId = getTargetSceneId(state);
    const viewedScene =
      state.scenes.find((s) => s.id === targetId) ?? state.scenes[0] ?? null;
    const tok = viewedScene?.tokensState.tokens.find((t) => t.id === tokenId);
    if (!tok) {
      return;
    }
    set({
      selectedTokenId: tok.id,
      cameraFocusRequest: {
        pointFeet: getTokenCenterFeet(tok.position, tok.sizeFeet),
        tick: Date.now(),
      },
    });
  },

  setDistanceMode: (distanceMode) => set({ distanceMode }),

  setTemplateDraft: (patch) =>
    set((state) => ({
      templateDraft: { ...state.templateDraft, ...patch },
    })),

  setDrawingDraft: (patch) =>
    set((state) => ({
      drawingDraft: { ...state.drawingDraft, ...patch },
    })),

  armSpellAreaTemplate: ({
    spellName,
    kind,
    sizeFeet,
    color,
    casterCharacterId,
    concentrationLinked,
  }) => {
    set((state) => ({
      activeTool: "template",
      pendingSpellAreaPrompt: spellName,
      templateDraft: {
        ...state.templateDraft,
        kind,
        sizeFeet: Math.max(5, sizeFeet),
        widthFeet: 5,
        color: color ?? "#f97316",
        label: spellName,
        attachedTokenId: null,
        casterCharacterId,
        concentrationLinked,
      },
    }));
  },

  cancelSpellAreaPrompt: () =>
    set((state) => ({
      activeTool: "select",
      pendingSpellAreaPrompt: null,
      templateDraft: {
        ...state.templateDraft,
        casterCharacterId: null,
        concentrationLinked: false,
      },
    })),

  setFogBrushRadiusFeet: (fogBrushRadiusFeet) => set({ fogBrushRadiusFeet }),
  triggerCameraReset: () =>
    set((state) => ({ cameraResetTick: state.cameraResetTick + 1 })),

  previewScene: (sceneId: string) => {
    const { campaignId, scenes, activeSceneId } = get();
    if (!campaignId || !scenes.some((s) => s.id === sceneId)) {
      return;
    }
    if (!guardAction({ kind: "manage_scene" })) {
      return;
    }
    set({
      viewingSceneId: sceneId === activeSceneId ? null : sceneId,
      selectedTokenId: null,
      ephemeralTokenPositions: {},
      remoteRulers: {},
      pings: [],
    });
  },

  returnToActiveScene: () => {
    set({
      viewingSceneId: null,
      selectedTokenId: null,
      ephemeralTokenPositions: {},
      remoteRulers: {},
      pings: [],
    });
  },

  activateScene: (sceneId: string) => {
    const { campaignId, scenes } = get();
    if (!campaignId || !scenes.some((s) => s.id === sceneId)) {
      return;
    }
    if (!guardAction({ kind: "manage_scene" })) {
      return;
    }
    saveCampaignActiveSceneId(campaignId, sceneId);
    set({
      activeSceneId: sceneId,
      viewingSceneId: null,
      selectedTokenId: null,
      pendingSpellAreaPrompt: null,
      ephemeralTokenPositions: {},
      remoteRulers: {},
      pings: [],
    });
    commitActiveScene(campaignId, sceneId);
  },

  createScene: (name: string, backdropTheme = "crypt") => {
    if (!guardAction({ kind: "manage_scene" })) {
      return null;
    }
    const { campaignId, scenes } = get();
    const targetCampaign = campaignId ?? "mesa-demo-55e";

    const created: TacticalScene = {
      id: crypto.randomUUID(),
      campaignId: targetCampaign,
      name: name.trim() || "Nova Cena Tática",
      mapImageUrl: null,
      gridSizePx: 52,
      gridOffsetX: 0,
      gridOffsetY: 0,
      fogState: {
        enabled: false,
        baseState: "covered",
        operations: [],
        revealedCells: [],
      },
      tokensState: {
        backdropTheme,
        gridOpacity: 0.35,
        gridColor: "#334155",
        mapWidthFeet: 100,
        mapHeightFeet: 70,
        tokens: [],
        templates: [],
      },
    };

    const nextScenes = [...scenes, created];
    saveCampaignScenes(targetCampaign, nextScenes);
    saveCampaignActiveSceneId(targetCampaign, created.id);
    set({
      scenes: nextScenes,
      activeSceneId: created.id,
      viewingSceneId: null,
      selectedTokenId: null,
    });
    if (isSupabaseSession()) {
      // A cena precisa existir no banco antes de virar a ativa
      const saved = saveGmSceneRemote(created).then((res) => {
        if (!res.ok) {
          notify(res.error);
          return;
        }
        broadcastSceneUpdateToRoom(created);
      });
      commitActiveScene(targetCampaign, created.id, saved);
    } else {
      persistSceneChange(created, {});
      commitActiveScene(targetCampaign, created.id);
    }
    return created;
  },

  deleteScene: (sceneId: string) => {
    const { campaignId, scenes, activeSceneId } = get();
    if (!campaignId || scenes.length <= 1) {
      return;
    }
    if (!guardAction({ kind: "manage_scene" })) {
      return;
    }
    const nextScenes = scenes.filter((s) => s.id !== sceneId);
    const nextActive =
      activeSceneId === sceneId ? (nextScenes[0]?.id ?? null) : activeSceneId;

    saveCampaignScenes(campaignId, nextScenes);
    if (nextActive) {
      saveCampaignActiveSceneId(campaignId, nextActive);
    }
    set((state) => ({
      scenes: nextScenes,
      activeSceneId: nextActive,
      viewingSceneId:
        state.viewingSceneId === sceneId ? null : state.viewingSceneId,
    }));
    void deleteSceneFromSupabase(sceneId).then(() =>
      broadcastSceneDeleteToRoom(sceneId),
    );
    if (nextActive && nextActive !== activeSceneId) {
      commitActiveScene(campaignId, nextActive);
    } else if (!nextActive) {
      void updateCampaignActiveSceneInSupabase(campaignId, null);
    }
  },

  updateActiveScene: (updater, options = {}) => {
    const state = get();
    const targetSceneId = getTargetSceneId(state);
    const { campaignId, scenes } = state;
    if (!campaignId || !targetSceneId) {
      return null;
    }
    // Sem operação de jogador nem autorização prévia, editar a cena é do Mestre.
    if (
      !options.trusted &&
      !options.playerOp &&
      !guardAction({ kind: "manage_scene" })
    ) {
      return null;
    }

    let updatedScene: TacticalScene | null = null;
    const nextScenes = scenes.map((scene) => {
      if (scene.id !== targetSceneId) {
        return scene;
      }
      updatedScene = updater(scene);
      return updatedScene;
    });

    if (!updatedScene) {
      return null;
    }

    saveCampaignScenes(campaignId, nextScenes);
    set({ scenes: nextScenes });
    persistSceneChange(updatedScene, options);
    return updatedScene;
  },

  setSceneMapImage: (mapImageUrl) => {
    get().updateActiveScene((scene) => ({
      ...scene,
      mapImageUrl,
    }));
  },

  setSceneBackdropTheme: (backdropTheme) => {
    get().updateActiveScene((scene) => ({
      ...scene,
      tokensState: {
        ...scene.tokensState,
        backdropTheme,
      },
    }));
  },

  applyGridCalibration3x3: (widthPx, heightPx, topLeftPx) => {
    const cal = calibrateGridFrom3x3Selection(widthPx, heightPx, topLeftPx);
    get().updateActiveScene((scene) => ({
      ...scene,
      gridSizePx: cal.gridSizePx,
      gridOffsetX: cal.gridOffsetX,
      gridOffsetY: cal.gridOffsetY,
    }));
    set({ activeTool: "select" });
  },

  addTokenFromCharacter: (character, position) => {
    const state = get();
    const currentScene = findActiveScene(
      state.scenes,
      getTargetSceneId(state),
    );
    if (!currentScene) {
      return null;
    }

    // Evita duplicatas acidentais: se já existir token deste personagem na cena ativa, seleciona e centraliza!
    const existing = currentScene.tokensState.tokens.find(
      (tok) => tok.characterId === character.id,
    );
    if (existing) {
      set({
        selectedTokenId: existing.id,
        cameraFocusRequest: {
          pointFeet: getTokenCenterFeet(existing.position, existing.sizeFeet),
          tick: Date.now(),
        },
      });
      return existing;
    }

    if (
      !guardAction({ kind: "edit_character", characterId: character.id })
    ) {
      return null;
    }

    let createdToken: SceneToken | null = null;
    const self = useRoomStore.getState().self;
    const existingCount = currentScene.tokensState.tokens.length;
    const defaultPos = position ?? {
      xFeet: 20 + (existingCount % 5) * 5,
      yFeet: 25 + Math.floor(existingCount / 5) * 5,
    };
    const newToken: SceneToken = {
      id: crypto.randomUUID(),
      characterId: character.id,
      name: character.sheet.name,
      position: snapFeetToGrid(defaultPos, 5),
      sizeFeet: 5,
      hpCurrent: character.sheet.hpCurrent,
      hpMax: character.sheet.hpMax,
      hpTemp: character.sheet.hpTemp,
      exhaustion: character.sheet.exhaustion,
      heroicInspiration: character.sheet.heroicInspiration,
      isConcentrating: character.sheet.isConcentrating,
      disposition: "ally",
      color: CLASS_TOKEN_COLORS[character.sheet.classKey] ?? "#f59e0b",
      ownerMemberId: character.ownerMemberId ?? self?.memberId ?? null,
    };

    get().updateActiveScene(
      (scene) => {
        createdToken = newToken;
        return {
          ...scene,
          tokensState: {
            ...scene.tokensState,
            tokens: [...scene.tokensState.tokens, newToken],
          },
        };
      },
      { trusted: true, playerOp: { kind: "add_own_token", token: newToken } },
    );

    if (createdToken) {
      const placed: SceneToken = createdToken;
      set({
        selectedTokenId: placed.id,
        cameraFocusRequest: {
          pointFeet: getTokenCenterFeet(placed.position, placed.sizeFeet),
          tick: Date.now(),
        },
      });
    }

    return createdToken;
  },

  addCustomToken: (params) => {
    if (!guardAction({ kind: "spawn_token" })) {
      return;
    }
    const validSize = normalizeTokenSizeFeet(params.sizeFeet);
    get().updateActiveScene((scene) => {
      const defaultPos = params.position ?? { xFeet: 45, yFeet: 30 };
      const newToken: SceneToken = {
        id: crypto.randomUUID(),
        characterId: null,
        name: params.name.trim() || "Criatura",
        position: snapFeetToGrid(defaultPos, validSize),
        sizeFeet: validSize,
        hpCurrent: Math.max(1, params.hpMax),
        hpMax: Math.max(1, params.hpMax),
        hpTemp: 0,
        exhaustion: 0,
        heroicInspiration: false,
        disposition: params.disposition,
        color: params.color,
        hiddenFromPlayers: Boolean(params.hiddenFromPlayers),
        avatarUrl: params.avatarUrl ?? null,
      };

      return {
        ...scene,
        tokensState: {
          ...scene.tokensState,
          tokens: [...scene.tokensState.tokens, newToken],
        },
      };
    });
  },

  previewTokenDrag: (tokenId, positionFeet) => {
    const state = get();
    const targetSceneId = getTargetSceneId(state);
    if (!targetSceneId) {
      return;
    }
    const tok = findActiveScene(state.scenes, targetSceneId)?.tokensState.tokens.find(
      (t) => t.id === tokenId,
    );
    // Sem aviso aqui (dispara a cada ~60ms); o commit avisa se negado.
    if (!tok || !isAllowed({ kind: "move_token", token: tok })) {
      return;
    }
    set((prev) => ({
      ephemeralTokenPositions: {
        ...prev.ephemeralTokenPositions,
        [tokenId]: positionFeet,
      },
    }));
    // Broadcast efêmero com throttle de 60ms (sem gravar em banco/localStorage)
    if (targetSceneId === state.activeSceneId) {
      broadcastTokenDragToRoom(targetSceneId, tokenId, positionFeet);
    }
  },

  commitTokenMove: (
    tokenId,
    rawPositionFeet,
    freeMoveAlt = false,
    waypointsFeet = [],
  ) => {
    // Limpa posição efêmera local e grava commit definitivo na cena
    set((state) => {
      const nextEphemeral = { ...state.ephemeralTokenPositions };
      delete nextEphemeral[tokenId];
      return { ephemeralTokenPositions: nextEphemeral };
    });

    const state = get();
    const targetSceneId = getTargetSceneId(state);
    const movingToken = findActiveScene(
      state.scenes,
      targetSceneId,
    )?.tokensState.tokens.find((t) => t.id === tokenId);
    if (
      !movingToken ||
      !guardAction({ kind: "move_token", token: movingToken })
    ) {
      return;
    }
    const finalPosition = freeMoveAlt
      ? {
          xFeet: Number(rawPositionFeet.xFeet.toFixed(2)),
          yFeet: Number(rawPositionFeet.yFeet.toFixed(2)),
        }
      : snapFeetToGrid(rawPositionFeet, movingToken.sizeFeet);

    const startCenter = getTokenCenterFeet(
      movingToken.position,
      movingToken.sizeFeet,
    );
    const waypointCenters = waypointsFeet.map((wp) =>
      getTokenCenterFeet(wp, movingToken.sizeFeet),
    );
    const endCenter = getTokenCenterFeet(finalPosition, movingToken.sizeFeet);
    const polyline = [startCenter, ...waypointCenters, endCenter];
    const moved = measurePolylineDistanceFeet(polyline, state.distanceMode);

    if (moved.distanceFeet > 0) {
      set((prev) => {
        const prevSpent = prev.turnMovementSpentFeet[tokenId] ?? 0;
        const prevTrail = prev.turnMovementTrails[tokenId] ?? [];
        const appended =
          prevTrail.length === 0
            ? polyline
            : [...prevTrail, ...waypointCenters, endCenter];
        return {
          turnMovementSpentFeet: {
            ...prev.turnMovementSpentFeet,
            [tokenId]: Number((prevSpent + moved.distanceFeet).toFixed(2)),
          },
          turnMovementTrails: {
            ...prev.turnMovementTrails,
            [tokenId]: appended,
          },
        };
      });
    }

    get().updateActiveScene(
      (scene) => {
      const nextTokens = scene.tokensState.tokens.map((tok) => {
        if (tok.id !== tokenId) {
          return tok;
        }
        return {
          ...tok,
          position: finalPosition,
        };
      });

      // Atualiza também originFeet de templates acoplados (`Emanation`)
      const movedToken = nextTokens.find((t) => t.id === tokenId);
      const nextTemplates = (scene.tokensState.templates ?? []).map((tpl) => {
        if (movedToken && tpl.attachedTokenId === tokenId) {
          return {
            ...tpl,
            originFeet: getTokenCenterFeet(
              movedToken.position,
              movedToken.sizeFeet,
            ),
          };
        }
        return tpl;
      });

      return {
        ...scene,
        tokensState: {
          ...scene.tokensState,
          tokens: nextTokens,
          templates: nextTemplates,
        },
      };
      },
      {
        trusted: true,
        playerOp: {
          kind: "move_token",
          tokenId,
          xFeet: finalPosition.xFeet,
          yFeet: finalPosition.yFeet,
        },
      },
    );
  },

  resetTurnMovement: () =>
    set({
      turnMovementSpentFeet: {},
      turnMovementTrails: {},
    }),

  setTokenElevation: (tokenId, elevationFeet) => {
    const state = get();
    const targetSceneId = getTargetSceneId(state);
    const target = findActiveScene(
      state.scenes,
      targetSceneId,
    )?.tokensState.tokens.find((t) => t.id === tokenId);
    if (
      !target ||
      !guardAction({ kind: "set_token_elevation", token: target })
    ) {
      return;
    }
    const clamped = Math.max(-500, Math.min(500, Math.round(elevationFeet)));
    get().updateActiveScene(
      (scene) => ({
        ...scene,
        tokensState: {
          ...scene.tokensState,
          tokens: scene.tokensState.tokens.map((tok) =>
            tok.id === tokenId ? { ...tok, elevationFeet: clamped } : tok,
          ),
        },
      }),
      {
        trusted: true,
        playerOp: {
          kind: "set_token_elevation",
          tokenId,
          elevationFeet: clamped,
        },
      },
    );
  },

  toggleTokenHidden: (tokenId) => {
    if (!guardAction({ kind: "toggle_token_hidden" })) {
      return;
    }
    const state = get();
    const targetSceneId = getTargetSceneId(state);
    const target = findActiveScene(
      state.scenes,
      targetSceneId,
    )?.tokensState.tokens.find((t) => t.id === tokenId);
    if (!target || !targetSceneId) {
      return;
    }
    const nextHidden = !target.hiddenFromPlayers;
    const updated = get().updateActiveScene(
      (scene) => ({
        ...scene,
        tokensState: {
          ...scene.tokensState,
          tokens: scene.tokensState.tokens.map((tok) =>
            tok.id === tokenId ? { ...tok, hiddenFromPlayers: nextHidden } : tok,
          ),
        },
      }),
      // Grava via RPC atômica (scenes + scene_gm_layers) em vez da cena inteira.
      { trusted: true, skipRemote: true },
    );
    if (updated && isSupabaseSession()) {
      void setTokenHiddenRemote(targetSceneId, tokenId, nextHidden).then(
        (res) => {
          if (!res.ok) {
            notify(res.error);
            resyncSceneFromServer(targetSceneId);
            return;
          }
          if (targetSceneId === get().activeSceneId) {
            broadcastSceneUpdateToRoom(updated);
          }
        },
      );
    }
  },

  removeToken: (tokenId) => {
    const state = get();
    const target = findActiveScene(
      state.scenes,
      getTargetSceneId(state),
    )?.tokensState.tokens.find((t) => t.id === tokenId);
    if (!target || !guardAction({ kind: "remove_token", token: target })) {
      return;
    }
    set((state) => ({
      selectedTokenId:
        state.selectedTokenId === tokenId ? null : state.selectedTokenId,
    }));
    get().updateActiveScene((scene) => ({
      ...scene,
      tokensState: {
        ...scene.tokensState,
        tokens: scene.tokensState.tokens.filter((t) => t.id !== tokenId),
        templates: (scene.tokensState.templates ?? []).filter(
          (tpl) => tpl.attachedTokenId !== tokenId,
        ),
      },
    }), { trusted: true });
  },

  syncCharacterOwnerOnTokens: (characterId, ownerMemberId) => {
    const { campaignId, scenes, activeSceneId } = get();
    if (!campaignId) {
      return;
    }
    const retag = (scene: TacticalScene): TacticalScene => ({
      ...scene,
      tokensState: {
        ...scene.tokensState,
        tokens: scene.tokensState.tokens.map((tok) =>
          tok.characterId === characterId ? { ...tok, ownerMemberId } : tok,
        ),
      },
    });
    const touches = (scene: TacticalScene) =>
      scene.tokensState.tokens.some((tok) => tok.characterId === characterId);

    const nextScenes = scenes.map((scene) =>
      touches(scene) ? retag(scene) : scene,
    );
    saveCampaignScenes(campaignId, nextScenes);
    set({ scenes: nextScenes });
    const active = nextScenes.find((s) => s.id === activeSceneId);
    if (active && touches(active)) {
      broadcastSceneUpdateToRoom(active);
    }
  },

  emitLocalRulerMove: (ruler) => {
    const state = get();
    const { activeSceneId } = state;
    if (!activeSceneId || getTargetSceneId(state) !== activeSceneId) {
      return;
    }
    broadcastRulerMoveToRoom(activeSceneId, ruler);
  },

  sendMapPing: (pointFeet) => {
    const state = get();
    const { activeSceneId } = state;
    const self = useRoomStore.getState().self;
    if (!activeSceneId || !self) {
      return;
    }

    const ping: MapPingEvent = {
      id: crypto.randomUUID(),
      authorName: self.displayName,
      color: self.color,
      pointFeet,
      createdAt: Date.now(),
    };

    set((prev) => ({ pings: [...prev.pings, ping] }));
    if (getTargetSceneId(state) === activeSceneId) {
      broadcastMapPingToRoom(activeSceneId, ping);
    }
  },

  pruneExpiredPings: () => {
    const now = Date.now();
    set((state) => {
      const active = state.pings.filter((p) => now - p.createdAt < 2400);
      return active.length === state.pings.length ? state : { pings: active };
    });
  },

  placeAreaTemplate: (originFeet) => {
    const { templateDraft, pendingSpellAreaPrompt } = get();
    const casterId = templateDraft.casterCharacterId ?? null;
    const isConc = Boolean(templateDraft.concentrationLinked);

    const tpl: PlacedAreaTemplate = {
      id: crypto.randomUUID(),
      kind: templateDraft.kind,
      label: templateDraft.label.trim() || templateDraft.kind,
      color: templateDraft.color,
      originFeet,
      sizeFeet: Math.max(5, templateDraft.sizeFeet),
      widthFeet: templateDraft.widthFeet,
      rotationDeg: templateDraft.rotationDeg,
      attachedTokenId:
        templateDraft.kind === "Emanation"
          ? templateDraft.attachedTokenId
          : null,
      casterCharacterId: casterId,
      concentrationLinked: isConc,
      placedByMemberId: useRoomStore.getState().self?.memberId ?? null,
    };

    if (!guardAction({ kind: "place_template", casterCharacterId: casterId })) {
      return;
    }
    if (tpl.attachedTokenId) {
      const state = get();
      const anchor = findActiveScene(
        state.scenes,
        getTargetSceneId(state),
      )?.tokensState.tokens.find((t) => t.id === tpl.attachedTokenId);
      if (!anchor || !guardAction({ kind: "move_token", token: anchor })) {
        return;
      }
    }

    get().updateActiveScene(
      (scene) => {
        const baseTemplates = (scene.tokensState.templates ?? []).filter(
          (existing) =>
            !(
              isConc &&
              casterId &&
              existing.casterCharacterId === casterId &&
              existing.concentrationLinked
            ),
        );
        return {
          ...scene,
          tokensState: {
            ...scene.tokensState,
            templates: [...baseTemplates, tpl],
          },
        };
      },
      { trusted: true, playerOp: { kind: "place_template", template: tpl } },
    );

    if (pendingSpellAreaPrompt) {
      set((state) => ({
        activeTool: "select",
        pendingSpellAreaPrompt: null,
        templateDraft: {
          ...state.templateDraft,
          casterCharacterId: null,
          concentrationLinked: false,
        },
      }));
    }
  },

  attachEmanationToToken: (
    tokenId,
    radiusFeet,
    label = "Emanation",
    color = "#f59e0b",
    options = {},
  ) => {
    const state = get();
    const anchor = findActiveScene(
      state.scenes,
      getTargetSceneId(state),
    )?.tokensState.tokens.find((t) => t.id === tokenId);
    if (!anchor) {
      return;
    }
    const casterId = options.casterCharacterId ?? anchor.characterId ?? null;
    if (
      !guardAction({ kind: "place_template", casterCharacterId: casterId }) ||
      !guardAction({ kind: "move_token", token: anchor })
    ) {
      return;
    }
    const isConc = Boolean(options.concentrationLinked);
    const shouldDedupe = Boolean(options.replaceCasterConcentration || isConc);
    const tpl: PlacedAreaTemplate = {
      id: crypto.randomUUID(),
      kind: "Emanation",
      label,
      color,
      originFeet: getTokenCenterFeet(anchor.position, anchor.sizeFeet),
      sizeFeet: Math.max(5, radiusFeet),
      rotationDeg: 0,
      attachedTokenId: tokenId,
      casterCharacterId: casterId,
      concentrationLinked: isConc,
      placedByMemberId: useRoomStore.getState().self?.memberId ?? null,
    };

    get().updateActiveScene((scene) => {
      const tok = scene.tokensState.tokens.find((t) => t.id === tokenId);
      if (!tok) {
        return scene;
      }

      const filteredExisting = (scene.tokensState.templates ?? []).filter(
        (existing) => {
          if (!shouldDedupe) {
            return true;
          }
          if (
            casterId &&
            existing.casterCharacterId === casterId &&
            existing.concentrationLinked
          ) {
            return false;
          }
          if (
            existing.attachedTokenId === tokenId &&
            existing.kind === "Emanation"
          ) {
            return false;
          }
          return true;
        },
      );

      return {
        ...scene,
        tokensState: {
          ...scene.tokensState,
          templates: [
            ...filteredExisting,
            { ...tpl, originFeet: getTokenCenterFeet(tok.position, tok.sizeFeet) },
          ],
        },
      };
    }, {
      trusted: true,
      playerOp: {
        kind: "place_template",
        template: tpl,
        replaceExisting: shouldDedupe,
      },
    });
  },

  removeAreaTemplate: (templateId) => {
    const state = get();
    const existing = (
      findActiveScene(state.scenes, getTargetSceneId(state))?.tokensState
        .templates ?? []
    ).find((t) => t.id === templateId);
    if (
      !existing ||
      !guardAction({
        kind: "remove_template",
        casterCharacterId: existing.casterCharacterId ?? null,
        placedByMemberId: existing.placedByMemberId ?? null,
      })
    ) {
      return;
    }
    get().updateActiveScene((scene) => ({
      ...scene,
      tokensState: {
        ...scene.tokensState,
        templates: (scene.tokensState.templates ?? []).filter(
          (t) => t.id !== templateId,
        ),
      },
    }), {
      trusted: true,
      playerOp: { kind: "remove_own_template", templateId },
    });
  },

  syncCharacterConcentrationOnScene: (characterId, isConcentrating) => {
    const state = get();
    const activeScene = findActiveScene(state.scenes, getTargetSceneId(state));
    if (!activeScene) {
      return;
    }

    const charTokenIds = new Set(
      activeScene.tokensState.tokens
        .filter((t) => t.characterId === characterId)
        .map((t) => t.id),
    );

    const tokenNeedsSync = activeScene.tokensState.tokens.some(
      (t) =>
        t.characterId === characterId &&
        Boolean(t.isConcentrating) !== isConcentrating,
    );

    const templates = activeScene.tokensState.templates ?? [];
    const hasConcTemplatesToRemove =
      !isConcentrating &&
      templates.some(
        (tpl) =>
          (tpl.casterCharacterId === characterId && tpl.concentrationLinked) ||
          Boolean(
            tpl.attachedTokenId &&
              charTokenIds.has(tpl.attachedTokenId) &&
              tpl.concentrationLinked !== false,
          ),
      );

    if (!tokenNeedsSync && !hasConcTemplatesToRemove) {
      return;
    }

    // Efeito colateral de uma alteração de ficha já autorizada (dono ou Mestre).
    get().updateActiveScene((scene) => {
      const localCharTokenIds = new Set(
        scene.tokensState.tokens
          .filter((t) => t.characterId === characterId)
          .map((t) => t.id),
      );

      const nextTokens = scene.tokensState.tokens.map((tok) =>
        tok.characterId === characterId ? { ...tok, isConcentrating } : tok,
      );

      const nextTemplates = isConcentrating
        ? (scene.tokensState.templates ?? [])
        : (scene.tokensState.templates ?? []).filter(
            (tpl) =>
              !(
                (tpl.casterCharacterId === characterId &&
                  tpl.concentrationLinked) ||
                (tpl.attachedTokenId &&
                  localCharTokenIds.has(tpl.attachedTokenId) &&
                  tpl.concentrationLinked !== false)
              ),
          );

      return {
        ...scene,
        tokensState: {
          ...scene.tokensState,
          tokens: nextTokens,
          templates: nextTemplates,
        },
      };
    }, {
      trusted: true,
      playerOp: {
        kind: "set_own_concentration",
        characterId,
        isConcentrating,
      },
    });
  },

  addMapDrawing: (drawingInput) => {
    if (!guardAction({ kind: "add_drawing" })) {
      return;
    }
    const authorMemberId = useRoomStore.getState().self?.memberId ?? null;
    const drawing: MapDrawingItem = {
      ...drawingInput,
      id: crypto.randomUUID(),
      authorMemberId,
    };
    get().updateActiveScene(
      (scene) => ({
        ...scene,
        tokensState: {
          ...scene.tokensState,
          drawings: [...(scene.tokensState.drawings ?? []), drawing],
        },
      }),
      { trusted: true, playerOp: { kind: "add_drawing", drawing } },
    );
  },

  removeMapDrawing: (drawingId) => {
    const state = get();
    const drawing = (
      findActiveScene(state.scenes, getTargetSceneId(state))?.tokensState
        .drawings ?? []
    ).find((d) => d.id === drawingId);
    if (
      !drawing ||
      !guardAction({
        kind: "remove_drawing",
        authorMemberId: drawing.authorMemberId ?? null,
      })
    ) {
      return;
    }
    get().updateActiveScene(
      (scene) => ({
        ...scene,
        tokensState: {
          ...scene.tokensState,
          drawings: (scene.tokensState.drawings ?? []).filter(
            (d) => d.id !== drawingId,
          ),
        },
      }),
      { trusted: true, playerOp: { kind: "remove_own_drawing", drawingId } },
    );
  },

  clearMapDrawings: () => {
    if (!guardAction({ kind: "clear_drawings" })) {
      return;
    }
    get().updateActiveScene(
      (scene) => ({
        ...scene,
        tokensState: {
          ...scene.tokensState,
          drawings: [],
        },
      }),
      { trusted: true },
    );
  },

  setFogEnabled: (enabled) => {
    if (!guardAction({ kind: "edit_fog" })) {
      return;
    }
    const state = get();
    const targetScene = findActiveScene(state.scenes, getTargetSceneId(state));
    if (targetScene) {
      pushFogHistorySnapshot(targetScene.id, targetScene.fogState);
    }
    get().updateActiveScene((scene) => ({
      ...scene,
      fogState: {
        ...scene.fogState,
        enabled,
        baseState: scene.fogState.baseState ?? "covered",
        operations: scene.fogState.operations ?? [],
      },
    }));
  },

  coverAllFog: () => {
    if (!guardAction({ kind: "edit_fog" })) {
      return;
    }
    const state = get();
    const targetScene = findActiveScene(state.scenes, getTargetSceneId(state));
    if (targetScene) {
      pushFogHistorySnapshot(targetScene.id, targetScene.fogState);
    }
    get().updateActiveScene((scene) => ({
      ...scene,
      fogState: {
        enabled: true,
        baseState: "covered",
        operations: [],
        revealedCells: [],
      },
    }));
  },

  revealAllFog: () => {
    if (!guardAction({ kind: "edit_fog" })) {
      return;
    }
    const state = get();
    const targetScene = findActiveScene(state.scenes, getTargetSceneId(state));
    if (targetScene) {
      pushFogHistorySnapshot(targetScene.id, targetScene.fogState);
    }
    get().updateActiveScene((scene) => ({
      ...scene,
      fogState: {
        enabled: true,
        baseState: "revealed",
        operations: [],
        revealedCells: [],
      },
    }));
  },

  appendFogOperation: (operation) => {
    if (!guardAction({ kind: "edit_fog" })) {
      return;
    }
    const state = get();
    const targetScene = findActiveScene(state.scenes, getTargetSceneId(state));
    if (targetScene) {
      pushFogHistorySnapshot(targetScene.id, targetScene.fogState);
    }
    get().updateActiveScene((scene) => ({
      ...scene,
      fogState: {
        enabled: true,
        baseState: scene.fogState.baseState ?? "covered",
        operations: [...(scene.fogState.operations ?? []), operation],
        revealedCells: scene.fogState.revealedCells,
      },
    }));
  },

  undoFog: () => {
    if (!guardAction({ kind: "edit_fog" })) {
      return;
    }
    const state = get();
    const targetScene = findActiveScene(state.scenes, getTargetSceneId(state));
    if (!targetScene) {
      return;
    }
    const undoStack = state.fogUndoStacks[targetScene.id] ?? [];
    if (undoStack.length === 0) {
      return;
    }
    const previousFog = undoStack[undoStack.length - 1]!;
    const currentSnapshot = cloneFogState(targetScene.fogState);
    set((prev) => ({
      fogUndoStacks: {
        ...prev.fogUndoStacks,
        [targetScene.id]: undoStack.slice(0, -1),
      },
      fogRedoStacks: {
        ...prev.fogRedoStacks,
        [targetScene.id]: [
          ...(prev.fogRedoStacks[targetScene.id] ?? []),
          currentSnapshot,
        ].slice(-MAX_FOG_HISTORY),
      },
    }));
    get().updateActiveScene((scene) => ({
      ...scene,
      fogState: cloneFogState(previousFog),
    }));
  },

  redoFog: () => {
    if (!guardAction({ kind: "edit_fog" })) {
      return;
    }
    const state = get();
    const targetScene = findActiveScene(state.scenes, getTargetSceneId(state));
    if (!targetScene) {
      return;
    }
    const redoStack = state.fogRedoStacks[targetScene.id] ?? [];
    if (redoStack.length === 0) {
      return;
    }
    const nextFog = redoStack[redoStack.length - 1]!;
    const currentSnapshot = cloneFogState(targetScene.fogState);
    set((prev) => ({
      fogRedoStacks: {
        ...prev.fogRedoStacks,
        [targetScene.id]: redoStack.slice(0, -1),
      },
      fogUndoStacks: {
        ...prev.fogUndoStacks,
        [targetScene.id]: [
          ...(prev.fogUndoStacks[targetScene.id] ?? []),
          currentSnapshot,
        ].slice(-MAX_FOG_HISTORY),
      },
    }));
    get().updateActiveScene((scene) => ({
      ...scene,
      fogState: cloneFogState(nextFog),
    }));
  },
}));

// Registra ouvintes Realtime para cenas, eventos efêmeros e snapshot
registerRoomSceneSyncHooks({
  onRemoteTokenDrag: (sceneId, tokenId, position) => {
    useSceneStore.setState((state) => {
      const viewedId = getTargetSceneId(state);
      if (viewedId !== sceneId) {
        return state;
      }
      return {
        ephemeralTokenPositions: {
          ...state.ephemeralTokenPositions,
          [tokenId]: position,
        },
      };
    });
  },
  onRemoteRulerMove: (senderId, sceneId, ruler) => {
    useSceneStore.setState((state) => {
      const viewedId = getTargetSceneId(state);
      if (ruler === null || (sceneId && viewedId !== sceneId)) {
        const next = { ...state.remoteRulers };
        delete next[senderId];
        return { remoteRulers: next };
      }
      return {
        remoteRulers: {
          ...state.remoteRulers,
          [senderId]: ruler,
        },
      };
    });
  },
  onRemoteMapPing: (sceneId, ping) => {
    useSceneStore.setState((state) => {
      const viewedId = getTargetSceneId(state);
      if (viewedId !== sceneId) {
        return state;
      }
      return { pings: [...state.pings, ping] };
    });
  },
  onRemoteSceneUpdate: (rawIncoming) => {
    useSceneStore.setState((state) => {
      if (state.campaignId !== rawIncoming.campaignId) {
        return state;
      }
      const incomingScene =
        isSupabaseSession() && currentRole() === "gm"
          ? preserveLocalHiddenTokens(
              rawIncoming,
              state.scenes.find((s) => s.id === rawIncoming.id),
            )
          : rawIncoming;
      const exists = state.scenes.some((s) => s.id === incomingScene.id);
      const nextScenes = exists
        ? state.scenes.map((s) =>
            s.id === incomingScene.id ? incomingScene : s,
          )
        : [...state.scenes, incomingScene];
      saveCampaignScenes(incomingScene.campaignId, nextScenes);

      return {
        scenes: nextScenes,
        ephemeralTokenPositions:
          getTargetSceneId(state) === incomingScene.id
            ? {}
            : state.ephemeralTokenPositions,
      };
    });
  },
  onServerSceneRefresh: (scene) => {
    // Já é a versão do banco (RLS / camada oculta do Mestre): substitui sem
    // mesclar tokens ocultos locais, que poderiam ter sido apagados.
    useSceneStore.setState((state) => {
      if (state.campaignId !== scene.campaignId) {
        return state;
      }
      const exists = state.scenes.some((s) => s.id === scene.id);
      const nextScenes = exists
        ? state.scenes.map((s) => (s.id === scene.id ? scene : s))
        : [...state.scenes, scene];
      saveCampaignScenes(scene.campaignId, nextScenes);
      return {
        scenes: nextScenes,
        ephemeralTokenPositions:
          getTargetSceneId(state) === scene.id
            ? {}
            : state.ephemeralTokenPositions,
      };
    });
  },
  onRemoteSceneActivate: (sceneId) => {
    // Supabase: sempre relê a cena ativada (a cópia local pode estar velha).
    if (isSupabaseSession()) {
      fetchAndActivateScene(sceneId);
      return;
    }
    useSceneStore.setState((state) => {
      if (!state.campaignId || !state.scenes.some((s) => s.id === sceneId)) {
        return state;
      }
      saveCampaignActiveSceneId(state.campaignId, sceneId);
      return {
        activeSceneId: sceneId,
        viewingSceneId: null,
        selectedTokenId: null,
        ephemeralTokenPositions: {},
        remoteRulers: {},
        pings: [],
      };
    });
  },
  onRemoteSceneDelete: (sceneId) => {
    useSceneStore.setState((state) => {
      if (!state.campaignId) {
        return state;
      }
      const nextScenes = state.scenes.filter((s) => s.id !== sceneId);
      saveCampaignScenes(state.campaignId, nextScenes);
      const nextActive =
        state.activeSceneId === sceneId
          ? (nextScenes[0]?.id ?? null)
          : state.activeSceneId;
      const nextViewing =
        state.viewingSceneId === sceneId ? null : state.viewingSceneId;
      return {
        scenes: nextScenes,
        activeSceneId: nextActive,
        viewingSceneId: nextViewing,
      };
    });
  },
  getScenesSnapshot: () => {
    const s = useSceneStore.getState();
    return { scenes: s.scenes, activeSceneId: s.activeSceneId };
  },
  onApplyScenesSnapshot: (campaignId, scenes, activeSceneId) => {
    const resolvedActive =
      scenes.find((sc) => sc.id === activeSceneId)?.id ??
      scenes[0]?.id ??
      null;
    saveCampaignScenes(campaignId, scenes);
    if (resolvedActive) {
      saveCampaignActiveSceneId(campaignId, resolvedActive);
    }
    useSceneStore.setState((state) => {
      if (state.campaignId && state.campaignId !== campaignId) {
        return state;
      }
      return {
        campaignId,
        scenes,
        activeSceneId: resolvedActive,
        ephemeralTokenPositions: {},
      };
    });
  },
});
