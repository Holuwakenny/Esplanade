import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocsFromServer,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "./firebase";
import { SnagItem } from "../types";

const SNAGS_COLLECTION = "snags";
const SNAGS_CACHE_KEY = "gmh_snags_cache_v1";
const SNAGS_QUEUE_KEY = "gmh_snags_pending_queue_v1";

const snagChannel =
  typeof window !== "undefined" && "BroadcastChannel" in window
    ? new BroadcastChannel("gmh_snags_sync_channel")
    : null;

export function getCachedSnags(): SnagItem[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(SNAGS_CACHE_KEY);
    return raw ? (JSON.parse(raw) as SnagItem[]) : [];
  } catch {
    return [];
  }
}

export function saveCachedSnags(snags: SnagItem[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(SNAGS_CACHE_KEY, JSON.stringify(snags));
  } catch (e) {
    console.warn("[SnagsCache] Storage limit notice:", e);
  }
}

interface PendingSnagOp {
  type: "upsert" | "delete";
  snag?: SnagItem;
  id: string;
}

function getPendingSnagQueue(): PendingSnagOp[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(SNAGS_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as PendingSnagOp[]) : [];
  } catch {
    return [];
  }
}

function savePendingSnagQueue(ops: PendingSnagOp[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    if (ops.length === 0) {
      localStorage.removeItem(SNAGS_QUEUE_KEY);
    } else {
      localStorage.setItem(SNAGS_QUEUE_KEY, JSON.stringify(ops));
    }
  } catch {
    // ignore
  }
}

function queueSnagOp(op: PendingSnagOp) {
  const queue = getPendingSnagQueue().filter((q) => q.id !== op.id);
  queue.push(op);
  savePendingSnagQueue(queue);
}

export function sortSnags(list: SnagItem[]): SnagItem[] {
  return [...list].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function computeSnagsFingerprint(list: SnagItem[]): string {
  return list
    .map((s) => `${s.id}:${s.updatedAt || ""}:${s.status}:${s.photos?.length || 0}`)
    .join("|");
}

export function mergeSnagsLists(remote: SnagItem[], local: SnagItem[]): SnagItem[] {
  const pendingOps = getPendingSnagQueue();
  const pendingDeletedIds = new Set(
    pendingOps.filter((o) => o.type === "delete").map((o) => o.id)
  );
  const map = new Map<string, SnagItem>();

  remote.forEach((s) => {
    if (s && s.id && !pendingDeletedIds.has(s.id)) {
      map.set(s.id, s);
    }
  });

  local.forEach((s) => {
    if (!s || !s.id || pendingDeletedIds.has(s.id)) return;
    const existing = map.get(s.id);
    if (!existing) {
      // Only keep local-only if it's in pending queue (not yet pushed)
      const isPending = pendingOps.some((o) => o.id === s.id && o.type === "upsert");
      if (isPending) map.set(s.id, s);
    } else {
      const rTs = new Date(existing.updatedAt || 0).getTime();
      const lTs = new Date(s.updatedAt || 0).getTime();
      if (lTs > rTs) {
        map.set(s.id, s);
      }
    }
  });

  return sortSnags(Array.from(map.values()));
}

export async function flushPendingSnagQueue(): Promise<void> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  const ops = getPendingSnagQueue();
  if (ops.length === 0) return;

  const remaining: PendingSnagOp[] = [];
  for (const op of ops) {
    try {
      if (op.type === "upsert" && op.snag) {
        await setDoc(doc(db, SNAGS_COLLECTION, op.id), op.snag, { merge: true });
      } else if (op.type === "delete") {
        await deleteDoc(doc(db, SNAGS_COLLECTION, op.id));
      }
    } catch {
      remaining.push(op);
    }
  }
  savePendingSnagQueue(remaining);
}

export async function saveSnagToCloud(snag: SnagItem, allCurrentSnags: SnagItem[]): Promise<boolean> {
  saveCachedSnags(allCurrentSnags);
  if (snagChannel) {
    try {
      snagChannel.postMessage({ type: "SNAGS_UPDATE", snags: allCurrentSnags });
    } catch {
      // ignore
    }
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    queueSnagOp({ type: "upsert", id: snag.id, snag });
    return false;
  }

  try {
    await setDoc(doc(db, SNAGS_COLLECTION, snag.id), snag, { merge: true });
    return true;
  } catch (err: any) {
    queueSnagOp({ type: "upsert", id: snag.id, snag });
    const msg = String(err?.message || err || "");
    if (msg.toLowerCase().includes("permission") || err?.code === "permission-denied") {
      handleFirestoreError(err, OperationType.WRITE, `${SNAGS_COLLECTION}/${snag.id}`);
    }
    console.warn("[Snags] Cloud write queued for retry:", msg);
    return false;
  }
}

export async function deleteSnagFromCloud(snagId: string, remainingSnags: SnagItem[]): Promise<boolean> {
  saveCachedSnags(remainingSnags);
  if (snagChannel) {
    try {
      snagChannel.postMessage({ type: "SNAGS_UPDATE", snags: remainingSnags });
    } catch {
      // ignore
    }
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    queueSnagOp({ type: "delete", id: snagId });
    return false;
  }

  try {
    await deleteDoc(doc(db, SNAGS_COLLECTION, snagId));
    return true;
  } catch (err: any) {
    queueSnagOp({ type: "delete", id: snagId });
    const msg = String(err?.message || err || "");
    if (msg.toLowerCase().includes("permission") || err?.code === "permission-denied") {
      handleFirestoreError(err, OperationType.DELETE, `${SNAGS_COLLECTION}/${snagId}`);
    }
    console.warn("[Snags] Cloud delete queued for retry:", msg);
    return false;
  }
}

export async function pullLatestSnagsFromServer(): Promise<SnagItem[] | null> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return null;
  try {
    await flushPendingSnagQueue();
    const snap = await getDocsFromServer(collection(db, SNAGS_COLLECTION));
    const remote: SnagItem[] = [];
    snap.forEach((d) => {
      const data = d.data() as SnagItem;
      if (data && data.id) remote.push(data);
    });
    const merged = mergeSnagsLists(remote, getCachedSnags());
    saveCachedSnags(merged);
    return merged;
  } catch (err) {
    console.warn("[Snags] Active server pull notice:", err);
    return null;
  }
}

export function subscribeToSnags(onUpdate: (snags: SnagItem[]) => void): () => void {
  const unsubs: (() => void)[] = [];

  if (snagChannel) {
    const handler = (event: MessageEvent) => {
      if (event.data?.type === "SNAGS_UPDATE" && Array.isArray(event.data.snags)) {
        onUpdate(event.data.snags);
      }
    };
    snagChannel.addEventListener("message", handler);
    unsubs.push(() => snagChannel.removeEventListener("message", handler));
  }

  const unsub = onSnapshot(
    collection(db, SNAGS_COLLECTION),
    (snapshot) => {
      if (snapshot.metadata.hasPendingWrites) return;
      const remote: SnagItem[] = [];
      snapshot.forEach((d) => {
        const data = d.data() as SnagItem;
        if (data && data.id) remote.push(data);
      });
      const merged = mergeSnagsLists(remote, getCachedSnags());
      saveCachedSnags(merged);
      onUpdate(merged);
    },
    (err: any) => {
      const msg = String(err?.message || err || "");
      if (msg.toLowerCase().includes("permission") || err?.code === "permission-denied") {
        handleFirestoreError(err, OperationType.GET, SNAGS_COLLECTION);
      }
      console.warn("[Snags] Subscription warning:", msg);
    }
  );
  unsubs.push(unsub);

  return () => unsubs.forEach((u) => u());
}
