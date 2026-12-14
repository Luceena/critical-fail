"use client";

import { type FormEvent, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Flame,
  Heart,
  HeartPulse,
  ListPlus,
  Ruler,
  Shield,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  CONDITIONS_55E,
  describeHealth,
  formatDistance,
  measureTokenGapFeet,
} from "@/engine";
import {
  dispositionFrameColor,
  initialsOf,
  temperColor,
} from "@/lib/ui/color";
import { cn } from "@/lib/utils";
import {
  isAllowed,
  selectViewedScene,
  useCharacterStore,
  useCombatStore,
  usePreferencesStore,
  useRoomStore,
  useSceneStore,
} from "@/store";

const DISPOSITION_LABEL = {
  ally: "Aliado",
  hostile: "Inimigo",
  neutral: "Neutro",
} as const;

function sizeLabel(sizeFeet: number): string {
  if (sizeFeet >= 20) return "Imenso";
  if (sizeFeet >= 15) return "Enorme";
  if (sizeFeet >= 10) return "Grande";
  return "Médio";
}

/**
 * Cartão do token selecionado: identidade, vida (descritiva para Jogadores olhando
 * inimigos), distância até o seu personagem, condições e ações rápidas.
 */
export function TargetCard() {
  const distanceUnit = usePreferencesStore((state) => state.distanceUnit);
  const self = useRoomStore((state) => state.self);
  const isGm = self?.role === "gm";

  const characters = useCharacterStore((state) => state.characters);
  const activeCharacterId = useCharacterStore(
    (state) => state.activeCharacterId,
  );
  const openSheet = useCharacterStore((state) => state.openSheet);

  const scenes = useSceneStore((state) => state.scenes);
  const activeSceneId = useSceneStore((state) => state.activeSceneId);
  const viewingSceneId = useSceneStore((state) => state.viewingSceneId);
  const selectedTokenId = useSceneStore((state) => state.selectedTokenId);
  const distanceMode = useSceneStore((state) => state.distanceMode);
  const setSelectedTokenId = useSceneStore((state) => state.setSelectedTokenId);
  const setTokenElevation = useSceneStore((state) => state.setTokenElevation);
  const toggleTokenHidden = useSceneStore((state) => state.toggleTokenHidden);
  const removeToken = useSceneStore((state) => state.removeToken);
  const attachEmanationToToken = useSceneStore(
    (state) => state.attachEmanationToToken,
  );

  const encounter = useCombatStore((state) => state.encounter);
  const addTokenToEncounter = useCombatStore(
    (state) => state.addTokenToEncounter,
  );
  const applyBatchVitalChange = useCombatStore(
    (state) => state.applyBatchVitalChange,
  );

  const [amount, setAmount] = useState("5");

  const activeScene = selectViewedScene(
    scenes,
    activeSceneId,
    viewingSceneId,
    isGm,
  );
  const token =
    activeScene?.tokensState.tokens.find((t) => t.id === selectedTokenId) ??
    null;

  if (!activeScene || !token || (token.hiddenFromPlayers && !isGm)) {
    return null;
  }

  const linkedChar = token.characterId
    ? characters.find((c) => c.id === token.characterId)
    : undefined;
  const hpCurrent = linkedChar ? linkedChar.sheet.hpCurrent : token.hpCurrent;
  const hpMax = linkedChar ? linkedChar.sheet.hpMax : token.hpMax;
  const hpTemp = linkedChar ? linkedChar.sheet.hpTemp : token.hpTemp;
  const isConcentrating = linkedChar
    ? linkedChar.sheet.isConcentrating
    : Boolean(token.isConcentrating);
  const concentrationName = linkedChar?.sheet.concentratingSpellName;
  const name = linkedChar ? linkedChar.sheet.name : token.name;
  const health = describeHealth(hpCurrent, hpMax);
  const showNumbers = isGm || token.disposition !== "hostile";
  const conditions = token.conditions ?? [];

  // Distância até o token do seu personagem (ou do personagem ativo da aba)
  const myCharacterId = activeCharacterId ?? characters[0]?.id ?? null;
  const myToken =
    myCharacterId && myCharacterId !== token.characterId
      ? activeScene.tokensState.tokens.find(
          (t) => t.characterId === myCharacterId,
        )
      : undefined;
  const myCharName = myToken
    ? (characters.find((c) => c.id === myToken.characterId)?.sheet.name ??
      myToken.name)
    : null;
  const tokenElevation = token.elevationFeet ?? 0;
  const myElevation = myToken?.elevationFeet ?? 0;
  const is3dGap = myToken ? tokenElevation !== myElevation : false;
  const gap = myToken
    ? measureTokenGapFeet(
        myToken.position,
        myToken.sizeFeet,
        token.position,
        token.sizeFeet,
        distanceMode,
        myElevation,
        tokenElevation,
      )
    : null;
  const canEditElevation = isAllowed({ kind: "set_token_elevation", token });

  const inEncounter = encounter.combatants.some((c) => c.tokenId === token.id);
  const parsedAmount = Math.max(0, Math.trunc(Number(amount) || 0));

  const handleVital = (
    e: FormEvent<HTMLFormElement> | null,
    mode: "damage" | "heal",
  ) => {
    e?.preventDefault();
    if (parsedAmount > 0) {
      applyBatchVitalChange([token.id], mode, parsedAmount);
    }
  };

  return (
    <section
      aria-label={`Alvo selecionado: ${name}`}
      className="frame animate-roll-in pointer-events-auto w-full shrink-0 p-3"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 font-display text-sm font-bold text-slate-50",
            token.hiddenFromPlayers && "border-dashed opacity-70",
          )}
          style={{
            backgroundColor: temperColor(token.color),
            borderColor: dispositionFrameColor(token.disposition),
            textShadow: "0 1px 2px #000",
          }}
        >
          {initialsOf(name)}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-[15px] leading-tight font-bold text-slate-100">
            {name}
          </h3>
          <p className="text-xs text-slate-400">
            {DISPOSITION_LABEL[token.disposition]} · {sizeLabel(token.sizeFeet)}
            {token.hiddenFromPlayers && (
              <span className="text-purple-300"> · oculto dos jogadores</span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSelectedTokenId(null)}
          aria-label="Desmarcar alvo"
          title="Desmarcar (Esc)"
          className="tool-btn -mt-1 -mr-1 h-8 w-8"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-xs font-bold",
            health.key === "down"
              ? "border-rose-700 bg-rose-950 text-rose-300"
              : health.key === "bloodied"
                ? "border-rose-800 bg-rose-900 text-rose-200"
                : "border-slate-700 bg-slate-900 text-slate-100",
          )}
        >
          <Heart className="h-3 w-3" aria-hidden="true" />
          {showNumbers ? `${hpCurrent} / ${hpMax}` : health.labelPtBr}
          {showNumbers && hpTemp > 0 && (
            <span className="text-sky-300">+{hpTemp}</span>
          )}
        </span>

        {linkedChar && showNumbers && (
          <span className="inline-flex items-center gap-1 rounded-sm border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs font-bold text-slate-100">
            <Shield className="h-3 w-3" aria-hidden="true" />
            CA {linkedChar.sheet.armorClass}
          </span>
        )}

        {gap && (
          <span
            title={`Distância borda a borda até ${myCharName}`}
            className="inline-flex items-center gap-1 rounded-sm border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs font-bold text-slate-100"
          >
            <Ruler className="h-3 w-3" aria-hidden="true" />
            {formatDistance(gap.distanceFeet, distanceUnit)}
            {is3dGap && <span className="text-sky-300">3D</span>}
            <span className="font-medium text-slate-400">de {myCharName}</span>
          </span>
        )}

        {(tokenElevation !== 0 || canEditElevation) && (
          <span className="inline-flex items-center gap-1 rounded-sm border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-xs font-bold text-sky-200">
            {tokenElevation >= 0 ? (
              <ArrowUp className="h-3 w-3 text-sky-400" aria-hidden="true" />
            ) : (
              <ArrowDown className="h-3 w-3 text-sky-400" aria-hidden="true" />
            )}
            <span>
              {tokenElevation === 0
                ? "Chão"
                : `${tokenElevation > 0 ? "+" : "-"}${formatDistance(Math.abs(tokenElevation), distanceUnit)}`}
            </span>
            {canEditElevation && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setTokenElevation(token.id, tokenElevation - 5)
                  }
                  aria-label="Reduzir elevação"
                  className="ml-0.5 cursor-pointer rounded bg-slate-800 px-1 text-[11px] hover:bg-slate-700"
                >
                  −
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTokenElevation(token.id, tokenElevation + 5)
                  }
                  aria-label="Aumentar elevação"
                  className="cursor-pointer rounded bg-slate-800 px-1 text-[11px] hover:bg-slate-700"
                >
                  +
                </button>
                {tokenElevation !== 0 && (
                  <button
                    type="button"
                    onClick={() => setTokenElevation(token.id, 0)}
                    title="Voltar ao chão"
                    className="cursor-pointer rounded bg-slate-800 px-1 text-[10px] text-slate-300 hover:bg-slate-700"
                  >
                    0
                  </button>
                )}
              </>
            )}
          </span>
        )}

        {isConcentrating && (
          <span className="inline-flex items-center gap-1 rounded-sm border border-amber-700 bg-amber-950 px-2 py-0.5 text-xs font-bold text-amber-300">
            Concentrando{concentrationName ? `: ${concentrationName}` : ""}
          </span>
        )}
      </div>

      {conditions.length > 0 && (
        <ul aria-label="Condições" className="mt-2 flex flex-wrap gap-1">
          {conditions.map((cond) => {
            const meta = CONDITIONS_55E[cond.key];
            return (
              <li
                key={cond.key}
                title={meta.summaryPtBr}
                className="inline-flex items-center gap-1 rounded-sm border border-purple-800 bg-purple-950 px-1.5 py-0.5 text-[11px] font-semibold text-purple-200"
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: meta.color }}
                />
                {meta.labelPtBr.split(" (")[0]}
                {cond.remainingRounds !== null && (
                  <span className="text-purple-300">· {cond.remainingRounds}r</span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {isGm && (
        <form
          onSubmit={(e) => handleVital(e, "damage")}
          className="mt-3 flex items-center gap-1.5 border-t border-slate-800 pt-3"
        >
          <label htmlFor="target-amount" className="sr-only">
            Quantidade de dano ou cura
          </label>
          <input
            id="target-amount"
            type="number"
            min={1}
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-8 w-14 rounded-sm border border-slate-700 bg-slate-950 text-center font-display text-sm font-bold text-slate-100 focus:border-amber-500 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1 rounded-sm border border-rose-800 bg-rose-900 text-xs font-bold text-rose-100 hover:bg-rose-800"
          >
            <Flame className="h-3.5 w-3.5" aria-hidden="true" />
            Dano
          </button>
          <button
            type="button"
            onClick={() => handleVital(null, "heal")}
            className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1 rounded-sm border border-emerald-800 bg-emerald-900 text-xs font-bold text-emerald-100 hover:bg-emerald-800"
          >
            <HeartPulse className="h-3.5 w-3.5" aria-hidden="true" />
            Curar
          </button>
        </form>
      )}

      <div className="mt-2 flex flex-wrap gap-1">
        {token.characterId && (
          <button
            type="button"
            onClick={() => openSheet(token.characterId!)}
            className="cursor-pointer rounded-sm border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-slate-200 hover:border-amber-500 hover:text-amber-200"
          >
            Abrir ficha
          </button>
        )}
        <button
          type="button"
          onClick={() =>
            attachEmanationToToken(
              token.id,
              15,
              `Emanation (${name})`,
              token.color,
            )
          }
          className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-slate-200 hover:border-amber-500 hover:text-amber-200"
        >
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          Emanation {formatDistance(15, distanceUnit)}
        </button>
        {isGm && encounter.active && !inEncounter && (
          <button
            type="button"
            onClick={() => addTokenToEncounter(token.id)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-slate-200 hover:border-amber-500 hover:text-amber-200"
          >
            <ListPlus className="h-3 w-3" aria-hidden="true" />
            Pôr na iniciativa
          </button>
        )}
        {isGm && (
          <button
            type="button"
            onClick={() => toggleTokenHidden(token.id)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-slate-200 hover:border-purple-500 hover:text-purple-200"
          >
            {token.hiddenFromPlayers ? (
              <>
                <Eye className="h-3 w-3" aria-hidden="true" />
                Revelar
              </>
            ) : (
              <>
                <EyeOff className="h-3 w-3" aria-hidden="true" />
                Ocultar
              </>
            )}
          </button>
        )}
        {(isGm || Boolean(token.characterId)) && (
          <button
            type="button"
            onClick={() => removeToken(token.id)}
            aria-label={`Remover ${name} do mapa`}
            title="Remover do mapa"
            className="ml-auto inline-flex cursor-pointer items-center rounded-sm border border-rose-900 px-2 py-1 text-xs text-rose-300 hover:bg-rose-950"
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
