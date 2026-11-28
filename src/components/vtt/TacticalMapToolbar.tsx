"use client";

import { type ChangeEvent, type FormEvent, useRef, useState } from "react";
import {
  Check,
  CloudFog,
  Compass,
  Eye,
  EyeOff,
  Grid3x3,
  Hand,
  ImagePlus,
  Layers,
  MousePointer,
  Plus,
  Radio,
  RotateCcw,
  Ruler,
  Shapes,
  Sparkles,
  Swords,
  Trash2,
  UserPlus,
  WandSparkles,
  X,
} from "lucide-react";
import { formatDistance, type AreaShapeKind } from "@/engine";
import { uploadCompressedWebPAsset } from "@/lib/media";
import { cn } from "@/lib/utils";
import {
  useCharacterStore,
  useCombatStore,
  usePreferencesStore,
  useRoomStore,
  useSceneStore,
  type MapTool,
} from "@/store";
import type { SceneBackdropTheme, TokenDisposition } from "@/types";

export interface CameraTransform {
  x: number;
  y: number;
  scale: number;
}

interface TacticalMapToolbarProps {
  camera: CameraTransform;
  onResetCamera: () => void;
  polygonVertexCount: number;
  onFinishPolygon: () => void;
  onCancelPolygon: () => void;
}

const AREA_KINDS: readonly AreaShapeKind[] = [
  "Sphere",
  "Emanation",
  "Cone",
  "Cube",
  "Line",
];

const BACKDROP_LABELS: Readonly<Record<SceneBackdropTheme, string>> = {
  crypt: "Cripta de Pedra",
  forest: "Floresta Noturna",
  arcane: "Santuário Arcano",
  tavern: "Taverna Rústica",
};

export function TacticalMapToolbar({
  camera,
  onResetCamera,
  polygonVertexCount,
  onFinishPolygon,
  onCancelPolygon,
}: TacticalMapToolbarProps) {
  const distanceUnit = usePreferencesStore((state) => state.distanceUnit);
  const self = useRoomStore((state) => state.self);
  const isGm = self?.role === "gm";

  const characters = useCharacterStore((state) => state.characters);
  const openSheet = useCharacterStore((state) => state.openSheet);

  const encounter = useCombatStore((state) => state.encounter);
  const isTurnOrderOpen = useCombatStore((state) => state.isTurnOrderOpen);
  const toggleTurnOrder = useCombatStore((state) => state.toggleTurnOrder);

  const scenes = useSceneStore((state) => state.scenes);
  const activeSceneId = useSceneStore((state) => state.activeSceneId);
  const activeTool = useSceneStore((state) => state.activeTool);
  const selectedTokenId = useSceneStore((state) => state.selectedTokenId);
  const distanceMode = useSceneStore((state) => state.distanceMode);
  const templateDraft = useSceneStore((state) => state.templateDraft);
  const pendingSpellAreaPrompt = useSceneStore(
    (state) => state.pendingSpellAreaPrompt,
  );
  const fogBrushRadiusFeet = useSceneStore((state) => state.fogBrushRadiusFeet);

  const setActiveTool = useSceneStore((state) => state.setActiveTool);
  const setSelectedTokenId = useSceneStore((state) => state.setSelectedTokenId);
  const setDistanceMode = useSceneStore((state) => state.setDistanceMode);
  const setTemplateDraft = useSceneStore((state) => state.setTemplateDraft);
  const cancelSpellAreaPrompt = useSceneStore(
    (state) => state.cancelSpellAreaPrompt,
  );
  const setFogBrushRadiusFeet = useSceneStore(
    (state) => state.setFogBrushRadiusFeet,
  );
  const activateScene = useSceneStore((state) => state.activateScene);
  const createScene = useSceneStore((state) => state.createScene);
  const deleteScene = useSceneStore((state) => state.deleteScene);
  const updateActiveScene = useSceneStore((state) => state.updateActiveScene);
  const setSceneMapImage = useSceneStore((state) => state.setSceneMapImage);
  const setSceneBackdropTheme = useSceneStore(
    (state) => state.setSceneBackdropTheme,
  );
  const addTokenFromCharacter = useSceneStore(
    (state) => state.addTokenFromCharacter,
  );
  const addCustomToken = useSceneStore((state) => state.addCustomToken);
  const toggleTokenHidden = useSceneStore((state) => state.toggleTokenHidden);
  const removeToken = useSceneStore((state) => state.removeToken);
  const attachEmanationToToken = useSceneStore(
    (state) => state.attachEmanationToToken,
  );
  const removeAreaTemplate = useSceneStore((state) => state.removeAreaTemplate);
  const setFogEnabled = useSceneStore((state) => state.setFogEnabled);
  const coverAllFog = useSceneStore((state) => state.coverAllFog);
  const revealAllFog = useSceneStore((state) => state.revealAllFog);

  const [openPopover, setOpenPopover] = useState<
    "scenes" | "grid" | "tokens" | "fog" | "templates" | null
  >(null);
  const [uploadingMap, setUploadingMap] = useState(false);
  const [newSceneName, setNewSceneName] = useState("");

  // Estado de criação de token avulso (Monstro / NPC — exclusivo do Mestre)
  const [npcName, setNpcName] = useState("Esqueleto Guerreiro");
  const [npcSizeFeet, setNpcSizeFeet] = useState(5);
  const [npcHp, setNpcHp] = useState(26);
  const [npcDisposition, setNpcDisposition] =
    useState<TokenDisposition>("hostile");
  const [npcHidden, setNpcHidden] = useState(false);
  const [npcAvatarFile, setNpcAvatarFile] = useState<File | null>(null);
  const [creatingNpc, setCreatingNpc] = useState(false);

  const mapInputRef = useRef<HTMLInputElement | null>(null);

  const activeScene =
    scenes.find((s) => s.id === activeSceneId) ?? scenes[0] ?? null;

  const selectedToken =
    activeScene?.tokensState.tokens.find((t) => t.id === selectedTokenId) ??
    null;

  const toggleMenu = (
    menu: "scenes" | "grid" | "tokens" | "fog" | "templates",
  ) => {
    setOpenPopover((prev) => (prev === menu ? null : menu));
  };

  const handleMapFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    setUploadingMap(true);
    try {
      const refUrl = await uploadCompressedWebPAsset(file, "map");
      setSceneMapImage(refUrl);
    } finally {
      setUploadingMap(false);
      event.target.value = "";
    }
  };

  const handleCreateScene = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    createScene(newSceneName || "Nova Cena");
    setNewSceneName("");
  };

  const handleAddNpcToken = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isGm) {
      return;
    }
    setCreatingNpc(true);
    try {
      let avatarUrl: string | null = null;
      if (npcAvatarFile) {
        avatarUrl = await uploadCompressedWebPAsset(npcAvatarFile, "token");
      }
      addCustomToken({
        name: npcName,
        sizeFeet: npcSizeFeet,
        hpMax: npcHp,
        disposition: npcDisposition,
        color:
          npcDisposition === "hostile"
            ? "#ef4444"
            : npcDisposition === "ally"
              ? "#10b981"
              : "#f59e0b",
        hiddenFromPlayers: npcHidden,
        avatarUrl,
      });
      setNpcAvatarFile(null);
    } finally {
      setCreatingNpc(false);
    }
  };

  const baseTools: ReadonlyArray<{
    id: MapTool;
    label: string;
    icon: typeof MousePointer;
  }> = [
    { id: "select", label: "Mover", icon: MousePointer },
    { id: "pan", label: "Mão", icon: Hand },
    { id: "ruler", label: "Régua", icon: Ruler },
    { id: "ping", label: "Ping", icon: Radio },
  ];

  return (
    <div className="relative z-30 shrink-0">
      {/* Barra Principal de Ferramentas Táticas (altura compacta fixa) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-slate-950/90 px-2.5 py-1.5 shadow-lg backdrop-blur-md">
        {/* Ferramentas de Interação */}
        <div className="flex flex-wrap items-center gap-1">
          {/* Botão mostrar/recolher Turn Order (Estilo Roll20) */}
          <button
            type="button"
            onClick={toggleTurnOrder}
            title="Mostrar ou recolher janela flutuante de Ordem de Iniciativa (Turn Order)"
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors",
              isTurnOrderOpen
                ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50"
                : encounter.active
                  ? "border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                  : "text-slate-300 hover:bg-slate-800/90 hover:text-slate-100",
            )}
          >
            <Swords className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            <span>Iniciativa</span>
            {encounter.active && (
              <span className="rounded bg-amber-500/25 px-1.5 py-0.2 font-mono text-[10px] font-extrabold text-amber-200">
                R{encounter.round}
              </span>
            )}
          </button>

          <span className="mx-0.5 h-4 w-px bg-slate-800" />

          {baseTools.map((tool) => {
            const Icon = tool.icon;
            const active = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => {
                  setActiveTool(tool.id);
                  setOpenPopover(null);
                }}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors",
                  active
                    ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50"
                    : "text-slate-300 hover:bg-slate-800/90 hover:text-slate-100",
                )}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tool.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              setActiveTool("template");
              toggleMenu("templates");
            }}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors",
              activeTool === "template" || openPopover === "templates"
                ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50"
                : "text-slate-300 hover:bg-slate-800/90 hover:text-slate-100",
            )}
          >
            <Shapes className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Áreas 5.5e</span>
          </button>

          {/* Menu Tokens disponível para Jogadores (Personagens) e Mestre (Personagens + Monstros) */}
          <button
            type="button"
            onClick={() => toggleMenu("tokens")}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors",
              openPopover === "tokens"
                ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50"
                : "text-slate-300 hover:bg-slate-800/90",
            )}
          >
            <UserPlus className="h-3.5 w-3.5 text-emerald-400" />
            <span>Tokens</span>
          </button>

          {/* Menus Exclusivos do Mestre */}
          {isGm && (
            <>
              <span className="mx-0.5 h-4 w-px bg-slate-800" />

              <button
                type="button"
                onClick={() => toggleMenu("scenes")}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors",
                  openPopover === "scenes"
                    ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50"
                    : "text-slate-300 hover:bg-slate-800/90",
                )}
              >
                <Layers className="h-3.5 w-3.5 text-amber-400" />
                <span>Cenas</span>
              </button>

              <button
                type="button"
                onClick={() => toggleMenu("grid")}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors",
                  openPopover === "grid" || activeTool === "calibrate3x3"
                    ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50"
                    : "text-slate-300 hover:bg-slate-800/90",
                )}
              >
                <Grid3x3 className="h-3.5 w-3.5 text-sky-400" />
                <span>Grid</span>
              </button>

              <button
                type="button"
                onClick={() => toggleMenu("fog")}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors",
                  openPopover === "fog" || activeTool.startsWith("fog_")
                    ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50"
                    : "text-slate-300 hover:bg-slate-800/90",
                )}
              >
                <CloudFog className="h-3.5 w-3.5 text-purple-400" />
                <span>Névoa</span>
              </button>
            </>
          )}
        </div>

        {/* Indicador da Cena + Câmera */}
        <div className="flex items-center gap-2 text-xs">
          <span className="hidden items-center gap-1 text-slate-400 sm:inline-flex">
            <Compass className="h-3.5 w-3.5 text-amber-400" />
            <strong className="text-slate-200">{activeScene?.name}</strong>
          </span>

          <button
            type="button"
            onClick={() =>
              setDistanceMode(
                distanceMode === "grid_5ft" ? "euclidean" : "grid_5ft",
              )
            }
            title="Alternar métrica da régua entre Grade 5 ft (Chebyshev) e Euclidiana"
            className="cursor-pointer rounded-md border border-slate-800 bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-300 hover:border-slate-700"
          >
            {distanceMode === "grid_5ft" ? "Grade 5ft" : "Euclid."}
          </button>

          <button
            type="button"
            onClick={onResetCamera}
            title="Resetar zoom e centralização da câmera"
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-300 hover:border-slate-700 hover:text-slate-100"
          >
            <RotateCcw className="h-3 w-3" />
            {Math.round(camera.scale * 100)}%
          </button>
        </div>
      </div>

      {/* Camada Flutuante (`position: absolute`): Popovers e Banners sem empurrar o Canvas! */}
      <div className="pointer-events-none absolute top-full right-0 left-0 z-30 mt-1.5 flex flex-col gap-1.5">
        {/* Banner automático ao conjurar magia de área no mapa (Sphere, Cone, Cube, Line) */}
        {pendingSpellAreaPrompt && activeTool === "template" && (
          <div
            role="status"
            className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/60 bg-slate-950/95 px-3.5 py-2 text-xs text-amber-100 shadow-2xl backdrop-blur-md"
          >
            <div className="flex flex-wrap items-center gap-2">
              <WandSparkles
                className="h-4 w-4 text-amber-400"
                aria-hidden="true"
              />
              <span>
                Clique no grid para posicionar a área de{" "}
                <strong className="text-amber-300">
                  {pendingSpellAreaPrompt}
                </strong>{" "}
                <span className="font-mono text-[11px] text-slate-300">
                  ({templateDraft.kind} ·{" "}
                  {formatDistance(templateDraft.sizeFeet, distanceUnit)})
                </span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(templateDraft.kind === "Cone" ||
                templateDraft.kind === "Line" ||
                templateDraft.kind === "Cube") && (
                <label className="flex items-center gap-1.5">
                  <span className="text-slate-300">Direção:</span>
                  <input
                    type="range"
                    min={0}
                    max={345}
                    step={15}
                    value={templateDraft.rotationDeg}
                    onChange={(e) =>
                      setTemplateDraft({ rotationDeg: Number(e.target.value) })
                    }
                    className="w-24 accent-amber-400"
                  />
                  <span className="w-9 font-mono text-amber-300">
                    {templateDraft.rotationDeg}°
                  </span>
                </label>
              )}

              <button
                type="button"
                onClick={cancelSpellAreaPrompt}
                className="cursor-pointer rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-semibold text-slate-200 hover:bg-slate-800"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {/* Barra contextual de Polígono de Fog quando em desenho */}
        {activeTool === "fog_polygon" && (
          <div className="pointer-events-auto flex items-center justify-between rounded-xl border border-purple-500/50 bg-slate-950/95 px-3.5 py-2 text-xs text-purple-200 shadow-2xl backdrop-blur-md">
            <span>
              Clique no mapa para marcar os vértices da área a revelar (
              <strong>{polygonVertexCount}</strong> vértices marcados).
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={polygonVertexCount < 3}
                onClick={onFinishPolygon}
                className="cursor-pointer rounded bg-purple-500 px-2.5 py-1 font-bold text-slate-950 disabled:opacity-40"
              >
                Revelar Polígono
              </button>
              <button
                type="button"
                onClick={onCancelPolygon}
                className="cursor-pointer rounded border border-purple-400/40 px-2 py-1 text-purple-200"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {/* Barra contextual quando Calibrador 3x3 está ativo */}
        {activeTool === "calibrate3x3" && (
          <div className="pointer-events-auto flex items-center justify-between rounded-xl border border-sky-500/50 bg-slate-950/95 px-3.5 py-2 text-xs text-sky-200 shadow-2xl backdrop-blur-md">
            <span>
              <strong>Calibrar Grid 3x3:</strong> arraste um retângulo cobrindo
              exatamente <strong>3x3 quadrados</strong> da arte do mapa para
              alinhar escala e offset automaticamente.
            </span>
            <button
              type="button"
              onClick={() => setActiveTool("select")}
              className="cursor-pointer rounded border border-sky-400/40 px-2 py-0.5 text-sky-200"
            >
              Cancelar
            </button>
          </div>
        )}

        {/* Barra contextual compacta de Token Selecionado (flutuante à direita para não cobrir o Turn Order) */}
        {selectedToken && !openPopover && (
          <div className="pointer-events-auto ml-auto flex max-w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-700/90 bg-slate-950/92 px-3 py-1.5 text-xs shadow-2xl backdrop-blur-md">
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: selectedToken.color }}
              />
              <strong>{selectedToken.name}</strong>
              <span className="font-mono text-[11px] text-slate-400">
                ({formatDistance(selectedToken.sizeFeet, distanceUnit)})
              </span>
              {selectedToken.hiddenFromPlayers && (
                <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-purple-300">
                  Invisível p/ Jogadores
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {selectedToken.characterId && (
                <button
                  type="button"
                  onClick={() => openSheet(selectedToken.characterId!)}
                  className="cursor-pointer rounded bg-amber-500/20 px-2 py-1 font-semibold text-amber-200 hover:bg-amber-500/30"
                >
                  Abrir Ficha
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  attachEmanationToToken(
                    selectedToken.id,
                    15,
                    `Emanation (${selectedToken.name})`,
                    selectedToken.color,
                  )
                }
                className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-slate-200 hover:bg-slate-700"
              >
                <Sparkles className="h-3 w-3 text-amber-400" />
                Emanation ({formatDistance(15, distanceUnit)})
              </button>

              {isGm && (
                <button
                  type="button"
                  onClick={() => toggleTokenHidden(selectedToken.id)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-slate-200 hover:bg-slate-700"
                >
                  {selectedToken.hiddenFromPlayers ? (
                    <>
                      <Eye className="h-3 w-3 text-emerald-400" />
                      Revelar Token
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-3 w-3 text-purple-400" />
                      Ocultar
                    </>
                  )}
                </button>
              )}

              {(isGm || Boolean(selectedToken.characterId)) && (
                <button
                  type="button"
                  onClick={() => removeToken(selectedToken.id)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-rose-200 hover:bg-rose-500/25"
                >
                  <Trash2 className="h-3 w-3" />
                  Remover
                </button>
              )}

              <button
                type="button"
                onClick={() => setSelectedTokenId(null)}
                aria-label="Desmarcar token"
                className="cursor-pointer p-1 text-slate-400 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* POPOVER: Áreas de Efeito D&D 5.5e */}
        {openPopover === "templates" && activeScene && (
          <div className="pointer-events-auto space-y-3 rounded-xl border border-slate-700/90 bg-slate-950/95 p-3.5 text-xs shadow-2xl backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-2">
              {AREA_KINDS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => {
                    setActiveTool("template");
                    setTemplateDraft({
                      kind,
                      label: kind,
                      casterCharacterId: null,
                      concentrationLinked: false,
                    });
                  }}
                  className={cn(
                    "cursor-pointer rounded-lg border px-2.5 py-1 font-mono font-semibold",
                    templateDraft.kind === kind
                      ? "border-amber-400 bg-amber-500/20 text-amber-200"
                      : "border-slate-800 bg-slate-900 text-slate-300",
                  )}
                >
                  {kind}
                </button>
              ))}

              <label className="flex items-center gap-1.5">
                <span className="text-slate-400">Tamanho:</span>
                <select
                  value={templateDraft.sizeFeet}
                  onChange={(e) =>
                    setTemplateDraft({ sizeFeet: Number(e.target.value) })
                  }
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-amber-300"
                >
                  {[5, 10, 15, 20, 30, 60].map((ft) => (
                    <option key={ft} value={ft}>
                      {formatDistance(ft, distanceUnit)}
                    </option>
                  ))}
                </select>
              </label>

              {(templateDraft.kind === "Cone" ||
                templateDraft.kind === "Line" ||
                templateDraft.kind === "Cube") && (
                <label className="flex items-center gap-1.5">
                  <span className="text-slate-400">Direção:</span>
                  <input
                    type="range"
                    min={0}
                    max={345}
                    step={15}
                    value={templateDraft.rotationDeg}
                    onChange={(e) =>
                      setTemplateDraft({ rotationDeg: Number(e.target.value) })
                    }
                    className="w-24 accent-amber-400"
                  />
                  <span className="w-9 font-mono text-slate-300">
                    {templateDraft.rotationDeg}°
                  </span>
                </label>
              )}

              <input
                type="color"
                value={templateDraft.color}
                onChange={(e) => setTemplateDraft({ color: e.target.value })}
                title="Cor do template de área"
                className="h-6 w-8 cursor-pointer rounded border border-slate-700 bg-slate-900"
              />

              <button
                type="button"
                onClick={() => setOpenPopover(null)}
                className="ml-auto cursor-pointer p-1 text-slate-400 hover:text-slate-200"
                aria-label="Fechar menu de áreas"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-[11px] text-slate-400">
              Clique no mapa para fixar o template ({templateDraft.kind} ·{" "}
              {formatDistance(templateDraft.sizeFeet, distanceUnit)}). Para{" "}
              <strong>Emanation</strong> acoplada, clique diretamente sobre um
              token!
            </p>

            {(activeScene.tokensState.templates ?? []).length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800 pt-2">
                <span className="text-[11px] text-slate-400">Ativos:</span>
                {(activeScene.tokensState.templates ?? []).map((tpl) => (
                  <span
                    key={tpl.id}
                    className="inline-flex items-center gap-1 rounded border border-slate-800 bg-slate-900 px-2 py-0.5 text-[11px]"
                  >
                    <span>
                      {tpl.label ?? tpl.kind} (
                      {formatDistance(tpl.sizeFeet, distanceUnit)})
                    </span>
                    <button
                      type="button"
                      onClick={() => removeAreaTemplate(tpl.id)}
                      className="cursor-pointer text-slate-400 hover:text-rose-300"
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* POPOVER: Tokens (Personagens para todos; Monstros/NPCs exclusivos do Mestre) */}
        {openPopover === "tokens" && activeScene && (
          <div className="pointer-events-auto space-y-3 rounded-xl border border-slate-700/90 bg-slate-950/95 p-3.5 text-xs shadow-2xl backdrop-blur-md">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="mb-1.5 block font-semibold text-slate-200">
                  Colocar / Selecionar Personagem da Campanha na Cena:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {characters.map((ch) => {
                    const alreadyPlaced = activeScene.tokensState.tokens.some(
                      (t) => t.characterId === ch.id,
                    );
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          addTokenFromCharacter(ch);
                          setOpenPopover(null);
                        }}
                        title={
                          alreadyPlaced
                            ? "Já está na cena — clique para selecionar e centralizar"
                            : "Colocar token deste personagem na cena ativa"
                        }
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold transition-colors",
                          alreadyPlaced
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                            : "border-amber-500/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20",
                        )}
                      >
                        {alreadyPlaced ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Plus className="h-3 w-3" />
                        )}
                        <span>{ch.sheet.name}</span>
                        {alreadyPlaced && (
                          <span className="text-[10px] opacity-80">
                            (no mapa)
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setOpenPopover(null)}
                className="cursor-pointer p-1 text-slate-400 hover:text-slate-200"
                aria-label="Fechar menu de tokens"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isGm && (
              <form
                onSubmit={handleAddNpcToken}
                className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-2.5"
              >
                <span className="text-[11px] font-semibold text-slate-400">
                  [Mestre] Monstro/NPC:
                </span>
                <input
                  type="text"
                  value={npcName}
                  onChange={(e) => setNpcName(e.target.value)}
                  placeholder="Nome do Monstro/NPC"
                  className="w-40 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                />
                <select
                  value={npcSizeFeet}
                  onChange={(e) => setNpcSizeFeet(Number(e.target.value))}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-200"
                >
                  <option value={5}>
                    Médio ({formatDistance(5, distanceUnit)})
                  </option>
                  <option value={10}>
                    Grande ({formatDistance(10, distanceUnit)})
                  </option>
                  <option value={15}>
                    Enorme ({formatDistance(15, distanceUnit)})
                  </option>
                  <option value={20}>
                    Imenso ({formatDistance(20, distanceUnit)})
                  </option>
                </select>
                <input
                  type="number"
                  min={1}
                  value={npcHp}
                  onChange={(e) => setNpcHp(Number(e.target.value) || 10)}
                  title="PV Máximos"
                  className="w-16 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-200"
                />
                <select
                  value={npcDisposition}
                  onChange={(e) =>
                    setNpcDisposition(e.target.value as TokenDisposition)
                  }
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
                >
                  <option value="hostile">Hostil</option>
                  <option value="neutral">Neutro</option>
                  <option value="ally">Aliado</option>
                </select>
                <label className="inline-flex items-center gap-1 text-slate-300">
                  <input
                    type="checkbox"
                    checked={npcHidden}
                    onChange={(e) => setNpcHidden(e.target.checked)}
                  />
                  Oculto
                </label>
                <label className="cursor-pointer rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300 hover:border-slate-600">
                  <span>{npcAvatarFile ? "Avatar OK" : "Avatar WebP"}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) =>
                      setNpcAvatarFile(e.target.files?.[0] ?? null)
                    }
                    className="hidden"
                  />
                </label>
                <button
                  type="submit"
                  disabled={creatingNpc}
                  className="cursor-pointer rounded-lg bg-emerald-500 px-3 py-1 font-bold text-slate-950"
                >
                  {creatingNpc ? "..." : "+ Adicionar"}
                </button>
              </form>
            )}
          </div>
        )}

        {/* POPOVER MESTRE: Cenas & Upload WebP */}
        {isGm && openPopover === "scenes" && activeScene && (
          <div className="pointer-events-auto space-y-3 rounded-xl border border-slate-700/90 bg-slate-950/95 p-3.5 text-xs shadow-2xl backdrop-blur-md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {scenes.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => activateScene(sc.id)}
                    className={cn(
                      "cursor-pointer rounded-lg border px-2.5 py-1 font-semibold",
                      sc.id === activeScene.id
                        ? "border-amber-400 bg-amber-500/20 text-amber-200"
                        : "border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800",
                    )}
                  >
                    {sc.name}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {scenes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => deleteScene(activeScene.id)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-rose-200"
                  >
                    <Trash2 className="h-3 w-3" />
                    Excluir Cena
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpenPopover(null)}
                  className="cursor-pointer p-1 text-slate-400 hover:text-slate-200"
                  aria-label="Fechar menu de cenas"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-2.5">
              <button
                type="button"
                disabled={uploadingMap}
                onClick={() => mapInputRef.current?.click()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-200 hover:bg-amber-500/25"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                {uploadingMap
                  ? "Comprimindo WebP..."
                  : "Upload Mapa (WebP <= 2560px)"}
              </button>
              <input
                ref={mapInputRef}
                type="file"
                accept="image/*"
                onChange={handleMapFileUpload}
                className="hidden"
              />

              {activeScene.mapImageUrl && (
                <button
                  type="button"
                  onClick={() => setSceneMapImage(null)}
                  className="cursor-pointer rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-300 hover:text-rose-300"
                >
                  Usar Fundo Procedural
                </button>
              )}

              <label className="flex items-center gap-1.5">
                <span className="text-slate-400">Ambiente:</span>
                <select
                  value={activeScene.tokensState.backdropTheme ?? "crypt"}
                  onChange={(e) =>
                    setSceneBackdropTheme(e.target.value as SceneBackdropTheme)
                  }
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
                >
                  {Object.entries(BACKDROP_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </label>

              <form
                onSubmit={handleCreateScene}
                className="ml-auto flex items-center gap-1.5"
              >
                <input
                  type="text"
                  placeholder="Nome da nova cena..."
                  value={newSceneName}
                  onChange={(e) => setNewSceneName(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-100"
                />
                <button
                  type="submit"
                  className="inline-flex cursor-pointer items-center gap-1 rounded bg-emerald-500 px-2.5 py-1 font-bold text-slate-950"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Criar
                </button>
              </form>
            </div>
          </div>
        )}

        {/* POPOVER MESTRE: Configuração da Grade & Calibrador 3x3 */}
        {isGm && openPopover === "grid" && activeScene && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-xl border border-slate-700/90 bg-slate-950/95 p-3.5 text-xs shadow-2xl backdrop-blur-md">
            <label className="flex items-center gap-1.5">
              <span className="text-slate-400">Quadrado (px):</span>
              <input
                type="number"
                min={16}
                max={256}
                value={activeScene.gridSizePx}
                onChange={(e) =>
                  updateActiveScene((sc) => ({
                    ...sc,
                    gridSizePx: Math.max(16, Number(e.target.value) || 52),
                  }))
                }
                className="w-16 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-amber-300"
              />
            </label>

            <label className="flex items-center gap-1.5">
              <span className="text-slate-400">Offset X:</span>
              <input
                type="number"
                value={activeScene.gridOffsetX}
                onChange={(e) =>
                  updateActiveScene((sc) => ({
                    ...sc,
                    gridOffsetX: Number(e.target.value) || 0,
                  }))
                }
                className="w-14 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-200"
              />
            </label>

            <label className="flex items-center gap-1.5">
              <span className="text-slate-400">Offset Y:</span>
              <input
                type="number"
                value={activeScene.gridOffsetY}
                onChange={(e) =>
                  updateActiveScene((sc) => ({
                    ...sc,
                    gridOffsetY: Number(e.target.value) || 0,
                  }))
                }
                className="w-14 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-200"
              />
            </label>

            <label className="flex items-center gap-1.5">
              <span className="text-slate-400">Opacidade:</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={activeScene.tokensState.gridOpacity ?? 0.35}
                onChange={(e) =>
                  updateActiveScene((sc) => ({
                    ...sc,
                    tokensState: {
                      ...sc.tokensState,
                      gridOpacity: Number(e.target.value),
                    },
                  }))
                }
                className="w-20 accent-sky-400"
              />
            </label>

            <button
              type="button"
              onClick={() => {
                setActiveTool("calibrate3x3");
                setOpenPopover(null);
              }}
              className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-bold text-sky-200 hover:bg-sky-500/25"
            >
              <Grid3x3 className="h-3.5 w-3.5" />
              Calibrar Grid 3x3
            </button>

            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              className="cursor-pointer p-1 text-slate-400 hover:text-slate-200"
              aria-label="Fechar menu de grid"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* POPOVER MESTRE: Fog of War (Névoa de Guerra) */}
        {isGm && openPopover === "fog" && activeScene && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl border border-slate-700/90 bg-slate-950/95 p-3.5 text-xs shadow-2xl backdrop-blur-md">
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-semibold text-slate-200">
              <input
                type="checkbox"
                checked={activeScene.fogState.enabled}
                onChange={(e) => setFogEnabled(e.target.checked)}
                className="accent-purple-400"
              />
              Névoa Ativa
            </label>

            <button
              type="button"
              onClick={coverAllFog}
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-semibold text-slate-200 hover:bg-slate-800"
            >
              Cobrir Tudo
            </button>

            <button
              type="button"
              onClick={revealAllFog}
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-semibold text-slate-200 hover:bg-slate-800"
            >
              Revelar Tudo
            </button>

            <span className="mx-1 h-4 w-px bg-slate-800" />

            {(
              [
                { id: "fog_reveal_rect", label: "Revelar Retângulo" },
                { id: "fog_cover_rect", label: "Esconder Retângulo" },
                { id: "fog_polygon", label: "Revelar Polígono" },
                { id: "fog_brush", label: "Pincel Circular" },
              ] as const
            ).map((ftool) => (
              <button
                key={ftool.id}
                type="button"
                onClick={() => setActiveTool(ftool.id)}
                className={cn(
                  "cursor-pointer rounded-lg border px-2.5 py-1.5 font-semibold",
                  activeTool === ftool.id
                    ? "border-purple-400 bg-purple-500/25 text-purple-200"
                    : "border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800",
                )}
              >
                {ftool.label}
              </button>
            ))}

            {activeTool === "fog_brush" && (
              <label className="flex items-center gap-1.5">
                <span className="text-slate-400">Raio:</span>
                <select
                  value={fogBrushRadiusFeet}
                  onChange={(e) =>
                    setFogBrushRadiusFeet(Number(e.target.value))
                  }
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-purple-300"
                >
                  {[10, 15, 20, 30].map((r) => (
                    <option key={r} value={r}>
                      {formatDistance(r, distanceUnit)}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              className="ml-auto cursor-pointer p-1 text-slate-400 hover:text-slate-200"
              aria-label="Fechar menu de névoa"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
