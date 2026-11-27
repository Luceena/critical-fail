export interface WebPCompressionOptions {
  /** Largura máxima em pixels antes do redimensionamento proporcional (padrão: 2048). */
  maxWidth?: number;
  /** Altura máxima em pixels antes do redimensionamento proporcional (padrão: 2048). */
  maxHeight?: number;
  /** Qualidade da compressão WebP entre 0 e 1 (padrão: 0.82). */
  quality?: number;
}

/**
 * Converte e comprime imagens (PNG/JPEG/etc.) para WebP diretamente no navegador
 * antes de qualquer upload ao Supabase Storage, preservando a cota do Free Tier.
 */
export async function compressImageToWebP(
  file: Blob,
  options: WebPCompressionOptions = {},
): Promise<Blob> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error(
      "compressImageToWebP deve ser executada exclusivamente no cliente (browser).",
    );
  }

  const maxWidth = options.maxWidth ?? 2048;
  const maxHeight = options.maxHeight ?? 2048;
  const quality = options.quality ?? 0.82;

  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(
      1,
      maxWidth / bitmap.width,
      maxHeight / bitmap.height,
    );
    const targetWidth = Math.max(1, Math.round(bitmap.width * scale));
    const targetHeight = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Não foi possível inicializar o contexto 2D para WebP.");
    }

    context.drawImage(bitmap, 0, 0, targetWidth, targetHeight);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error("Falha ao codificar imagem para formato WebP."));
            return;
          }
          resolve(blob);
        },
        "image/webp",
        quality,
      );
    });
  } finally {
    bitmap.close();
  }
}
