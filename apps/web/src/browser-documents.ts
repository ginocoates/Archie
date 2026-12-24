import type { Model } from "@archie/model/context";

export type BrowserDocument = {
  id: string;
  generation: number;
  savedAt: number;
  model: Model;
  forkedFrom?: string;
};

const databaseName = "archie-browser-models";
let opening: Promise<IDBDatabase> | undefined;

function database() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      request.result
        .createObjectStore("documents", { keyPath: "id" })
        .createIndex("updated", "savedAt");
    };
    request.onerror = () => reject(request.error);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(Error("Browser model storage is blocked."));
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) return db.close();
      db.onversionchange = () => {
        db.close();
        opening = undefined;
      };
      db.onclose = () => {
        opening = undefined;
      };
      resolve(db);
    };
  }).catch((error: unknown) => {
    opening = undefined;
    throw error;
  }));
}

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withDocuments<T>(write: boolean, action: (documents: IDBObjectStore) => Promise<T>) {
  const db = await database();
  const transaction = write
    ? db.transaction("documents", "readwrite", { durability: "strict" })
    : db.transaction("documents");
  const done = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? Error("Browser storage was interrupted."));
  });
  try {
    const value = await action(transaction.objectStore("documents"));
    await done;
    return value;
  } catch (error) {
    try {
      transaction.abort();
    } catch {
      // The rejected request may have already ended the transaction.
    }
    await done.catch(() => {});
    throw error;
  }
}

export const loadDocument = (id?: string) =>
  withDocuments(false, async (store) => {
    if (id !== undefined) return (await result(store.get(id))) as BrowserDocument | undefined;
    const newest = await result(store.index("updated").openCursor(null, "prev"));
    return newest?.value as BrowserDocument | undefined;
  });

export function listDocuments() {
  return withDocuments(false, (store) => {
    const rows: { id: string; name: string; savedAt: number; recovered: boolean }[] = [];
    return new Promise<typeof rows>((resolve, reject) => {
      const request = store.index("updated").openCursor(null, "prev");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return resolve(rows);
        const row = cursor.value as BrowserDocument;
        rows.push({
          id: row.id,
          name: row.model.name,
          savedAt: row.savedAt,
          recovered: Boolean(row.forkedFrom),
        });
        cursor.continue();
      };
    });
  });
}

/** Compare and write in one IndexedDB transaction, serialized across all tabs.
 * A stale tab retains its own complete branch without touching the newer row. */
export function checkpointDocument(
  id: string,
  previous: Pick<BrowserDocument, "generation" | "forkedFrom"> | undefined,
  model: Model,
) {
  return withDocuments(true, async (store) => {
    const stored = (await result(store.get(id))) as BrowserDocument | undefined;
    const canUpdate = stored && stored.generation === previous?.generation;
    const next: BrowserDocument = canUpdate
      ? {
          id,
          generation: stored.generation + 1,
          savedAt: Date.now(),
          model,
          forkedFrom: stored.forkedFrom,
        }
      : stored || previous
        ? { id: crypto.randomUUID(), generation: 1, savedAt: Date.now(), model, forkedFrom: id }
        : { id, generation: 1, savedAt: Date.now(), model };
    await result(canUpdate ? store.put(next) : store.add(next));
    return next;
  });
}
