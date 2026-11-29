/**
 * Utilitários de cor da camada de apresentação (tema "Pedra & Brasa").
 * As cores gravadas em tokens e fichas continuam intactas; apenas a renderização
 * é "temperada" para tons heráldicos que conversam com o mapa.
 */

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function parseHex(hex: string): Rgb | null {
  const clean = hex.trim().replace(/^#/, "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.slice(0, 6);
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return null;
  }
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

function toHex({ r, g, b }: Rgb): string {
  const h = (n: number) =>
    Math.round(Math.max(0, Math.min(255, n)))
      .toString(16)
      .padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** Mistura `hex` em direção a `towards` (0 = original, 1 = destino). */
export function mixColor(hex: string, towards: string, amount: number): string {
  const a = parseHex(hex);
  const b = parseHex(towards);
  if (!a || !b) {
    return hex;
  }
  const t = Math.max(0, Math.min(1, amount));
  return toHex({
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  });
}

/** Escurece e dessatura levemente uma cor viva para o disco de token/medalhão. */
export function temperColor(hex: string): string {
  return mixColor(hex, "#2a2119", 0.42);
}

/** Iniciais legíveis para medalhões e tokens sem retrato. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "?";
  }
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  const first = parts[0]![0] ?? "";
  const last = parts[parts.length - 1]![0] ?? "";
  return `${first}${last}`.toUpperCase();
}

/** Cor da moldura conforme a disposição do token. */
export function dispositionFrameColor(
  disposition: "ally" | "hostile" | "neutral",
): string {
  if (disposition === "hostile") {
    return "#a3402c";
  }
  if (disposition === "ally") {
    return "#b9a27a";
  }
  return "#8a7d66";
}
