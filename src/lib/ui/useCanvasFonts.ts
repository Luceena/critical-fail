"use client";

import { useEffect, useState } from "react";

export interface CanvasFontFamilies {
  display: string;
  sans: string;
}

const FALLBACK: CanvasFontFamilies = {
  display: "Georgia, serif",
  sans: "system-ui, sans-serif",
};

function readFamilies(): CanvasFontFamilies {
  if (typeof document === "undefined") {
    return FALLBACK;
  }
  const styles = getComputedStyle(document.documentElement);
  const display = styles.getPropertyValue("--font-cinzel").trim();
  const sans = styles.getPropertyValue("--font-alegreya-sans").trim();
  return {
    display: display || FALLBACK.display,
    sans: sans || FALLBACK.sans,
  };
}

/**
 * O Konva desenha texto no `<canvas>`, que não herda CSS. Este hook lê as famílias
 * geradas pelo `next/font` e força um novo desenho quando as fontes terminam de carregar.
 */
export function useCanvasFonts(): CanvasFontFamilies {
  const [families, setFamilies] = useState<CanvasFontFamilies>(FALLBACK);

  useEffect(() => {
    let cancelled = false;
    const apply = () => {
      if (!cancelled) {
        setFamilies(readFamilies());
      }
    };
    apply();
    if (typeof document !== "undefined" && "fonts" in document) {
      void document.fonts.ready.then(apply);
    }
    return () => {
      cancelled = true;
    };
  }, []);

  return families;
}
