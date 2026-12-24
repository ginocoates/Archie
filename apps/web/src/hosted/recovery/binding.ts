import { channelName, sameViewer, type LoginProof, type Viewer } from "./contract";
import { activate, lockProfile, readProfile, RecoveryFenceError, validateProfile } from "./journal";
import { isUuid, isSha } from "../model-contract";

function notify() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(channelName);
  channel.postMessage("changed");
  channel.close();
}
export async function verifyViewer(candidate: Viewer) {
  // Repeating a fully fresh proof once also handles two simultaneous
  // activations of the same live owner, without accepting any old response.
  for (let attempt = 0; attempt < 2; attempt++) {
    const observed = await readProfile();
    const response = await fetch("/api/hosted-binding", {
      cache: "no-store",
      credentials: "same-origin",
    });
    const previous = sameViewer(observed.viewer, candidate)
      ? { ...candidate, generation: observed.generation }
      : null;
    if (!response.ok) {
      if (response.status === 401 && previous) await invalidateOfflineProof(previous);
      throw new RecoveryFenceError();
    }
    const live = (await response.json()) as Viewer;
    if (!isUuid(live.ownerId) || !isSha(live.epoch)) throw new RecoveryFenceError();
    if (!sameViewer(live, candidate)) {
      if (previous) await invalidateOfflineProof(previous);
      throw new RecoveryFenceError();
    }
    try {
      const proof = await activate(live, observed.generation);
      if (proof.generation !== observed.generation) notify();
      return proof;
    } catch (cause) {
      if (!(cause instanceof RecoveryFenceError) || attempt) throw cause;
    }
  }
  throw new RecoveryFenceError();
}
export async function offlineAccess(proof: LoginProof) {
  // A local binding is sufficient only when the server cannot answer.
  // Any reachable HTTP response is authoritative, including 401 and 503.
  let response;
  try {
    response = await fetch("/api/hosted-binding", {
      cache: "no-store",
      credentials: "same-origin",
      redirect: "manual",
    });
  } catch {
    return "offline";
  }
  if (response.status === 401) {
    await invalidateOfflineProof(proof);
    return "denied";
  }
  if (!response.ok) return "denied";
  try {
    const live = (await response.json()) as Viewer;
    if (!isUuid(live.ownerId) || !isSha(live.epoch)) return "denied";
    if (sameViewer(proof, live)) return "authorized";
    await invalidateOfflineProof(proof);
    return "denied";
  } catch {
    return "denied";
  }
}
async function invalidateOfflineProof(proof: LoginProof) {
  try {
    await lockViewer(proof);
  } catch {
    // A newer binding has its own fence; never clear it on this result.
    // Any storage failure also denies access in this tab.
  }
}
export async function currentOfflineViewer(): Promise<LoginProof | null> {
  const profile = await readProfile();
  if (!profile.viewer || profile.locked.includes(profile.viewer.epoch)) return null;
  return { ...profile.viewer, generation: profile.generation };
}
export async function lockViewer(proof: LoginProof) {
  await lockProfile(proof);
  notify();
}
export function watchViewer(proof: LoginProof, onInvalid: () => void) {
  const check = () =>
    void validateProfile(proof).then((valid) => {
      if (!valid) onInvalid();
    }, onInvalid);
  const channel =
    typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(channelName);
  channel?.addEventListener("message", check);
  window.addEventListener("pageshow", check);
  document.addEventListener("visibilitychange", check);
  const timer = window.setInterval(check, 3000);
  check();
  return () => {
    channel?.close();
    window.removeEventListener("pageshow", check);
    document.removeEventListener("visibilitychange", check);
    window.clearInterval(timer);
  };
}

export async function recoveryCredential(proof: LoginProof) {
  if (!(await validateProfile(proof))) throw new RecoveryFenceError();
  const response = await fetch("/api/hosted-binding?write=1", {
    cache: "no-store",
    credentials: "same-origin",
    redirect: "manual",
  });
  if (response.status === 401) {
    await invalidateOfflineProof(proof);
    throw new RecoveryFenceError();
  }
  if (!response.ok) throw Error("The server could not confirm your session.");
  const candidate = (await response.json()) as Viewer & { csrf?: unknown };
  if (!isUuid(candidate.ownerId) || !isSha(candidate.epoch))
    throw Error("The server sent an invalid session proof.");
  if (!sameViewer(proof, candidate)) {
    await invalidateOfflineProof(proof);
    throw new RecoveryFenceError();
  }
  if (typeof candidate.csrf !== "string" || !candidate.csrf)
    throw Error("The server did not supply a write credential.");
  if (!(await validateProfile(proof))) throw new RecoveryFenceError();
  return candidate.csrf;
}
