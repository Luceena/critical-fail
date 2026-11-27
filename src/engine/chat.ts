import type {
  MemberRole,
  RollLogEntryView,
  RollVisibility,
  RoomLogEntry,
} from "./chat.types";
import { DiceExpressionError, parseDiceExpression } from "./dice";

export type {
  BlindMaskedLogView,
  FullLogView,
  HiddenLogView,
  ParsedChatAction,
  RollLogEntryView,
  ViewerContext,
} from "./chat.types";

export const BLIND_ROLL_MASKED_TEXT = "Rolagem cega enviada ao Mestre (??)";

const COMMAND_PATTERN = /^\/([a-zA-Z]+)(?:\s+([\s\S]*))?$/;

function splitExpressionAndFlavor(body: string): {
  expression: string;
  flavor?: string;
} {
  const hashIndex = body.indexOf("#");
  if (hashIndex === -1) {
    return { expression: body.trim() };
  }
  const expression = body.slice(0, hashIndex).trim();
  const flavor = body.slice(hashIndex + 1).trim();
  return flavor.length > 0 ? { expression, flavor } : { expression };
}

/**
 * Faz o parse de uma entrada digitada no chat da mesa:
 * - Texto comum -> mensagem de chat (respeitando `defaultVisibility`, convertendo `'blind'` em `'gm_only'` para texto puro)
 * - `/r <expr>` ou `/roll <expr>` -> rolagem `'public'`
 * - `/gm <expr>` -> rolagem `'gm_only'`
 * - `/blind <expr>` -> rolagem `'blind'`
 * Suporta rótulo descritivo opcional após `#` (ex.: `/r 1d20 + 6 # Espada Longa`).
 */
export function parseChatInput(
  rawInput: string,
  defaultVisibility: RollVisibility = "public",
): import("./chat.types").ParsedChatAction {
  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    return { type: "empty" };
  }

  if (!trimmed.startsWith("/")) {
    const chatVisibility: RollVisibility =
      defaultVisibility === "blind" ? "gm_only" : defaultVisibility;
    return {
      type: "chat",
      text: trimmed,
      visibility: chatVisibility,
    };
  }

  const match = COMMAND_PATTERN.exec(trimmed);
  if (!match) {
    return {
      type: "error",
      message: "Comando inválido. Use /r, /roll, /gm ou /blind.",
    };
  }

  const command = match[1]!.toLowerCase();
  const rawBody = (match[2] ?? "").trim();

  let visibility: RollVisibility;
  if (command === "r" || command === "roll") {
    visibility = "public";
  } else if (command === "gm") {
    visibility = "gm_only";
  } else if (command === "blind") {
    visibility = "blind";
  } else {
    return {
      type: "error",
      message: `Comando desconhecido "/${command}". Use /r, /roll, /gm ou /blind.`,
    };
  }

  if (rawBody.length === 0) {
    return {
      type: "error",
      message: `Informe uma fórmula de dados após "/${command}" (ex.: /${command} 1d20 + 5).`,
    };
  }

  const { expression, flavor } = splitExpressionAndFlavor(rawBody);
  if (expression.length === 0) {
    return {
      type: "error",
      message: `Informe uma fórmula de dados válida antes de "#" em "/${command}".`,
    };
  }

  try {
    const parsed = parseDiceExpression(expression);
    return {
      type: "roll",
      expression: parsed.normalized,
      visibility,
      ...(flavor !== undefined ? { flavor } : {}),
    };
  } catch (err) {
    const reason =
      err instanceof DiceExpressionError
        ? err.message
        : "Expressão de dados inválida.";
    return {
      type: "error",
      message: reason,
    };
  }
}

/**
 * Aplica rigorosamente as regras de visibilidade (`public`, `gm_only`, `blind`) para um observador:
 * - `'public'`: todos veem os detalhes completos.
 * - `'gm_only'`: apenas quem tem papel `'gm'` ou o próprio autor vê; oculto para os demais jogadores.
 * - `'blind'`: o Mestre (`'gm'`) vê o resultado real completo; qualquer `'player'` vê apenas
 *   `"Rolagem cega enviada ao Mestre (??)"` sem vazar valores de dados ou total.
 */
export function projectLogEntryForViewer(
  entry: RoomLogEntry,
  viewer: { memberId: string; role: MemberRole },
): RollLogEntryView {
  if (entry.visibility === "public") {
    return { viewType: "full", entry };
  }

  if (entry.visibility === "gm_only") {
    if (viewer.role === "gm" || entry.authorId === viewer.memberId) {
      return { viewType: "full", entry };
    }
    return { viewType: "hidden", entryId: entry.id };
  }

  // entry.visibility === "blind"
  if (viewer.role === "gm") {
    return { viewType: "full", entry };
  }

  return {
    viewType: "blind_masked",
    entryId: entry.id,
    authorId: entry.authorId,
    authorName: entry.authorName,
    authorRole: entry.authorRole,
    authorColor: entry.authorColor,
    createdAt: entry.createdAt,
    maskedText: BLIND_ROLL_MASKED_TEXT,
    ...(entry.payload.text !== undefined ? { flavor: entry.payload.text } : {}),
  };
}

/**
 * Filtra e projeta uma lista completa de entradas de log da sala para o observador atual,
 * removendo entradas `'hidden'` (`gm_only` de terceiros para jogadores).
 */
export function filterVisibleLogsForViewer(
  entries: readonly RoomLogEntry[],
  viewer: { memberId: string; role: MemberRole },
): Array<Exclude<RollLogEntryView, { viewType: "hidden" }>> {
  const result: Array<Exclude<RollLogEntryView, { viewType: "hidden" }>> = [];
  for (const entry of entries) {
    const projected = projectLogEntryForViewer(entry, viewer);
    if (projected.viewType !== "hidden") {
      result.push(projected);
    }
  }
  return result;
}
