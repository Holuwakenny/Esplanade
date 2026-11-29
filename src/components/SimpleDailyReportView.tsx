import React, { useState, useEffect, useRef } from "react";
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
} from "lucide-react";
import {
  DailyReportRecord,
  DailyWorkEntry,
  SitesMap,
  SnagItem,
  WorkItem,
} from "../types";
import { encodeSiteDocId } from "../lib/firebase";
import { compressImageFile } from "../utils/imageCompressor";
import { generateSimpleDailyReportPdf } from "../utils/dailyReportPdfGenerator";

interface SimpleDailyReportViewProps {
  reports: DailyReportRecord[];
  sitesData: SitesMap;
  snags: SnagItem[];
  allSitesList: string[];
  activeSiteName: string;
  onSaveReport: (report: DailyReportRecord) => Promise<boolean> | void;
  onDeleteReport: (reportId: string) => void;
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

export const SimpleDailyReportView: React.FC<SimpleDailyReportViewProps> = ({
  reports,
  sitesData,
  snags,
  allSitesList,
  activeSiteName,
  onSaveReport,
  onDeleteReport,
  onShowToast,
}) => {
  const todayStr = new Date().toISOString().slice(0, 10);
  const initialSite =
    activeSiteName && activeSiteName !== "all" && sitesData[activeSiteName]
      ? activeSiteName
      : allSitesList[0] || "Esplanade 6";

  const [selectedSite, setSelectedSite] = useState<string>(initialSite);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [weather, setWeather] = useState<DailyReportRecord["weather"]>("Sunny");
  const [preparedBy, setPreparedBy] = useState<string>("Kehinde Fadogba(Arc.) / Site Coordinator");
  const [totalWorkers, setTotalWorkers] = useState<number>(8);
  const [entries, setEntries] = useState<DailyWorkEntry[]>([]);
  const [challenges, setChallenges] = useState<string>("");
  const [nextDayPlan, setNextDayPlan] = useState<string>("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [photoCaptions, setPhotoCaptions] = useState<string[]>([]);

  // Quick add inline activity inputs
  const [newLocation, setNewLocation] = useState<string>("");
  const [newDesc, setNewDesc] = useState<string>("");
  const [newTrade, setNewTrade] = useState<string>("General");
  const [newStatus, setNewStatus] = useState<DailyWorkEntry["status"]>("Done");

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [lastSavedNotice, setLastSavedNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const reportId = `${encodeSiteDocId(selectedSite)}__${selectedDate}`;

  const lastLoadedSyncKeyRef = useRef<string>("");
  const isDirtyRef = useRef<boolean>(false);

  // Load matching saved report when site or date changes, or when newer cloud updates arrive while idle
  useEffect(() => {
    const existing = reports.find((r) => r.id === reportId);
    const syncKey = `${reportId}::${existing?.updatedAt || "empty"}`;
    const isSameReportId = lastLoadedSyncKeyRef.current.startsWith(`${reportId}::`);

    if (isSameReportId && isDirtyRef.current) {
      return;
    }
    if (lastLoadedSyncKeyRef.current === syncKey) {
      return;
    }

    lastLoadedSyncKeyRef.current = syncKey;
    isDirtyRef.current = false;

    if (existing) {
      setWeather(existing.weather || "Sunny");
      setPreparedBy(existing.preparedBy || "Site Coordinator");
      setTotalWorkers(existing.totalWorkers ?? 0);
      setEntries(existing.entries || []);
      setChallenges(existing.challenges || "");
      setNextDayPlan(existing.nextDayPlan || "");
      setPhotos(existing.photos || []);
      setPhotoCaptions(existing.photoCaptions || (existing.photos || []).map(() => ""));
    } else {
      // Fresh clean template for this site/date
      setWeather("Sunny");
      setTotalWorkers(0);
      setEntries([]);
      setChallenges("");
      setNextDayPlan("");
      setPhotos([]);
      setPhotoCaptions([]);
    }
  }, [reportId, reports]);

  const buildCurrentRecord = (override?: Partial<DailyReportRecord>): DailyReportRecord => {
    const existing = reports.find((r) => r.id === reportId);
    const nowIso = new Date().toISOString();
    return {
      id: reportId,
      siteName: selectedSite,
      date: selectedDate,
      weather,
      preparedBy: preparedBy.trim() || "Site Coordinator",
      totalWorkers: Number(totalWorkers) || 0,
      entries,
      challenges,
      nextDayPlan,
      photos,
      photoCaptions,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
      ...override,
    };
  };

  const handleSave = async (customRecord?: DailyReportRecord) => {
    const record = customRecord || buildCurrentRecord();
    isDirtyRef.current = false;
    lastLoadedSyncKeyRef.current = `${reportId}::${record.updatedAt}`;
    await onSaveReport(record);
    setLastSavedNotice(`Saved & Synced ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
    if (!customRecord) {
      onShowToast?.(`Daily Report for ${selectedSite} (${selectedDate}) saved & synced`, "success");
    }
  };

  const handleAddEntry = () => {
    if (!newDesc.trim()) return;
    const item: DailyWorkEntry = {
      id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      location: newLocation.trim() || "General Area",
      description: newDesc.trim(),
      trade: newTrade.trim() || "General",
      status: newStatus,
    };
    const nextEntries = [...entries, item];
    setEntries(nextEntries);
    setNewLocation("");
    setNewDesc("");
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

  // One-tap Auto-Fill from today's updated Works & Snags for this site
  const handlePullTodayActivity = () => {
    const siteData = sitesData[selectedSite] || {};
    const existingDescs = new Set(entries.map((e) => e.description.toLowerCase()));
    const importedEntries: DailyWorkEntry[] = [];
    const importedPhotos: string[] = [];
    const importedCaptions: string[] = [];

    Object.entries(siteData).forEach(([unitName, floors]) => {
      if (unitName.startsWith("_")) return;
      Object.entries(floors).forEach(([floorName, items]) => {
        (items as WorkItem[]).forEach((item) => {
          const itemDate = item.updatedAt ? item.updatedAt.slice(0, 10) : "";
          if (itemDate === selectedDate || item.status === "In Progress") {
            const descText = `${item.area ? item.area + ": " : ""}${item.work}`;
            if (!existingDescs.has(descText.toLowerCase())) {
              importedEntries.push({
                id: `imp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                location: `${unitName} · ${floorName}`,
                description: descText,
                trade: item.trade || "General",
                status:
                  item.status === "Completed"
                    ? "Done"
                    : item.status === "In Progress"
                    ? "Ongoing"
                    : "Ongoing",
              });
              existingDescs.add(descText.toLowerCase());
            }
            if (itemDate === selectedDate && Array.isArray(item.photos)) {
              item.photos.slice(0, 2).forEach((p) => {
                if (!photos.includes(p) && importedPhotos.length < 4) {
                  importedPhotos.push(p);
                  importedCaptions.push(`${unitName} · ${item.area}`);
                }
              });
            }
          }
        });
      });
    });

    // Also pull today's snags logged for this site
    snags
      .filter(
        (s) =>
          s.siteName === selectedSite &&
          (s.createdAt.slice(0, 10) === selectedDate || s.updatedAt.slice(0, 10) === selectedDate)
      )
      .forEach((s) => {
        const descText = `[Snag ${s.snagCode}] ${s.description}`;
        if (!existingDescs.has(descText.toLowerCase())) {
          importedEntries.push({
            id: `snagimp_${s.id}`,
            location: `${s.unitName} · ${s.floorName}`,
            description: descText,
            trade: s.trade || "General",
            status: s.status === "Resolved" ? "Done" : "Ongoing",
          });
        }
        if (s.photos?.length > 0 && !photos.includes(s.photos[0]) && importedPhotos.length < 6) {
          importedPhotos.push(s.photos[0]);
          importedCaptions.push(`${s.snagCode}: ${s.area}`);
        }
      });

    if (importedEntries.length === 0 && importedPhotos.length === 0) {
      onShowToast?.(`No additional works or snags found for ${selectedSite} on ${selectedDate}`, "info");
      return;
    }

    const nextEntries = [...entries, ...importedEntries];
    const nextPhotos = [...photos, ...importedPhotos].slice(0, 8);
    const nextCaps = [...photoCaptions, ...importedCaptions].slice(0, 8);
    setEntries(nextEntries);
    setPhotos(nextPhotos);
    setPhotoCaptions(nextCaps);

    handleSave(
      buildCurrentRecord({
        entries: nextEntries,
        photos: nextPhotos,
        photoCaptions: nextCaps,
      })
    );
    onShowToast?.(`Imported ${importedEntries.length} activities & ${importedPhotos.length} photos`, "success");
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const fileList = Array.from(files) as File[];
      const compressed = await Promise.all(
        fileList.slice(0, 6).map((f) => compressImageFile(f, 820, 0.68))
      );
      const nextPhotos = [...photos, ...compressed].slice(0, 8);
      const nextCaptions = [...photoCaptions, ...compressed.map(() => "")].slice(0, 8);
      setPhotos(nextPhotos);
      setPhotoCaptions(nextCaptions);
      handleSave(buildCurrentRecord({ photos: nextPhotos, photoCaptions: nextCaptions }));
    } catch {
      onShowToast?.("Failed to upload photo", "error");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleDownloadPdf = async () => {
    setIsExporting(true);
    try {
      const record = buildCurrentRecord();
      await onSaveReport(record);
      await generateSimpleDailyReportPdf(record);
      onShowToast?.("Daily Report PDF downloaded!", "success");
    } catch (err) {
      console.error("Daily report PDF error:", err);
      onShowToast?.("Could not generate PDF", "error");
    } finally {
      setIsExporting(false);
    }
  };

  const siteSavedReports = reports
    .filter((r) => r.siteName === selectedSite)
    .slice(0, 7);

  return (
    <div className="space-y-5">
      {/* Header Control Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-indigo-600 shrink-0" />
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
                Quick Daily Site Report
              </h2>
              {lastSavedNotice && (
                <span className="text-xs font-semibold text-emerald-700">
                  · {lastSavedNotice}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Fast 60-second daily site log synced automatically across your phone and desktop.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePullTodayActivity}
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold cursor-pointer min-h-[42px] whitespace-nowrap"
              title="Import today's updated work items and snags for this site"
            >
              <Sparkles className="w-4 h-4" />
              <span>Pull Today&apos;s Works</span>
            </button>

            <button
              type="button"
              onClick={() => handleSave()}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold cursor-pointer min-h-[42px] whitespace-nowrap"
            >
              <Check className="w-4 h-4" />
              <span>Save Report</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExporting}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold cursor-pointer min-h-[42px] whitespace-nowrap"
            >
              <FileDown className="w-4 h-4 text-[#D4AF37]" />
              <span>{isExporting ? "Exporting..." : "Save PDF"}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="hidden sm:flex items-center gap-1.5 px-3.5 py-2.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer min-h-[42px]"
            >
              <Printer className="w-4 h-4" />
              <span>Print</span>
            </button>
          </div>
        </div>

        {/* Site + Date + Quick History Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={selectedSite}
              onChange={(e) => setSelectedSite(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-bold text-slate-900 min-h-[42px]"
            >
              {allSitesList.map((s) => (
                <option key={s} value={s}>
                  Site: {s}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 min-h-[42px]">
              <Calendar className="w-4 h-4 text-slate-400" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-transparent text-xs sm:text-sm font-bold text-slate-900 focus:outline-none tabular-nums"
              />
            </div>

            {selectedDate !== todayStr && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayStr)}
                className="px-3 py-2 bg-indigo-50 text-indigo-700 rounded-xl text-xs font-bold cursor-pointer min-h-[38px]"
              >
                Jump to Today
              </button>
            )}
          </div>

          {siteSavedReports.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar text-xs">
              <span className="text-slate-400 font-medium shrink-0">Saved logs:</span>
              {siteSavedReports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedDate(r.date)}
                  className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-semibold cursor-pointer shrink-0 transition-colors ${
                    r.date === selectedDate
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

      {/* Card 1: Weather, Supervisor, Manpower */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-2">Site Weather</label>
          <div className="grid grid-cols-4 gap-1.5">
            {WEATHER_OPTIONS.map(({ value, icon: Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => {
                  setWeather(value);
                  handleSave(buildCurrentRecord({ weather: value }));
                }}
                className={`flex flex-col items-center justify-center py-2 px-1 rounded-xl border text-xs font-bold cursor-pointer transition-colors min-h-[54px] ${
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
          <label className="block text-xs font-bold text-slate-700 mb-2">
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
          <label className="block text-xs font-bold text-slate-700 mb-2">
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

      {/* Card 2: Fast Work Done / Activities List */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
            Work Done Today ({entries.length})
          </h3>
          <span className="text-xs text-slate-500">
            Add rows quickly below or pull from today&apos;s tracker
          </span>
        </div>

        {/* Fast Inline Activity Adder */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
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
            placeholder="Describe work carried out today..."
            className="sm:col-span-5 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm min-h-[42px]"
          />
          <input
            type="text"
            value={newTrade}
            onChange={(e) => setNewTrade(e.target.value)}
            placeholder="Trade"
            className="sm:col-span-2 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm min-h-[42px]"
          />
          <button
            type="button"
            onClick={handleAddEntry}
            disabled={!newDesc.trim()}
            className="sm:col-span-2 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer min-h-[42px]"
          >
            <Plus className="w-4 h-4" />
            <span>Add</span>
          </button>
        </div>

        {/* Activity Rows */}
        {entries.length === 0 ? (
          <div className="text-center py-6 text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
            No daily activities added yet. Type an activity above or click &quot;Pull Today&apos;s Works&quot;.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {entries.map((entry, idx) => (
              <div
                key={entry.id}
                className="p-3 bg-white hover:bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="font-mono text-xs font-bold text-slate-400 pt-0.5 tabular-nums">
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900">
                      {entry.location} <span className="text-slate-400 font-normal">· {entry.trade}</span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-700 mt-0.5">{entry.description}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => handleCycleEntryStatus(entry.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer min-h-[32px] ${
                      entry.status === "Done"
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : entry.status === "Blocked"
                        ? "bg-rose-50 text-rose-700 border border-rose-200"
                        : "bg-amber-50 text-amber-800 border border-amber-200"
                    }`}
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
                    title="Remove line"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Card 3: Challenges & Plan for Tomorrow */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-2">
          <label className="block text-sm font-extrabold text-slate-900">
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
          <label className="block text-sm font-extrabold text-slate-900">
            Plan for Tomorrow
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

      {/* Card 4: Daily Site Photos */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
              Site Progress Photos ({photos.length}/8)
            </h3>
            <p className="text-xs text-slate-500">
              Photos automatically size cleanly into your Daily Report PDF.
            </p>
          </div>
          <label className="flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer min-h-[42px]">
            <Camera className="w-4 h-4 text-[#D4AF37]" />
            <span>Add Site Photos</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handlePhotoUpload}
              className="hidden"
            />
          </label>
        </div>

        {photos.length === 0 ? (
          <label className="flex flex-col items-center justify-center py-8 border-2 border-dashed border-slate-200 rounded-xl text-slate-400 hover:border-indigo-400 hover:text-indigo-600 cursor-pointer transition-colors">
            <Upload className="w-6 h-6 mb-1.5" />
            <span className="text-xs font-semibold">Tap to snap or upload today&apos;s site photos</span>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={handlePhotoUpload}
              className="hidden"
            />
          </label>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            {photos.map((photoUrl, idx) => (
              <div
                key={idx}
                className="bg-slate-50 border border-slate-200 rounded-xl p-2 space-y-2"
              >
                <div className="relative aspect-video rounded-lg overflow-hidden bg-slate-200">
                  <img
                    src={photoUrl}
                    alt={`Daily site photo ${idx + 1}`}
                    className="w-full h-full object-cover"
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

      {/* Delete Draft Footer Action (if report already saved) */}
      {reports.some((r) => r.id === reportId) && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onDeleteReport(reportId)}
            className="text-xs text-slate-400 hover:text-rose-600 font-semibold cursor-pointer px-3 py-1.5"
          >
            Delete Saved Report for {selectedDate}
          </button>
        </div>
      )}
    </div>
  );
};
