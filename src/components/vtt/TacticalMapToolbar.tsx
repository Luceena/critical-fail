"use client";

import {
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ArrowUpRight,
  Check,
  CloudFog,
  Eraser,
  Grid3x3,
  Hand,
  ImagePlus,
  Keyboard,
  Layers,
  MousePointer,
  PenTool,
  Plus,
  Radio,
  Redo2,
  Ruler,
  Shapes,
  Swords,
  Trash2,
  Type,
  Undo2,
  UserPlus,
  WandSparkles,
  X,
} from "lucide-react";
import { formatDistance, type AreaShapeKind } from "@/engine";
import { uploadCompressedWebPAsset } from "@/lib/media";
import { cn } from "@/lib/utils";
import {
  selectViewedScene,
  useCombatStore,
  usePreferencesStore,
  useRoomStore,
  useSceneStore,
  useVisibleCharacters,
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

function RailButton({
  label,
  shortcut,
  pressed,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <div className="group relative">
      <button
        type="button"
        onClick={onClick}
        aria-pressed={pressed}
        aria-label={shortcut ? `${label} (${shortcut})` : label}
        aria-keyshortcuts={shortcut}
        className="tool-btn"
      >
        {children}
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute top-1/2 left-[54px] z-40 hidden -translate-y-1/2 items-center gap-2 rounded-sm bg-[#e8d9b4] px-2.5 py-1.5 text-xs font-bold whitespace-nowrap text-[#1a1410] shadow-lg group-hover:flex group-focus-within:flex"
      >
        {label}
        {shortcut && <kbd className="font-sans opacity-60">{shortcut}</kbd>}
      </span>
    </div>
  );
}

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

  // Jogador no Supabase só coloca na cena as próprias fichas.
  const { characters } = useVisibleCharacters();

  const encounter = useCombatStore((state) => state.encounter);
  const isTurnOrderOpen = useCombatStore((state) => state.isTurnOrderOpen);
  const toggleTurnOrder = useCombatStore((state) => state.toggleTurnOrder);

  const scenes = useSceneStore((state) => state.scenes);
  const activeSceneId = useSceneStore((state) => state.activeSceneId);
  const viewingSceneId = useSceneStore((state) => state.viewingSceneId);
  const activeTool = useSceneStore((state) => state.activeTool);
  const distanceMode = useSceneStore((state) => state.distanceMode);
  const templateDraft = useSceneStore((state) => state.templateDraft);
  const drawingDraft = useSceneStore((state) => state.drawingDraft);
  const fogUndoStacks = useSceneStore((state) => state.fogUndoStacks);
  const fogRedoStacks = useSceneStore((state) => state.fogRedoStacks);
  const pendingSpellAreaPrompt = useSceneStore(
    (state) => state.pendingSpellAreaPrompt,
  );
  const fogBrushRadiusFeet = useSceneStore((state) => state.fogBrushRadiusFeet);

  const setActiveTool = useSceneStore((state) => state.setActiveTool);
  const setSelectedTokenId = useSceneStore((state) => state.setSelectedTokenId);
  const setDistanceMode = useSceneStore((state) => state.setDistanceMode);
  const setTemplateDraft = useSceneStore((state) => state.setTemplateDraft);
  const setDrawingDraft = useSceneStore((state) => state.setDrawingDraft);
  const cancelSpellAreaPrompt = useSceneStore(
    (state) => state.cancelSpellAreaPrompt,
  );
  const setFogBrushRadiusFeet = useSceneStore(
    (state) => state.setFogBrushRadiusFeet,
  );
  const previewScene = useSceneStore((state) => state.previewScene);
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
  const removeAreaTemplate = useSceneStore((state) => state.removeAreaTemplate);
  const clearMapDrawings = useSceneStore((state) => state.clearMapDrawings);
  const setFogEnabled = useSceneStore((state) => state.setFogEnabled);
  const coverAllFog = useSceneStore((state) => state.coverAllFog);
  const revealAllFog = useSceneStore((state) => state.revealAllFog);
  const undoFog = useSceneStore((state) => state.undoFog);
  const redoFog = useSceneStore((state) => state.redoFog);

  const [openPopover, setOpenPopover] = useState<
    "scenes" | "grid" | "tokens" | "fog" | "templates" | "draw" | "help" | null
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

  const activeScene = selectViewedScene(
    scenes,
    activeSceneId,
    viewingSceneId,
    isGm,
  );
  const canUndoFog = Boolean(
    activeScene && (fogUndoStacks[activeScene.id]?.length ?? 0) > 0,
  );
  const canRedoFog = Boolean(
    activeScene && (fogRedoStacks[activeScene.id]?.length ?? 0) > 0,
  );

  const toggleMenu = (
    menu: "scenes" | "grid" | "tokens" | "fog" | "templates" | "draw" | "help",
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

  type PopoverKey = "scenes" | "grid" | "tokens" | "fog" | "templates" | "draw" | "help";

  const baseTools: ReadonlyArray<{
    id: MapTool;
    label: string;
    shortcut: string;
    icon: typeof MousePointer;
  }> = [
    { id: "select", label: "Selecionar e mover", shortcut: "V", icon: MousePointer },
    { id: "pan", label: "Mover o mapa", shortcut: "H", icon: Hand },
    { id: "ruler", label: "Régua", shortcut: "R", icon: Ruler },
    { id: "ping", label: "Ping", shortcut: "P", icon: Radio },
  ];

  // Atalhos de teclado das ferramentas (ignorados enquanto se digita)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      const pick = (tool: MapTool) => {
        e.preventDefault();
        setActiveTool(tool);
        setOpenPopover(null);
      };
      const menu = (m: PopoverKey) => {
        e.preventDefault();
        setOpenPopover((prev) => (prev === m ? null : m));
      };
      switch (key) {
        case "v":
          pick("select");
          break;
        case "h":
          pick("pan");
          break;
        case "r":
          pick("ruler");
          break;
        case "p":
          pick("ping");
          break;
        case "a":
          e.preventDefault();
          setActiveTool("template");
          setOpenPopover((prev) => (prev === "templates" ? null : "templates"));
          break;
        case "d":
          e.preventDefault();
          if (!activeTool.startsWith("draw_")) {
            setActiveTool("draw_freehand");
          }
          setOpenPopover((prev) => (prev === "draw" ? null : "draw"));
          break;
        case "t":
          menu("tokens");
          break;
        case "i":
          e.preventDefault();
          toggleTurnOrder();
          break;
        case "?":
          menu("help");
          break;
        case "escape":
          setOpenPopover(null);
          setSelectedTokenId(null);
          if (activeTool !== "select") {
            setActiveTool("select");
          }
          break;
        default:
          if (isGm && key === "f") menu("fog");
          if (isGm && key === "g") menu("grid");
          if (isGm && key === "s") menu("scenes");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTool, isGm, setActiveTool, setSelectedTokenId, toggleTurnOrder]);

  return (
    <>
      {/* Trilho vertical de ferramentas (esquerda) */}
      <nav
        aria-label="Ferramentas do mapa"
        className="frame absolute top-1/2 left-4 z-30 flex -translate-y-1/2 flex-col gap-1 p-1.5"
      >
        {baseTools.map((tool) => {
          const Icon = tool.icon;
          return (
            <RailButton
              key={tool.id}
              label={tool.label}
              shortcut={tool.shortcut}
              pressed={activeTool === tool.id}
              onClick={() => {
                setActiveTool(tool.id);
                setOpenPopover(null);
              }}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
            </RailButton>
          );
        })}

        <RailButton
          label="Desenhar no mapa"
          shortcut="D"
          pressed={activeTool.startsWith("draw_") || openPopover === "draw"}
          onClick={() => {
            if (!activeTool.startsWith("draw_")) {
              setActiveTool("draw_freehand");
            }
            toggleMenu("draw");
          }}
        >
          <PenTool className="h-5 w-5" aria-hidden="true" />
        </RailButton>

        <RailButton
          label="Áreas de magia"
          shortcut="A"
          pressed={activeTool === "template" || openPopover === "templates"}
          onClick={() => {
            setActiveTool("template");
            toggleMenu("templates");
          }}
        >
          <Shapes className="h-5 w-5" aria-hidden="true" />
        </RailButton>

        <RailButton
          label="Tokens"
          shortcut="T"
          pressed={openPopover === "tokens"}
          onClick={() => toggleMenu("tokens")}
        >
          <UserPlus className="h-5 w-5" aria-hidden="true" />
        </RailButton>

        <RailButton
          label={encounter.active ? `Iniciativa · Rodada ${encounter.round}` : "Iniciativa"}
          shortcut="I"
          pressed={isTurnOrderOpen}
          onClick={toggleTurnOrder}
        >
          <Swords className="h-5 w-5" aria-hidden="true" />
        </RailButton>

        {isGm && (
          <>
            <span aria-hidden="true" className="mx-1.5 my-1 h-px bg-slate-700" />
            <RailButton
              label="Névoa de guerra"
              shortcut="F"
              pressed={openPopover === "fog" || activeTool.startsWith("fog_")}
              onClick={() => toggleMenu("fog")}
            >
              <CloudFog className="h-5 w-5" aria-hidden="true" />
            </RailButton>
            <RailButton
              label="Cenas e mapa"
              shortcut="S"
              pressed={openPopover === "scenes"}
              onClick={() => toggleMenu("scenes")}
            >
              <Layers className="h-5 w-5" aria-hidden="true" />
            </RailButton>
            <RailButton
              label="Grade"
              shortcut="G"
              pressed={openPopover === "grid" || activeTool === "calibrate3x3"}
              onClick={() => toggleMenu("grid")}
            >
              <Grid3x3 className="h-5 w-5" aria-hidden="true" />
            </RailButton>
          </>
        )}

        <span aria-hidden="true" className="mx-1.5 my-1 h-px bg-slate-700" />

        <button
          type="button"
          onClick={() =>
            setDistanceMode(distanceMode === "grid_5ft" ? "euclidean" : "grid_5ft")
          }
          title="Métrica da régua: Grade 5 ft (Chebyshev) ou Euclidiana"
          className="tool-btn h-8 text-[11px] font-bold"
        >
          {distanceMode === "grid_5ft" ? "5 ft" : "Euc."}
        </button>
        <button
          type="button"
          onClick={onResetCamera}
          title="Resetar zoom e câmera"
          className="tool-btn h-8 text-[11px] font-bold"
        >
          {Math.round(camera.scale * 100)}%
        </button>
        <RailButton
          label="Atalhos"
          shortcut="?"
          pressed={openPopover === "help"}
          onClick={() => toggleMenu("help")}
        >
          <Keyboard className="h-5 w-5" aria-hidden="true" />
        </RailButton>
      </nav>

      {/* Camada Flutuante (`position: absolute`): Popovers e Banners sem empurrar o Canvas! */}
      <div className="pointer-events-none absolute top-[84px] left-[84px] z-30 flex w-[min(640px,calc(100vw-120px))] flex-col items-start gap-1.5">
        {/* Banner automático ao conjurar magia de área no mapa (Sphere, Cone, Cube, Line) */}
        {pendingSpellAreaPrompt && activeTool === "template" && (
          <div
            role="status"
            className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 frame px-3.5 py-2 text-xs text-amber-100"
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
          <div className="pointer-events-auto flex items-center justify-between frame gap-3 px-3.5 py-2 text-xs text-purple-200">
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
          <div className="pointer-events-auto flex items-center justify-between frame gap-3 px-3.5 py-2 text-xs text-sky-200">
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

        {/* POPOVER: Áreas de Efeito D&D 5.5e */}
        {openPopover === "templates" && activeScene && (
          <div className="pointer-events-auto space-y-3 frame p-3.5 text-xs">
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
          <div className="pointer-events-auto space-y-3 frame p-3.5 text-xs">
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

        {/* POPOVER: Desenho Livre & Anotações */}
        {openPopover === "draw" && activeScene && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-2 frame p-3.5 text-xs">
            {(
              [
                { id: "draw_freehand", label: "Caneta", icon: PenTool },
                { id: "draw_arrow", label: "Seta", icon: ArrowUpRight },
                { id: "draw_text", label: "Texto", icon: Type },
                { id: "draw_eraser", label: "Borracha", icon: Eraser },
              ] as const
            ).map((dtool) => {
              const Icon = dtool.icon;
              return (
                <button
                  key={dtool.id}
                  type="button"
                  onClick={() => setActiveTool(dtool.id)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold",
                    activeTool === dtool.id
                      ? "border-amber-400 bg-amber-500/20 text-amber-200"
                      : "border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {dtool.label}
                </button>
              );
            })}

            <span className="mx-1 h-4 w-px bg-slate-800" />

            <div className="flex items-center gap-1" aria-label="Cor do desenho">
              {["#f59e0b", "#ef4444", "#38bdf8", "#10b981", "#c084fc", "#ece3d0"].map(
                (colorHex) => (
                  <button
                    key={colorHex}
                    type="button"
                    onClick={() => setDrawingDraft({ color: colorHex })}
                    aria-label={`Cor ${colorHex}`}
                    className={cn(
                      "h-5 w-5 cursor-pointer rounded-full border-2 transition",
                      drawingDraft.color === colorHex
                        ? "scale-110 border-white"
                        : "border-slate-700 opacity-80 hover:opacity-100",
                    )}
                    style={{ backgroundColor: colorHex }}
                  />
                ),
              )}
            </div>

            <div className="flex items-center gap-1">
              {(
                [
                  { px: 2, label: "Fina" },
                  { px: 4, label: "Média" },
                  { px: 7, label: "Grossa" },
                ] as const
              ).map((sw) => (
                <button
                  key={sw.px}
                  type="button"
                  onClick={() => setDrawingDraft({ strokeWidthPx: sw.px })}
                  className={cn(
                    "cursor-pointer rounded border px-2 py-1 font-semibold",
                    drawingDraft.strokeWidthPx === sw.px
                      ? "border-amber-400 bg-amber-500/20 text-amber-200"
                      : "border-slate-800 bg-slate-900 text-slate-300",
                  )}
                >
                  {sw.label}
                </button>
              ))}
            </div>

            {isGm && (activeScene.tokensState.drawings?.length ?? 0) > 0 && (
              <button
                type="button"
                onClick={clearMapDrawings}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1.5 font-semibold text-rose-200 hover:bg-rose-500/25"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Limpar Tudo
              </button>
            )}

            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              className="ml-auto cursor-pointer p-1 text-slate-400 hover:text-slate-200"
              aria-label="Fechar menu de desenho"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* POPOVER MESTRE: Cenas & Upload WebP */}
        {isGm && openPopover === "scenes" && activeScene && (
          <div className="pointer-events-auto space-y-3 frame p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {scenes.map((sc) => {
                  const isPublished = sc.id === activeSceneId;
                  const isViewed = sc.id === activeScene.id;
                  return (
                    <div
                      key={sc.id}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-lg border px-2 py-1",
                        isViewed
                          ? "border-amber-400 bg-amber-500/20 text-amber-200"
                          : "border-slate-800 bg-slate-900 text-slate-300",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => previewScene(sc.id)}
                        title="Pré-visualizar e editar cena sem puxar a mesa"
                        className="cursor-pointer font-semibold hover:text-amber-100"
                      >
                        {sc.name}
                      </button>
                      {isPublished ? (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          Mesa
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => activateScene(sc.id)}
                          title="Mover os jogadores para esta cena"
                          className="cursor-pointer rounded bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-bold text-amber-200 hover:bg-amber-500 hover:text-slate-950"
                        >
                          Mover Mesa
                        </button>
                      )}
                    </div>
                  );
                })}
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
          <div className="pointer-events-auto flex flex-wrap items-center gap-3 frame p-3.5 text-xs">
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
          <div className="pointer-events-auto flex flex-wrap items-center gap-2 frame p-3.5 text-xs">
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

            <button
              type="button"
              disabled={!canUndoFog}
              onClick={undoFog}
              title="Desfazer última ação na névoa (Ctrl+Z)"
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 font-semibold text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              Desfazer
            </button>

            <button
              type="button"
              disabled={!canRedoFog}
              onClick={redoFog}
              title="Refazer ação na névoa (Ctrl+Y)"
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 font-semibold text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
              Refazer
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

        {/* POPOVER: Atalhos de teclado */}
        {openPopover === "help" && (
          <div className="frame pointer-events-auto w-80 p-4 text-sm">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-100">
                Atalhos
              </h3>
              <button
                type="button"
                onClick={() => setOpenPopover(null)}
                className="cursor-pointer p-1 text-slate-400 hover:text-slate-200"
                aria-label="Fechar atalhos"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
              {[
                ["V · H · R · P", "Selecionar · Mão · Régua · Ping"],
                ["D · A · T · I", "Desenhar · Áreas · Tokens · Iniciativa"],
                ...(isGm
                  ? [
                      ["F · S · G", "Névoa · Cenas · Grade"],
                      ["Ctrl+Z / Ctrl+Y", "Desfazer / Refazer Névoa"],
                    ]
                  : []),
                ["W / Botão direito", "Marcar curva (waypoint) ao arrastar token"],
                ["Esc", "Desmarcar e voltar a Selecionar"],
                ["Roda do mouse", "Zoom"],
                ["Espaço / botão do meio", "Arrastar o mapa"],
                ["Botão direito", "Régua rápida"],
                ["Shift + clique", "Ping"],
                ["Alt ao arrastar", "Mover sem encaixar na grade"],
                ["Duplo clique no token", "Abrir ficha"],
              ].map(([k, v]) => (
                <div key={k} className="contents">
                  <dt>
                    <kbd className="rounded-sm border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-sans font-bold text-amber-300">
                      {k}
                    </kbd>
                  </dt>
                  <dd className="text-slate-300">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
    </>
  );
}
