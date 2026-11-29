import { getRuntimeMode, getSupabaseBrowserClient } from "@/lib/supabase";
import { compressImageToWebP } from "./webp";

const IDB_NAME = "tabletop-vtt-media";
const IDB_VERSION = 1;
const IDB_STORE = "webp_blobs";
const IDB_SCHEME = "idb://webp/";
const SUPABASE_MEDIA_BUCKET = "vtt-media";

const objectUrlCache = new Map<string, string>();

function openMediaDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB indisponível neste ambiente."));
      return;
    }

    const request = indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Falha ao abrir IndexedDB de mídia."));
  });
}

/**
 * Salva um `Blob` WebP comprimido no `IndexedDB` do navegador (sem tocar no `localStorage`),
 * retornando uma referência compacta `"idb://webp/<mediaId>"`.
 */
export async function saveWebPBlobToIndexedDb(
  blob: Blob,
  customId?: string,
): Promise<string> {
  const id = customId ?? crypto.randomUUID();
  const db = await openMediaDatabase();

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    const store = tx.objectStore(IDB_STORE);
    store.put(blob, id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error("Falha ao gravar Blob WebP no IndexedDB."));
    };
  });

  const refUrl = `${IDB_SCHEME}${id}`;
  const blobUrl = URL.createObjectURL(blob);
  objectUrlCache.set(refUrl, blobUrl);
  return refUrl;
}

/**
 * Carrega um `Blob` WebP previamente armazenado no `IndexedDB`.
 */
export async function loadWebPBlobFromIndexedDb(
  id: string,
): Promise<Blob | null> {
  const db = await openMediaDatabase();
  return await new Promise<Blob | null>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readonly");
    const store = tx.objectStore(IDB_STORE);
    const req = store.get(id);
    req.onsuccess = () => {
      db.close();
      const result: unknown = req.result;
      resolve(result instanceof Blob ? result : null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error("Falha ao ler Blob WebP do IndexedDB."));
    };
  });
}

export type MediaAssetKind = "map" | "token";

/**
 * Comprime a imagem para WebP no cliente (`maxWidth: 2560` para mapas, `256` para tokens)
 * e envia ao Supabase Storage (quando configurado) ou persiste no `IndexedDB` local.
 */
export async function uploadCompressedWebPAsset(
  file: Blob,
  kind: MediaAssetKind,
): Promise<string> {
  const maxDimension = kind === "map" ? 2560 : 256;
  const webpBlob = await compressImageToWebP(file, {
    maxWidth: maxDimension,
    maxHeight: maxDimension,
    quality: 0.82,
  });

  const assetId = crypto.randomUUID();
  const supabase = getSupabaseBrowserClient();

  if (getRuntimeMode() === "supabase" && supabase) {
    const objectPath = `${kind}s/${assetId}.webp`;
    const { error } = await supabase.storage
      .from(SUPABASE_MEDIA_BUCKET)
      .upload(objectPath, webpBlob, {
        contentType: "image/webp",
        upsert: false,
      });

    if (!error) {
      const { data } = supabase.storage
        .from(SUPABASE_MEDIA_BUCKET)
        .getPublicUrl(objectPath);
      if (data?.publicUrl) {
        return data.publicUrl;
      }
    }
  }

  return await saveWebPBlobToIndexedDb(webpBlob, assetId);
}

/**
 * Resolve uma referência `"idb://webp/<id>"` para Object URL renderizável no Konva/DOM,
 * ou retorna URLs HTTP/Data diretamente.
 */
export async function resolveMediaAssetUrl(
  assetUrl: string | null | undefined,
): Promise<string | null> {
  if (!assetUrl) {
    return null;
  }
  if (!assetUrl.startsWith(IDB_SCHEME)) {
    return assetUrl;
  }

  const cached = objectUrlCache.get(assetUrl);
  if (cached) {
    return cached;
  }

  const id = assetUrl.slice(IDB_SCHEME.length);
  try {
    const blob = await loadWebPBlobFromIndexedDb(id);
    if (!blob) {
      return null;
    }
    const createdUrl = URL.createObjectURL(blob);
    objectUrlCache.set(assetUrl, createdUrl);
    return createdUrl;
  } catch {
    return null;
  }
}

/**
 * Apaga as imagens guardadas neste navegador (IndexedDB) e as URLs em cache.
 * Usado ao sair da conta junto com `clearLocalCampaignCache`.
 */
export async function clearLocalMediaCache(): Promise<void> {
  for (const url of objectUrlCache.values()) {
    if (typeof URL !== "undefined" && url.startsWith("blob:")) {
      URL.revokeObjectURL(url);
    }
  }
  objectUrlCache.clear();
  if (typeof indexedDB === "undefined") {
    return;
  }
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(IDB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}
