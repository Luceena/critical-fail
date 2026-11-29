import { describe, expect, it } from "vitest";
import {
  CAMPAIGN_CACHE_PREFIX,
  clearLocalCampaignCache,
} from "./localStorageRepo";

/** Storage em memória (o ambiente de teste é Node, sem window). */
class MemoryStorage implements Storage {
  private readonly data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  clear(): void {
    this.data.clear();
  }
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  keys(): string[] {
    return Array.from(this.data.keys()).sort();
  }
}

describe("clearLocalCampaignCache (ao sair da conta)", () => {
  it("apaga todo o cache de campanha e preserva só as preferências neutras", () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    const campaignKeys = [
      "tabletop-vtt:campaigns",
      "tabletop-vtt:logs:c1",
      "tabletop-vtt:characters:c1",
      "tabletop-vtt:scenes:c1",
      "tabletop-vtt:active-scene:c1",
      "tabletop-vtt:encounter:c1",
      "tabletop-vtt:bestiary:c1",
      "tabletop-vtt:gm-notes:c1",
      "tabletop-vtt:handouts:c1",
      "tabletop-vtt:presence:c1",
    ];
    for (const key of campaignKeys) {
      local.setItem(key, "{}");
    }
    local.setItem("tabletop-vtt-preferences", '{"state":{"distanceUnit":"m"}}');
    local.setItem("outro-site", "x");
    session.setItem("tabletop-vtt:tab-member:c1", "{}");
    session.setItem("tabletop-vtt:tab-active-char:c1", "ch1");

    clearLocalCampaignCache([local, session]);

    expect(local.keys()).toEqual(["outro-site", "tabletop-vtt-preferences"]);
    expect(local.getItem("tabletop-vtt-preferences")).toContain('"m"');
    expect(session.keys()).toEqual([]);
    expect(campaignKeys.every((k) => k.startsWith(CAMPAIGN_CACHE_PREFIX))).toBe(true);
  });

  it("sem window (SSR) não faz nada", () => {
    expect(() => clearLocalCampaignCache()).not.toThrow();
  });
});
