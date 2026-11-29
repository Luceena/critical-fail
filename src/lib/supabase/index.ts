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
  setCharacterOwnerRemote,
  setMemberRoleRemote,
  setTokenHiddenRemote,
  updateCampaignActiveSceneInSupabase,
  updateCharacterInSupabase,
  updateMyMemberProfileRemote,
  rerollDieWithInspirationRemote,
  upsertOwnInitiativeRemote,
  type EndTurnRemoteResult,
  type PlayerSceneOpResult,
  type RemoteMembership,
  type RemoteResult,
} from "./supabaseRepo";
