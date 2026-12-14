import { describe, expect, it } from "vitest";
import {
  buildWindArcPoints,
  computeFlightVisualMetrics,
} from "./flightVisuals";

describe("src/lib/ui/flightVisuals", () => {
  it("retorna modo ground sem elevação nem sombra extra em 0 ft", () => {
    const m = computeFlightVisualMetrics(0, 52, 23);
    expect(m.mode).toBe("ground");
    expect(m.liftPx).toBe(0);
    expect(m.bobAmplitudePx).toBe(0);
    expect(m.shadowOpacity).toBe(0);
  });

  it("aumenta liftPx, difunde e encolhe a sombra no chão conforme a altitude sobe", () => {
    const low = computeFlightVisualMetrics(5, 52, 23);
    const mid = computeFlightVisualMetrics(20, 52, 23);
    const high = computeFlightVisualMetrics(60, 52, 23);

    expect(low.mode).toBe("flying");
    expect(low.liftPx).toBeGreaterThan(8);
    expect(mid.liftPx).toBeGreaterThan(low.liftPx);
    expect(high.liftPx).toBeGreaterThan(mid.liftPx);

    // Quanto mais alto o voo, menor e mais suave/difusa fica a sombra projetada no chão
    expect(high.shadowRadiusX).toBeLessThan(low.shadowRadiusX);
    expect(high.shadowOpacity).toBeLessThan(low.shadowOpacity);
    expect(high.shadowBlur).toBeGreaterThan(low.shadowBlur);
    expect(high.windSpinDegPerSec).toBeGreaterThan(low.windSpinDegPerSec);
  });

  it("retorna modo submerged sem elevar o disco quando elevationFeet é negativo", () => {
    const sub = computeFlightVisualMetrics(-15, 52, 23);
    expect(sub.mode).toBe("submerged");
    expect(sub.liftPx).toBe(0);
    expect(sub.altitudeRatio).toBeGreaterThan(0);
  });

  it("gera pares (x, y) ao longo do arco de vento com o raio esperado", () => {
    const pts = buildWindArcPoints(28, 0, 90, 4);
    expect(pts).toHaveLength(10); // 5 pontos * 2 coordenadas
    expect(pts[0]).toBeCloseTo(28, 1);
    expect(pts[1]).toBeCloseTo(0, 1);
    expect(pts[8]).toBeCloseTo(0, 1);
    expect(pts[9]).toBeCloseTo(28, 1);
  });
});
