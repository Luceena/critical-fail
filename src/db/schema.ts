import { sql } from "drizzle-orm";
import {
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import type {
  CharacterSheetData,
  CombatEncounterState,
  DistanceUnit,
  FogStateData,
  LogEntryKind,
  MemberRole,
  RollLogPayload,
  RollVisibility,
  TokensStateData,
} from "@/types";

/**
 * Tabela `campaigns` — Campanhas/mesas criadas no TableTop VTT.
 * Usa `text` em IDs e chaves estrangeiras para suportar tanto UUIDs quanto slugs legíveis (`mesa-demo-55e`).
 */
export const campaigns = pgTable("campaigns", {
  id: text("id")
    .default(sql`gen_random_uuid()::text`)
    .primaryKey(),
  name: text("name").notNull(),
  inviteCode: text("invite_code").notNull().unique(),
  defaultUnit: text("default_unit")
    .$type<DistanceUnit>()
    .notNull()
    .default("ft"),
  activeSceneId: text("active_scene_id"),
  encounterState: jsonb("encounter_state").$type<CombatEncounterState>(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * Tabela `campaign_members` — Participantes registrados na campanha (Mestre e Jogadores).
 */
export const campaignMembers = pgTable("campaign_members", {
  id: text("id")
    .default(sql`gen_random_uuid()::text`)
    .primaryKey(),
  campaignId: text("campaign_id")
    .notNull()
    .references(() => campaigns.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  role: text("role").$type<MemberRole>().notNull().default("player"),
  color: text("color").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * Tabela `characters` — Fichas de personagens e criaturas (D&D 5.5e) em JSONB tipado.
 */
export const characters = pgTable("characters", {
  id: text("id")
    .default(sql`gen_random_uuid()::text`)
    .primaryKey(),
  campaignId: text("campaign_id")
    .notNull()
    .references(() => campaigns.id, { onDelete: "cascade" }),
  ownerMemberId: text("owner_member_id"),
  name: text("name").notNull(),
  sheetData: jsonb("sheet_data").$type<CharacterSheetData>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * Tabela `scenes` — Mapas táticos, alinhamento da grade, Fog of War e estado dos tokens.
 */
export const scenes = pgTable("scenes", {
  id: text("id")
    .default(sql`gen_random_uuid()::text`)
    .primaryKey(),
  campaignId: text("campaign_id")
    .notNull()
    .references(() => campaigns.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mapImageUrl: text("map_image_url"),
  gridSizePx: integer("grid_size_px").notNull().default(52),
  gridOffsetX: integer("grid_offset_x").notNull().default(0),
  gridOffsetY: integer("grid_offset_y").notNull().default(0),
  fogState: jsonb("fog_state").$type<FogStateData>().notNull(),
  tokensState: jsonb("tokens_state").$type<TokensStateData>().notNull(),
});

/**
 * Tabela `roll_logs` — Histórico persistido de chat e rolagens com controle de visibilidade.
 */
export const rollLogs = pgTable("roll_logs", {
  id: text("id")
    .default(sql`gen_random_uuid()::text`)
    .primaryKey(),
  campaignId: text("campaign_id")
    .notNull()
    .references(() => campaigns.id, { onDelete: "cascade" }),
  authorName: text("author_name").notNull(),
  authorRole: text("author_role").$type<MemberRole>().notNull(),
  visibility: text("visibility")
    .$type<RollVisibility>()
    .notNull()
    .default("public"),
  kind: text("kind").$type<LogEntryKind>().notNull(),
  payload: jsonb("payload").$type<RollLogPayload>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export type CampaignRecord = typeof campaigns.$inferSelect;
export type NewCampaignRecord = typeof campaigns.$inferInsert;
export type CampaignMemberRecord = typeof campaignMembers.$inferSelect;
export type NewCampaignMemberRecord = typeof campaignMembers.$inferInsert;
export type CharacterRecord = typeof characters.$inferSelect;
export type NewCharacterRecord = typeof characters.$inferInsert;
export type SceneRecord = typeof scenes.$inferSelect;
export type NewSceneRecord = typeof scenes.$inferInsert;
export type RollLogRecord = typeof rollLogs.$inferSelect;
export type NewRollLogRecord = typeof rollLogs.$inferInsert;
