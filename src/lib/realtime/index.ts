export {
  DEMO_CAMPAIGN,
  DEMO_CAMPAIGN_ID,
  PARTICIPANT_PALETTE,
  ensureCampaignSummary,
  findCampaignByIdOrCode,
  generateInviteCode,
  getOrCreateTabParticipant,
  loadCampaignLogs,
  loadSavedCampaigns,
  saveCampaignLogs,
  saveCampaignSummary,
  saveTabParticipant,
} from "./localStorageRepo";

export {
  connectRoomTransport,
  type RoomTransportConnection,
  type RoomTransportHandlers,
  type RoomWireEvent,
} from "./roomTransport";
