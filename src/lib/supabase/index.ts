export {
  getRuntimeMode,
  getSupabaseBrowserClient,
  isSupabaseConfigured,
} from "./client";

export {
  ensureAnonymousSession,
  getCurrentUserId,
  getTurnstileSiteKey,
  type AnonymousSessionResult,
} from "./auth";

export {
  EMPTY_ENCOUNTER,
  createCampaignRemote,
  deleteCharacterFromSupabase,
  deleteSceneFromSupabase,
  endOwnTurnRemote,
  fetchCampaignMembersRemote,
  fetchGmEncounterRemote,
  fetchSceneRemote,
  getMyMembershipRemote,
  hydrateCampaignFromSupabase,
  insertCharacterToSupabase,
  insertRollLogToSupabase,
  joinCampaignRemote,
  openOrCreateDemoCampaignRemote,
  playerSceneOpRemote,
  saveGmEncounterRemote,
  saveGmSceneRemote,
  setMemberRoleRemote,
  setTokenHiddenRemote,
  updateCampaignActiveSceneInSupabase,
  updateCharacterInSupabase,
  updateMyMemberProfileRemote,
  updateRollLogInSupabase,
  upsertOwnInitiativeRemote,
  type EndTurnRemoteResult,
  type RemoteMembership,
  type RemoteResult,
} from "./supabaseRepo";
