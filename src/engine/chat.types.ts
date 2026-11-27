import type { MemberRole, RollVisibility } from "@/types/vtt";
import type { RoomLogEntry } from "@/types/room";

export type { MemberRole, RollVisibility, RoomLogEntry };

export type ParsedChatAction =
  | { type: "empty" }
  | { type: "chat"; text: string; visibility: RollVisibility }
  | {
      type: "roll";
      expression: string;
      visibility: RollVisibility;
      flavor?: string;
    }
  | { type: "error"; message: string };

export interface ViewerContext {
  memberId: string;
  role: MemberRole;
}

export interface FullLogView {
  viewType: "full";
  entry: RoomLogEntry;
}

export interface BlindMaskedLogView {
  viewType: "blind_masked";
  entryId: string;
  authorId: string;
  authorName: string;
  authorRole: MemberRole;
  authorColor: string;
  createdAt: string;
  maskedText: string;
  flavor?: string;
}

export interface HiddenLogView {
  viewType: "hidden";
  entryId: string;
}

export type RollLogEntryView = FullLogView | BlindMaskedLogView | HiddenLogView;
