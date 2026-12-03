import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocsFromServer,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "./firebase";
import { DailyReportRecord } from "../types";

const DAILY_REPORTS_COLLECTION = "daily_reports";
const REPORTS_CACHE_KEY = "gmh_daily_reports_cache_v1";
const REPORTS_QUEUE_KEY = "gmh_daily_reports_queue_v1";
const DELETED_REPORTS_KEY = "gmh_daily_reports_deleted_v1";

const reportChannel =
  typeof window !== "undefined" && "BroadcastChannel" in window
    ? new BroadcastChannel("gmh_daily_reports_sync_channel")
    : null;

// Authoritative in-memory state prevents data loss when localStorage hits base64 photo quota limits
let inMemoryReports: DailyReportRecord[] | null = null;
let inMemoryPendingMap = new Map<string, DailyReportRecord>();
let inMemoryDeletedSet = new Set<string>();

function loadDeletedIds(): Set<string> {
  if (inMemoryDeletedSet.size > 0) return inMemoryDeletedSet;
  if (typeof localStorage === "undefined") return inMemoryDeletedSet;
  try {
    const raw = localStorage.getItem(DELETED_REPORTS_KEY);
    if (raw) {
      const arr = JSON.parse(raw) as string[];
      if (Array.isArray(arr)) {
        arr.forEach((id) => inMemoryDeletedSet.add(id));
      }
    }
  } catch {
    // ignore
  }
  return inMemoryDeletedSet;
}

function recordDeletedId(reportId: string): void {
  loadDeletedIds().add(reportId);
  if (typeof localStorage === "undefined") return;
  try {
    const trimmed = Array.from(inMemoryDeletedSet).slice(-100);
    localStorage.setItem(DELETED_REPORTS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore
  }
}

function clearDeletedId(reportId: string): void {
  if (loadDeletedIds().delete(reportId) && typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(DELETED_REPORTS_KEY, JSON.stringify(Array.from(inMemoryDeletedSet)));
    } catch {
      // ignore
    }
  }
}

function trimReportsForStorage(reports: DailyReportRecord[]): DailyReportRecord[] {
  return reports.slice(0, 25).map((r, idx) => ({
    ...r,
    photos: idx < 5 ? (r.photos || []).slice(0, 2) : [],
    entries: (r.entries || []).map((e) => ({
      ...e,
      photos: idx < 5 ? (e.photos || []).slice(0, 1) : [],
    })),
  }));
}

export function getCachedDailyReports(): DailyReportRecord[] {
  if (inMemoryReports !== null) return inMemoryReports;
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(REPORTS_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as DailyReportRecord[]) : [];
    inMemoryReports = Array.isArray(parsed) ? parsed : [];
    return inMemoryReports;
  } catch {
    return [];
  }
}

export function saveCachedDailyReports(reports: DailyReportRecord[]): void {
  const sorted = sortDailyReports(reports);
  inMemoryReports = sorted;
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(REPORTS_CACHE_KEY, JSON.stringify(sorted));
  } catch {
    // If full base64 photos exceed 5MB localStorage quota, store lightweight metadata fallback so text/tasks persist
    try {
      localStorage.setItem(REPORTS_CACHE_KEY, JSON.stringify(trimReportsForStorage(sorted)));
    } catch (e) {
      console.warn("[DailyReportsCache] Storage limit notice:", e);
    }
  }
}

function getPendingQueue(): DailyReportRecord[] {
  const merged = new Map<string, DailyReportRecord>();
  if (typeof localStorage !== "undefined") {
    try {
      const raw = localStorage.getItem(REPORTS_QUEUE_KEY);
      const parsed = raw ? (JSON.parse(raw) as DailyReportRecord[]) : [];
      if (Array.isArray(parsed)) {
        parsed.forEach((item) => {
          if (item && item.id) merged.set(item.id, item);
        });
      }
    } catch {
      // ignore
    }
  }
  inMemoryPendingMap.forEach((val, key) => {
    const existing = merged.get(key);
    if (!existing || new Date(val.updatedAt || 0).getTime() >= new Date(existing.updatedAt || 0).getTime()) {
      merged.set(key, val);
    }
  });
  return Array.from(merged.values());
}

function savePendingQueue(list: DailyReportRecord[]): void {
  inMemoryPendingMap = new Map(list.filter((r) => r && r.id).map((r) => [r.id, r]));
  if (typeof localStorage === "undefined") return;
  try {
    if (list.length === 0) localStorage.removeItem(REPORTS_QUEUE_KEY);
    else localStorage.setItem(REPORTS_QUEUE_KEY, JSON.stringify(list));
  } catch {
    try {
      if (list.length > 0) {
        localStorage.setItem(REPORTS_QUEUE_KEY, JSON.stringify(trimReportsForStorage(list)));
      }
    } catch {
      // inMemoryPendingMap still holds full reports reliably
    }
  }
}

export function sortDailyReports(list: DailyReportRecord[]): DailyReportRecord[] {
  return [...list].sort((a, b) => {
    const dCmp = b.date.localeCompare(a.date);
    if (dCmp !== 0) return dCmp;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

export function computeDailyReportsFingerprint(list: DailyReportRecord[]): string {
  return list
    .map((r) => {
      const entrySig = (r.entries || [])
        .map((e) => `${e.id}:${e.status}:${e.photos?.length || 0}:${e.description?.length || 0}`)
        .join(",");
      return `${r.id}:${r.updatedAt || ""}:${r.weather || ""}:${r.totalWorkers ?? 0}:${
        r.preparedBy || ""
      }:${r.challenges?.length || 0}:${r.nextDayPlan?.length || 0}:${r.photos?.length || 0}:[${entrySig}]`;
    })
    .join("|");
}

export function mergeDailyReports(
  remote: DailyReportRecord[],
  local: DailyReportRecord[]
): DailyReportRecord[] {
  const pendingIds = new Set(getPendingQueue().map((q) => q.id));
  const deletedIds = loadDeletedIds();
  const map = new Map<string, DailyReportRecord>();

  remote.forEach((r) => {
    if (r && r.id && !deletedIds.has(r.id)) {
      map.set(r.id, r);
    }
  });

  // Also overlay pending queue records directly so in-flight writes are never dropped
  getPendingQueue().forEach((q) => {
    if (!q || !q.id || deletedIds.has(q.id)) return;
    const existing = map.get(q.id);
    if (!existing) {
      map.set(q.id, q);
    } else {
      const rTs = new Date(existing.updatedAt || 0).getTime();
      const lTs = new Date(q.updatedAt || 0).getTime();
      if (lTs >= rTs) map.set(q.id, q);
    }
  });

  local.forEach((r) => {
    if (!r || !r.id || deletedIds.has(r.id)) return;
    const existing = map.get(r.id);
    if (!existing) {
      if (pendingIds.has(r.id)) map.set(r.id, r);
    } else {
      const rTs = new Date(existing.updatedAt || 0).getTime();
      const lTs = new Date(r.updatedAt || 0).getTime();
      if (lTs > rTs) map.set(r.id, r);
    }
  });

  return sortDailyReports(Array.from(map.values()));
}

const MAX_FIRESTORE_REPORT_BYTES = 880_000;

function sanitizeReportForFirestore(report: DailyReportRecord): DailyReportRecord {
  const clean: DailyReportRecord = JSON.parse(JSON.stringify(report));
  const serialized = JSON.stringify(clean);
  if (serialized.length <= MAX_FIRESTORE_REPORT_BYTES) {
    return clean;
  }

  const cloned: DailyReportRecord = JSON.parse(serialized);
  while (JSON.stringify(cloned).length > MAX_FIRESTORE_REPORT_BYTES && cloned.photos.length > 0) {
    cloned.photos.pop();
    if (cloned.photoCaptions && cloned.photoCaptions.length > cloned.photos.length) {
      cloned.photoCaptions.pop();
    }
  }

  if (JSON.stringify(cloned).length > MAX_FIRESTORE_REPORT_BYTES) {
    for (let round = 0; round < 3; round++) {
      for (const entry of cloned.entries) {
        if (entry.photos && entry.photos.length > 1) {
          entry.photos.pop();
        }
      }
      if (JSON.stringify(cloned).length <= MAX_FIRESTORE_REPORT_BYTES) break;
    }
  }

  return cloned;
}

export async function flushPendingDailyReports(): Promise<void> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  const queue = getPendingQueue();
  if (queue.length === 0) return;

  const remaining: DailyReportRecord[] = [];
  for (const rep of queue) {
    try {
      await setDoc(doc(db, DAILY_REPORTS_COLLECTION, rep.id), sanitizeReportForFirestore(rep), {
        merge: true,
      });
    } catch {
      remaining.push(rep);
    }
  }
  savePendingQueue(remaining);
}

export async function saveDailyReportToCloud(
  report: DailyReportRecord,
  allReports: DailyReportRecord[]
): Promise<boolean> {
  clearDeletedId(report.id);
  saveCachedDailyReports(allReports);

  // Immediately enqueue in pending map while Firestore write is in flight so snapshots never revert it
  const pendingBefore = getPendingQueue().filter((x) => x.id !== report.id);
  pendingBefore.push(report);
  savePendingQueue(pendingBefore);

  if (reportChannel) {
    try {
      reportChannel.postMessage({ type: "DAILY_REPORTS_UPDATE", reports: allReports });
    } catch {
      // ignore
    }
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return false;
  }

  try {
    await setDoc(doc(db, DAILY_REPORTS_COLLECTION, report.id), sanitizeReportForFirestore(report), {
      merge: true,
    });
    // Only remove from pending queue if no newer edit overwrote it while setDoc was in flight
    const latestQueued = inMemoryPendingMap.get(report.id);
    if (!latestQueued || latestQueued.updatedAt === report.updatedAt) {
      savePendingQueue(getPendingQueue().filter((x) => x.id !== report.id));
    }
    return true;
  } catch (err: any) {
    const msg = String(err?.message || err || "");
    if (msg.toLowerCase().includes("permission") || err?.code === "permission-denied") {
      handleFirestoreError(err, OperationType.WRITE, `${DAILY_REPORTS_COLLECTION}/${report.id}`);
    }
    console.warn("[DailyReports] Cloud write queued for retry:", msg);
    return false;
  }
}

export async function deleteDailyReportFromCloud(
  reportId: string,
  remainingReports: DailyReportRecord[]
): Promise<boolean> {
  recordDeletedId(reportId);
  savePendingQueue(getPendingQueue().filter((x) => x.id !== reportId));
  saveCachedDailyReports(remainingReports);
  if (reportChannel) {
    try {
      reportChannel.postMessage({ type: "DAILY_REPORTS_UPDATE", reports: remainingReports });
    } catch {
      // ignore
    }
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) return false;
  try {
    await deleteDoc(doc(db, DAILY_REPORTS_COLLECTION, reportId));
    return true;
  } catch (err: any) {
    const msg = String(err?.message || err || "");
    if (msg.toLowerCase().includes("permission") || err?.code === "permission-denied") {
      handleFirestoreError(err, OperationType.DELETE, `${DAILY_REPORTS_COLLECTION}/${reportId}`);
    }
    console.warn("[DailyReports] Cloud delete warning:", msg);
    return false;
  }
}

export async function pullLatestDailyReportsFromServer(): Promise<DailyReportRecord[] | null> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return null;
  try {
    await flushPendingDailyReports();
    const snap = await getDocsFromServer(collection(db, DAILY_REPORTS_COLLECTION));
    const remote: DailyReportRecord[] = [];
    snap.forEach((d) => {
      const data = d.data() as DailyReportRecord;
      if (data && data.id) remote.push(data);
    });
    const merged = mergeDailyReports(remote, getCachedDailyReports());
    saveCachedDailyReports(merged);
    return merged;
  } catch (err) {
    console.warn("[DailyReports] Active pull notice:", err);
    return null;
  }
}

export function subscribeToDailyReports(
  onUpdate: (reports: DailyReportRecord[]) => void
): () => void {
  const unsubs: (() => void)[] = [];

  if (reportChannel) {
    const handler = (event: MessageEvent) => {
      if (event.data?.type === "DAILY_REPORTS_UPDATE" && Array.isArray(event.data.reports)) {
        inMemoryReports = event.data.reports;
        onUpdate(event.data.reports);
      }
    };
    reportChannel.addEventListener("message", handler);
    unsubs.push(() => reportChannel.removeEventListener("message", handler));
  }

  const unsub = onSnapshot(
    collection(db, DAILY_REPORTS_COLLECTION),
    (snapshot) => {
      if (snapshot.metadata.hasPendingWrites) return;
      const remote: DailyReportRecord[] = [];
      snapshot.forEach((d) => {
        const data = d.data() as DailyReportRecord;
        if (data && data.id) remote.push(data);
      });
      const merged = mergeDailyReports(remote, getCachedDailyReports());
      saveCachedDailyReports(merged);
      onUpdate(merged);
    },
    (err: any) => {
      const msg = String(err?.message || err || "");
      if (msg.toLowerCase().includes("permission") || err?.code === "permission-denied") {
        handleFirestoreError(err, OperationType.GET, DAILY_REPORTS_COLLECTION);
      }
      console.warn("[DailyReports] Subscription warning:", msg);
    }
  );
  unsubs.push(unsub);

  return () => unsubs.forEach((u) => u());
}
