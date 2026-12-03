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
const DELETED_SNAGS_KEY = "gmh_snags_deleted_v1";

const snagChannel =
  typeof window !== "undefined" && "BroadcastChannel" in window
    ? new BroadcastChannel("gmh_snags_sync_channel")
    : null;

interface PendingSnagOp {
  type: "upsert" | "delete";
  snag?: SnagItem;
  id: string;
}

// Authoritative in-memory state prevents stale cache rollbacks when localStorage hits photo quota limits
let inMemorySnags: SnagItem[] | null = null;
let inMemoryPendingSnagMap = new Map<string, PendingSnagOp>();
let inMemoryDeletedSnagSet = new Set<string>();

function loadDeletedSnagIds(): Set<string> {
  if (inMemoryDeletedSnagSet.size > 0) return inMemoryDeletedSnagSet;
  if (typeof localStorage === "undefined") return inMemoryDeletedSnagSet;
  try {
    const raw = localStorage.getItem(DELETED_SNAGS_KEY);
    if (raw) {
      const arr = JSON.parse(raw) as string[];
      if (Array.isArray(arr)) {
        arr.forEach((id) => inMemoryDeletedSnagSet.add(id));
      }
    }
  } catch {
    // ignore
  }
  return inMemoryDeletedSnagSet;
}

function recordDeletedSnagId(snagId: string): void {
  loadDeletedSnagIds().add(snagId);
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(
      DELETED_SNAGS_KEY,
      JSON.stringify(Array.from(inMemoryDeletedSnagSet).slice(-150))
    );
  } catch {
    // ignore
  }
}

function clearDeletedSnagId(snagId: string): void {
  if (loadDeletedSnagIds().delete(snagId) && typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(DELETED_SNAGS_KEY, JSON.stringify(Array.from(inMemoryDeletedSnagSet)));
    } catch {
      // ignore
    }
  }
}

function trimSnagsForStorage(snags: SnagItem[]): SnagItem[] {
  return snags.slice(0, 40).map((s, idx) => ({
    ...s,
    photos: idx < 8 ? (s.photos || []).slice(0, 2) : [],
    photoCaptions: idx < 8 ? (s.photoCaptions || []).slice(0, 2) : [],
  }));
}

export function getCachedSnags(): SnagItem[] {
  if (inMemorySnags !== null) return inMemorySnags;
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(SNAGS_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as SnagItem[]) : [];
    inMemorySnags = Array.isArray(parsed) ? parsed : [];
    return inMemorySnags;
  } catch {
    return [];
  }
}

export function saveCachedSnags(snags: SnagItem[]): void {
  const sorted = sortSnags(snags);
  inMemorySnags = sorted;
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(SNAGS_CACHE_KEY, JSON.stringify(sorted));
  } catch {
    try {
      localStorage.setItem(SNAGS_CACHE_KEY, JSON.stringify(trimSnagsForStorage(sorted)));
    } catch (e) {
      console.warn("[SnagsCache] Storage limit notice:", e);
    }
  }
}

function getPendingSnagQueue(): PendingSnagOp[] {
  const merged = new Map<string, PendingSnagOp>();
  if (typeof localStorage !== "undefined") {
    try {
      const raw = localStorage.getItem(SNAGS_QUEUE_KEY);
      const parsed = raw ? (JSON.parse(raw) as PendingSnagOp[]) : [];
      if (Array.isArray(parsed)) {
        parsed.forEach((op) => {
          if (op && op.id) merged.set(op.id, op);
        });
      }
    } catch {
      // ignore
    }
  }
  inMemoryPendingSnagMap.forEach((val, key) => {
    merged.set(key, val);
  });
  return Array.from(merged.values());
}

function savePendingSnagQueue(ops: PendingSnagOp[]): void {
  inMemoryPendingSnagMap = new Map(ops.filter((o) => o && o.id).map((o) => [o.id, o]));
  if (typeof localStorage === "undefined") return;
  try {
    if (ops.length === 0) {
      localStorage.removeItem(SNAGS_QUEUE_KEY);
    } else {
      localStorage.setItem(SNAGS_QUEUE_KEY, JSON.stringify(ops));
    }
  } catch {
    try {
      const trimmed = ops.map((o) =>
        o.snag ? { ...o, snag: { ...o.snag, photos: (o.snag.photos || []).slice(0, 1) } } : o
      );
      localStorage.setItem(SNAGS_QUEUE_KEY, JSON.stringify(trimmed));
    } catch {
      // inMemoryPendingSnagMap holds full operations safely
    }
  }
}

function queueSnagOp(op: PendingSnagOp) {
  const queue = getPendingSnagQueue().filter((q) => q.id !== op.id);
  queue.push(op);
  savePendingSnagQueue(queue);
}

const MAX_FIRESTORE_SNAG_BYTES = 880_000;

function sanitizeSnagForFirestore(snag: SnagItem): SnagItem {
  const clean: SnagItem = JSON.parse(JSON.stringify(snag));
  if (JSON.stringify(clean).length <= MAX_FIRESTORE_SNAG_BYTES) {
    return clean;
  }
  while (JSON.stringify(clean).length > MAX_FIRESTORE_SNAG_BYTES && clean.photos.length > 0) {
    clean.photos.pop();
    if (clean.photoCaptions && clean.photoCaptions.length > clean.photos.length) {
      clean.photoCaptions.pop();
    }
  }
  return clean;
}

export function sortSnags(list: SnagItem[]): SnagItem[] {
  return [...list].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function computeSnagsFingerprint(list: SnagItem[]): string {
  return list
    .map(
      (s) =>
        `${s.id}:${s.updatedAt || ""}:${s.status}:${s.severity}:${s.photos?.length || 0}:${
          s.description?.length || 0
        }`
    )
    .join("|");
}

export function mergeSnagsLists(remote: SnagItem[], local: SnagItem[]): SnagItem[] {
  const pendingOps = getPendingSnagQueue();
  const pendingDeletedIds = new Set(
    pendingOps.filter((o) => o.type === "delete").map((o) => o.id)
  );
  const tombstonedIds = loadDeletedSnagIds();
  const isDeleted = (id: string) => pendingDeletedIds.has(id) || tombstonedIds.has(id);
  const map = new Map<string, SnagItem>();

  remote.forEach((s) => {
    if (s && s.id && !isDeleted(s.id)) {
      map.set(s.id, s);
    }
  });

  // Overlay pending upserts immediately so in-flight writes never flicker away on snapshot
  pendingOps.forEach((op) => {
    if (op.type === "upsert" && op.snag && !isDeleted(op.id)) {
      const existing = map.get(op.id);
      if (!existing) {
        map.set(op.id, op.snag);
      } else {
        const rTs = new Date(existing.updatedAt || 0).getTime();
        const lTs = new Date(op.snag.updatedAt || 0).getTime();
        if (lTs >= rTs) map.set(op.id, op.snag);
      }
    }
  });

  local.forEach((s) => {
    if (!s || !s.id || isDeleted(s.id)) return;
    const existing = map.get(s.id);
    if (!existing) {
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
        await setDoc(doc(db, SNAGS_COLLECTION, op.id), sanitizeSnagForFirestore(op.snag), {
          merge: true,
        });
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
  clearDeletedSnagId(snag.id);
  saveCachedSnags(allCurrentSnags);
  queueSnagOp({ type: "upsert", id: snag.id, snag });

  if (snagChannel) {
    try {
      snagChannel.postMessage({ type: "SNAGS_UPDATE", snags: allCurrentSnags });
    } catch {
      // ignore
    }
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return false;
  }

  try {
    await setDoc(doc(db, SNAGS_COLLECTION, snag.id), sanitizeSnagForFirestore(snag), {
      merge: true,
    });
    const latestPending = inMemoryPendingSnagMap.get(snag.id);
    if (!latestPending || latestPending.snag?.updatedAt === snag.updatedAt) {
      savePendingSnagQueue(getPendingSnagQueue().filter((q) => q.id !== snag.id));
    }
    return true;
  } catch (err: any) {
    const msg = String(err?.message || err || "");
    if (msg.toLowerCase().includes("permission") || err?.code === "permission-denied") {
      handleFirestoreError(err, OperationType.WRITE, `${SNAGS_COLLECTION}/${snag.id}`);
    }
    console.warn("[Snags] Cloud write queued for retry:", msg);
    return false;
  }
}

export async function deleteSnagFromCloud(snagId: string, remainingSnags: SnagItem[]): Promise<boolean> {
  recordDeletedSnagId(snagId);
  saveCachedSnags(remainingSnags);
  queueSnagOp({ type: "delete", id: snagId });

  if (snagChannel) {
    try {
      snagChannel.postMessage({ type: "SNAGS_UPDATE", snags: remainingSnags });
    } catch {
      // ignore
    }
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return false;
  }

  try {
    await deleteDoc(doc(db, SNAGS_COLLECTION, snagId));
    savePendingSnagQueue(getPendingSnagQueue().filter((q) => q.id !== snagId));
    return true;
  } catch (err: any) {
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
        inMemorySnags = event.data.snags;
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
