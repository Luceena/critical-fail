import { describe, expect, it } from "vitest";
import {
  FEET_PER_SQUARE,
  METERS_PER_SQUARE,
  feetToMeters,
  feetToSquares,
  formatDistance,
  metersToFeet,
  squaresToFeet,
} from "./units";

describe("src/engine/units", () => {
  it("mantém a constante canônica 5 ft = 1 quadrado = 1.5 m", () => {
    expect(FEET_PER_SQUARE).toBe(5);
    expect(METERS_PER_SQUARE).toBe(1.5);
    expect(feetToMeters(FEET_PER_SQUARE)).toBe(METERS_PER_SQUARE);
    expect(metersToFeet(METERS_PER_SQUARE)).toBe(FEET_PER_SQUARE);
  });

  describe("feetToMeters", () => {
    it("converte distâncias táticas padrão de D&D sem ruído de ponto flutuante", () => {
      expect(feetToMeters(0)).toBe(0);
      expect(feetToMeters(-0)).toBe(0);
      expect(feetToMeters(5)).toBe(1.5);
      expect(feetToMeters(10)).toBe(3);
      expect(feetToMeters(15)).toBe(4.5);
      expect(feetToMeters(20)).toBe(6);
      expect(feetToMeters(30)).toBe(9);
      expect(feetToMeters(60)).toBe(18);
      expect(feetToMeters(120)).toBe(36);
    });

    it("suporta valores negativos (ex.: penalidade de deslocamento por Exaustão)", () => {
      expect(feetToMeters(-5)).toBe(-1.5);
      expect(feetToMeters(-10)).toBe(-3);
      expect(feetToMeters(-25)).toBe(-7.5);
    });
  });

  describe("metersToFeet", () => {
    it("converte metros de volta para pés canônicos com exatidão", () => {
      expect(metersToFeet(0)).toBe(0);
      expect(metersToFeet(-0)).toBe(0);
      expect(metersToFeet(1.5)).toBe(5);
      expect(metersToFeet(3)).toBe(10);
      expect(metersToFeet(4.5)).toBe(15);
      expect(metersToFeet(9)).toBe(30);
      expect(metersToFeet(18)).toBe(60);
      expect(metersToFeet(-3)).toBe(-10);
    });
  });

  describe("conversão de quadrados táticos", () => {
    it("converte pés <-> quadrados corretamente", () => {
      expect(feetToSquares(30)).toBe(6);
      expect(feetToSquares(5)).toBe(1);
      expect(feetToSquares(7.5)).toBe(1.5);
      expect(squaresToFeet(6)).toBe(30);
      expect(squaresToFeet(1)).toBe(5);
    });
  });

  describe("formatDistance", () => {
    it("formata valores em pés ('ft') preservando inteiros e decimais em PT-BR", () => {
      expect(formatDistance(30, "ft")).toBe("30 ft");
      expect(formatDistance(5, "ft")).toBe("5 ft");
      expect(formatDistance(0, "ft")).toBe("0 ft");
      expect(formatDistance(-0, "ft")).toBe("0 ft");
      expect(formatDistance(7.5, "ft")).toBe("7,5 ft");
      expect(formatDistance(-10, "ft")).toBe("-10 ft");
    });

    it("formata valores em metros ('m') utilizando vírgula decimal PT-BR", () => {
      expect(formatDistance(30, "m")).toBe("9 m");
      expect(formatDistance(5, "m")).toBe("1,5 m");
      expect(formatDistance(15, "m")).toBe("4,5 m");
      expect(formatDistance(7.5, "m")).toBe("2,25 m");
      expect(formatDistance(120, "m")).toBe("36 m");
      expect(formatDistance(0, "m")).toBe("0 m");
      expect(formatDistance(-5, "m")).toBe("-1,5 m");
    });
  });
});
