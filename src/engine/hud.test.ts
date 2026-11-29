import { describe, expect, it } from "vitest";
import { describeHealth } from "./combat";
import { measureTokenGapFeet } from "./grid";

describe("describeHealth", () => {
  it("retorna Ileso com PV cheios", () => {
    expect(describeHealth(40, 40)).toEqual({ key: "unhurt", labelPtBr: "Ileso" });
  });

  it("retorna Ferido acima de 50%", () => {
    expect(describeHealth(21, 40).key).toBe("wounded");
    expect(describeHealth(39, 40).key).toBe("wounded");
  });

  it("retorna Muito ferido em 50% ou menos", () => {
    expect(describeHealth(20, 40).key).toBe("bloodied");
    expect(describeHealth(1, 40).labelPtBr).toBe("Muito ferido");
  });

  it("retorna Caído com 0 PV ou valores negativos", () => {
    expect(describeHealth(0, 40).key).toBe("down");
    expect(describeHealth(-5, 40).labelPtBr).toBe("Caído");
  });

  it("protege contra PV máximo inválido", () => {
    expect(describeHealth(3, 0).key).toBe("unhurt");
  });
});

describe("measureTokenGapFeet", () => {
  const at = (xFeet: number, yFeet: number) => ({ xFeet, yFeet });

  it("tokens médios adjacentes ficam a 5 ft", () => {
    expect(measureTokenGapFeet(at(0, 0), 5, at(5, 0), 5).distanceFeet).toBe(5);
    expect(measureTokenGapFeet(at(0, 0), 5, at(5, 5), 5).distanceFeet).toBe(5);
  });

  it("conta quadrados livres entre tokens (Chebyshev)", () => {
    const m = measureTokenGapFeet(at(0, 0), 5, at(25, 10), 5);
    expect(m.distanceFeet).toBe(25);
    expect(m.squares).toBe(5);
  });

  it("considera o espaço ocupado por criaturas grandes", () => {
    // Grande (10 ft) ocupando x 10..20; alvo médio em x 25 fica adjacente
    expect(measureTokenGapFeet(at(10, 0), 10, at(25, 0), 5).distanceFeet).toBe(10);
    expect(measureTokenGapFeet(at(10, 0), 10, at(20, 0), 5).distanceFeet).toBe(5);
  });

  it("tokens sobrepostos ficam a 0 ft", () => {
    expect(measureTokenGapFeet(at(0, 0), 10, at(5, 5), 5).distanceFeet).toBe(0);
  });

  it("modo euclidiano soma a menor distância entre bordas", () => {
    const m = measureTokenGapFeet(at(0, 0), 5, at(10, 10), 5, "euclidean");
    expect(m.distanceFeet).toBeCloseTo(Math.hypot(5, 5) + 5, 2);
  });
});
