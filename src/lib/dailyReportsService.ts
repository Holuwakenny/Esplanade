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

const reportChannel =
  typeof window !== "undefined" && "BroadcastChannel" in window
    ? new BroadcastChannel("gmh_daily_reports_sync_channel")
    : null;

export function getCachedDailyReports(): DailyReportRecord[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(REPORTS_CACHE_KEY);
    return raw ? (JSON.parse(raw) as DailyReportRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveCachedDailyReports(reports: DailyReportRecord[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(REPORTS_CACHE_KEY, JSON.stringify(reports));
  } catch (e) {
    console.warn("[DailyReportsCache] Storage limit notice:", e);
  }
}

function getPendingQueue(): DailyReportRecord[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(REPORTS_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as DailyReportRecord[]) : [];
  } catch {
    return [];
  }
}

function savePendingQueue(list: DailyReportRecord[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    if (list.length === 0) localStorage.removeItem(REPORTS_QUEUE_KEY);
    else localStorage.setItem(REPORTS_QUEUE_KEY, JSON.stringify(list));
  } catch {
    // ignore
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
    .map(
      (r) =>
        `${r.id}:${r.updatedAt || ""}:${r.entries?.length || 0}:${r.photos?.length || 0}`
    )
    .join("|");
}

export function mergeDailyReports(
  remote: DailyReportRecord[],
  local: DailyReportRecord[]
): DailyReportRecord[] {
  const pendingIds = new Set(getPendingQueue().map((q) => q.id));
  const map = new Map<string, DailyReportRecord>();

  remote.forEach((r) => {
    if (r && r.id) map.set(r.id, r);
  });

  local.forEach((r) => {
    if (!r || !r.id) return;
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
  // Remove undefined keys for Firestore compatibility
  const clean: DailyReportRecord = JSON.parse(JSON.stringify(report));
  let serialized = JSON.stringify(clean);
  if (serialized.length <= MAX_FIRESTORE_REPORT_BYTES) {
    return clean;
  }

  // If oversized due to many base64 images, trim extra general photos first while keeping at least 1 photo per task
  const cloned: DailyReportRecord = JSON.parse(serialized);
  while (JSON.stringify(cloned).length > MAX_FIRESTORE_REPORT_BYTES && cloned.photos.length > 0) {
    cloned.photos.pop();
    if (cloned.photoCaptions && cloned.photoCaptions.length > cloned.photos.length) {
      cloned.photoCaptions.pop();
    }
  }

  // Still over limit? Trim secondary photos on tasks cleanly while keeping primary photo per task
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
  saveCachedDailyReports(allReports);
  if (reportChannel) {
    try {
      reportChannel.postMessage({ type: "DAILY_REPORTS_UPDATE", reports: allReports });
    } catch {
      // ignore
    }
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const q = getPendingQueue().filter((x) => x.id !== report.id);
    q.push(report);
    savePendingQueue(q);
    return false;
  }

  try {
    await setDoc(doc(db, DAILY_REPORTS_COLLECTION, report.id), sanitizeReportForFirestore(report), {
      merge: true,
    });
    return true;
  } catch (err: any) {
    const q = getPendingQueue().filter((x) => x.id !== report.id);
    q.push(report);
    savePendingQueue(q);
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
