import {
  checkPermission,
  collectOwnedCharacterIds,
  type PermissionAction,
  type PermissionContext,
} from "@/engine";
import type { MemberRole } from "@/types";
import { useCharacterStore } from "./useCharacterStore";
import { useRoomStore } from "./useRoomStore";

/**
 * Checagem de papel nas stores (não basta esconder o botão).
 *
 * - Modo Supabase: o papel em `useRoomStore.self` vem de `campaign_members`;
 *   a RLS/RPCs do servidor repetem a mesma regra.
 * - Modo demo local: usa o papel escolhido no seletor da aba.
 *
 * Usado apenas dentro de ações (nunca na inicialização do módulo), o que mantém
 * seguro o ciclo de imports entre as stores.
 */

export function buildPermissionContext(): PermissionContext | null {
  const { self, runtimeMode } = useRoomStore.getState();
  if (!self) {
    return null;
  }
  return {
    role: self.role,
    selfMemberId: self.memberId,
    ownedCharacterIds: collectOwnedCharacterIds(
      useCharacterStore.getState().characters,
      self.memberId,
      { unownedArePlayable: runtimeMode === "local-demo" },
    ),
  };
}

/** Verifica sem avisar o usuário (para filtrar alvos em lote, por exemplo). */
export function isAllowed(action: PermissionAction): boolean {
  const ctx = buildPermissionContext();
  return ctx !== null && checkPermission(action, ctx).allowed;
}

/**
 * Verifica e, se negado, mostra o motivo como aviso local na sala.
 * Retorna `true` quando a ação pode prosseguir.
 */
export function guardAction(action: PermissionAction): boolean {
  const ctx = buildPermissionContext();
  if (!ctx) {
    return false;
  }
  const decision = checkPermission(action, ctx);
  if (!decision.allowed) {
    useRoomStore.getState().pushNotice(decision.reason);
  }
  return decision.allowed;
}

export function currentRole(): MemberRole | null {
  return useRoomStore.getState().self?.role ?? null;
}

/** Sessão real no Supabase (escritas passam por RLS/RPC). */
export function isSupabaseSession(): boolean {
  return useRoomStore.getState().runtimeMode === "supabase";
}
