import { validateModel } from "@archie/model/schema";
import type { HostedSnapshot } from "../model-contract";
import {
  sameViewer,
  shellProtocol,
  type Fence,
  type Journal,
  type LoginProof,
  type Profile,
  type Viewer,
} from "./contract";

const databaseName = "archie-hosted-work-v1";
const deletionKey = (ownerId: string, modelId: string) => "deletion:" + ownerId + ":" + modelId;
export type DeletionReservation = {
  key: string;
  id: string;
  fingerprint: string;
  modelId: string;
  name: string;
};
const empty = (): Profile => ({ key: "active", generation: 0, viewer: null, locked: [] });
let opening: Promise<IDBDatabase> | null = null;
function database() {
  if (opening) return opening;
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("profile", { keyPath: "key" });
      request.result
        .createObjectStore("branches", { keyPath: "id" })
        .createIndex("owner", "ownerId");
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        opening = null;
      };
      resolve(database);
    };
  }).catch((cause: unknown) => {
    opening = null;
    throw cause;
  });
  return opening;
}
function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function withJournal<T>(
  write: boolean,
  operation: (profile: IDBObjectStore, branches: IDBObjectStore) => Promise<T>,
) {
  const db = await database();
  const transaction = db.transaction(["profile", "branches"], write ? "readwrite" : "readonly");
  const completion = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? Error("The local checkpoint could not be saved."));
  });
  try {
    const value = await operation(
      transaction.objectStore("profile"),
      transaction.objectStore("branches"),
    );
    await completion;
    return value;
  } catch (cause) {
    try {
      transaction.abort();
    } catch {
      /* Already ended. */
    }
    await completion.catch(() => {});
    throw cause;
  }
}
const active = async (store: IDBObjectStore): Promise<Profile> =>
  ((await result(store.get("active"))) as Profile | undefined) ?? empty();
export const readProfile = () => withJournal(false, (profile) => active(profile));
export class RecoveryFenceError extends Error {
  constructor() {
    super("This editor no longer owns the active recovery branch.");
  }
}
const permits = (profile: Profile, proof: LoginProof) =>
  profile.generation === proof.generation &&
  sameViewer(profile.viewer, proof) &&
  !profile.locked.includes(proof.epoch);
export async function validateProfile(proof: LoginProof) {
  return permits(await readProfile(), proof);
}
export const activate = (candidate: Viewer, observed: number) =>
  withJournal(true, async (store) => {
    const profile = await active(store);
    if (profile.generation !== observed || profile.locked.includes(candidate.epoch))
      throw new RecoveryFenceError();
    if (sameViewer(profile.viewer, candidate)) return { ...candidate, generation: observed };
    const generation = profile.generation + 1;
    await result(store.put({ ...profile, generation, viewer: candidate } satisfies Profile));
    return { ...candidate, generation };
  });
export const lockProfile = (proof: LoginProof) =>
  withJournal(true, async (store) => {
    const profile = await active(store);
    if (!permits(profile, proof)) throw new RecoveryFenceError();
    await result(
      store.put({
        ...profile,
        generation: profile.generation + 1,
        viewer: null,
        locked: [...profile.locked, proof.epoch],
      } satisfies Profile),
    );
  });
const hasWork = (row: Journal) =>
  !!(row.actions.length || row.flight || row.localOnly || row.copy || row.conflict);

const lookupKey = (ownerId: string) => "journal-models:" + ownerId;
type JournalLookup = { key: string; models: Record<string, string> };

function rememberLookup(profile: IDBObjectStore, lookup: JournalLookup) {
  return new Promise<void>((resolve) => {
    try {
      const put = profile.put(lookup);
      put.onsuccess = () => resolve();
      put.onerror = (event) => {
        // An optional index write must never make a draft inaccessible.
        event.preventDefault();
        resolve();
      };
    } catch {
      resolve();
    }
  });
}

async function modelJournals(
  profile: IDBObjectStore,
  branches: IDBObjectStore,
  ownerId: string,
  modelId?: string,
) {
  const owner = branches.index("owner");
  if (modelId === undefined) return (await result(owner.getAll(ownerId))) as Journal[];

  // Keep v1 readable by cached clients. The owner index supplies current IDs
  // cheaply, even when an older client wrote a branch without lookup metadata.
  const key = lookupKey(ownerId);
  const [keys, lookup] = await Promise.all([
    result(owner.getAllKeys(ownerId)),
    result(profile.get(key)) as Promise<JournalLookup | undefined>,
  ]);
  const known = lookup?.models ?? {};
  const models: Record<string, string> = Object.create(null);
  const inModel = await Promise.all(
    keys
      .filter((id): id is string => typeof id === "string")
      .map(async (id) => {
        const indexedModel = Object.hasOwn(known, id) ? known[id] : undefined;
        if (indexedModel !== undefined && indexedModel !== modelId) {
          models[id] = indexedModel;
          return undefined;
        }
        const row = (await result(branches.get(id))) as Journal | undefined;
        if (row?.ownerId !== ownerId) return undefined;
        models[id] = row.modelId;
        return row.modelId === modelId ? row : undefined;
      }),
  );
  const live = Object.keys(models);
  if (live.length !== Object.keys(known).length || live.some((id) => models[id] !== known[id]))
    await rememberLookup(profile, { key, models });
  return inModel.filter((row): row is Journal => row !== undefined);
}

const savedChoicePrefix = "saved:";
function savedChoice(source: Journal): Journal {
  return {
    ...source,
    id: savedChoicePrefix + source.id,
    working: source.base,
    actions: [],
    flight: null,
    conflict: false,
    copy: null,
  };
}

export const listJournals = (proof: LoginProof, modelId?: string, pendingOnly = true) =>
  withJournal(modelId !== undefined, async (store, branches) => {
    if (!permits(await active(store), proof)) throw new RecoveryFenceError();
    const rows = (await modelJournals(store, branches, proof.ownerId, modelId)).filter(
      (row) => !row.copiedTo && row.protocol === shellProtocol,
    );
    const pending = rows.filter(hasWork);
    if (pendingOnly) return pending;
    const saved = new Map<string, Journal>();
    for (const row of rows) {
      if (row.localOnly) continue;
      const previous = saved.get(row.modelId);
      if (
        !previous ||
        row.baseRevision > previous.baseRevision ||
        (row.baseRevision === previous.baseRevision && row.savedAnchor)
      )
        saved.set(row.modelId, row);
    }
    return [...pending, ...Array.from(saved.values(), savedChoice)];
  });

function pristineWriter(snapshot: HostedSnapshot, ownerId: string): Journal {
  return {
    id: crypto.randomUUID(),
    modelId: snapshot.id,
    ownerId,
    holder: crypto.randomUUID(),
    lease: 1,
    sequence: 0,
    protocol: shellProtocol,
    baseRevision: snapshot.revision,
    base: snapshot.model,
    working: snapshot.model,
    actions: [],
    flight: null,
    pristine: true,
  };
}

async function saveAnchor(
  store: IDBObjectStore,
  branches: IDBObjectStore,
  snapshot: HostedSnapshot,
  ownerId: string,
) {
  const key = "saved:" + ownerId + ":" + snapshot.id;
  const pointer = (await result(store.get(key))) as { key: string; id: string } | undefined;
  const prior = pointer && ((await result(branches.get(pointer.id))) as Journal | undefined);
  // An older compatible editor may take a real lease on an otherwise passive
  // anchor. Once claimed, it is an ordinary branch: never replace or prune it.
  const sameAnchor =
    prior?.savedAnchor &&
    prior.ownerId === ownerId &&
    prior.modelId === snapshot.id &&
    prior.protocol === shellProtocol;
  if (sameAnchor && prior.baseRevision >= snapshot.revision) return;
  const reusable = sameAnchor && prior.lease === 1 && prior.sequence === 0 && !hasWork(prior);
  const { pristine: _, ...writer } = pristineWriter(snapshot, ownerId);
  const saved = { ...writer, ...(reusable ? { id: prior.id } : {}), savedAnchor: true as const };
  if (reusable) await result(branches.put(saved));
  else {
    await result(branches.add(saved));
    await result(store.put({ key, id: saved.id }));
  }
}

export const newJournal = (snapshot: HostedSnapshot, proof: LoginProof) =>
  withJournal(true, async (store, branches) => {
    if (!permits(await active(store), proof)) throw new RecoveryFenceError();
    await saveAnchor(store, branches, snapshot, proof.ownerId);
    return pristineWriter(snapshot, proof.ownerId);
  });

export async function claimJournal(proof: LoginProof, id: string) {
  return withJournal(true, async (store, branches) => {
    if (!permits(await active(store), proof)) throw new RecoveryFenceError();
    const saved = id.startsWith(savedChoicePrefix);
    const key = saved ? id.slice(savedChoicePrefix.length) : id;
    const old = (await result(branches.get(key))) as Journal | undefined;
    if (!old || old.ownerId !== proof.ownerId || old.protocol !== shellProtocol || old.copiedTo)
      throw new RecoveryFenceError();
    if (saved) {
      if (old.localOnly) throw new RecoveryFenceError();
      return pristineWriter(
        { id: old.modelId, revision: old.baseRevision, model: validateModel(old.base) },
        proof.ownerId,
      );
    }
    // A rejected draft must not fence an older editor that can still open it.
    const base = validateModel(old.base);
    const working = validateModel(old.working);
    const item = { ...old, lease: old.lease + 1, holder: crypto.randomUUID() };
    await result(branches.put(item));
    return { ...item, base, working };
  });
}
export async function checkpoint(
  fence: Fence,
  sequence: number,
  amend: (before: Journal) => Partial<Journal>,
  pristine?: Journal,
) {
  return withJournal(true, async (store, branches) => {
    if (!permits(await active(store), fence.proof)) throw new RecoveryFenceError();
    const existing = (await result(branches.get(fence.id))) as Journal | undefined;
    const before =
      existing ??
      (pristine?.pristine === true &&
      pristine.id === fence.id &&
      pristine.sequence === 0 &&
      pristine.lease === 1 &&
      !hasWork(pristine)
        ? pristine
        : undefined);
    if (
      !before ||
      before.ownerId !== fence.proof.ownerId ||
      before.protocol !== shellProtocol ||
      before.lease !== fence.lease ||
      before.holder !== fence.holder ||
      before.sequence !== sequence
    )
      throw new RecoveryFenceError();
    const update = amend(before);
    if (update.copy && !before.copy && !before.localOnly) {
      const deletion = await result(store.get(deletionKey(before.ownerId, before.modelId)));
      if (deletion)
        throw Error(
          "A deletion is being checked. Finish that request before making a recovered copy.",
        );
    }
    const { pristine: _, savedAnchor: _anchor, ...committed } = before;
    const next = {
      ...committed,
      ...update,
      id: before.id,
      modelId: before.modelId,
      ownerId: before.ownerId,
      protocol: before.protocol,
      holder: before.holder,
      lease: before.lease,
      sequence: sequence + 1,
    };
    if (!next.localOnly && next.baseRevision > before.baseRevision) {
      await saveAnchor(
        store,
        branches,
        {
          id: next.modelId,
          revision: next.baseRevision,
          model: next.base,
        },
        fence.proof.ownerId,
      );
    }
    if (
      existing &&
      before.flight &&
      !next.flight &&
      !next.copiedTo &&
      next.baseRevision > before.baseRevision &&
      !hasWork(next)
    ) {
      // The verified receipt and anchor update are in the same transaction.
      // A fresh, in-memory writer leaves no snapshot behind and cannot be
      // mistaken for the retired lease by any tab holding its former key.
      await result(branches.delete(before.id));
      return pristineWriter(
        { id: next.modelId, revision: next.baseRevision, model: next.base },
        next.ownerId,
      );
    }
    if (existing) await result(branches.put(next));
    else await result(branches.add(next));
    return next;
  });
}

export function cloneLocalDraft(fence: Fence, expected?: string) {
  return withJournal(true, async (store, branches) => {
    if (!permits(await active(store), fence.proof)) throw new RecoveryFenceError();
    const before = (await result(branches.get(fence.id))) as Journal | undefined;
    if (
      !before ||
      before.ownerId !== fence.proof.ownerId ||
      before.holder !== fence.holder ||
      before.lease !== fence.lease ||
      (!!expected && before.copy?.envelope.requestId !== expected) ||
      (!expected && !before.actions.length && !before.flight && !before.conflict)
    )
      throw new RecoveryFenceError();
    const frozen = before.copy?.envelope.payload.model ?? before.working;
    const id = crypto.randomUUID();
    const draft: Journal = {
      id,
      modelId: id,
      ownerId: before.ownerId,
      holder: crypto.randomUUID(),
      lease: 1,
      sequence: 0,
      protocol: shellProtocol,
      baseRevision: 0,
      base: frozen,
      working: frozen,
      actions: [],
      flight: null,
      localOnly: true,
    };
    await result(branches.add(draft));
    return draft;
  });
}

export function checkWriter(fence: Fence, expected: (journal: Journal) => boolean) {
  return withJournal(false, async (store, branches) => {
    if (!permits(await active(store), fence.proof)) throw new RecoveryFenceError();
    const before = (await result(branches.get(fence.id))) as Journal | undefined;
    if (
      !before ||
      before.holder !== fence.holder ||
      before.lease !== fence.lease ||
      before.ownerId !== fence.proof.ownerId ||
      !expected(before)
    )
      throw new RecoveryFenceError();
  });
}

export function pendingDeletion(proof: LoginProof, modelId: string) {
  return withJournal(false, async (store) => {
    if (!permits(await active(store), proof)) throw new RecoveryFenceError();
    return (await result(store.get(deletionKey(proof.ownerId, modelId)))) as
      DeletionReservation | undefined;
  });
}

export function reserveDeletion(
  proof: LoginProof,
  modelId: string,
  id: string,
  fingerprint: string,
  name: string,
  retry: boolean,
) {
  return withJournal(true, async (store, branches) => {
    if (!permits(await active(store), proof)) throw new RecoveryFenceError();
    const key = deletionKey(proof.ownerId, modelId);
    const previous = (await result(store.get(key))) as DeletionReservation | undefined;
    if (previous?.id === id && previous.fingerprint === fingerprint) return;
    if (previous || retry)
      throw Error("A deletion of this model was already checked or is pending in another tab.");
    const owned = await modelJournals(store, branches, proof.ownerId, modelId);
    if (owned.some((branch) => !branch.localOnly && !!branch.copy))
      throw Error("A recovered copy is pending. Check its result before deleting this model.");
    await result(store.add({ key, id, fingerprint, modelId, name } satisfies DeletionReservation));
  });
}

export async function listPendingDeletions(proof: LoginProof) {
  return withJournal(false, async (store) => {
    if (!permits(await active(store), proof)) throw new RecoveryFenceError();
    const prefix = "deletion:" + proof.ownerId + ":";
    return (await result(
      store.getAll(IDBKeyRange.bound(prefix, prefix + "\uffff")),
    )) as DeletionReservation[];
  });
}

export function releaseDeletion(proof: LoginProof, modelId: string, id: string, deleted = false) {
  return withJournal(true, async (store, branches) => {
    if (!permits(await active(store), proof)) throw new RecoveryFenceError();
    const key = deletionKey(proof.ownerId, modelId);
    const previous = (await result(store.get(key))) as DeletionReservation | undefined;
    if (previous?.id !== id) return;
    if (deleted) {
      const owned = await modelJournals(store, branches, proof.ownerId, modelId);
      for (const branch of owned) {
        if (!branch.localOnly && !branch.copy && (branch.actions.length || branch.flight)) {
          // A verified deletion makes an original save impossible. The draft
          // remains editable and may be explicitly copied to a new identity.
          await result(branches.put({ ...branch, conflict: true, flight: null }));
        }
      }
    }
    await result(store.delete(key));
  });
}

export function storeImportedDraft(proof: LoginProof, draft: Journal) {
  return withJournal(true, async (store, branches) => {
    if (!permits(await active(store), proof) || draft.ownerId !== proof.ownerId)
      throw new RecoveryFenceError();
    await result(branches.add(draft));
    return draft;
  });
}

export function readOwnedDraft(proof: LoginProof, id: string) {
  return withJournal(false, async (store, branches) => {
    if (!permits(await active(store), proof)) throw new RecoveryFenceError();
    const row = (await result(branches.get(id))) as Journal | undefined;
    return row?.ownerId === proof.ownerId &&
      row.protocol === shellProtocol &&
      !row.copiedTo &&
      hasWork(row)
      ? row
      : null;
  });
}
