import { describe, expect, it } from "vitest";
import { buildPreferences } from "../src/init.js";

describe("buildPreferences", () => {
  it("normaliza entrada valida e faz split do champion pool", () => {
    const prefs = buildPreferences({
      riotId: " Faker#KR1 ",
      platform: "KR",
      role: "MIDDLE",
      rank: "Challenger",
      champions: "Ahri, Azir , ,LeBlanc",
      goals: "subir de elo",
    });
    expect(prefs.riotId).toBe("Faker#KR1");
    expect(prefs.platform).toBe("kr");
    expect(prefs.mainRole).toBe("MIDDLE");
    expect(prefs.championPool).toEqual(["Ahri", "Azir", "LeBlanc"]);
    expect(prefs.language).toBe("pt-BR");
    expect(prefs.playstyle).toBeUndefined();
  });

  it("rejeita plataforma invalida", () => {
    expect(() => buildPreferences({ riotId: "X#BR1", platform: "moon" })).toThrow(/Plataforma/);
  });

  it("rejeita Riot ID sem tag", () => {
    expect(() => buildPreferences({ riotId: "SemTag", platform: "br1" })).toThrow(/Riot ID/);
  });

  it("exige riotId", () => {
    expect(() => buildPreferences({ platform: "br1" })).toThrow(/Riot ID/);
  });
});
