import React, { useState, useEffect, useCallback, useRef, useMemo, startTransition } from "react";
import {
  ListChecks,
  Sparkles,
  TrendingUp,
  Camera,
  AlertOctagon,
  FileText,
  MoreHorizontal,
  Building,
  RefreshCw,
  Smartphone,
  X,
} from "lucide-react";
import { Header } from "./components/Header";
import { SummaryCards } from "./components/SummaryCards";
import { Toolbar } from "./components/Toolbar";
import { WorkTable } from "./components/WorkTable";
import { SitePlansView } from "./components/SitePlansView";
import { ProgressionPaceView } from "./components/ProgressionPaceView";
import { WorksWithPicturesView } from "./components/WorksWithPicturesView";
import { SnagsView } from "./components/SnagsView";
import { SimpleDailyReportView } from "./components/SimpleDailyReportView";
import { AddWorkModal, EditingWorkTarget } from "./components/AddWorkModal";
import { TradeAnalyticsModal } from "./components/TradeAnalyticsModal";
import { ManageUnitsModal } from "./components/ManageUnitsModal";
import { ManageSitesModal } from "./components/ManageSitesModal";
import { ExecutiveSummaryModal } from "./components/ExecutiveSummaryModal";
import { StorageOptionsModal } from "./components/StorageOptionsModal";
import { PhotoModal } from "./components/PhotoModal";
import { PdfExportModal } from "./components/PdfExportModal";
import { MobileInstallModal } from "./components/MobileInstallModal";
import { ToastNotification } from "./components/ToastNotification";
import {
  testConnection,
  syncToFirestore,
  subscribeToFirestore,
  subscribeSyncStatus,
  getCachedSitesData,
  getCachedSitesDataAsync,
  saveToLocalCache,
  mergeSitesMaps,
  ensureWorkItemIds,
  computeSitesFingerprint,
  flushOfflineQueue,
  pullLatestFromFirestore,
  trackDeletedItem,
  deleteSiteFromFirestore,
  SyncStatus,
} from "./lib/firebase";
import {
  getCachedSnags,
  subscribeToSnags,
  pullLatestSnagsFromServer,
  saveSnagToCloud,
  deleteSnagFromCloud,
  flushPendingSnagQueue,
  sortSnags,
  computeSnagsFingerprint,
} from "./lib/snagsService";
import {
  getCachedDailyReports,
  subscribeToDailyReports,
  pullLatestDailyReportsFromServer,
  saveDailyReportToCloud,
  deleteDailyReportFromCloud,
  flushPendingDailyReports,
  sortDailyReports,
  computeDailyReportsFingerprint,
} from "./lib/dailyReportsService";
import { createEsplanade6Template, createEGC3Template } from "./utils/siteTemplates";
import { isItemMatchingFilters } from "./utils/filterUtils";
import { getSitePlans, countPendingPlans } from "./lib/plansUtils";
import { ActionCooldown } from "./utils/actionLock";
import {
  SiteTrackerData,
  SitesMap,
  TrackerSummary,
  FilterState,
  WorkItem,
  WorkStatus,
  WorkPriority,
  SiteStat,
  SnagItem,
  DailyReportRecord,
  ReportPeriodType,
  MainViewTab,
} from "./types";

const DEFAULT_SUMMARY: TrackerSummary = {
  total: 0,
  pending: 0,
  inProgress: 0,
  completed: 0,
  overallPct: 0,
  tradeCounts: {},
  unitStats: {},
};

const DEFAULT_SITE_TEMPLATE: SiteTrackerData = {
  "Unit 1": {
    "Ground Floor": [],
    "First Floor": [],
    "Second Floor": [],
    "Third Floor": [],
    "General / All Floors": [],
  },
  "Unit 2": {
    "Ground Floor": [],
    "First Floor": [],
    "Second Floor": [],
    "Third Floor": [],
    "General / All Floors": [],
  },
};

export default function App() {
  const [sitesData, setSitesData] = useState<SitesMap>(() => {
    const cached = getCachedSitesData();
    if (cached && Object.keys(cached).length > 0) {
      return ensureWorkItemIds(cached);
    }
    return ensureWorkItemIds({
      "Esplanade 6": createEsplanade6Template(),
      "EGC3": createEGC3Template(),
    });
  });
  const [currentSite, setCurrentSite] = useState<string>("Esplanade 6");
  const [summary, setSummary] = useState<TrackerSummary>(DEFAULT_SUMMARY);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
    hasPendingSync: false,
    isSyncing: false,
  });

  // Ref to always track current site in async calls and subscription handlers
  const currentSiteRef = useRef(currentSite);
  useEffect(() => {
    currentSiteRef.current = currentSite;
  }, [currentSite]);

  // Track timestamp of last local edit to protect user input from stale remote snapshots
  const lastLocalUpdateRef = useRef<number>(0);

  // Main active tab ("works", "snags", "daily", "photos", "plans", or "pace")
  const [mainViewTab, setMainViewTab] = useState<MainViewTab>("works");
  const [reportInitialPeriod, setReportInitialPeriod] = useState<ReportPeriodType>("daily");
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState<boolean>(false);
  const [snagAddTrigger, setSnagAddTrigger] = useState<number>(0);

  const navigateToTab = useCallback((tab: MainViewTab) => {
    startTransition(() => {
      setMainViewTab(tab);
    });
  }, []);

  // Isolated Snags register & Integrated Reports state
  const [snags, setSnags] = useState<SnagItem[]>(() => getCachedSnags());
  const [dailyReports, setDailyReports] = useState<DailyReportRecord[]>(() =>
    getCachedDailyReports()
  );

  // Refs & cooldowns so unchanged snapshots never trigger cache writes or main-thread re-renders
  const sitesDataRef = useRef<SitesMap>(sitesData);
  const sitesFingerprintRef = useRef<string>(computeSitesFingerprint(sitesData));
  useEffect(() => {
    sitesDataRef.current = sitesData;
    sitesFingerprintRef.current = computeSitesFingerprint(sitesData);
  }, [sitesData]);

  const lastCloudPullAtRef = useRef<number>(0);
  const isPullInFlightRef = useRef<boolean>(false);
  const actionCooldownRef = useRef<ActionCooldown>(new ActionCooldown());
  const [pinnedItemIds, setPinnedItemIds] = useState<string[]>([]);
  const pinNewItemId = useCallback((id: string) => {
    setPinnedItemIds((prev) => [id, ...prev.filter((x) => x !== id)].slice(0, 30));
  }, []);

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingWorkItem, setEditingWorkItem] = useState<EditingWorkTarget | null>(null);
  const [isManageUnitsModalOpen, setIsManageUnitsModalOpen] = useState(false);
  const [isManageSitesModalOpen, setIsManageSitesModalOpen] = useState(false);
  const [isTradeModalOpen, setIsTradeModalOpen] = useState(false);
  const [isExecutiveSummaryOpen, setIsExecutiveSummaryOpen] = useState(false);
  const [isStorageModalOpen, setIsStorageModalOpen] = useState(false);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [isMobileInstallModalOpen, setIsMobileInstallModalOpen] = useState(false);
  const [activePhotoItem, setActivePhotoItem] = useState<{
    siteName: string;
    unit: string;
    floor: string;
    index: number;
    item: WorkItem;
  } | null>(null);

  // Filters
  const [filters, setFilters] = useState<FilterState>({
    site: "all",
    unit: "all",
    floor: "all",
    status: "all",
    trade: "all",
    priority: "all",
    search: "",
    dateFilter: "all",
    sortBy: "site",
  });
  const filtersRef = useRef<FilterState>(filters);
  filtersRef.current = filters;

  // Toast notification state
  const [toast, setToast] = useState<{
    message: string;
    type?: "success" | "info" | "error";
  } | null>(null);

  const showToast = useCallback((message: string, type: "success" | "info" | "error" = "success") => {
    setToast({ message, type });
  }, []);

  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone?: "danger" | "primary";
    onConfirm: () => void;
  } | null>(null);

  // Calculate summary dynamically reflecting current active site, map, and filters
  const computeSummary = useCallback(
    (allSitesMap: SitesMap, currentSiteName: string, currentFilters: FilterState): TrackerSummary => {
      let total = 0;
      let pending = 0;
      let inProgress = 0;
      let completed = 0;
      const tradeCounts: { [trade: string]: number } = {};
      const unitStats: { [unit: string]: { total: number; completed: number; pct: number } } = {};
      const siteStats: { [siteName: string]: SiteStat } = {};

      const siteKeysToInspect =
        currentFilters.sites && currentFilters.sites.length > 0
          ? currentFilters.sites.filter((s) => allSitesMap[s])
          : currentFilters.site === "all"
          ? Object.keys(allSitesMap).sort((a, b) => a.localeCompare(b))
          : [
              currentFilters.site && allSitesMap[currentFilters.site]
                ? currentFilters.site
                : currentSiteName,
            ];

      siteKeysToInspect.forEach((siteKey) => {
        const siteData = allSitesMap[siteKey] || {};
        if (!siteStats[siteKey]) {
          siteStats[siteKey] = {
            total: 0,
            completed: 0,
            inProgress: 0,
            pending: 0,
            pct: 0,
            unitStats: {},
          };
        }
        const currSiteStat = siteStats[siteKey];

        Object.entries(siteData).forEach(([unitName, unit]) => {
          if (unitName.startsWith("_")) return;

          if (!unitStats[unitName]) {
            unitStats[unitName] = { total: 0, completed: 0, pct: 0 };
          }
          if (!currSiteStat.unitStats[unitName]) {
            currSiteStat.unitStats[unitName] = { total: 0, completed: 0, pct: 0 };
          }

          Object.entries(unit).forEach(([floorName, items]) => {
            items.forEach((item) => {
              if (!isItemMatchingFilters(item, siteKey, unitName, floorName, currentFilters)) {
                return;
              }

              total++;
              unitStats[unitName].total++;
              currSiteStat.total++;
              currSiteStat.unitStats[unitName].total++;

              if (item.status === "Pending") {
                pending++;
                currSiteStat.pending++;
              } else if (item.status === "In Progress") {
                inProgress++;
                currSiteStat.inProgress++;
              } else if (item.status === "Completed") {
                completed++;
                unitStats[unitName].completed++;
                currSiteStat.completed++;
                currSiteStat.unitStats[unitName].completed++;
              }

              const trade = item.trade || "Unassigned";
              tradeCounts[trade] = (tradeCounts[trade] || 0) + 1;
            });
          });
        });
      });

      Object.keys(unitStats).forEach((u) => {
        const st = unitStats[u];
        st.pct = st.total > 0 ? Math.round((st.completed / st.total) * 100) : 0;
      });

      Object.keys(siteStats).forEach((s) => {
        const st = siteStats[s];
        st.pct = st.total > 0 ? Math.round((st.completed / st.total) * 100) : 0;
        Object.keys(st.unitStats).forEach((u) => {
          const ust = st.unitStats[u];
          ust.pct = ust.total > 0 ? Math.round((ust.completed / ust.total) * 100) : 0;
        });
      });

      const overallPct = total > 0 ? Math.round((completed / total) * 100) : 0;
      return { total, pending, inProgress, completed, overallPct, tradeCounts, unitStats, siteStats };
    },
    []
  );

  // Active site data getter
  const activeData: SiteTrackerData = sitesData[currentSite] || {};

  const pendingSyncTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Persist all sites data (updates refs synchronously so rapid back-to-back actions never drop edits)
  const persistAllSites = useCallback(
    (
      newSitesMap: SitesMap,
      targetSite?: string,
      debounceMs: number = 0,
      syncSingleSite?: string
    ) => {
      lastLocalUpdateRef.current = Date.now();
      sitesDataRef.current = newSitesMap;
      sitesFingerprintRef.current = computeSitesFingerprint(newSitesMap);
      const siteToUse = targetSite || currentSiteRef.current;
      setSitesData(newSitesMap);
      setSummary(computeSummary(newSitesMap, siteToUse, filtersRef.current));

      // Cache locally with debouncing so rapid edits do not thrash IndexedDB and LocalStorage
      saveToLocalCache(newSitesMap, debounceMs === 0);

      if (pendingSyncTimerRef.current) {
        clearTimeout(pendingSyncTimerRef.current);
        pendingSyncTimerRef.current = null;
      }

      const executeSync = async () => {
        setIsSyncing(true);
        let syncSuccess = false;
        try {
          await fetch("/api/sync-firestore", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ data: newSitesMap }),
          });
        } catch (e) {
          console.warn("[App] Backend sync warning:", e);
        }

        try {
          syncSuccess = await syncToFirestore(newSitesMap, syncSingleSite);
        } catch (e) {
          console.warn("[App] Firestore sync warning:", e);
        } finally {
          setIsSyncing(false);
          if (syncSuccess) {
            showToast("Synced across devices ☁️", "success");
          }
        }
      };

      if (debounceMs > 0) {
        pendingSyncTimerRef.current = setTimeout(executeSync, debounceMs);
      } else {
        executeSync();
      }
    },
    [computeSummary, showToast]
  );

  // Persist current active site data update
  const persistActiveSiteData = useCallback(
    (newSiteData: SiteTrackerData) => {
      const activeSite = currentSiteRef.current;
      const newSitesMap: SitesMap = {
        ...sitesDataRef.current,
        [activeSite]: newSiteData,
      };
      persistAllSites(newSitesMap, activeSite, 0, activeSite);
    },
    [persistAllSites]
  );

  const applySitesIfChanged = useCallback(
    (
      remoteSites: SitesMap,
      tombstones?: Record<string, number>,
      persistCache: boolean = true
    ) => {
      const merged = mergeSitesMaps(remoteSites, sitesDataRef.current, tombstones);
      const nextFp = computeSitesFingerprint(merged);
      if (nextFp === sitesFingerprintRef.current) {
        return;
      }
      sitesDataRef.current = merged;
      sitesFingerprintRef.current = nextFp;
      setSitesData(merged);
      if (persistCache) {
        saveToLocalCache(merged, false);
      }
    },
    []
  );

  const applySnagsIfChanged = useCallback((nextSnags: SnagItem[]) => {
    if (computeSnagsFingerprint(nextSnags) === computeSnagsFingerprint(snagsRef.current)) {
      return;
    }
    snagsRef.current = nextSnags;
    setSnags(nextSnags);
  }, []);

  const applyReportsIfChanged = useCallback((nextReports: DailyReportRecord[]) => {
    if (
      computeDailyReportsFingerprint(nextReports) ===
      computeDailyReportsFingerprint(dailyReportsRef.current)
    ) {
      return;
    }
    dailyReportsRef.current = nextReports;
    setDailyReports(nextReports);
  }, []);

  // Fallback baseline dataset from local backend proxy (only if cloud & cache have no data)
  const fetchData = useCallback(async () => {
    try {
      const res = await fetch("/api/works");
      if (res.ok) {
        const json = await res.json();
        const serverData = json.data;
        if (serverData && typeof serverData === "object" && Object.keys(serverData).length > 0) {
          const cached = getCachedSitesData();
          const merged = ensureWorkItemIds(mergeSitesMaps(cached || sitesDataRef.current, serverData));
          const nextFp = computeSitesFingerprint(merged);
          if (nextFp !== sitesFingerprintRef.current) {
            sitesDataRef.current = merged;
            sitesFingerprintRef.current = nextFp;
            setSitesData(merged);
            saveToLocalCache(merged, false);
          }
        }
      }
    } catch (e) {
      console.warn("[App] Server data fetch notice:", e);
    }
  }, []);

  // Active bidirectional pull across sites, snags, and daily reports (throttled for automatic pulls)
  const pullAllLatestFromCloud = useCallback(
    async (force: boolean = false): Promise<boolean> => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return false;
      const now = Date.now();
      if (!force && (isPullInFlightRef.current || now - lastCloudPullAtRef.current < 10000)) {
        return true;
      }
      isPullInFlightRef.current = true;
      lastCloudPullAtRef.current = now;

      try {
        await Promise.all([
          flushOfflineQueue(),
          flushPendingSnagQueue(),
          flushPendingDailyReports(),
        ]);

        const [remoteSitesResult, remoteSnags, remoteReports] = await Promise.all([
          pullLatestFromFirestore(),
          pullLatestSnagsFromServer(),
          pullLatestDailyReportsFromServer(),
        ]);

        if (remoteSitesResult && Object.keys(remoteSitesResult.sites).length > 0) {
          applySitesIfChanged(remoteSitesResult.sites, remoteSitesResult.tombstones, true);
        }

        if (remoteSnags) {
          applySnagsIfChanged(remoteSnags);
        }
        if (remoteReports) {
          applyReportsIfChanged(remoteReports);
        }

        return Boolean(remoteSitesResult && Object.keys(remoteSitesResult.sites).length > 0);
      } catch (err) {
        console.warn("[ActiveSync] Pull warning:", err);
        return false;
      } finally {
        isPullInFlightRef.current = false;
      }
    },
    [applyReportsIfChanged, applySitesIfChanged, applySnagsIfChanged]
  );

  // Initial load, active mobile/desktop pull, & real-time Firestore subscriptions (runs ONCE on mount)
  useEffect(() => {
    let isMounted = true;

    testConnection();

    (async () => {
      const idbCached = await getCachedSitesDataAsync();
      if (isMounted && idbCached && Object.keys(idbCached).length > 0) {
        applySitesIfChanged(idbCached, undefined, false);
      }

      const hadRemote = await pullAllLatestFromCloud(true);
      if (isMounted && !hadRemote && (!idbCached || Object.keys(idbCached).length === 0)) {
        await fetchData();
      }
    })();

    // Real-time bidirectional subscriptions across mobile and desktop
    const unsubscribeData = subscribeToFirestore((cloudSites, tombstones) => {
      if (cloudSites && Object.keys(cloudSites).length > 0) {
        applySitesIfChanged(cloudSites, tombstones, true);
      }
    });

    const unsubscribeSnags = subscribeToSnags((latestSnags) => {
      applySnagsIfChanged(latestSnags);
    });

    const unsubscribeDailyReports = subscribeToDailyReports((latestReports) => {
      applyReportsIfChanged(latestReports);
    });

    const unsubscribeStatus = subscribeSyncStatus((st) => {
      setSyncStatus((prev) =>
        prev.isOnline === st.isOnline &&
        prev.hasPendingSync === st.hasPendingSync &&
        prev.isSyncing === st.isSyncing &&
        prev.lastSyncedAt === st.lastSyncedAt &&
        prev.lastRemoteSyncAt === st.lastRemoteSyncAt
          ? prev
          : st
      );
    });

    // Active mobile/desktop wake-up sync listeners
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushOfflineQueue();
        flushPendingSnagQueue();
        flushPendingDailyReports();
      } else if (document.visibilityState === "visible") {
        pullAllLatestFromCloud(false);
      }
    };
    const handleWindowFocus = () => {
      pullAllLatestFromCloud(false);
    };

    window.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handleVisibilityChange);
    window.addEventListener("focus", handleWindowFocus);
    window.addEventListener("online", handleWindowFocus);

    // Active 20-second background sync heartbeat while tab is open & visible
    const activeHeartbeat = setInterval(() => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "visible" &&
        typeof navigator !== "undefined" &&
        navigator.onLine
      ) {
        pullAllLatestFromCloud(false);
      }
    }, 20000);

    return () => {
      isMounted = false;
      clearInterval(activeHeartbeat);
      if (unsubscribeData) unsubscribeData();
      if (unsubscribeSnags) unsubscribeSnags();
      if (unsubscribeDailyReports) unsubscribeDailyReports();
      if (unsubscribeStatus) unsubscribeStatus();
      window.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handleVisibilityChange);
      window.removeEventListener("focus", handleWindowFocus);
      window.removeEventListener("online", handleWindowFocus);
    };
  }, [
    applyReportsIfChanged,
    applySitesIfChanged,
    applySnagsIfChanged,
    fetchData,
    pullAllLatestFromCloud,
  ]);

  // Update summary when active site, sitesData, or filters change
  useEffect(() => {
    setSummary(computeSummary(sitesData, currentSite, filters));
  }, [currentSite, sitesData, filters, computeSummary]);

  // Manual cloud sync handler (pushes local edits AND pulls latest remote updates)
  const handleManualSync = async () => {
    if (isSyncing || !actionCooldownRef.current.acquire("manualSync", 900)) return;
    setIsSyncing(true);
    try {
      const ok = await syncToFirestore(sitesDataRef.current);
      await pullAllLatestFromCloud(true);
      if (ok) {
        showToast("Live Sync Complete — Mobile & Desktop updated ☁️", "success");
      } else {
        showToast("Offline Mode — Queued to sync when connected 📡", "info");
      }
    } catch (e) {
      console.warn("[App] Manual sync warning:", e);
    } finally {
      setTimeout(() => setIsSyncing(false), 300);
    }
  };

  const snagsRef = useRef<SnagItem[]>(snags);
  useEffect(() => {
    snagsRef.current = snags;
  }, [snags]);

  const dailyReportsRef = useRef<DailyReportRecord[]>(dailyReports);
  useEffect(() => {
    dailyReportsRef.current = dailyReports;
  }, [dailyReports]);

  // Isolated Snag handlers (never alter sitesData)
  const handleSaveSnag = useCallback((snag: SnagItem) => {
    const next = sortSnags([snag, ...snagsRef.current.filter((s) => s.id !== snag.id)]);
    snagsRef.current = next;
    setSnags(next);
    saveSnagToCloud(snag, next);
  }, []);

  const handleDeleteSnag = useCallback(
    (snagId: string) => {
      setConfirmDialog({
        title: "Delete Snag Record",
        message: "Are you sure you want to delete this snag record and its attached photos?",
        confirmLabel: "Delete Snag",
        tone: "danger",
        onConfirm: () => {
          const next = snagsRef.current.filter((s) => s.id !== snagId);
          snagsRef.current = next;
          setSnags(next);
          deleteSnagFromCloud(snagId, next);
          showToast("Snag record removed", "info");
        },
      });
    },
    [showToast]
  );

  // Isolated Daily Report handlers
  const handleSaveDailyReport = useCallback(async (report: DailyReportRecord): Promise<boolean> => {
    const next = sortDailyReports([
      report,
      ...dailyReportsRef.current.filter((r) => r.id !== report.id),
    ]);
    dailyReportsRef.current = next;
    setDailyReports(next);
    return await saveDailyReportToCloud(report, next);
  }, []);

  const handleDeleteDailyReport = useCallback(
    (reportId: string) => {
      setConfirmDialog({
        title: "Delete Saved Report",
        message: "Delete this saved site report across synced devices?",
        confirmLabel: "Delete Report",
        tone: "danger",
        onConfirm: () => {
          const next = dailyReportsRef.current.filter((r) => r.id !== reportId);
          dailyReportsRef.current = next;
          setDailyReports(next);
          deleteDailyReportFromCloud(reportId, next);
          showToast("Saved report deleted", "info");
        },
      });
    },
    [showToast]
  );

  // Handle site selection
  const handleSelectSite = (siteName: string) => {
    if (siteName === "all" || sitesData[siteName]) {
      setCurrentSite(siteName);
      setFilters((prev) => ({
        ...prev,
        site: siteName,
        sites: siteName === "all" ? [] : [siteName],
        unit: "all",
        floor: "all",
      }));
    }
  };

  // Add new site
  const handleAddSite = (siteName: string, initialData?: SiteTrackerData) => {
    const trimmed = siteName.trim();
    if (!trimmed) return;
    if (!actionCooldownRef.current.acquire(`addSite:${trimmed}`, 600)) return;
    const latestSites = sitesDataRef.current;
    if (latestSites[trimmed]) return;
    const template = initialData ? { ...initialData } : createEsplanade6Template();
    const newMap: SitesMap = {
      ...latestSites,
      [trimmed]: template,
    };
    setCurrentSite(trimmed);
    setFilters((prev) => ({ ...prev, site: trimmed, sites: [trimmed], unit: "all", floor: "all" }));
    persistAllSites(newMap, trimmed);
  };

  // Rename site
  const handleRenameSite = (oldName: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed || oldName === trimmed) return;
    if (!actionCooldownRef.current.acquire(`renameSite:${oldName}`, 500)) return;
    const latestSites = sitesDataRef.current;
    const newMap: SitesMap = { ...latestSites };
    if (newMap[oldName]) {
      newMap[trimmed] = newMap[oldName];
      delete newMap[oldName];
      let active = currentSiteRef.current;
      if (currentSiteRef.current === oldName) {
        active = trimmed;
        setCurrentSite(trimmed);
      }
      persistAllSites(newMap, active);
    }
  };

  // Delete site
  const handleDeleteSite = (siteName: string) => {
    if (!actionCooldownRef.current.acquire(`delSite:${siteName}`, 600)) return;
    const latestSites = sitesDataRef.current;
    const siteKeys = Object.keys(latestSites);
    if (siteKeys.length <= 1) return;
    const newMap: SitesMap = { ...latestSites };
    delete newMap[siteName];

    deleteSiteFromFirestore(siteName);

    let nextSite = currentSiteRef.current;
    if (currentSiteRef.current === siteName) {
      nextSite = Object.keys(newMap)[0];
      setCurrentSite(nextSite);
    }
    persistAllSites(newMap, nextSite);
  };

  // Move item between sites
  const handleMoveItemSite = (
    fromSite: string,
    toSite: string,
    unit: string,
    floor: string,
    index: number
  ) => {
    if (fromSite === toSite) return;
    const latestSites = sitesDataRef.current;
    const fromSiteObj = latestSites[fromSite];
    if (!fromSiteObj?.[unit]?.[floor]?.[index]) return;
    const itemToMove = fromSiteObj[unit][floor][index];
    const newFromFloor = fromSiteObj[unit][floor].filter((_, i) => i !== index);

    const toSiteObj = latestSites[toSite] || {};
    const toUnitObj = toSiteObj[unit] || {};
    const toFloorList = [itemToMove, ...(toUnitObj[floor] || [])];

    const newSitesMap: SitesMap = {
      ...latestSites,
      [fromSite]: {
        ...fromSiteObj,
        [unit]: {
          ...fromSiteObj[unit],
          [floor]: newFromFloor,
        },
      },
      [toSite]: {
        ...toSiteObj,
        [unit]: {
          ...toUnitObj,
          [floor]: toFloorList,
        },
      },
    };
    persistAllSites(newSitesMap, toSite);
  };

  // Move item between units
  const handleMoveItemUnit = (
    siteName: string,
    fromUnit: string,
    toUnit: string,
    floor: string,
    index: number
  ) => {
    if (fromUnit === toUnit) return;
    const latestSites = sitesDataRef.current;
    const siteObj = latestSites[siteName];
    if (!siteObj?.[fromUnit]?.[floor]?.[index]) return;
    const itemToMove = siteObj[fromUnit][floor][index];
    const newFromFloor = siteObj[fromUnit][floor].filter((_, i) => i !== index);
    const toUnitObj = siteObj[toUnit] || {};
    const toFloorList = [itemToMove, ...(toUnitObj[floor] || [])];

    const newSitesMap: SitesMap = {
      ...latestSites,
      [siteName]: {
        ...siteObj,
        [fromUnit]: {
          ...siteObj[fromUnit],
          [floor]: newFromFloor,
        },
        [toUnit]: {
          ...toUnitObj,
          [floor]: toFloorList,
        },
      },
    };
    persistAllSites(newSitesMap, siteName);
  };

  // Move item between floors
  const handleMoveItemFloor = (
    siteName: string,
    unit: string,
    fromFloor: string,
    toFloor: string,
    index: number
  ) => {
    if (fromFloor === toFloor) return;
    const latestSites = sitesDataRef.current;
    const siteObj = latestSites[siteName];
    if (!siteObj?.[unit]?.[fromFloor]?.[index]) return;
    const itemToMove = siteObj[unit][fromFloor][index];
    const newFromFloor = siteObj[unit][fromFloor].filter((_, i) => i !== index);
    const toFloorList = [itemToMove, ...(siteObj[unit][toFloor] || [])];

    const newSitesMap: SitesMap = {
      ...latestSites,
      [siteName]: {
        ...siteObj,
        [unit]: {
          ...siteObj[unit],
          [fromFloor]: newFromFloor,
          [toFloor]: toFloorList,
        },
      },
    };
    persistAllSites(newSitesMap, siteName);
  };

  // Filter change handler supporting single-values and multi-select arrays
  const handleFilterChange = (field: keyof FilterState, value: any) => {
    setFilters((prev) => {
      const updated = { ...prev, [field]: value };
      if (field === "site") {
        if (value === "all") {
          setCurrentSite("all");
          updated.sites = [];
        } else if (sitesDataRef.current[value]) {
          setCurrentSite(value);
          updated.sites = [value];
        }
      } else if (field === "sites") {
        const arr = (value as string[]) || [];
        updated.sites = arr;
        if (arr.length === 1 && sitesDataRef.current[arr[0]]) {
          setCurrentSite(arr[0]);
          updated.site = arr[0];
        } else {
          setCurrentSite("all");
          updated.site = "all";
        }
      }
      return updated;
    });
  };

  // Add work item to specific site (with optional attached task photos and strict dedup)
  const handleAddWork = (
    siteName: string,
    unit: string,
    floor: string,
    area: string,
    work: string,
    trade: string,
    status: WorkStatus,
    priority: WorkPriority,
    notes: string,
    photos?: string[]
  ) => {
    const normArea = area.trim().toLowerCase();
    const normWork = work.trim().toLowerCase();
    const dedupKey = `addWork:${siteName}:${unit}:${floor}:${normArea}:${normWork}`;
    if (!actionCooldownRef.current.acquire(dedupKey, 2500)) return;

    const latestSites = sitesDataRef.current;
    const siteObj = latestSites[siteName] || {};
    const unitObj = siteObj[unit] || {};
    const existingFloorList = unitObj[floor] || [];

    const nowMs = Date.now();
    const hasRecentDuplicate = existingFloorList.some((existing) => {
      const sameArea = (existing.area || "").trim().toLowerCase() === normArea;
      const sameWork = (existing.work || "").trim().toLowerCase() === normWork;
      const updatedMs = existing.updatedAt ? Date.parse(existing.updatedAt) || 0 : 0;
      return sameArea && sameWork && nowMs - updatedMs < 6000;
    });
    if (hasRecentDuplicate) return;

    const newId = `item-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
    const newItem: WorkItem = {
      id: newId,
      area: area.trim(),
      work: work.trim(),
      trade,
      status,
      priority,
      notes,
      photos: photos && photos.length > 0 ? photos : undefined,
      updatedAt: new Date(nowMs).toISOString(),
    };

    const floorList = [newItem, ...existingFloorList];

    const newSitesMap: SitesMap = {
      ...latestSites,
      [siteName]: {
        ...siteObj,
        [unit]: {
          ...unitObj,
          [floor]: floorList,
        },
      },
    };
    pinNewItemId(newId);
    persistAllSites(newSitesMap, siteName, 0, siteName);
    showToast(`Added work item to ${siteName} · ${unit}`, "success");
  };

  // Edit existing work item cleanly via modal (prevents mobile mid-typing issues and duplicate sync rows)
  const handleEditWorkItem = (
    original: EditingWorkTarget,
    updated: {
      siteName: string;
      unit: string;
      floor: string;
      area: string;
      work: string;
      trade: string;
      status: WorkStatus;
      priority: WorkPriority;
      notes: string;
      photos?: string[];
    }
  ) => {
    const latestSites = sitesDataRef.current;
    const origSiteObj = latestSites[original.siteName];
    const origFloorList = origSiteObj?.[original.unit]?.[original.floor] || [];
    const matchIndex = original.item.id
      ? origFloorList.findIndex((it) => it.id === original.item.id)
      : original.index;
    const resolvedIdx = matchIndex >= 0 ? matchIndex : original.index;
    const existingItem = origFloorList[resolvedIdx] || original.item;

    const stableId =
      existingItem.id ||
      `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const updatedItem: WorkItem = {
      ...existingItem,
      id: stableId,
      area: updated.area,
      work: updated.work,
      trade: updated.trade,
      status: updated.status,
      priority: updated.priority,
      notes: updated.notes,
      photos: updated.photos,
      updatedAt: new Date().toISOString(),
    };

    const sameLocation =
      original.siteName === updated.siteName &&
      original.unit === updated.unit &&
      original.floor === updated.floor;

    let newSitesMap: SitesMap;
    if (sameLocation && origSiteObj) {
      const nextFloor = [...origFloorList];
      if (resolvedIdx >= 0 && resolvedIdx < nextFloor.length) {
        nextFloor[resolvedIdx] = updatedItem;
      } else {
        nextFloor.unshift(updatedItem);
      }
      newSitesMap = {
        ...latestSites,
        [updated.siteName]: {
          ...origSiteObj,
          [updated.unit]: {
            ...(origSiteObj[updated.unit] || {}),
            [updated.floor]: nextFloor,
          },
        },
      };
      persistAllSites(newSitesMap, updated.siteName, 0, updated.siteName);
    } else {
      const nextMap: SitesMap = { ...latestSites };
      if (origSiteObj?.[original.unit]?.[original.floor]) {
        const filteredOrigFloor = origFloorList.filter((_, i) => i !== resolvedIdx);
        nextMap[original.siteName] = {
          ...origSiteObj,
          [original.unit]: {
            ...origSiteObj[original.unit],
            [original.floor]: filteredOrigFloor,
          },
        };
      }
      const targetSiteObj = nextMap[updated.siteName] || {};
      const targetUnitObj = targetSiteObj[updated.unit] || {};
      const targetFloorList = [updatedItem, ...(targetUnitObj[updated.floor] || [])];
      nextMap[updated.siteName] = {
        ...targetSiteObj,
        [updated.unit]: {
          ...targetUnitObj,
          [updated.floor]: targetFloorList,
        },
      };
      newSitesMap = nextMap;
      persistAllSites(
        newSitesMap,
        updated.siteName,
        0,
        original.siteName === updated.siteName ? updated.siteName : undefined
      );
    }

    showToast("Work item updated", "success");
  };

  // Quick add blank/template row
  const handleAddQuickItem = (siteName: string, unit: string, floor: string) => {
    if (!actionCooldownRef.current.acquire(`quickAdd:${siteName}:${unit}:${floor}`, 500)) return;
    const curFilters = filtersRef.current;
    const targetUnit = curFilters.unit !== "all" ? curFilters.unit : unit;
    const targetFloor = curFilters.floor !== "all" ? curFilters.floor : floor;
    const targetTrade = curFilters.trade !== "all" ? curFilters.trade : "General";

    const newId = `quick-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newItem: WorkItem = {
      id: newId,
      area: "",
      work: "",
      trade: targetTrade,
      status: "Pending",
      priority: "Medium",
      updatedAt: new Date().toISOString(),
    };

    const latestSites = sitesDataRef.current;
    const siteObj = latestSites[siteName] || {};
    const unitObj = siteObj[targetUnit] || {};
    const floorList = [newItem, ...(unitObj[targetFloor] || [])];

    const newSitesMap: SitesMap = {
      ...latestSites,
      [siteName]: {
        ...siteObj,
        [targetUnit]: {
          ...unitObj,
          [targetFloor]: floorList,
        },
      },
    };
    pinNewItemId(newId);
    persistAllSites(newSitesMap, siteName, 0, siteName);
    showToast(`Added new row to ${siteName} · ${targetUnit}`, "success");
  };

  // Update item field
  const handleUpdateItem = (
    siteName: string,
    unit: string,
    floor: string,
    index: number,
    field: keyof WorkItem,
    value: string
  ) => {
    const latestSites = sitesDataRef.current;
    const siteObj = latestSites[siteName];
    if (!siteObj) return;
    const unitObj = siteObj[unit];
    if (!unitObj) return;
    const floorList = unitObj[floor];
    if (!floorList || !floorList[index]) return;

    const updatedFloor = [...floorList];
    updatedFloor[index] = {
      ...updatedFloor[index],
      [field]: value,
      updatedAt: new Date().toISOString(),
    };

    const newSitesMap: SitesMap = {
      ...latestSites,
      [siteName]: {
        ...siteObj,
        [unit]: {
          ...unitObj,
          [floor]: updatedFloor,
        },
      },
    };
    persistAllSites(newSitesMap, siteName, 400, siteName);
  };

  // Remove item
  const handleRemoveItem = (
    siteName: string,
    unit: string,
    floor: string,
    index: number
  ) => {
    if (!actionCooldownRef.current.acquire(`rmItem:${siteName}:${unit}:${floor}:${index}`, 500)) return;
    setConfirmDialog({
      title: "Remove Work Item",
      message: `Remove this work item from ${siteName} (${unit} · ${floor})?`,
      confirmLabel: "Remove Item",
      tone: "danger",
      onConfirm: () => {
        const latestSites = sitesDataRef.current;
        const siteObj = latestSites[siteName];
        if (!siteObj?.[unit]?.[floor]?.[index]) return;

        const targetItem = siteObj[unit][floor][index];
        if (targetItem?.id) {
          trackDeletedItem(targetItem.id);
        }

        const updatedFloor = siteObj[unit][floor].filter((_, i) => i !== index);
        const newSitesMap: SitesMap = {
          ...latestSites,
          [siteName]: {
            ...siteObj,
            [unit]: {
              ...siteObj[unit],
              [floor]: updatedFloor,
            },
          },
        };
        persistAllSites(newSitesMap, siteName, 0, siteName);
      },
    });
  };

  // Duplicate item
  const handleDuplicateItem = (
    siteName: string,
    unit: string,
    floor: string,
    index: number
  ) => {
    if (!actionCooldownRef.current.acquire(`dupItem:${siteName}:${unit}:${floor}:${index}`, 500)) return;
    const latestSites = sitesDataRef.current;
    const siteObj = latestSites[siteName];
    if (!siteObj?.[unit]?.[floor]?.[index]) return;

    const existing = siteObj[unit][floor][index];
    const dupId = `dup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const dup: WorkItem = {
      ...existing,
      id: dupId,
      area: `${existing.area} (Copy)`,
      updatedAt: new Date().toISOString(),
    };

    const updatedFloor = [...siteObj[unit][floor]];
    updatedFloor.splice(index + 1, 0, dup);

    const newSitesMap: SitesMap = {
      ...latestSites,
      [siteName]: {
        ...siteObj,
        [unit]: {
          ...siteObj[unit],
          [floor]: updatedFloor,
        },
      },
    };
    pinNewItemId(dupId);
    persistAllSites(newSitesMap, siteName, 0, siteName);
    showToast("Row duplicated", "success");
  };

  // Batch complete floor
  const handleBatchCompleteFloor = (siteName: string, unit: string, floor: string) => {
    if (!actionCooldownRef.current.acquire(`batchFloor:${siteName}:${unit}:${floor}`, 600)) return;
    setConfirmDialog({
      title: "Mark Floor Completed",
      message: `Mark all items on ${siteName} · ${unit} · ${floor} as Completed?`,
      confirmLabel: "Mark Completed",
      tone: "primary",
      onConfirm: () => {
        const latestSites = sitesDataRef.current;
        const siteObj = latestSites[siteName];
        if (!siteObj?.[unit]?.[floor]) return;

        const updatedFloor = siteObj[unit][floor].map((item) => ({
          ...item,
          status: "Completed" as WorkStatus,
          updatedAt: new Date().toISOString(),
        }));

        const newSitesMap: SitesMap = {
          ...latestSites,
          [siteName]: {
            ...siteObj,
            [unit]: {
              ...siteObj[unit],
              [floor]: updatedFloor,
            },
          },
        };
        persistAllSites(newSitesMap, siteName);
      },
    });
  };

  // Batch update status for multiple selected items
  const handleBatchUpdateStatus = (
    targets: Array<{ siteName: string; unitName: string; floorName: string; realIndex: number; id?: string }>,
    newStatus: WorkStatus
  ) => {
    if (!targets.length) return;

    const grouped: Record<string, Record<string, Record<string, Array<{ realIndex: number; id?: string }>>>> = {};
    targets.forEach((t) => {
      if (!grouped[t.siteName]) grouped[t.siteName] = {};
      if (!grouped[t.siteName][t.unitName]) grouped[t.siteName][t.unitName] = {};
      if (!grouped[t.siteName][t.unitName][t.floorName]) grouped[t.siteName][t.unitName][t.floorName] = [];
      grouped[t.siteName][t.unitName][t.floorName].push({ realIndex: t.realIndex, id: t.id });
    });

    const nowIso = new Date().toISOString();
    const newSitesMap: SitesMap = { ...sitesDataRef.current };

    Object.entries(grouped).forEach(([sName, sUnits]) => {
      const siteObj = newSitesMap[sName];
      if (!siteObj) return;
      const nextSiteObj = { ...siteObj };

      Object.entries(sUnits).forEach(([uName, uFloors]) => {
        const unitObj = nextSiteObj[uName];
        if (!unitObj) return;
        const nextUnitObj = { ...unitObj };

        Object.entries(uFloors).forEach(([fName, items]) => {
          const floorList = nextUnitObj[fName];
          if (!floorList) return;

          const idMap = new Map(items.filter((i) => i.id).map((i) => [i.id, true]));
          const indexMap = new Set(items.map((i) => i.realIndex));

          const nextFloor = floorList.map((item, idx) => {
            const isMatch = (item.id && idMap.has(item.id)) || indexMap.has(idx);
            if (isMatch) {
              return {
                ...item,
                status: newStatus,
                updatedAt: nowIso,
              };
            }
            return item;
          });

          nextUnitObj[fName] = nextFloor;
        });

        nextSiteObj[uName] = nextUnitObj;
      });

      newSitesMap[sName] = nextSiteObj;
    });

    persistAllSites(newSitesMap);
    setToast({
      message: `Updated status to "${newStatus}" for ${targets.length} item(s)`,
      type: "success",
    });
  };

  // Batch update priority for multiple selected items
  const handleBatchUpdatePriority = (
    targets: Array<{ siteName: string; unitName: string; floorName: string; realIndex: number; id?: string }>,
    newPriority: WorkPriority
  ) => {
    if (!targets.length) return;

    const grouped: Record<string, Record<string, Record<string, Array<{ realIndex: number; id?: string }>>>> = {};
    targets.forEach((t) => {
      if (!grouped[t.siteName]) grouped[t.siteName] = {};
      if (!grouped[t.siteName][t.unitName]) grouped[t.siteName][t.unitName] = {};
      if (!grouped[t.siteName][t.unitName][t.floorName]) grouped[t.siteName][t.unitName][t.floorName] = [];
      grouped[t.siteName][t.unitName][t.floorName].push({ realIndex: t.realIndex, id: t.id });
    });

    const nowIso = new Date().toISOString();
    const newSitesMap: SitesMap = { ...sitesDataRef.current };

    Object.entries(grouped).forEach(([sName, sUnits]) => {
      const siteObj = newSitesMap[sName];
      if (!siteObj) return;
      const nextSiteObj = { ...siteObj };

      Object.entries(sUnits).forEach(([uName, uFloors]) => {
        const unitObj = nextSiteObj[uName];
        if (!unitObj) return;
        const nextUnitObj = { ...unitObj };

        Object.entries(uFloors).forEach(([fName, items]) => {
          const floorList = nextUnitObj[fName];
          if (!floorList) return;

          const idMap = new Map(items.filter((i) => i.id).map((i) => [i.id, true]));
          const indexMap = new Set(items.map((i) => i.realIndex));

          const nextFloor = floorList.map((item, idx) => {
            const isMatch = (item.id && idMap.has(item.id)) || indexMap.has(idx);
            if (isMatch) {
              return {
                ...item,
                priority: newPriority,
                updatedAt: nowIso,
              };
            }
            return item;
          });

          nextUnitObj[fName] = nextFloor;
        });

        nextSiteObj[uName] = nextUnitObj;
      });

      newSitesMap[sName] = nextSiteObj;
    });

    persistAllSites(newSitesMap);
    setToast({
      message: `Updated priority to "${newPriority}" for ${targets.length} item(s)`,
      type: "success",
    });
  };

  // Batch delete multiple selected items
  const handleBatchDeleteItems = (
    targets: Array<{ siteName: string; unitName: string; floorName: string; realIndex: number; id?: string }>
  ) => {
    if (!targets.length) return;

    const grouped: Record<string, Record<string, Record<string, Array<{ realIndex: number; id?: string }>>>> = {};
    targets.forEach((t) => {
      if (!grouped[t.siteName]) grouped[t.siteName] = {};
      if (!grouped[t.siteName][t.unitName]) grouped[t.siteName][t.unitName] = {};
      if (!grouped[t.siteName][t.unitName][t.floorName]) grouped[t.siteName][t.unitName][t.floorName] = [];
      grouped[t.siteName][t.unitName][t.floorName].push({ realIndex: t.realIndex, id: t.id });
    });

    const newSitesMap: SitesMap = { ...sitesDataRef.current };

    Object.entries(grouped).forEach(([sName, sUnits]) => {
      const siteObj = newSitesMap[sName];
      if (!siteObj) return;
      const nextSiteObj = { ...siteObj };

      Object.entries(sUnits).forEach(([uName, uFloors]) => {
        const unitObj = nextSiteObj[uName];
        if (!unitObj) return;
        const nextUnitObj = { ...unitObj };

        Object.entries(uFloors).forEach(([fName, items]) => {
          const floorList = nextUnitObj[fName];
          if (!floorList) return;

          const itemIdsToRemove = new Set(items.map((i) => i.id).filter(Boolean));
          const indexesToRemove = new Set(items.map((i) => i.realIndex));

          const nextFloor = floorList.filter((item, idx) => {
            const shouldDelete =
              (item.id && itemIdsToRemove.has(item.id)) ||
              (!item.id && indexesToRemove.has(idx));
            if (shouldDelete && item.id) {
              trackDeletedItem(item.id);
            }
            return !shouldDelete;
          });

          nextUnitObj[fName] = nextFloor;
        });

        nextSiteObj[uName] = nextUnitObj;
      });

      newSitesMap[sName] = nextSiteObj;
    });

    persistAllSites(newSitesMap);
    setToast({
      message: `Successfully deleted ${targets.length} item(s)`,
      type: "success",
    });
  };

  // Open Photos modal for an item
  const handleOpenPhotos = (
    siteName: string,
    unit: string,
    floor: string,
    index: number,
    item: WorkItem
  ) => {
    setActivePhotoItem({ siteName, unit, floor, index, item });
  };

  // Update Photos array for an item
  const handleUpdatePhotos = (
    siteName: string,
    unit: string,
    floor: string,
    index: number,
    photos: string[]
  ) => {
    const latestSites = sitesDataRef.current;
    const siteObj = latestSites[siteName];
    if (!siteObj?.[unit]?.[floor]?.[index]) return;

    const updatedFloor = [...siteObj[unit][floor]];
    updatedFloor[index] = {
      ...updatedFloor[index],
      photos,
      updatedAt: new Date().toISOString(),
    };

    const newSitesMap: SitesMap = {
      ...latestSites,
      [siteName]: {
        ...siteObj,
        [unit]: {
          ...siteObj[unit],
          [floor]: updatedFloor,
        },
      },
    };
    persistAllSites(newSitesMap, siteName, 0, siteName);

    setActivePhotoItem((prev) =>
      prev ? { ...prev, item: { ...prev.item, photos } } : null
    );
  };

  // Add new building unit in active site
  const handleAddUnit = (unitName: string, floors: string[]) => {
    const trimmed = unitName.trim();
    if (!trimmed) return;
    if (!actionCooldownRef.current.acquire(`addUnit:${trimmed}`, 500)) return;
    const siteObj = sitesDataRef.current[currentSiteRef.current] || {};
    if (siteObj[trimmed]) return;

    const newUnit: Record<string, WorkItem[]> = {};
    floors.forEach((f) => {
      newUnit[f] = [];
    });

    const newData: SiteTrackerData = {
      ...siteObj,
      [trimmed]: newUnit,
    };
    persistActiveSiteData(newData);
  };

  // Rename building unit in active site
  const handleRenameUnit = (oldName: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed || oldName === trimmed) return;
    if (!actionCooldownRef.current.acquire(`renameUnit:${oldName}`, 500)) return;
    const curSiteObj = sitesDataRef.current[currentSiteRef.current] || {};
    if (curSiteObj[oldName]) {
      const newData: SiteTrackerData = { ...curSiteObj };
      newData[trimmed] = newData[oldName];
      delete newData[oldName];
      if (filtersRef.current.unit === oldName) {
        setFilters((prev) => ({ ...prev, unit: newName }));
      }
      persistActiveSiteData(newData);
    }
  };

  // Delete building unit in active site
  const handleDeleteUnit = (unitName: string) => {
    if (!actionCooldownRef.current.acquire(`delUnit:${unitName}`, 500)) return;
    const curSiteObj = sitesDataRef.current[currentSiteRef.current] || {};
    if (curSiteObj[unitName]) {
      Object.values(curSiteObj[unitName]).forEach((items) => {
        if (Array.isArray(items)) {
          items.forEach((it) => {
            if (it?.id) trackDeletedItem(it.id);
          });
        }
      });
      const newData: SiteTrackerData = { ...curSiteObj };
      delete newData[unitName];
      if (filtersRef.current.unit === unitName) {
        setFilters((prev) => ({ ...prev, unit: "all" }));
      }
      persistActiveSiteData(newData);
    }
  };

  // Reset to initial seed state
  const handleReset = () => {
    if (!actionCooldownRef.current.acquire("resetSite", 800)) return;
    setConfirmDialog({
      title: "Reset Works Tracker",
      message: `Reset "${currentSite}" works tracker to its default state?`,
      confirmLabel: "Reset Tracker",
      tone: "danger",
      onConfirm: async () => {
        try {
          const res = await fetch("/api/seed", { method: "POST" });
          if (res.ok) {
            const json = await res.json();
            persistActiveSiteData(json.data);
            showToast(`Reset "${currentSite}" tracker`, "info");
          }
        } catch (e) {
          console.error("Failed to reset dataset:", e);
          showToast("Failed to reset tracker", "error");
        }
      },
    });
  };

  // Client-side CSV export for active site
  const handleExportCsv = () => {
    if (!actionCooldownRef.current.acquire("exportCsv", 800)) return;
    const csvLines = ["Site,Unit,Floor,Area,Outstanding Work,Trade,Status,Priority,Notes"];
    Object.entries(activeData).forEach(([unit, floors]) => {
      Object.entries(floors).forEach(([floor, items]) => {
        items.forEach((item) => {
          const area = (item.area || "").replace(/"/g, '""');
          const work = (item.work || "").replace(/"/g, '""');
          const trade = (item.trade || "").replace(/"/g, '""');
          const status = item.status || "Pending";
          const priority = item.priority || "Medium";
          const notes = (item.notes || "").replace(/"/g, '""');
          csvLines.push(
            `"${currentSite}","${unit}","${floor}","${area}","${work}","${trade}","${status}","${priority}","${notes}"`
          );
        });
      });
    });

    const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `${currentSite.toLowerCase().replace(/\s+/g, "_")}_outstanding_works.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Print view
  const handlePrint = () => {
    if (!actionCooldownRef.current.acquire("printMain", 900)) return;
    window.print();
  };

  // Extract memoized list of all units, floors, trades for active or all filtered sites
  const allSitesList = useMemo(
    () => (Object.keys(sitesData).length > 0 ? Object.keys(sitesData) : [currentSite]),
    [sitesData, currentSite]
  );

  const { unitsList, floorsList, tradesList } = useMemo(() => {
    const sitesToInspect =
      filters.sites && filters.sites.length > 0
        ? filters.sites.map((s) => sitesData[s]).filter(Boolean)
        : filters.site === "all"
        ? Object.values(sitesData)
        : [sitesData[filters.site] || sitesData[currentSite] || {}];

    const unitsSet = new Set<string>();
    const floorsSet = new Set<string>();
    const tradesSet = new Set<string>();

    sitesToInspect.forEach((sData) => {
      if (!sData) return;
      Object.entries(sData).forEach(([uName, unitFloors]) => {
        if (uName.startsWith("_")) return;
        unitsSet.add(uName);
        if (!unitFloors || typeof unitFloors !== "object") return;
        Object.entries(unitFloors).forEach(([fl, items]) => {
          if (fl) floorsSet.add(fl);
          if (Array.isArray(items)) {
            items.forEach((item) => {
              if (item?.trade) tradesSet.add(item.trade);
            });
          }
        });
      });
    });

    const STANDARD_FLOOR_ORDER = [
      "Ground Floor",
      "First Floor",
      "Second Floor",
      "Third Floor",
      "Fourth Floor",
      "Fifth Floor",
      "Sixth Floor",
      "Seventh Floor",
      "Eighth Floor",
      "General",
    ];

    const uList = Array.from(unitsSet).sort((a, b) => {
      const numA = parseInt(a.replace(/\D/g, ""), 10);
      const numB = parseInt(b.replace(/\D/g, ""), 10);
      if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      return a.localeCompare(b);
    });

    const fList = Array.from(floorsSet).sort((a, b) => {
      const idxA = STANDARD_FLOOR_ORDER.indexOf(a);
      const idxB = STANDARD_FLOOR_ORDER.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    });

    const tList = Array.from(tradesSet).sort();
    return { unitsList: uList, floorsList: fList, tradesList: tList };
  }, [sitesData, filters.sites, filters.site, currentSite]);

  const pendingPlansCounts = useMemo(
    () => countPendingPlans(getSitePlans(sitesData, currentSite)),
    [sitesData, currentSite]
  );

  // Total count of photos across dataset for header and tabs
  const totalPhotosCount = useMemo(() => {
    let count = 0;
    Object.entries(sitesData).forEach(([_, units]) => {
      Object.entries(units).forEach(([unitName, floors]) => {
        if (unitName.startsWith("_")) return;
        const floorMap = (floors || {}) as Record<string, WorkItem[]>;
        Object.entries(floorMap).forEach(([_, items]) => {
          if (Array.isArray(items)) {
            items.forEach((item) => {
              if (item.photos && item.photos.length > 0) {
                count += item.photos.length;
              }
            });
          }
        });
      });
    });
    return count;
  }, [sitesData]);

  const openSnagsCount = useMemo(
    () => snags.filter((s) => s.status !== "Resolved").length,
    [snags]
  );

  const activeSelectedSitesList =
    filters.sites && filters.sites.length > 0
      ? filters.sites
      : filters.site !== "all"
      ? [filters.site]
      : [];

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#F8FAFC] text-slate-800 flex flex-col font-sans selection:bg-indigo-500 selection:text-white">
      {/* Unified Header & Desktop Navigation */}
      <Header
        currentSite={currentSite}
        selectedSites={activeSelectedSitesList}
        allSites={allSitesList}
        isSyncing={isSyncing}
        syncStatus={syncStatus}
        mainViewTab={mainViewTab}
        pendingPlansCount={pendingPlansCounts.totalPending}
        totalWorksCount={summary.total}
        openSnagsCount={openSnagsCount}
        totalPhotosCount={totalPhotosCount}
        overallPct={summary.overallPct}
        onSelectViewTab={navigateToTab}
        onSelectSite={handleSelectSite}
        onSelectSites={(selectedSites) => {
          handleFilterChange("sites", selectedSites);
        }}
        onOpenManageSites={() => setIsManageSitesModalOpen(true)}
        onManualSync={handleManualSync}
        onOpenMobileInstall={() => setIsMobileInstallModalOpen(true)}
      />

      {/* Main Container */}
      <main
        className={`flex-1 max-w-[1400px] w-full min-w-0 mx-auto px-2.5 sm:px-6 py-3 sm:py-6 space-y-4 sm:space-y-5 pb-24 sm:pb-10 ${
          isPdfModalOpen ? "print:hidden" : ""
        }`}
      >
        {mainViewTab === "works" ? (
          <>
            <Toolbar
              filters={filters}
              onFilterChange={handleFilterChange}
              sitesList={allSitesList}
              units={unitsList}
              floors={floorsList}
              trades={tradesList}
              onAddWork={() => setIsAddModalOpen(true)}
              onOpenManageSites={() => setIsManageSitesModalOpen(true)}
              onOpenManageUnits={() => setIsManageUnitsModalOpen(true)}
              onOpenTradeAnalytics={() => setIsTradeModalOpen(true)}
              onOpenReports={() => {
                setReportInitialPeriod("weekly");
                navigateToTab("daily");
              }}
              onOpenQuickDaily={() => {
                setReportInitialPeriod("daily");
                navigateToTab("daily");
              }}
              onOpenExecutiveSummary={() => setIsExecutiveSummaryOpen(true)}
              onOpenStorageOptions={() => setIsStorageModalOpen(true)}
              onOpenPdfExport={() => setIsPdfModalOpen(true)}
              onOpenMobileInstall={() => setIsMobileInstallModalOpen(true)}
              onOpenPicturesView={() => navigateToTab("photos")}
              onExportCsv={handleExportCsv}
              onPrint={handlePrint}
              onReset={handleReset}
            />

            <SummaryCards summary={summary} filters={filters} />

            <WorkTable
              sitesData={sitesData}
              allSitesList={allSitesList}
              activeSiteName={currentSite}
              filters={filters}
              onUpdateItem={handleUpdateItem}
              onMoveItemSite={handleMoveItemSite}
              onMoveItemUnit={handleMoveItemUnit}
              onMoveItemFloor={handleMoveItemFloor}
              onRemoveItem={handleRemoveItem}
              onDuplicateItem={handleDuplicateItem}
              onAddQuickItem={handleAddQuickItem}
              onBatchCompleteFloor={handleBatchCompleteFloor}
              onOpenPhotos={handleOpenPhotos}
              onEditItem={(siteName, unit, floor, index, item) =>
                setEditingWorkItem({ siteName, unit, floor, index, item })
              }
              onBatchUpdateStatus={handleBatchUpdateStatus}
              onBatchUpdatePriority={handleBatchUpdatePriority}
              onBatchDelete={handleBatchDeleteItems}
              pinnedItemIds={pinnedItemIds}
            />
          </>
        ) : mainViewTab === "snags" ? (
          <SnagsView
            snags={snags}
            sitesData={sitesData}
            allSitesList={allSitesList}
            activeSiteName={currentSite}
            selectedSites={activeSelectedSitesList}
            onSaveSnag={handleSaveSnag}
            onDeleteSnag={handleDeleteSnag}
            onShowToast={showToast}
            externalAddSignal={snagAddTrigger}
          />
        ) : mainViewTab === "daily" ? (
          <SimpleDailyReportView
            reports={dailyReports}
            sitesData={sitesData}
            snags={snags}
            allSitesList={allSitesList}
            activeSiteName={currentSite}
            selectedSites={activeSelectedSitesList}
            initialPeriod={reportInitialPeriod}
            onSaveReport={handleSaveDailyReport}
            onDeleteReport={handleDeleteDailyReport}
            onOpenExecutiveSummary={() => setIsExecutiveSummaryOpen(true)}
            onShowToast={showToast}
          />
        ) : mainViewTab === "plans" ? (
          <>
            <SummaryCards summary={summary} filters={filters} />
            <SitePlansView
              sitesData={sitesData}
              currentSite={currentSite}
              allSitesList={allSitesList}
              onSelectSite={handleSelectSite}
              onPersist={persistAllSites}
            />
          </>
        ) : mainViewTab === "pace" ? (
          <ProgressionPaceView
            sitesData={sitesData}
            allSitesList={allSitesList}
            currentSite={currentSite}
            onSelectSite={handleSelectSite}
          />
        ) : (
          <>
            <Toolbar
              filters={filters}
              onFilterChange={handleFilterChange}
              sitesList={allSitesList}
              units={unitsList}
              floors={floorsList}
              trades={tradesList}
              onAddWork={() => setIsAddModalOpen(true)}
              onOpenManageSites={() => setIsManageSitesModalOpen(true)}
              onOpenManageUnits={() => setIsManageUnitsModalOpen(true)}
              onOpenTradeAnalytics={() => setIsTradeModalOpen(true)}
              onOpenReports={() => {
                setReportInitialPeriod("weekly");
                navigateToTab("daily");
              }}
              onOpenQuickDaily={() => {
                setReportInitialPeriod("daily");
                navigateToTab("daily");
              }}
              onOpenExecutiveSummary={() => setIsExecutiveSummaryOpen(true)}
              onOpenStorageOptions={() => setIsStorageModalOpen(true)}
              onOpenPdfExport={() => setIsPdfModalOpen(true)}
              onOpenMobileInstall={() => setIsMobileInstallModalOpen(true)}
              onOpenPicturesView={() => navigateToTab("photos")}
              onExportCsv={handleExportCsv}
              onPrint={handlePrint}
              onReset={handleReset}
            />

            <WorksWithPicturesView
              sitesData={sitesData}
              allSitesList={allSitesList}
              activeSiteName={currentSite}
              filters={filters}
              onUpdateItem={handleUpdateItem}
              onOpenPhotos={handleOpenPhotos}
              onOpenPrintReport={() => setIsPdfModalOpen(true)}
            />
          </>
        )}
      </main>

      {/* Mobile More Bottom Sheet */}
      {isMobileMoreOpen && (
        <div
          className="sm:hidden fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end"
          onClick={() => setIsMobileMoreOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl p-4 pb-8 space-y-2 shadow-2xl border-t border-slate-200 max-h-[80vh] overflow-y-auto overscroll-contain"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="text-sm font-extrabold text-slate-900">More Sections & Tools</span>
              <button
                type="button"
                onClick={() => setIsMobileMoreOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  navigateToTab("photos");
                  setIsMobileMoreOpen(false);
                }}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 text-xs font-bold min-h-[48px] ${
                  mainViewTab === "photos"
                    ? "bg-indigo-50 border-indigo-300 text-indigo-700"
                    : "bg-slate-50 border-slate-200 text-slate-800"
                }`}
              >
                <Camera className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Pictures ({totalPhotosCount})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  navigateToTab("plans");
                  setIsMobileMoreOpen(false);
                }}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 text-xs font-bold min-h-[48px] ${
                  mainViewTab === "plans"
                    ? "bg-indigo-50 border-indigo-300 text-indigo-700"
                    : "bg-slate-50 border-slate-200 text-slate-800"
                }`}
              >
                <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Plans ({pendingPlansCounts.totalPending})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  navigateToTab("pace");
                  setIsMobileMoreOpen(false);
                }}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 text-xs font-bold min-h-[48px] ${
                  mainViewTab === "pace"
                    ? "bg-indigo-50 border-indigo-300 text-indigo-700"
                    : "bg-slate-50 border-slate-200 text-slate-800"
                }`}
              >
                <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Pace ({summary.overallPct}%)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  setIsManageSitesModalOpen(true);
                }}
                className="p-3 rounded-xl border bg-slate-50 border-slate-200 text-slate-800 text-left flex items-center gap-2.5 text-xs font-bold min-h-[48px]"
              >
                <Building className="w-4 h-4 text-slate-600 shrink-0" />
                <span>Sites ({allSitesList.length})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  handleManualSync();
                }}
                className="p-3 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-800 text-left flex items-center gap-2.5 text-xs font-bold min-h-[48px]"
              >
                <RefreshCw className={`w-4 h-4 shrink-0 ${isSyncing ? "animate-spin" : ""}`} />
                <span>Sync Now</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  setIsMobileInstallModalOpen(true);
                }}
                className="p-3 rounded-xl border bg-slate-50 border-slate-200 text-slate-800 text-left flex items-center gap-2.5 text-xs font-bold min-h-[48px]"
              >
                <Smartphone className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>Mobile App</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clean 5-Tab Mobile Bottom Navigation */}
      <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-40 h-[62px] bg-[#0B1528]/95 backdrop-blur-md border-t border-slate-800 px-1 flex items-center justify-around text-slate-400 print:hidden shadow-2xl safe-area-bottom">
        <button
          type="button"
          onClick={() => navigateToTab("works")}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer min-w-[56px] min-h-[44px] ${
            mainViewTab === "works" ? "text-indigo-400 font-bold" : "hover:text-slate-200"
          }`}
        >
          <ListChecks className="w-5 h-5" />
          <span>Works</span>
        </button>

        <button
          type="button"
          onClick={() => navigateToTab("snags")}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer relative min-w-[56px] min-h-[44px] ${
            mainViewTab === "snags" ? "text-rose-400 font-bold" : "hover:text-slate-200"
          }`}
        >
          <AlertOctagon className="w-5 h-5" />
          <span>Snags</span>
          {openSnagsCount > 0 && (
            <span className="absolute top-0.5 right-2 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
              {openSnagsCount > 99 ? "99+" : openSnagsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => navigateToTab("daily")}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer min-w-[56px] min-h-[44px] ${
            mainViewTab === "daily" ? "text-[#D4AF37] font-bold" : "hover:text-slate-200"
          }`}
        >
          <FileText className="w-5 h-5" />
          <span>Reports</span>
        </button>

        <button
          type="button"
          onClick={() => navigateToTab("photos")}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer min-w-[56px] min-h-[44px] ${
            mainViewTab === "photos" ? "text-amber-400 font-bold" : "hover:text-slate-200"
          }`}
        >
          <Camera className="w-5 h-5" />
          <span>Pictures</span>
        </button>

        <button
          type="button"
          onClick={() => setIsMobileMoreOpen(true)}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer min-w-[56px] min-h-[44px] ${
            mainViewTab === "plans" || mainViewTab === "pace"
              ? "text-emerald-400 font-bold"
              : "hover:text-slate-200"
          }`}
        >
          <MoreHorizontal className="w-5 h-5" />
          <span>More</span>
        </button>
      </nav>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 text-center py-6 text-xs text-slate-500 mt-12 print:hidden">
        <p className="font-semibold text-slate-700">
          {currentSite === "all" ? "ALL ACTIVE SITES" : currentSite.toUpperCase()} · Site Coordination & Close-Out Tracker
        </p>
      </footer>

      {/* Modals */}
      <ManageSitesModal
        isOpen={isManageSitesModalOpen}
        onClose={() => setIsManageSitesModalOpen(false)}
        sites={sitesData}
        currentSite={currentSite}
        onSelectSite={handleSelectSite}
        onAddSite={handleAddSite}
        onRenameSite={handleRenameSite}
        onDeleteSite={handleDeleteSite}
      />

      <ManageUnitsModal
        isOpen={isManageUnitsModalOpen}
        onClose={() => setIsManageUnitsModalOpen(false)}
        data={activeData}
        onAddUnit={handleAddUnit}
        onRenameUnit={handleRenameUnit}
        onDeleteUnit={handleDeleteUnit}
        onSelectUnitFilter={(u) => handleFilterChange("unit", u)}
      />

      <AddWorkModal
        isOpen={isAddModalOpen || Boolean(editingWorkItem)}
        onClose={() => {
          setIsAddModalOpen(false);
          setEditingWorkItem(null);
        }}
        sites={sitesData}
        currentSite={currentSite}
        trades={tradesList}
        editingItem={editingWorkItem}
        onAdd={handleAddWork}
        onSaveEdit={handleEditWorkItem}
      />

      <TradeAnalyticsModal
        isOpen={isTradeModalOpen}
        onClose={() => setIsTradeModalOpen(false)}
        data={activeData}
        filters={filters}
        onSelectTradeFilter={(t) => handleFilterChange("trade", t)}
      />

      <ExecutiveSummaryModal
        isOpen={isExecutiveSummaryOpen}
        onClose={() => setIsExecutiveSummaryOpen(false)}
        sites={sitesData}
        currentSite={currentSite}
        onShowToast={showToast}
      />

      <StorageOptionsModal
        isOpen={isStorageModalOpen}
        onClose={() => setIsStorageModalOpen(false)}
      />

      <PhotoModal
        isOpen={!!activePhotoItem}
        onClose={() => setActivePhotoItem(null)}
        workItem={activePhotoItem}
        onUpdatePhotos={handleUpdatePhotos}
      />

      <PdfExportModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        sitesData={sitesData}
        activeSiteName={currentSite}
        filters={filters}
      />

      <MobileInstallModal
        isOpen={isMobileInstallModalOpen}
        onClose={() => setIsMobileInstallModalOpen(false)}
        onShowToast={showToast}
      />

      {/* iFrame-safe Confirmation Modal */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-60 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmDialog(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-slate-900">{confirmDialog.title}</h3>
              <p className="text-xs sm:text-sm text-slate-600">{confirmDialog.message}</p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer min-h-[38px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  action();
                }}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer min-h-[38px] ${
                  confirmDialog.tone === "primary"
                    ? "bg-indigo-600 hover:bg-indigo-700"
                    : "bg-rose-600 hover:bg-rose-700"
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cloud Sync Completion Toast Notification */}
      {toast && (
        <ToastNotification
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
}

