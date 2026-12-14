import type { MemberRole, RuntimeMode } from "@/types";

/**
 * Checagens de papel (Mestre × Jogador) usadas pelas stores antes de qualquer
 * ação. Puro: sem React, DOM ou Supabase.
 *
 * No modo Supabase estas checagens espelham a RLS/RPCs do servidor (que é quem
 * realmente garante a regra); no modo demo local elas são a única barreira e
 * usam o papel escolhido no seletor da aba.
 */

/** Referência mínima de um token para decidir posse e visibilidade. */
export interface TokenPermissionRef {
  characterId?: string | null;
  ownerMemberId?: string | null;
  hiddenFromPlayers?: boolean;
}

export type PermissionAction =
  /** Criar/apagar/ativar cena, mapa, calibração, grade e tema. */
  | { kind: "manage_scene" }
  /** Ligar/desligar névoa, cobrir/revelar, pincel e polígonos. */
  | { kind: "edit_fog" }
  | { kind: "toggle_token_hidden" }
  /** Criar tokens avulsos ou de monstros. */
  | { kind: "spawn_token" }
  | { kind: "remove_token"; token: TokenPermissionRef }
  | { kind: "move_token"; token: TokenPermissionRef }
  | { kind: "set_token_elevation"; token: TokenPermissionRef }
  /** Dano, cura ou PV Temporários em um token. */
  | { kind: "apply_vital_change"; token: TokenPermissionRef }
  | { kind: "edit_token_conditions"; token: TokenPermissionRef }
  /** Iniciar/encerrar encontro, incluir/remover combatentes, editar iniciativa alheia, voltar turno. */
  | { kind: "manage_encounter" }
  /** Avançar o turno: Mestre sempre; jogador só encerrando o turno do próprio personagem. */
  | { kind: "advance_turn"; activeCharacterId: string | null }
  | { kind: "set_character_initiative"; characterId: string }
  | { kind: "edit_character"; characterId: string }
  /** Template sem conjurador é um marcador livre (qualquer membro). */
  | { kind: "place_template"; casterCharacterId: string | null }
  | {
      kind: "remove_template";
      casterCharacterId: string | null;
      placedByMemberId: string | null;
    }
  /** Desenhos e anotações no mapa tático. */
  | { kind: "add_drawing" }
  | { kind: "remove_drawing"; authorMemberId: string | null }
  | { kind: "clear_drawings" }
  /** Notas secretas, bestiário, handouts e rolagens de monstro. */
  | { kind: "edit_gm_private" }
  | { kind: "change_member_role" }
  /** Entregar/retomar uma ficha (definir o dono). */
  | { kind: "assign_character_owner" };

export type PermissionActionKind = PermissionAction["kind"];

export interface PermissionContext {
  role: MemberRole;
  selfMemberId: string;
  /** Personagens que este participante controla. */
  ownedCharacterIds: ReadonlySet<string>;
}

export const GM_ONLY_DENIED_MESSAGE = "Ação restrita ao Mestre.";
export const NOT_OWNER_DENIED_MESSAGE =
  "Você só pode fazer isso com os seus próprios personagens.";

export type PermissionDecision =
  { allowed: true } | { allowed: false; reason: string };

const ALLOW: PermissionDecision = { allowed: true };
const DENY_GM: PermissionDecision = {
  allowed: false,
  reason: GM_ONLY_DENIED_MESSAGE,
};
const DENY_OWNER: PermissionDecision = {
  allowed: false,
  reason: NOT_OWNER_DENIED_MESSAGE,
};

function ownsCharacter(
  ctx: PermissionContext,
  characterId: string | null | undefined,
): boolean {
  return Boolean(characterId) && ctx.ownedCharacterIds.has(characterId!);
}

/** Token controlado pelo participante (via personagem ou `ownerMemberId`). */
export function ownsToken(
  ctx: PermissionContext,
  token: TokenPermissionRef,
): boolean {
  return (
    (Boolean(token.ownerMemberId) &&
      token.ownerMemberId === ctx.selfMemberId) ||
    ownsCharacter(ctx, token.characterId)
  );
}

function ownVisibleToken(
  ctx: PermissionContext,
  token: TokenPermissionRef,
): PermissionDecision {
  if (token.hiddenFromPlayers) {
    return DENY_GM;
  }
  return ownsToken(ctx, token) ? ALLOW : DENY_OWNER;
}

/** Decide se o participante pode executar a ação, com o motivo da recusa. */
export function checkPermission(
  action: PermissionAction,
  ctx: PermissionContext,
): PermissionDecision {
  if (ctx.role === "gm") {
    return ALLOW;
  }

  switch (action.kind) {
    case "manage_scene":
    case "edit_fog":
    case "toggle_token_hidden":
    case "spawn_token":
    case "manage_encounter":
    case "edit_gm_private":
    case "change_member_role":
    case "assign_character_owner":
    case "remove_token":
    case "edit_token_conditions":
    case "clear_drawings":
      return DENY_GM;
    case "move_token":
    case "set_token_elevation":
    case "apply_vital_change":
      return ownVisibleToken(ctx, action.token);
    case "add_drawing":
      return ALLOW;
    case "remove_drawing":
      return action.authorMemberId !== null &&
        action.authorMemberId === ctx.selfMemberId
        ? ALLOW
        : DENY_OWNER;
    case "advance_turn":
      return ownsCharacter(ctx, action.activeCharacterId) ? ALLOW : DENY_GM;
    case "set_character_initiative":
    case "edit_character":
      return ownsCharacter(ctx, action.characterId) ? ALLOW : DENY_OWNER;
    case "place_template":
      return action.casterCharacterId === null ||
        ownsCharacter(ctx, action.casterCharacterId)
        ? ALLOW
        : DENY_OWNER;
    case "remove_template":
      return ownsCharacter(ctx, action.casterCharacterId) ||
        (action.placedByMemberId !== null &&
          action.placedByMemberId === ctx.selfMemberId)
        ? ALLOW
        : DENY_OWNER;
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

export function canPerform(
  action: PermissionAction,
  ctx: PermissionContext,
): boolean {
  return checkPermission(action, ctx).allowed;
}

/**
 * Personagens controlados por um participante.
 * No modo demo local, fichas sem dono (as pré-geradas) ficam jogáveis por
 * qualquer aba, preservando o teste com duas abas; no modo Supabase pertencem
 * apenas ao Mestre.
 */
export function collectOwnedCharacterIds(
  characters: ReadonlyArray<{ id: string; ownerMemberId: string | null }>,
  selfMemberId: string,
  options: { unownedArePlayable: boolean },
): Set<string> {
  const owned = new Set<string>();
  for (const character of characters) {
    if (
      character.ownerMemberId === selfMemberId ||
      (options.unownedArePlayable && character.ownerMemberId === null)
    ) {
      owned.add(character.id);
    }
  }
  return owned;
}

export interface CharacterViewer {
  role: MemberRole;
  selfMemberId: string;
  runtimeMode: RuntimeMode;
}

/**
 * Fichas que aparecem na barra do personagem e nos seletores.
 * - Mestre e modo demo local: todas.
 * - Jogador no Supabase: só as que têm o próprio `memberId` como dono.
 */
export function filterCharactersForViewer<
  T extends { ownerMemberId: string | null },
>(characters: readonly T[], viewer: CharacterViewer | null): T[] {
  if (!viewer) {
    return [];
  }
  if (viewer.runtimeMode === "local-demo" || viewer.role === "gm") {
    return [...characters];
  }
  return characters.filter((c) => c.ownerMemberId === viewer.selfMemberId);
}
