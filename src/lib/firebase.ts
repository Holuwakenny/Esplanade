import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  setDoc,
  deleteDoc,
  collection,
  onSnapshot,
  getDocsFromServer,
  getDocFromServer,
  Firestore,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";
import { SitesMap } from "../types";
import { saveSitesToIndexedDB, loadSitesFromIndexedDB } from "./indexedDbCache";

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: null,
      email: null,
      emailVerified: null,
      isAnonymous: null,
      tenantId: null,
      providerInfo: [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error:", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

let firestoreInstance: Firestore;
try {
  firestoreInstance = initializeFirestore(
    app,
    {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  firestoreInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export const db = firestoreInstance;

// Startup connectivity test per Firebase guidelines
let connectionTested = false;
export async function testConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, "test", "connection"));
    updateStatus({ isOnline: true });
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.warn("[Firestore] Client appears offline during startup check.");
      updateStatus({ isOnline: false });
    }
    return false;
  }
}

const DOCUMENT_ID = "sites_tracker";
const SITES_COLLECTION = "sites_data";
const CACHE_KEY = "sites_tracker_cached_data";
const QUEUE_KEY = "sites_tracker_pending_queue";
const DELETED_ITEMS_KEY = "sites_tracker_deleted_tombstones";
const DELETED_SITES_KEY = "sites_tracker_deleted_sites";
const DEVICE_ID_KEY = "esplanade_device_id";

// Unique ID per browser/device to distinguish remote updates from echoes
export function getDeviceId(): string {
  if (typeof window === "undefined") return "server";
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = `dev_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return "browser";
  }
}

// Cross-tab sync channel on same device
const syncChannel =
  typeof window !== "undefined" && "BroadcastChannel" in window
    ? new BroadcastChannel("esplanade_sites_sync")
    : null;

export interface SyncStatus {
  isOnline: boolean;
  hasPendingSync: boolean;
  isSyncing: boolean;
  lastSyncedAt?: string;
  lastRemoteSyncAt?: string;
}

type SyncStatusListener = (status: SyncStatus) => void;
const listeners = new Set<SyncStatusListener>();

let currentStatus: SyncStatus = {
  isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
  hasPendingSync: typeof localStorage !== "undefined" && !!localStorage.getItem(QUEUE_KEY),
  isSyncing: false,
};

function updateStatus(patch: Partial<SyncStatus>) {
  currentStatus = { ...currentStatus, ...patch };
  listeners.forEach((fn) => fn(currentStatus));
}

export function subscribeSyncStatus(listener: SyncStatusListener) {
  listeners.add(listener);
  listener(currentStatus);
  return () => {
    listeners.delete(listener);
  };
}

// Sanitize site name to safe Firestore document ID
export function encodeSiteDocId(siteName: string): string {
  return encodeURIComponent(siteName.trim().replace(/\//g, "_")).replace(/%/g, "_");
}

// Manage deletion tombstones so deletes sync reliably between mobile and desktop
function loadTombstones(key: string): Record<string, number> {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveTombstones(key: string, map: Record<string, number>) {
  if (typeof localStorage === "undefined") return;
  try {
    // Keep only recent 200 tombstones sorted by latest timestamp
    const entries = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 200);
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore
  }
}

export function trackDeletedItem(itemId: string) {
  if (!itemId) return;
  const tombstones = loadTombstones(DELETED_ITEMS_KEY);
  tombstones[itemId] = Date.now();
  saveTombstones(DELETED_ITEMS_KEY, tombstones);
}

export function trackDeletedSite(siteName: string) {
  if (!siteName) return;
  const tombstones = loadTombstones(DELETED_SITES_KEY);
  tombstones[siteName] = Date.now();
  saveTombstones(DELETED_SITES_KEY, tombstones);
}

function mergeTombstones(remote?: Record<string, number>): Record<string, number> {
  const local = loadTombstones(DELETED_ITEMS_KEY);
  if (!remote) return local;
  const merged = { ...local };
  for (const [k, ts] of Object.entries(remote)) {
    if (!merged[k] || ts > merged[k]) {
      merged[k] = ts;
    }
  }
  saveTombstones(DELETED_ITEMS_KEY, merged);
  return merged;
}

// Track remote updatedAt per site so we know whether remote or local is fresher
const remoteSiteUpdatedAt = new Map<string, number>();

// Create lightweight metadata copy without deep JSON cloning
function createLightweightStorageCopy(sitesData: SitesMap): SitesMap {
  const result: SitesMap = {};
  for (const [siteKey, siteVal] of Object.entries(sitesData)) {
    if (!siteVal || typeof siteVal !== "object") continue;
    const siteObj: any = {};
    for (const [unitKey, unitVal] of Object.entries(siteVal)) {
      if (unitKey === "_plans") {
        siteObj[unitKey] = unitVal;
        continue;
      }
      if (!unitVal || typeof unitVal !== "object") continue;
      const unitObj: any = {};
      for (const [floorKey, items] of Object.entries(unitVal as any)) {
        if (!Array.isArray(items)) continue;
        unitObj[floorKey] = items.map((item: any) => {
          if (item && Array.isArray(item.photos) && item.photos.length > 0) {
            return { ...item, photos: item.photos.slice(0, 2) };
          }
          return item;
        });
      }
      siteObj[unitKey] = unitObj;
    }
    result[siteKey] = siteObj;
  }
  return result;
}

export function prepareSitePayloadForFirestore(siteData: any): string {
  try {
    const raw = JSON.stringify(siteData);
    if (raw.length <= 850_000) {
      return raw;
    }
    const trimmed = createLightweightStorageCopy({ _site: siteData })._site;
    const pass1 = JSON.stringify(trimmed);
    if (pass1.length <= 850_000) {
      return pass1;
    }
    // Further trim to 1 photo per item if still large
    for (const [uKey, uVal] of Object.entries(trimmed || {})) {
      if (uKey === "_plans" || !uVal || typeof uVal !== "object") continue;
      for (const items of Object.values(uVal as Record<string, any>)) {
        if (!Array.isArray(items)) continue;
        for (const it of items) {
          if (it && Array.isArray(it.photos) && it.photos.length > 1) {
            it.photos = it.photos.slice(0, 1);
          }
        }
      }
    }
    return JSON.stringify(trimmed);
  } catch {
    return JSON.stringify(siteData || {});
  }
}

export function prepareFirestorePayload(sitesData: SitesMap): string {
  try {
    const raw = JSON.stringify(sitesData);
    if (raw.length < 750000) {
      return raw;
    }
    const lightweight = createLightweightStorageCopy(sitesData);
    return JSON.stringify(lightweight);
  } catch {
    return JSON.stringify(createLightweightStorageCopy(sitesData));
  }
}

let localSaveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSitesData: SitesMap | null = null;

function executeLocalSave(sitesData: SitesMap) {
  saveSitesToIndexedDB(sitesData).catch((err) =>
    console.warn("[IndexedDB] Save warning:", err)
  );

  if (typeof localStorage === "undefined") return;
  try {
    const serialized = JSON.stringify(sitesData);
    localStorage.setItem(CACHE_KEY, serialized);
  } catch {
    try {
      const cleansedData = createLightweightStorageCopy(sitesData);
      localStorage.setItem(CACHE_KEY, JSON.stringify(cleansedData));
    } catch (err) {
      console.error("[LocalCache] Error writing localStorage:", err);
    }
  }
}

export function saveToLocalCache(sitesData: SitesMap, immediate: boolean = false): void {
  pendingSitesData = sitesData;
  if (immediate) {
    if (localSaveTimer) {
      clearTimeout(localSaveTimer);
      localSaveTimer = null;
    }
    executeLocalSave(sitesData);
    return;
  }

  if (localSaveTimer) return;
  localSaveTimer = setTimeout(() => {
    localSaveTimer = null;
    if (pendingSitesData) {
      executeLocalSave(pendingSitesData);
    }
  }, 200);
}

export async function getCachedSitesDataAsync(): Promise<SitesMap | null> {
  const idbData = await loadSitesFromIndexedDB();
  if (idbData && Object.keys(idbData).length > 0) {
    return idbData;
  }
  return getCachedSitesData();
}

export function getCachedSitesData(): SitesMap | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn("[OfflineSync] Error reading cache:", e);
  }
  return null;
}

function mergePhotos(remotePhotos?: string[], localPhotos?: string[]): string[] {
  const r = Array.isArray(remotePhotos) ? remotePhotos : [];
  const l = Array.isArray(localPhotos) ? localPhotos : [];
  if (r.length === 0) return l;
  if (l.length === 0) return r;

  const seen = new Set<string>();
  const result: string[] = [];
  for (const p of r) {
    if (p && !seen.has(p)) {
      seen.add(p);
      result.push(p);
    }
  }
  for (const p of l) {
    if (p && !seen.has(p)) {
      seen.add(p);
      result.push(p);
    }
  }
  return result;
}

/**
 * Ensure every work item across all sites/units/floors has a stable unique ID
 * so editing Area or Work never causes duplicate entries during cloud merges.
 */
export function ensureWorkItemIds(sitesData: SitesMap): SitesMap {
  if (!sitesData || typeof sitesData !== "object") return {};
  const result: SitesMap = {};
  for (const [siteName, siteVal] of Object.entries(sitesData)) {
    if (!siteVal || typeof siteVal !== "object") continue;
    const nextSite: any = {};
    for (const [unitName, unitVal] of Object.entries(siteVal)) {
      if (unitName.startsWith("_")) {
        nextSite[unitName] = unitVal;
        continue;
      }
      if (!unitVal || typeof unitVal !== "object") continue;
      const nextUnit: any = {};
      for (const [floorName, items] of Object.entries(unitVal as Record<string, any>)) {
        if (!Array.isArray(items)) {
          nextUnit[floorName] = items;
          continue;
        }
        const seenIds = new Set<string>();
        nextUnit[floorName] = items.map((item: any, idx: number) => {
          if (!item || typeof item !== "object") return item;
          let itemId = typeof item.id === "string" && item.id.trim() ? item.id.trim() : "";
          if (!itemId || seenIds.has(itemId)) {
            const safePrefix = `${siteName}_${unitName}_${floorName}_${idx}`.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 28);
            itemId = `itm-${safePrefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
          }
          seenIds.add(itemId);
          return item.id === itemId ? item : { ...item, id: itemId };
        });
      }
      nextSite[unitName] = nextUnit;
    }
    result[siteName] = nextSite;
  }
  return result;
}

/**
 * Bidirectional smart merge of remote (cloud) and local (device) site maps.
 * Respects updatedAt timestamps AND honors deleted item tombstones so deletions
 * made on mobile or desktop sync cleanly instead of getting resurrected!
 */
export function mergeSitesMaps(
  remote: SitesMap | null | undefined,
  local: SitesMap | null | undefined,
  deletedTombstones?: Record<string, number>,
  preferRemoteNewer: boolean = true
): SitesMap {
  if (!remote || Object.keys(remote).length === 0) return ensureWorkItemIds(local || {});
  if (!local || Object.keys(local).length === 0) return ensureWorkItemIds(remote || {});

  const safeRemote = ensureWorkItemIds(remote);
  const safeLocal = ensureWorkItemIds(local);
  const tombstones = deletedTombstones || loadTombstones(DELETED_ITEMS_KEY);
  const deletedSites = loadTombstones(DELETED_SITES_KEY);
  const merged: SitesMap = { ...safeRemote };

  // Remove any site explicitly deleted locally unless recreated later
  for (const siteName of Object.keys(merged)) {
    if (deletedSites[siteName] && deletedSites[siteName] > (remoteSiteUpdatedAt.get(siteName) || 0)) {
      delete merged[siteName];
    }
  }

  for (const siteName of Object.keys(safeLocal)) {
    if (!merged[siteName]) {
      // Only restore local-only site if it wasn't deleted intentionally
      if (!deletedSites[siteName]) {
        merged[siteName] = safeLocal[siteName];
      }
      continue;
    }

    const remoteSiteData = merged[siteName] || {};
    const localSiteData = safeLocal[siteName] || {};
    const mergedSiteData: any = { ...remoteSiteData };

    for (const unitName of Object.keys(localSiteData)) {
      if (unitName === "_plans") continue;

      if (!mergedSiteData[unitName]) {
        // Keep local unit if remote doesn't have it yet
        mergedSiteData[unitName] = localSiteData[unitName];
        continue;
      }

      const remoteUnit = remoteSiteData[unitName] || {};
      const localUnit = localSiteData[unitName] || {};
      const mergedUnit: any = { ...remoteUnit };

      for (const floorName of Object.keys(localUnit)) {
        const remoteItems = Array.isArray(remoteUnit[floorName]) ? remoteUnit[floorName] : [];
        const localItems = Array.isArray(localUnit[floorName]) ? localUnit[floorName] : [];

        const itemMap = new Map<string, any>();
        remoteItems.forEach((item: any) => {
          if (!item) return;
          const key = item.id || `${item.area}-${item.work}`;
          const itemTs = item.updatedAt ? new Date(item.updatedAt).getTime() : 0;
          if (item.id && tombstones[item.id] && tombstones[item.id] >= itemTs) {
            return; // Item was deleted more recently than its last edit
          }
          itemMap.set(key, item);
        });

        localItems.forEach((item: any) => {
          if (!item) return;
          const key = item.id || `${item.area}-${item.work}`;
          const itemTs = item.updatedAt ? new Date(item.updatedAt).getTime() : 0;
          if (item.id && tombstones[item.id] && tombstones[item.id] >= itemTs) {
            return; // Respect tombstone
          }
          const existing = itemMap.get(key);
          if (!existing) {
            itemMap.set(key, item);
          } else {
            const remoteTime = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
            const localTime = itemTs;
            const combinedPhotos = mergePhotos(existing.photos, item.photos);

            if (localTime > remoteTime || (!preferRemoteNewer && localTime === remoteTime)) {
              itemMap.set(key, { ...item, photos: combinedPhotos });
            } else {
              itemMap.set(key, { ...existing, photos: combinedPhotos });
            }
          }
        });

        mergedUnit[floorName] = Array.from(itemMap.values());
      }

      mergedSiteData[unitName] = mergedUnit;
    }

    // Merge _plans
    const remotePlans = remoteSiteData._plans || {};
    const localPlans = localSiteData._plans || {};

    const mergePlanCategory = (remoteList: any[] = [], localList: any[] = []) => {
      const planMap = new Map<string, any>();
      (Array.isArray(remoteList) ? remoteList : []).forEach((p) => {
        if (!p) return;
        const key = p.id || p.title;
        const pTs = p.updatedAt ? new Date(p.updatedAt).getTime() : 0;
        if (p.id && tombstones[p.id] && tombstones[p.id] >= pTs) return;
        planMap.set(key, p);
      });
      (Array.isArray(localList) ? localList : []).forEach((p) => {
        if (!p) return;
        const key = p.id || p.title;
        const pTs = p.updatedAt ? new Date(p.updatedAt).getTime() : 0;
        if (p.id && tombstones[p.id] && tombstones[p.id] >= pTs) return;
        const existing = planMap.get(key);
        if (!existing) {
          planMap.set(key, p);
        } else {
          const remoteTime = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
          if (pTs >= remoteTime) {
            planMap.set(key, p);
          }
        }
      });
      return Array.from(planMap.values());
    };

    mergedSiteData._plans = {
      issuesAndChallenges: mergePlanCategory(remotePlans.issuesAndChallenges, localPlans.issuesAndChallenges),
      nextDayPlan: mergePlanCategory(remotePlans.nextDayPlan, localPlans.nextDayPlan),
      weeklyPlan: mergePlanCategory(remotePlans.weeklyPlan, localPlans.weeklyPlan),
      monthlyPlan: mergePlanCategory(remotePlans.monthlyPlan, localPlans.monthlyPlan),
    };

    merged[siteName] = mergedSiteData;
  }

  return merged;
}

/**
 * Fast O(N) structural fingerprint (omitting massive base64 image payloads)
 * so unchanged cloud snapshots or polling ticks never trigger re-renders or localStorage thrashing.
 */
export function computeSitesFingerprint(sitesData: SitesMap | null | undefined): string {
  if (!sitesData) return "empty";
  const parts: string[] = [];
  const siteNames = Object.keys(sitesData).sort();
  for (const sName of siteNames) {
    const sObj = sitesData[sName];
    if (!sObj || typeof sObj !== "object") continue;
    let count = 0;
    let latestTs = 0;
    let photoCount = 0;
    let statusHash = 0;
    for (const [uName, uObj] of Object.entries(sObj)) {
      if (uName === "_plans" && uObj && typeof uObj === "object") {
        const plans = uObj as any;
        for (const cat of ["issuesAndChallenges", "nextDayPlan", "weeklyPlan", "monthlyPlan"]) {
          const arr = plans[cat];
          if (Array.isArray(arr)) {
            count += arr.length;
            for (const p of arr) {
              const t = p?.updatedAt ? Date.parse(p.updatedAt) || 0 : 0;
              if (t > latestTs) latestTs = t;
            }
          }
        }
        continue;
      }
      if (!uObj || typeof uObj !== "object") continue;
      for (const items of Object.values(uObj as Record<string, any>)) {
        if (!Array.isArray(items)) continue;
        for (const it of items) {
          count++;
          const t = it?.updatedAt ? Date.parse(it.updatedAt) || 0 : 0;
          if (t > latestTs) latestTs = t;
          if (Array.isArray(it?.photos)) photoCount += it.photos.length;
          if (it?.status === "Completed") statusHash += 3;
          else if (it?.status === "In Progress") statusHash += 1;
        }
      }
    }
    parts.push(`${sName}:${count}:${latestTs}:${photoCount}:${statusHash}`);
  }
  return parts.join("|");
}

// Flush pending offline updates to Firestore in parallel
export async function flushOfflineQueue(): Promise<boolean> {
  if (typeof window === "undefined" || !navigator.onLine) return false;
  const pending = localStorage.getItem(QUEUE_KEY);
  if (!pending) return true;

  updateStatus({ isSyncing: true });

  try {
    const parsedData = JSON.parse(pending) as SitesMap;
    const nowIso = new Date().toISOString();
    const deviceId = getDeviceId();
    const tombstones = loadTombstones(DELETED_ITEMS_KEY);

    // Parallel writes across all sites for fast mobile flush
    await Promise.all(
      Object.entries(parsedData).map(async ([siteName, siteData]) => {
        if (!siteName || !siteData) return;
        const siteDocRef = doc(db, SITES_COLLECTION, encodeSiteDocId(siteName));
        await setDoc(
          siteDocRef,
          {
            siteName,
            updatedAt: nowIso,
            deviceId,
            deletedIds: tombstones,
            data: prepareSitePayloadForFirestore(siteData),
          },
          { merge: true }
        );
      })
    );

    const docRef = doc(db, "trackers", DOCUMENT_ID);
    await setDoc(
      docRef,
      {
        updatedAt: nowIso,
        siteNames: Object.keys(parsedData),
      },
      { merge: true }
    );

    localStorage.removeItem(QUEUE_KEY);
    updateStatus({
      hasPendingSync: false,
      isSyncing: false,
      isOnline: true,
      lastSyncedAt: nowIso,
    });
    return true;
  } catch (err) {
    console.warn("[OfflineSync] Failed to flush queue to Firestore:", err);
    updateStatus({ isSyncing: false });
    return false;
  }
}

// Sync multi-site data to Firestore immediately in parallel
export async function syncToFirestore(
  sitesData: SitesMap,
  targetSiteName?: string
): Promise<boolean> {
  saveToLocalCache(sitesData, true);

  // Instant cross-tab sync on the same device
  if (syncChannel) {
    try {
      syncChannel.postMessage({ type: "LOCAL_UPDATE", data: sitesData });
    } catch {
      // Ignore broadcast errors
    }
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(sitesData));
      updateStatus({ isOnline: false, hasPendingSync: true });
    } catch {
      // ignore
    }
    return false;
  }

  try {
    updateStatus({ isSyncing: true });
    const nowIso = new Date().toISOString();
    const deviceId = getDeviceId();
    const tombstones = loadTombstones(DELETED_ITEMS_KEY);

    // If a specific site was modified, sync it immediately alongside any dirty sites; otherwise sync all in parallel
    const entriesToWrite =
      targetSiteName && sitesData[targetSiteName] && targetSiteName !== "all"
        ? [[targetSiteName, sitesData[targetSiteName]] as const]
        : Object.entries(sitesData);

    await Promise.all(
      entriesToWrite.map(async ([siteName, siteData]) => {
        if (!siteName || !siteData) return;
        const siteDocRef = doc(db, SITES_COLLECTION, encodeSiteDocId(siteName));
        try {
          await setDoc(
            siteDocRef,
            {
              siteName,
              updatedAt: nowIso,
              deviceId,
              deletedIds: tombstones,
              data: prepareSitePayloadForFirestore(siteData),
            },
            { merge: true }
          );
          remoteSiteUpdatedAt.set(siteName, Date.now());
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `${SITES_COLLECTION}/${encodeSiteDocId(siteName)}`);
        }
      })
    );

    localStorage.removeItem(QUEUE_KEY);
    updateStatus({
      isOnline: true,
      hasPendingSync: false,
      isSyncing: false,
      lastSyncedAt: nowIso,
    });
    return true;
  } catch (error) {
    console.warn("[Firestore] Sync failed, queueing locally:", error);
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(sitesData));
      updateStatus({ hasPendingSync: true, isSyncing: false });
    } catch {
      updateStatus({ isSyncing: false });
    }
    return false;
  }
}

export async function deleteSiteFromFirestore(siteName: string): Promise<void> {
  trackDeletedSite(siteName);
  try {
    await deleteDoc(doc(db, SITES_COLLECTION, encodeSiteDocId(siteName)));
  } catch (err) {
    console.warn("[Firestore] Delete site warning:", err);
  }
}

/**
 * Actively pulls the latest site data directly from Firestore server.
 * Critical for mobile browsers waking from sleep / app-switch where WebSocket streams pause.
 */
export async function pullLatestFromFirestore(): Promise<{
  sites: SitesMap;
  tombstones: Record<string, number>;
} | null> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return null;

  try {
    const querySnapshot = await getDocsFromServer(collection(db, SITES_COLLECTION));
    if (querySnapshot.empty) return null;

    const remoteMap: SitesMap = {};
    let mergedTombstones = loadTombstones(DELETED_ITEMS_KEY);

    querySnapshot.forEach((docSnap) => {
      const data = docSnap.data();
      if (data && data.siteName && data.data) {
        try {
          remoteMap[data.siteName] = JSON.parse(data.data);
          if (data.updatedAt) {
            remoteSiteUpdatedAt.set(data.siteName, new Date(data.updatedAt).getTime());
          }
          if (data.deletedIds && typeof data.deletedIds === "object") {
            mergedTombstones = mergeTombstones(data.deletedIds);
          }
        } catch (e) {
          console.warn(`[Firestore] Failed parsing site ${data.siteName}:`, e);
        }
      }
    });

    if (Object.keys(remoteMap).length > 0) {
      updateStatus({
        isOnline: true,
        lastRemoteSyncAt: new Date().toISOString(),
      });
      return { sites: remoteMap, tombstones: mergedTombstones };
    }
    return null;
  } catch (err) {
    console.warn("[Firestore] Active pull warning:", err);
    return null;
  }
}

// Subscribe to real-time updates across all devices
export function subscribeToFirestore(
  onSitesUpdate: (sites: SitesMap, tombstones?: Record<string, number>) => void
) {
  const unsubscribers: (() => void)[] = [];
  const localDeviceId = getDeviceId();

  // BroadcastChannel across tabs on same device
  if (syncChannel) {
    const handleBroadcast = (event: MessageEvent) => {
      if (event.data && event.data.type === "LOCAL_UPDATE" && event.data.data) {
        onSitesUpdate(event.data.data);
      }
    };
    syncChannel.addEventListener("message", handleBroadcast);
    unsubscribers.push(() => {
      syncChannel.removeEventListener("message", handleBroadcast);
    });
  }

  try {
    const sitesColRef = collection(db, SITES_COLLECTION);
    const unsubCol = onSnapshot(
      sitesColRef,
      { includeMetadataChanges: false },
      (querySnapshot) => {
        if (querySnapshot.metadata.hasPendingWrites) {
          return;
        }

        if (!querySnapshot.empty) {
          const remoteMap: SitesMap = {};
          let mergedTombstones = loadTombstones(DELETED_ITEMS_KEY);
          let hasRemoteChangeFromOtherDevice = false;

          querySnapshot.forEach((docSnap) => {
            const data = docSnap.data();
            if (data && data.siteName && data.data) {
              try {
                const parsedSiteData = JSON.parse(data.data);
                remoteMap[data.siteName] = parsedSiteData;
                if (data.updatedAt) {
                  remoteSiteUpdatedAt.set(data.siteName, new Date(data.updatedAt).getTime());
                }
                if (data.deletedIds && typeof data.deletedIds === "object") {
                  mergedTombstones = mergeTombstones(data.deletedIds);
                }
                if (!data.deviceId || data.deviceId !== localDeviceId) {
                  hasRemoteChangeFromOtherDevice = true;
                }
              } catch (e) {
                console.warn(`[Firestore] Failed to parse site data for ${data.siteName}:`, e);
              }
            }
          });

          if (Object.keys(remoteMap).length > 0 && hasRemoteChangeFromOtherDevice) {
            onSitesUpdate(remoteMap, mergedTombstones);
            updateStatus({
              isOnline: true,
              lastRemoteSyncAt: new Date().toISOString(),
            });
          }
        }
      },
      (err: any) => {
        const msg = String(err?.message || err || "");
        if (msg.toLowerCase().includes("permission") || err?.code === "permission-denied") {
          handleFirestoreError(err, OperationType.GET, SITES_COLLECTION);
        }
        console.warn("[Firestore] Subscription warning:", msg);
      }
    );
    unsubscribers.push(unsubCol);
  } catch (e) {
    console.warn("[Firestore] Subscription init error:", e);
  }

  return () => {
    unsubscribers.forEach((fn) => fn());
  };
}

// Network status listeners
if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    updateStatus({ isOnline: true });
    flushOfflineQueue();
  });

  window.addEventListener("offline", () => {
    updateStatus({ isOnline: false });
  });
}
