import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  FileText,
  FileDown,
  Printer,
  Plus,
  Trash2,
  Camera,
  Upload,
  Sun,
  Cloud,
  CloudRain,
  Wind,
  Check,
  Sparkles,
  Calendar,
  Users,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Building,
  ChevronDown,
  ChevronUp,
  Maximize2,
  X,
  BarChart3,
} from "lucide-react";
import {
  DailyReportRecord,
  DailyWorkEntry,
  ReportPeriodType,
  SitesMap,
  SnagItem,
  WorkItem,
} from "../types";
import { encodeSiteDocId } from "../lib/firebase";
import { compressImageFile } from "../utils/imageCompressor";
import { generateSimpleDailyReportPdf } from "../utils/dailyReportPdfGenerator";
import { isItemInReportPeriod } from "../utils/dateUtils";
import { getSitePlans } from "../lib/plansUtils";

interface SimpleDailyReportViewProps {
  reports: DailyReportRecord[];
  sitesData: SitesMap;
  snags: SnagItem[];
  allSitesList: string[];
  activeSiteName: string;
  selectedSites?: string[];
  initialPeriod?: ReportPeriodType;
  onSaveReport: (report: DailyReportRecord) => Promise<boolean> | void;
  onDeleteReport: (reportId: string) => void;
  onOpenExecutiveSummary?: () => void;
  onShowToast?: (message: string, type?: "success" | "info" | "error") => void;
}

const WEATHER_OPTIONS: Array<{
  value: DailyReportRecord["weather"];
  icon: React.FC<{ className?: string }>;
}> = [
  { value: "Sunny", icon: Sun },
  { value: "Cloudy", icon: Cloud },
  { value: "Rainy", icon: CloudRain },
  { value: "Windy", icon: Wind },
];

const PERIOD_LABELS: Array<{ id: ReportPeriodType; label: string }> = [
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "monthly", label: "Monthly" },
];

export const SimpleDailyReportView: React.FC<SimpleDailyReportViewProps> = ({
  reports,
  sitesData,
  snags,
  allSitesList,
  activeSiteName,
  selectedSites = [],
  initialPeriod = "daily",
  onSaveReport,
  onDeleteReport,
  onOpenExecutiveSummary,
  onShowToast,
}) => {
  const todayStr = new Date().toISOString().slice(0, 10);
  const initialPrimarySite =
    selectedSites.length > 0 && sitesData[selectedSites[0]]
      ? selectedSites[0]
      : activeSiteName && activeSiteName !== "all" && sitesData[activeSiteName]
      ? activeSiteName
      : allSitesList[0] || "Esplanade 6";

  const [reportPeriod, setReportPeriod] = useState<ReportPeriodType>(initialPeriod);
  const [selectedSite, setSelectedSite] = useState<string>(initialPrimarySite);
  const [includedSites, setIncludedSites] = useState<string[]>(
    selectedSites.length > 0 ? selectedSites : [initialPrimarySite]
  );
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [weather, setWeather] = useState<DailyReportRecord["weather"]>("Sunny");
  const [preparedBy, setPreparedBy] = useState<string>("Kehinde Fadogba(Arc.)");
  const [totalWorkers, setTotalWorkers] = useState<number>(8);
  const [entries, setEntries] = useState<DailyWorkEntry[]>([]);
  const [challenges, setChallenges] = useState<string>("");
  const [nextDayPlan, setNextDayPlan] = useState<string>("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [photoCaptions, setPhotoCaptions] = useState<string[]>([]);
  const [includeScopeSummary, setIncludeScopeSummary] = useState<boolean>(true);
  const [includePlans, setIncludePlans] = useState<boolean>(true);
  const [showBreakdownPanel, setShowBreakdownPanel] = useState<boolean>(false);
  const [isSitePickerOpen, setIsSitePickerOpen] = useState<boolean>(false);

  // Quick-add inline activity with direct photo attachments
  const [newLocation, setNewLocation] = useState<string>("");
  const [newDesc, setNewDesc] = useState<string>("");
  const [newTrade, setNewTrade] = useState<string>("General");
  const [newStatus, setNewStatus] = useState<DailyWorkEntry["status"]>("Done");
  const [newEntryPhotos, setNewEntryPhotos] = useState<string[]>([]);
  const [isUploadingNewPhotos, setIsUploadingNewPhotos] = useState<boolean>(false);

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [lastSavedNotice, setLastSavedNotice] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{
    photos: string[];
    index: number;
    title: string;
  } | null>(null);

  const generalFileInputRef = useRef<HTMLInputElement | null>(null);
  const newEntryPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const sitePickerRef = useRef<HTMLDivElement | null>(null);

  // Sync external initialPeriod if user jumps here from Weekly/Monthly menu
  useEffect(() => {
    setReportPeriod(initialPeriod);
  }, [initialPeriod]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (sitePickerRef.current && !sitePickerRef.current.contains(e.target as Node)) {
        setIsSitePickerOpen(false);
      }
    };
    if (isSitePickerOpen) document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [isSitePickerOpen]);

  const reportId = `${encodeSiteDocId(selectedSite)}__${selectedDate}__${reportPeriod}`;
  const legacyDailyId = `${encodeSiteDocId(selectedSite)}__${selectedDate}`;

  const lastLoadedSyncKeyRef = useRef<string>("");
  const isDirtyRef = useRef<boolean>(false);

  useEffect(() => {
    const existing =
      reports.find((r) => r.id === reportId) ||
      (reportPeriod === "daily" ? reports.find((r) => r.id === legacyDailyId) : undefined);

    const activeId = existing?.id || reportId;
    const syncKey = `${activeId}::${existing?.updatedAt || "empty"}`;
    const isSameReport =
      lastLoadedSyncKeyRef.current.startsWith(`${reportId}::`) ||
      lastLoadedSyncKeyRef.current.startsWith(`${legacyDailyId}::`);

    if (isSameReport && isDirtyRef.current) return;
    if (lastLoadedSyncKeyRef.current === syncKey) return;

    lastLoadedSyncKeyRef.current = syncKey;
    isDirtyRef.current = false;

    if (existing) {
      setWeather(existing.weather || "Sunny");
      setPreparedBy(existing.preparedBy || "Kehinde Fadogba(Arc.)");
      setTotalWorkers(existing.totalWorkers ?? 0);
      setEntries(existing.entries || []);
      setChallenges(existing.challenges || "");
      setNextDayPlan(existing.nextDayPlan || "");
      setPhotos(existing.photos || []);
      setPhotoCaptions(existing.photoCaptions || (existing.photos || []).map(() => ""));
      if (existing.selectedSites && existing.selectedSites.length > 0) {
        setIncludedSites(existing.selectedSites);
      }
      if (existing.includeScopeSummary !== undefined) {
        setIncludeScopeSummary(existing.includeScopeSummary);
      }
      if (existing.includePlans !== undefined) {
        setIncludePlans(existing.includePlans);
      }
    } else {
      setWeather("Sunny");
      setTotalWorkers(0);
      setEntries([]);
      setChallenges("");
      setNextDayPlan("");
      setPhotos([]);
      setPhotoCaptions([]);
    }
  }, [reportId, legacyDailyId, reportPeriod, reports]);

  // Integrated main-report intelligence computed live across selected sites + chosen period
  const scopeStats = useMemo(() => {
    const sitesListToScan = includedSites.length > 0 ? includedSites : [selectedSite];
    let total = 0;
    let completed = 0;
    let inProgress = 0;
    let pending = 0;
    const siteRows: Array<{
      siteName: string;
      total: number;
      completed: number;
      inProgress: number;
      pending: number;
      pct: number;
    }> = [];
    const tradeStats: Record<string, { total: number; completed: number }> = {};

    sitesListToScan.forEach((sName) => {
      const sObj = sitesData[sName] || {};
      let sTotal = 0;
      let sComp = 0;
      let sProg = 0;
      let sPend = 0;

      Object.entries(sObj).forEach(([uName, floors]) => {
        if (uName.startsWith("_")) return;
        Object.entries(floors || {}).forEach(([, items]) => {
          (items as WorkItem[]).forEach((item) => {
            if (isItemInReportPeriod(item.updatedAt, reportPeriod, selectedDate)) {
              total++;
              sTotal++;
              if (item.status === "Completed") {
                completed++;
                sComp++;
              } else if (item.status === "In Progress") {
                inProgress++;
                sProg++;
              } else {
                pending++;
                sPend++;
              }

              const tr = item.trade || "General";
              if (!tradeStats[tr]) tradeStats[tr] = { total: 0, completed: 0 };
              tradeStats[tr].total++;
              if (item.status === "Completed") tradeStats[tr].completed++;
            }
          });
        });
      });

      siteRows.push({
        siteName: sName,
        total: sTotal,
        completed: sComp,
        inProgress: sProg,
        pending: sPend,
        pct: sTotal > 0 ? Math.round((sComp / sTotal) * 100) : 0,
      });
    });

    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
    const tradesArray = Object.entries(tradeStats).sort((a, b) => b[1].total - a[1].total);
    return { total, completed, inProgress, pending, pct, siteRows, tradesArray };
  }, [includedSites, selectedSite, sitesData, reportPeriod, selectedDate]);

  const totalTaskPhotosCount = useMemo(
    () => entries.reduce((sum, e) => sum + (e.photos?.length || 0), 0),
    [entries]
  );

  const buildCurrentRecord = (override?: Partial<DailyReportRecord>): DailyReportRecord => {
    const existing =
      reports.find((r) => r.id === reportId) ||
      (reportPeriod === "daily" ? reports.find((r) => r.id === legacyDailyId) : undefined);
    const nowIso = new Date().toISOString();
    return {
      id: existing?.id || (reportPeriod === "daily" ? legacyDailyId : reportId),
      siteName: selectedSite,
      selectedSites: includedSites,
      reportPeriod,
      date: selectedDate,
      weather,
      preparedBy: preparedBy.trim() || "Site Coordinator",
      totalWorkers: Number(totalWorkers) || 0,
      entries,
      challenges,
      nextDayPlan,
      photos,
      photoCaptions,
      includeScopeSummary,
      includePlans,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
      ...override,
    };
  };

  const handleSave = async (customRecord?: DailyReportRecord) => {
    const record = customRecord || buildCurrentRecord();
    isDirtyRef.current = false;
    lastLoadedSyncKeyRef.current = `${record.id}::${record.updatedAt}`;
    await onSaveReport(record);
    setLastSavedNotice(
      `Synced ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
    );
    if (!customRecord) {
      onShowToast?.(
        `${reportPeriod.charAt(0).toUpperCase() + reportPeriod.slice(1)} report saved & synced`,
        "success"
      );
    }
  };

  // Upload photos for the new task currently being composed
  const handleNewEntryPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsUploadingNewPhotos(true);
    try {
      const fileList = (Array.from(files) as File[]).slice(0, 3);
      const compressed = await Promise.all(fileList.map((f) => compressImageFile(f, 760, 0.65)));
      setNewEntryPhotos((prev) => [...prev, ...compressed].slice(0, 3));
    } catch {
      onShowToast?.("Could not process photo", "error");
    } finally {
      setIsUploadingNewPhotos(false);
      if (newEntryPhotoInputRef.current) newEntryPhotoInputRef.current.value = "";
    }
  };

  // Upload photos directly onto an existing recorded task row
  const handleAddPhotosToEntry = async (
    entryId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const fileList = (Array.from(files) as File[]).slice(0, 3);
      const compressed = await Promise.all(fileList.map((f) => compressImageFile(f, 760, 0.65)));
      const nextEntries = entries.map((item) => {
        if (item.id !== entryId) return item;
        const mergedPhotos = [...(item.photos || []), ...compressed].slice(0, 3);
        return { ...item, photos: mergedPhotos };
      });
      setEntries(nextEntries);
      handleSave(buildCurrentRecord({ entries: nextEntries }));
      onShowToast?.("Photo attached to task", "success");
    } catch {
      onShowToast?.("Failed to attach photo", "error");
    } finally {
      e.target.value = "";
    }
  };

  const handleRemovePhotoFromEntry = (entryId: string, photoIdx: number) => {
    const nextEntries = entries.map((item) => {
      if (item.id !== entryId) return item;
      const filtered = (item.photos || []).filter((_, i) => i !== photoIdx);
      return { ...item, photos: filtered };
    });
    setEntries(nextEntries);
    handleSave(buildCurrentRecord({ entries: nextEntries }));
  };

  const handleAddEntry = () => {
    if (!newDesc.trim()) return;
    const item: DailyWorkEntry = {
      id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      location: newLocation.trim() || "General Area",
      description: newDesc.trim(),
      trade: newTrade.trim() || "General",
      status: newStatus,
      photos: newEntryPhotos.length > 0 ? newEntryPhotos : [],
    };
    const nextEntries = [...entries, item];
    setEntries(nextEntries);
    setNewLocation("");
    setNewDesc("");
    setNewEntryPhotos([]);
    handleSave(buildCurrentRecord({ entries: nextEntries }));
  };

  const handleRemoveEntry = (id: string) => {
    const nextEntries = entries.filter((e) => e.id !== id);
    setEntries(nextEntries);
    handleSave(buildCurrentRecord({ entries: nextEntries }));
  };

  const handleCycleEntryStatus = (id: string) => {
    const order: DailyWorkEntry["status"][] = ["Done", "Ongoing", "Blocked"];
    const nextEntries = entries.map((e) => {
      if (e.id !== id) return e;
      return { ...e, status: order[(order.indexOf(e.status) + 1) % order.length] };
    });
    setEntries(nextEntries);
    handleSave(buildCurrentRecord({ entries: nextEntries }));
  };

  // Integrated Auto-Pull: Pulls period works WITH their photos + snags WITH their photos + open action plans
  const handlePullPeriodActivity = () => {
    const sitesToScan = includedSites.length > 0 ? includedSites : [selectedSite];
    const existingDescs = new Set(entries.map((e) => e.description.toLowerCase()));
    const importedEntries: DailyWorkEntry[] = [];
    const issueLines: string[] = [];
    const nextPlanLines: string[] = [];

    sitesToScan.forEach((sName) => {
      const siteData = sitesData[sName] || {};

      Object.entries(siteData).forEach(([unitName, floors]) => {
        if (unitName.startsWith("_")) return;
        Object.entries(floors || {}).forEach(([floorName, items]) => {
          (items as WorkItem[]).forEach((item) => {
            const inPeriod = isItemInReportPeriod(item.updatedAt, reportPeriod, selectedDate);
            if (inPeriod || item.status === "In Progress") {
              const descText = `${item.area ? item.area + ": " : ""}${item.work}`;
              if (!existingDescs.has(descText.toLowerCase())) {
                importedEntries.push({
                  id: `imp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                  location:
                    sitesToScan.length > 1
                      ? `${sName} · ${unitName} · ${floorName}`
                      : `${unitName} · ${floorName}`,
                  description: descText,
                  trade: item.trade || "General",
                  status: item.status === "Completed" ? "Done" : "Ongoing",
                  priority: item.priority,
                  photos: Array.isArray(item.photos) ? item.photos.slice(0, 3) : [],
                  sourceWorkId: item.id,
                });
                existingDescs.add(descText.toLowerCase());
              }
            }
          });
        });
      });

      // Pull Snags for this site/period WITH their photos attached directly on the task row
      snags
        .filter((s) => s.siteName === sName)
        .forEach((s) => {
          const snagInPeriod =
            isItemInReportPeriod(s.updatedAt, reportPeriod, selectedDate) ||
            isItemInReportPeriod(s.createdAt, reportPeriod, selectedDate) ||
            s.status !== "Resolved";
          if (!snagInPeriod) return;
          const descText = `[Snag ${s.snagCode}] ${s.description}`;
          if (!existingDescs.has(descText.toLowerCase())) {
            importedEntries.push({
              id: `snagimp_${s.id}`,
              location:
                sitesToScan.length > 1
                  ? `${sName} · ${s.unitName} · ${s.floorName}`
                  : `${s.unitName} · ${s.floorName}`,
              description: descText,
              trade: s.trade || "General",
              status: s.status === "Resolved" ? "Done" : "Ongoing",
              photos: Array.isArray(s.photos) ? s.photos.slice(0, 3) : [],
            });
            existingDescs.add(descText.toLowerCase());
          }
        });

      // Pull open challenges & next-day plan from Site Action Plans
      const plans = getSitePlans(sitesData, sName);
      plans.issuesAndChallenges
        .filter((p) => p.status !== "Resolved" && p.status !== "Completed")
        .slice(0, 4)
        .forEach((p) => {
          const line = sitesToScan.length > 1 ? `[${sName}] ${p.title}` : p.title;
          if (!challenges.includes(line)) issueLines.push(`• ${line}`);
        });

      const targetPlanBucket =
        reportPeriod === "weekly"
          ? plans.weeklyPlan
          : reportPeriod === "monthly"
          ? plans.monthlyPlan
          : plans.nextDayPlan;

      targetPlanBucket
        .filter((p) => p.status !== "Completed" && p.status !== "Resolved")
        .slice(0, 4)
        .forEach((p) => {
          const line = sitesToScan.length > 1 ? `[${sName}] ${p.title}` : p.title;
          if (!nextDayPlan.includes(line)) nextPlanLines.push(`• ${line}`);
        });
    });

    if (importedEntries.length === 0 && issueLines.length === 0 && nextPlanLines.length === 0) {
      onShowToast?.(
        `Nothing new to import for the selected ${reportPeriod} scope`,
        "info"
      );
      return;
    }

    const nextEntries = [...entries, ...importedEntries];
    const nextChallenges =
      issueLines.length > 0
        ? [challenges.trim(), issueLines.join("\n")].filter(Boolean).join("\n")
        : challenges;
    const nextPlanText =
      nextPlanLines.length > 0
        ? [nextDayPlan.trim(), nextPlanLines.join("\n")].filter(Boolean).join("\n")
        : nextDayPlan;

    setEntries(nextEntries);
    setChallenges(nextChallenges);
    setNextDayPlan(nextPlanText);

    handleSave(
      buildCurrentRecord({
        entries: nextEntries,
        challenges: nextChallenges,
        nextDayPlan: nextPlanText,
      })
    );

    const photosPulled = importedEntries.reduce((acc, e) => acc + (e.photos?.length || 0), 0);
    onShowToast?.(
      `Imported ${importedEntries.length} task(s) with ${photosPulled} photo(s)`,
      "success"
    );
  };

  const handleGeneralPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const fileList = Array.from(files) as File[];
      const compressed = await Promise.all(
        fileList.slice(0, 6).map((f) => compressImageFile(f, 780, 0.65))
      );
      const nextPhotos = [...photos, ...compressed].slice(0, 8);
      const nextCaptions = [...photoCaptions, ...compressed.map(() => "")].slice(0, 8);
      setPhotos(nextPhotos);
      setPhotoCaptions(nextCaptions);
      handleSave(buildCurrentRecord({ photos: nextPhotos, photoCaptions: nextCaptions }));
    } catch {
      onShowToast?.("Failed to upload photo", "error");
    } finally {
      if (generalFileInputRef.current) generalFileInputRef.current.value = "";
    }
  };

  const handleToggleIncludedSite = (sName: string) => {
    setIncludedSites((prev) => {
      if (prev.includes(sName)) {
        if (prev.length === 1) return prev;
        const next = prev.filter((s) => s !== sName);
        if (!next.includes(selectedSite)) setSelectedSite(next[0]);
        return next;
      }
      return [...prev, sName];
    });
  };

  const handleDownloadPdf = async () => {
    setIsExporting(true);
    try {
      const record = buildCurrentRecord();
      await onSaveReport(record);
      await generateSimpleDailyReportPdf({
        report: record,
        sitesData,
        period: reportPeriod,
        includedSites,
        includeScopeSummary,
        includePlans,
      });
      onShowToast?.("Report PDF downloaded!", "success");
    } catch (err) {
      console.error("Integrated report PDF error:", err);
      onShowToast?.("Could not generate PDF", "error");
    } finally {
      setIsExporting(false);
    }
  };

  const siteSavedReports = reports
    .filter((r) => r.siteName === selectedSite)
    .slice(0, 6);

  return (
    <div className="space-y-5">
      {/* Unified Header & Controls */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <FileText className="w-5 h-5 text-indigo-600 shrink-0" />
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                Site Progress & Daily Reports
              </h2>
              {lastSavedNotice && (
                <span className="text-xs font-medium text-emerald-700 tabular-nums">
                  · {lastSavedNotice}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-500">
              All daily, weekly, and monthly reporting in one clean workspace — attach pictures directly to every recorded task.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePullPeriodActivity}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-semibold cursor-pointer min-h-[42px] whitespace-nowrap"
              title="Pull matching works, snags with photos, and open action plans"
            >
              <Sparkles className="w-4 h-4" />
              <span>Pull Works & Photos</span>
            </button>

            <button
              type="button"
              onClick={() => handleSave()}
              className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold cursor-pointer min-h-[42px] whitespace-nowrap"
            >
              <Check className="w-4 h-4" />
              <span>Save</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExporting}
              className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl text-xs font-semibold cursor-pointer min-h-[42px] whitespace-nowrap"
            >
              <FileDown className="w-4 h-4 text-[#D4AF37]" />
              <span>{isExporting ? "Exporting..." : "Save PDF"}</span>
            </button>

            {onOpenExecutiveSummary && (
              <button
                type="button"
                onClick={onOpenExecutiveSummary}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer min-h-[42px] whitespace-nowrap"
                title="Generate 5-Point Word / PowerPoint Summary"
              >
                <FileText className="w-4 h-4 text-amber-600" />
                <span>5-Point Word</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => window.print()}
              className="hidden sm:flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer min-h-[42px]"
              title="Print report"
            >
              <Printer className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Report Period + Multi-Site Scope + Date */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-4 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Segmented Period Switcher */}
            <div className="inline-flex bg-slate-100 p-1 rounded-xl">
              {PERIOD_LABELS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setReportPeriod(p.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors min-h-[34px] ${
                    reportPeriod === p.id
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Multi-Site Scope Picker */}
            <div className="relative" ref={sitePickerRef}>
              <button
                type="button"
                onClick={() => setIsSitePickerOpen((p) => !p)}
                className="flex items-center gap-2 px-3 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 cursor-pointer min-h-[42px]"
              >
                <Building className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span>
                  {includedSites.length === allSitesList.length
                    ? `All Sites (${allSitesList.length})`
                    : includedSites.length === 1
                    ? includedSites[0]
                    : `${includedSites.length} Sites Included`}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {isSitePickerOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-72 max-w-[calc(100vw-32px)] bg-white border border-slate-200 rounded-2xl shadow-xl p-3 z-40 space-y-2">
                  <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-100">
                    <span className="font-bold text-slate-800">Sites Included in Report</span>
                    <button
                      type="button"
                      onClick={() => {
                        setIncludedSites([...allSitesList]);
                        if (!allSitesList.includes(selectedSite) && allSitesList[0]) {
                          setSelectedSite(allSitesList[0]);
                        }
                      }}
                      className="text-indigo-600 font-semibold hover:underline cursor-pointer"
                    >
                      Select All
                    </button>
                  </div>
                  <div className="max-h-52 overflow-y-auto space-y-1">
                    {allSitesList.map((s) => {
                      const checked = includedSites.includes(s);
                      return (
                        <button
                          key={s}
                          type="button"
                          onClick={() => handleToggleIncludedSite(s)}
                          className={`w-full text-left px-2.5 py-2 rounded-lg text-xs flex items-center justify-between cursor-pointer ${
                            checked
                              ? "bg-indigo-50 text-indigo-900 font-semibold"
                              : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span className="truncate">{s}</span>
                          {checked && <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="pt-2 border-t border-slate-100">
                    <label className="block text-[11px] text-slate-500 mb-1">
                      Primary Save Slot (Site):
                    </label>
                    <select
                      value={selectedSite}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedSite(val);
                        if (!includedSites.includes(val)) {
                          setIncludedSites((prev) => [...prev, val]);
                        }
                      }}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 bg-white"
                    >
                      {allSitesList.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Date Picker */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 min-h-[42px]">
              <Calendar className="w-4 h-4 text-slate-400" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-transparent text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none tabular-nums"
              />
            </div>

            {selectedDate !== todayStr && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayStr)}
                className="px-3 py-2 bg-indigo-50 text-indigo-700 rounded-xl text-xs font-semibold cursor-pointer min-h-[38px]"
              >
                Today
              </button>
            )}
          </div>

          {siteSavedReports.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar text-xs">
              <span className="text-slate-400 font-medium shrink-0">Saved:</span>
              {siteSavedReports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    if (r.reportPeriod) setReportPeriod(r.reportPeriod);
                    setSelectedDate(r.date);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-semibold cursor-pointer shrink-0 transition-colors tabular-nums ${
                    r.date === selectedDate && (r.reportPeriod || "daily") === reportPeriod
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {r.date}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Hairline-Divided Integrated Metrics Band + Weather / Workers / Prepared By */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="p-4 sm:p-5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {reportPeriod} Scope Completion
            </div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {scopeStats.pct}%
              <span className="text-xs font-normal text-slate-500 ml-2">
                {scopeStats.completed}/{scopeStats.total} works
              </span>
            </div>
          </div>

          <div className="p-4 sm:p-5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Recorded Tasks
            </div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {entries.length}
              <span className="text-xs font-normal text-emerald-700 ml-2">
                {entries.filter((e) => e.status === "Done").length} done
              </span>
            </div>
          </div>

          <div className="p-4 sm:p-5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Task & Site Photos
            </div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {totalTaskPhotosCount + photos.length}
              <span className="text-xs font-normal text-slate-500 ml-2">
                {totalTaskPhotosCount} on tasks
              </span>
            </div>
          </div>

          <div className="p-4 sm:p-5 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Site & Trade Matrix
              </div>
              <div className="text-xs font-medium text-slate-600 mt-1">
                {scopeStats.siteRows.length} site(s) · {scopeStats.tradesArray.length} trades
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowBreakdownPanel((p) => !p)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1 cursor-pointer shrink-0"
            >
              <BarChart3 className="w-3.5 h-3.5 text-indigo-600" />
              <span>{showBreakdownPanel ? "Hide" : "View"}</span>
              {showBreakdownPanel ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Expandable Site & Trade Summary (Integrated from Main Report) */}
        {showBreakdownPanel && (
          <div className="border-t border-slate-200 p-4 sm:p-5 bg-slate-50/70 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800">
                Included in Exported Report PDF
              </span>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeScopeSummary}
                    onChange={(e) => setIncludeScopeSummary(e.target.checked)}
                    className="rounded accent-indigo-600"
                  />
                  <span>Site & Trade Summary</span>
                </label>
                <label className="flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includePlans}
                    onChange={(e) => setIncludePlans(e.target.checked)}
                    className="rounded accent-indigo-600"
                  />
                  <span>Include Action Plans</span>
                </label>
              </div>
            </div>

            {scopeStats.siteRows.some((r) => r.total > 0) ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Site</th>
                        <th className="px-3 py-2 font-semibold text-right tabular-nums">Done / Total</th>
                        <th className="px-3 py-2 font-semibold text-right tabular-nums">Rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {scopeStats.siteRows.map((row) => (
                        <tr key={row.siteName}>
                          <td className="px-3 py-2 font-semibold text-slate-800">{row.siteName}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                            {row.completed} / {row.total}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums font-bold text-emerald-700">
                            {row.pct}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Trade</th>
                        <th className="px-3 py-2 font-semibold text-right tabular-nums">Done / Scope</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {scopeStats.tradesArray.slice(0, 8).map(([trade, st]) => (
                        <tr key={trade}>
                          <td className="px-3 py-2 font-semibold text-slate-800">{trade}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                            {st.completed} / {st.total}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                No tracker work items updated in this {reportPeriod} window yet. Click &quot;Pull Works & Photos&quot; or log tasks below.
              </p>
            )}
          </div>
        )}

        {/* Site Conditions Inputs Row */}
        <div className="border-t border-slate-200 p-4 sm:p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-2">Site Weather</label>
            <div className="grid grid-cols-4 gap-1.5">
              {WEATHER_OPTIONS.map(({ value, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    setWeather(value);
                    handleSave(buildCurrentRecord({ weather: value }));
                  }}
                  className={`flex flex-col items-center justify-center py-2 px-1 rounded-xl border text-xs font-semibold cursor-pointer transition-colors min-h-[52px] ${
                    weather === value
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="w-4 h-4 mb-1" />
                  <span>{value}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-2">
              Total Workers on Site
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = Math.max(0, totalWorkers - 1);
                  setTotalWorkers(next);
                  handleSave(buildCurrentRecord({ totalWorkers: next }));
                }}
                className="w-11 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-lg text-slate-700 cursor-pointer"
              >
                -
              </button>
              <div className="flex-1 relative">
                <Users className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="number"
                  min={0}
                  value={totalWorkers}
                  onChange={(e) => {
                    isDirtyRef.current = true;
                    setTotalWorkers(Math.max(0, Number(e.target.value) || 0));
                  }}
                  onBlur={() => handleSave()}
                  className="w-full pl-9 pr-3 py-2.5 border border-slate-200 rounded-xl text-sm font-bold text-center tabular-nums min-h-[44px]"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = totalWorkers + 1;
                  setTotalWorkers(next);
                  handleSave(buildCurrentRecord({ totalWorkers: next }));
                }}
                className="w-11 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-lg text-slate-700 cursor-pointer"
              >
                +
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-2">
              Prepared By / Supervisor
            </label>
            <input
              type="text"
              value={preparedBy}
              onChange={(e) => {
                isDirtyRef.current = true;
                setPreparedBy(e.target.value);
              }}
              onBlur={() => handleSave()}
              placeholder="Supervisor name"
              className="w-full p-2.5 border border-slate-200 rounded-xl text-sm font-medium text-slate-800 min-h-[44px]"
            />
          </div>
        </div>
      </div>

      {/* Recorded Tasks WITH Direct Per-Task Pictures */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Tasks & Work Carried Out ({entries.length})
            </h3>
            <p className="text-xs text-slate-500">
              Attach picture(s) directly to each task as you record it, or tap + Photo on any row.
            </p>
          </div>
        </div>

        {/* Fast Inline Task Composer WITH Direct Photo Upload */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 sm:p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              value={newLocation}
              onChange={(e) => setNewLocation(e.target.value)}
              placeholder="Unit / Area (e.g. Unit 3 Kitchen)"
              className="sm:col-span-3 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm min-h-[42px]"
            />
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddEntry();
                }
              }}
              placeholder="Describe task or work done..."
              className="sm:col-span-5 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm min-h-[42px]"
            />
            <input
              type="text"
              value={newTrade}
              onChange={(e) => setNewTrade(e.target.value)}
              placeholder="Trade"
              className="sm:col-span-2 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm min-h-[42px]"
            />
            <select
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as DailyWorkEntry["status"])}
              className="sm:col-span-2 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 min-h-[42px]"
            >
              <option value="Done">Done</option>
              <option value="Ongoing">Ongoing</option>
              <option value="Blocked">Blocked</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-100 border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 cursor-pointer min-h-[38px]">
                <Camera className="w-4 h-4 text-indigo-600" />
                <span>
                  {isUploadingNewPhotos
                    ? "Processing..."
                    : `Attach Task Photos (${newEntryPhotos.length}/3)`}
                </span>
                <input
                  ref={newEntryPhotoInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleNewEntryPhotoUpload}
                  className="hidden"
                />
              </label>

              {newEntryPhotos.map((pUrl, pIdx) => (
                <div
                  key={pIdx}
                  className="relative w-12 h-12 rounded-lg overflow-hidden border border-slate-300 bg-white shrink-0"
                >
                  <img
                    src={pUrl}
                    alt={`Draft task attachment ${pIdx + 1}`}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setNewEntryPhotos((prev) => prev.filter((_, i) => i !== pIdx))
                    }
                    className="absolute top-0.5 right-0.5 p-0.5 bg-rose-600 text-white rounded cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={handleAddEntry}
              disabled={!newDesc.trim()}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer min-h-[40px]"
            >
              <Plus className="w-4 h-4" />
              <span>Add Task</span>
            </button>
          </div>
        </div>

        {/* Recorded Task List with Attached Pictures */}
        {entries.length === 0 ? (
          <div className="text-center py-8 text-xs sm:text-sm text-slate-400 border border-dashed border-slate-200 rounded-xl">
            No tasks recorded yet. Add a task with photos above or click &quot;Pull Works & Photos&quot;.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {entries.map((entry, idx) => {
              const entryPhotos = entry.photos || [];
              return (
                <div key={entry.id} className="p-3.5 sm:p-4 bg-white space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="font-mono text-xs font-bold text-slate-400 pt-0.5 tabular-nums">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-500">
                          <span className="text-slate-900 font-bold">{entry.location}</span> ·{" "}
                          {entry.trade}
                        </div>
                        <p className="text-sm text-slate-800 mt-0.5 leading-snug">
                          {entry.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-start">
                      {/* Direct + Photo Button right on every task */}
                      {entryPhotos.length < 3 && (
                        <label
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1 cursor-pointer min-h-[34px]"
                          title="Attach photo to this task"
                        >
                          <Camera className="w-3.5 h-3.5 text-indigo-600" />
                          <span>+ Photo</span>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            onChange={(e) => handleAddPhotosToEntry(entry.id, e)}
                            className="hidden"
                          />
                        </label>
                      )}

                      <button
                        type="button"
                        onClick={() => handleCycleEntryStatus(entry.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer min-h-[34px] ${
                          entry.status === "Done"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : entry.status === "Blocked"
                            ? "bg-rose-50 text-rose-700 border border-rose-200"
                            : "bg-amber-50 text-amber-800 border border-amber-200"
                        }`}
                        title="Tap to change status"
                      >
                        {entry.status === "Done" ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : entry.status === "Blocked" ? (
                          <AlertTriangle className="w-3.5 h-3.5" />
                        ) : (
                          <Clock className="w-3.5 h-3.5" />
                        )}
                        <span>{entry.status}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemoveEntry(entry.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                        title="Remove task"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Per-Task Attached Photo Strip */}
                  {entryPhotos.length > 0 && (
                    <div className="pl-7 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                      {entryPhotos.map((photoUrl, pIdx) => (
                        <div
                          key={pIdx}
                          className="group relative aspect-video rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
                        >
                          <img
                            src={photoUrl}
                            alt={`Task ${idx + 1} photo ${pIdx + 1}`}
                            referrerPolicy="no-referrer"
                            onClick={() =>
                              setLightbox({
                                photos: entryPhotos,
                                index: pIdx,
                                title: `${entry.location} — ${entry.description}`,
                              })
                            }
                            className="w-full h-full object-cover cursor-pointer group-hover:scale-105 transition-transform duration-150"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setLightbox({
                                photos: entryPhotos,
                                index: pIdx,
                                title: `${entry.location} — ${entry.description}`,
                              })
                            }
                            className="absolute bottom-1.5 left-1.5 p-1 bg-slate-900/75 text-white rounded-md opacity-80 group-hover:opacity-100 cursor-pointer"
                            title="View full photo"
                          >
                            <Maximize2 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemovePhotoFromEntry(entry.id, pIdx)}
                            className="absolute top-1.5 right-1.5 p-1 bg-rose-600 text-white rounded-md opacity-90 hover:opacity-100 cursor-pointer"
                            title="Remove photo"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Challenges & Next Working Day Plan */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-2">
          <label className="block text-sm font-bold text-slate-900">
            Challenges / Delays / Material Needs
          </label>
          <textarea
            rows={4}
            value={challenges}
            onChange={(e) => {
              isDirtyRef.current = true;
              setChallenges(e.target.value);
            }}
            onBlur={() => handleSave()}
            placeholder="e.g. Waiting for granite delivery for Unit 4 kitchen..."
            className="w-full p-3 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-2">
          <label className="block text-sm font-bold text-slate-900">
            Plan for Next Working Day / Period
          </label>
          <textarea
            rows={4}
            value={nextDayPlan}
            onChange={(e) => {
              isDirtyRef.current = true;
              setNextDayPlan(e.target.value);
            }}
            onBlur={() => handleSave()}
            placeholder="e.g. Complete second-coat painting in Unit 2 and test water pressure..."
            className="w-full p-3 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
      </div>

      {/* Additional Wide / General Site Photos */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              General Site Overview Photos ({photos.length}/8)
            </h3>
            <p className="text-xs text-slate-500">
              Optional wide-area progress shots in addition to photos attached on individual tasks above.
            </p>
          </div>
          <label className="flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold cursor-pointer min-h-[40px]">
            <Upload className="w-4 h-4 text-[#D4AF37]" />
            <span>Add Overview Photos</span>
            <input
              ref={generalFileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleGeneralPhotoUpload}
              className="hidden"
            />
          </label>
        </div>

        {photos.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            {photos.map((photoUrl, idx) => (
              <div
                key={idx}
                className="bg-slate-50 border border-slate-200 rounded-xl p-2 space-y-2"
              >
                <div className="relative aspect-video rounded-lg overflow-hidden bg-slate-200">
                  <img
                    src={photoUrl}
                    alt={`General site photo ${idx + 1}`}
                    onClick={() =>
                      setLightbox({
                        photos,
                        index: idx,
                        title: `${selectedSite} · ${photoCaptions[idx] || `Overview #${idx + 1}`}`,
                      })
                    }
                    className="w-full h-full object-cover cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const nextP = photos.filter((_, i) => i !== idx);
                      const nextC = photoCaptions.filter((_, i) => i !== idx);
                      setPhotos(nextP);
                      setPhotoCaptions(nextC);
                      handleSave(buildCurrentRecord({ photos: nextP, photoCaptions: nextC }));
                    }}
                    className="absolute top-1.5 right-1.5 p-1.5 bg-rose-600 text-white rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <input
                  type="text"
                  value={photoCaptions[idx] || ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPhotoCaptions((prev) => prev.map((c, i) => (i === idx ? val : c)));
                  }}
                  onBlur={() => handleSave()}
                  placeholder={`Caption #${idx + 1}`}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Delete Draft Action */}
      {reports.some((r) => r.id === reportId || (reportPeriod === "daily" && r.id === legacyDailyId)) && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() =>
              onDeleteReport(
                reports.find((r) => r.id === reportId)?.id || legacyDailyId
              )
            }
            className="text-xs text-slate-400 hover:text-rose-600 font-semibold cursor-pointer px-3 py-1.5"
          >
            Delete Saved Report for {selectedDate}
          </button>
        </div>
      )}

      {/* Lightbox Viewer */}
      {lightbox && (
        <div
          className="fixed inset-0 z-60 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightbox(null)}
        >
          <div
            className="max-w-4xl w-full bg-slate-900 rounded-2xl overflow-hidden border border-slate-700"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 flex items-center justify-between text-white border-b border-slate-800">
              <span className="text-xs sm:text-sm font-bold truncate pr-4">
                {lightbox.title}
              </span>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[75vh] overflow-hidden">
              <img
                src={lightbox.photos[lightbox.index]}
                alt="Task visual evidence"
                className="max-w-full max-h-[75vh] object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
