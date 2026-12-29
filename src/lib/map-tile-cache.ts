const DB_NAME = "restroute-tiles";
const STORE = "tiles";
const CAP = 320;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

type TileRow = { key: string; blob: Blob; at: number };

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb() {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("Tile storage is unavailable"));
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "key" });
        store.createIndex("at", "at");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error("Tile storage failed"));
    };
  });
  return dbPromise;
}

function done<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function remember(row: TileRow) {
  const db = await openDb();
  await done(db.transaction(STORE, "readwrite").objectStore(STORE).put(row));
  const count = await done(db.transaction(STORE, "readonly").objectStore(STORE).count());
  if (count <= CAP) return;
  const extra = count - CAP;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    let dropped = 0;
    const cursor = tx.objectStore(STORE).index("at").openCursor();
    cursor.onsuccess = () => {
      const current = cursor.result;
      if (!current || dropped >= extra) return;
      current.delete();
      dropped += 1;
      current.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** A blob URL for a tile already viewed, or the live tile saved for a week. */
export async function cachedTileSrc(key: string, url: string) {
  let row: TileRow | undefined;
  try {
    const db = await openDb();
    row = await done(db.transaction(STORE, "readonly").objectStore(STORE).get(key));
  } catch {
    row = undefined;
  }
  if (row && Date.now() - row.at < MAX_AGE) return URL.createObjectURL(row.blob);
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(String(response.status));
    const blob = await response.blob();
    if (!blob.size || !blob.type.startsWith("image/")) throw new Error("Not a map tile");
    try {
      await remember({ key, blob, at: Date.now() });
    } catch {
      // A full or blocked store still shows the live tile.
    }
    return URL.createObjectURL(blob);
  } catch (error) {
    if (row) return URL.createObjectURL(row.blob);
    throw error;
  }
}
