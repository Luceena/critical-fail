import { describe, expect, it } from "vitest";
import {
  GM_ONLY_DENIED_MESSAGE,
  NOT_OWNER_DENIED_MESSAGE,
  canPerform,
  checkPermission,
  collectOwnedCharacterIds,
  filterCharactersForViewer,
  type PermissionAction,
  type PermissionContext,
} from "./permissions";

const gm: PermissionContext = {
  role: "gm",
  selfMemberId: "m-gm",
  ownedCharacterIds: new Set(),
};

const player: PermissionContext = {
  role: "player",
  selfMemberId: "m-lyra",
  ownedCharacterIds: new Set(["char-lyra"]),
};

const ownToken = { characterId: "char-lyra", ownerMemberId: "m-lyra" };
const ownTokenByMemberOnly = { characterId: null, ownerMemberId: "m-lyra" };
const otherPlayerToken = {
  characterId: "char-thorin",
  ownerMemberId: "m-thorin",
};
const enemyToken = { characterId: null, ownerMemberId: null };
const hiddenOwnToken = { ...ownToken, hiddenFromPlayers: true };

const GM_ONLY_ACTIONS: PermissionAction[] = [
  { kind: "manage_scene" },
  { kind: "edit_fog" },
  { kind: "toggle_token_hidden" },
  { kind: "spawn_token" },
  { kind: "manage_encounter" },
  { kind: "edit_gm_private" },
  { kind: "change_member_role" },
  { kind: "assign_character_owner" },
  { kind: "remove_token", token: ownToken },
  { kind: "edit_token_conditions", token: ownToken },
];

describe("checkPermission — Mestre", () => {
  it.each([
    ...GM_ONLY_ACTIONS,
    { kind: "move_token", token: enemyToken },
    { kind: "move_token", token: hiddenOwnToken },
    { kind: "apply_vital_change", token: enemyToken },
    { kind: "advance_turn", activeCharacterId: "char-thorin" },
    { kind: "advance_turn", activeCharacterId: null },
    { kind: "set_character_initiative", characterId: "char-thorin" },
    { kind: "edit_character", characterId: "char-thorin" },
    { kind: "place_template", casterCharacterId: null },
    {
      kind: "remove_template",
      casterCharacterId: "char-thorin",
      placedByMemberId: null,
    },
  ] satisfies PermissionAction[])("permite $kind", (action) => {
    expect(checkPermission(action, gm)).toEqual({ allowed: true });
  });
});

describe("checkPermission — Jogador", () => {
  it.each(GM_ONLY_ACTIONS)("nega $kind (exclusiva do Mestre)", (action) => {
    expect(checkPermission(action, player)).toEqual({
      allowed: false,
      reason: GM_ONLY_DENIED_MESSAGE,
    });
  });

  it("move e altera PV dos próprios tokens (por personagem ou ownerMemberId)", () => {
    for (const token of [ownToken, ownTokenByMemberOnly]) {
      expect(canPerform({ kind: "move_token", token }, player)).toBe(true);
      expect(canPerform({ kind: "apply_vital_change", token }, player)).toBe(
        true,
      );
    }
  });

  it("não move nem aplica dano em inimigos ou tokens de outros jogadores", () => {
    for (const token of [enemyToken, otherPlayerToken]) {
      expect(checkPermission({ kind: "move_token", token }, player)).toEqual({
        allowed: false,
        reason: NOT_OWNER_DENIED_MESSAGE,
      });
      expect(canPerform({ kind: "apply_vital_change", token }, player)).toBe(
        false,
      );
    }
  });

  it("não mexe em token oculto, mesmo que seja seu", () => {
    expect(
      checkPermission({ kind: "move_token", token: hiddenOwnToken }, player),
    ).toEqual({ allowed: false, reason: GM_ONLY_DENIED_MESSAGE });
  });

  it("avança o turno apenas quando o turno ativo é do próprio personagem", () => {
    expect(
      canPerform(
        { kind: "advance_turn", activeCharacterId: "char-lyra" },
        player,
      ),
    ).toBe(true);
    expect(
      canPerform(
        { kind: "advance_turn", activeCharacterId: "char-thorin" },
        player,
      ),
    ).toBe(false);
    expect(
      canPerform({ kind: "advance_turn", activeCharacterId: null }, player),
    ).toBe(false);
  });

  it("edita ficha, iniciativa e templates só dos próprios personagens", () => {
    expect(
      canPerform({ kind: "edit_character", characterId: "char-lyra" }, player),
    ).toBe(true);
    expect(
      canPerform(
        { kind: "edit_character", characterId: "char-thorin" },
        player,
      ),
    ).toBe(false);
    expect(
      canPerform(
        { kind: "set_character_initiative", characterId: "char-lyra" },
        player,
      ),
    ).toBe(true);
    expect(
      canPerform(
        { kind: "set_character_initiative", characterId: "char-thorin" },
        player,
      ),
    ).toBe(false);
    expect(
      canPerform(
        { kind: "place_template", casterCharacterId: "char-lyra" },
        player,
      ),
    ).toBe(true);
    expect(
      canPerform(
        { kind: "place_template", casterCharacterId: "char-thorin" },
        player,
      ),
    ).toBe(false);
    expect(
      canPerform(
        {
          kind: "remove_template",
          casterCharacterId: "char-thorin",
          placedByMemberId: "m-thorin",
        },
        player,
      ),
    ).toBe(false);
  });

  it("marcador de área livre (sem conjurador): coloca e remove só o próprio", () => {
    expect(
      canPerform({ kind: "place_template", casterCharacterId: null }, player),
    ).toBe(true);
    expect(
      canPerform(
        {
          kind: "remove_template",
          casterCharacterId: null,
          placedByMemberId: "m-lyra",
        },
        player,
      ),
    ).toBe(true);
    expect(
      canPerform(
        {
          kind: "remove_template",
          casterCharacterId: null,
          placedByMemberId: null,
        },
        player,
      ),
    ).toBe(false);
  });

  it("elevação e desenhos livres: jogador altera própria elevação e apaga só o próprio desenho", () => {
    expect(canPerform({ kind: "set_token_elevation", token: ownToken }, player)).toBe(true);
    expect(canPerform({ kind: "set_token_elevation", token: otherPlayerToken }, player)).toBe(false);
    expect(canPerform({ kind: "set_token_elevation", token: otherPlayerToken }, gm)).toBe(true);

    expect(canPerform({ kind: "add_drawing" }, player)).toBe(true);
    expect(canPerform({ kind: "remove_drawing", authorMemberId: "m-lyra" }, player)).toBe(true);
    expect(canPerform({ kind: "remove_drawing", authorMemberId: "m-thorin" }, player)).toBe(false);
    expect(canPerform({ kind: "remove_drawing", authorMemberId: "m-thorin" }, gm)).toBe(true);
    expect(canPerform({ kind: "clear_drawings" }, player)).toBe(false);
    expect(canPerform({ kind: "clear_drawings" }, gm)).toBe(true);
  });
});

describe("collectOwnedCharacterIds", () => {
  const characters = [
    { id: "a", ownerMemberId: "m-lyra" },
    { id: "b", ownerMemberId: "m-thorin" },
    { id: "c", ownerMemberId: null },
  ];

  it("modo Supabase: só fichas com o próprio memberId", () => {
    expect(
      collectOwnedCharacterIds(characters, "m-lyra", {
        unownedArePlayable: false,
      }),
    ).toEqual(new Set(["a"]));
  });

  it("modo demo: fichas sem dono também são jogáveis", () => {
    expect(
      collectOwnedCharacterIds(characters, "m-lyra", {
        unownedArePlayable: true,
      }),
    ).toEqual(new Set(["a", "c"]));
  });
});

describe("filterCharactersForViewer", () => {
  const characters = [
    { id: "a", ownerMemberId: "m-lyra" },
    { id: "b", ownerMemberId: "m-thorin" },
    { id: "c", ownerMemberId: null },
  ];

  it("jogador no Supabase vê só as próprias fichas", () => {
    expect(
      filterCharactersForViewer(characters, {
        role: "player",
        selfMemberId: "m-lyra",
        runtimeMode: "supabase",
      }).map((c) => c.id),
    ).toEqual(["a"]);
    expect(
      filterCharactersForViewer(characters, {
        role: "player",
        selfMemberId: "m-novo",
        runtimeMode: "supabase",
      }),
    ).toEqual([]);
  });

  it("Mestre vê todas; modo demo mantém todas para qualquer papel", () => {
    expect(
      filterCharactersForViewer(characters, {
        role: "gm",
        selfMemberId: "m-gm",
        runtimeMode: "supabase",
      }),
    ).toHaveLength(3);
    expect(
      filterCharactersForViewer(characters, {
        role: "player",
        selfMemberId: "m-lyra",
        runtimeMode: "local-demo",
      }),
    ).toHaveLength(3);
  });

  it("sem participante (vínculo pendente) não mostra nada", () => {
    expect(filterCharactersForViewer(characters, null)).toEqual([]);
  });
});
