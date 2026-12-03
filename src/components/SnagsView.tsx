import React, { useState, useRef, useMemo, useEffect } from "react";
import {
  AlertOctagon,
  Camera,
  Upload,
  FileDown,
  Plus,
  Search,
  Trash2,
  Edit2,
  CheckCircle2,
  Clock,
  AlertTriangle,
  X,
  Maximize2,
  RotateCw,
  Check,
  ShieldAlert,
} from "lucide-react";
import { SnagItem, SnagSeverity, SnagStatus, SitesMap } from "../types";
import { compressImageElement, compressImageFile } from "../utils/imageCompressor";
import { generateSnagsPdfReport } from "../utils/snagPdfGenerator";
import { ActionCooldown } from "../utils/actionLock";

interface SnagsViewProps {
  snags: SnagItem[];
  sitesData: SitesMap;
  allSitesList: string[];
  activeSiteName: string;
  selectedSites?: string[];
  onSaveSnag: (snag: SnagItem) => void;
  onDeleteSnag: (snagId: string) => void;
  onShowToast?: (message: string, type?: "success" | "info" | "error") => void;
  externalAddSignal?: number;
}

const DEFAULT_TRADES = [
  "Tiler",
  "Painter",
  "Mason",
  "Plumber",
  "Electrician",
  "POP Artisan",
  "Door Installer",
  "Carpenter",
  "Glazier",
  "Metal Worker",
  "Screeder",
  "AC Technician",
  "General",
];

const SEVERITIES: SnagSeverity[] = ["Critical", "High", "Medium", "Low"];
const STATUSES: SnagStatus[] = ["Open", "In Progress", "Resolved"];

export const SnagsView: React.FC<SnagsViewProps> = ({
  snags,
  sitesData,
  allSitesList,
  activeSiteName,
  selectedSites = [],
  onSaveSnag,
  onDeleteSnag,
  onShowToast,
  externalAddSignal,
}) => {
  const defaultSite =
    selectedSites.length === 1
      ? selectedSites[0]
      : activeSiteName !== "all" && sitesData[activeSiteName]
      ? activeSiteName
      : allSitesList[0] || "Esplanade 6";

  // Filtering states
  const [siteFilter, setSiteFilter] = useState<string>("_scope"); // "_scope" follows top site selector, "all", or specific site
  const [statusFilter, setStatusFilter] = useState<"all" | SnagStatus>("all");
  const [severityFilter, setSeverityFilter] = useState<"all" | SnagSeverity>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [includeResolvedInPdf, setIncludeResolvedInPdf] = useState<boolean>(true);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);

  // Composer / Edit Modal state
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingSnagId, setEditingSnagId] = useState<string | null>(null);
  const [formSite, setFormSite] = useState<string>(defaultSite);
  const [formUnit, setFormUnit] = useState<string>("");
  const [formFloor, setFormFloor] = useState<string>("Ground Floor");
  const [formArea, setFormArea] = useState<string>("");
  const [formDescription, setFormDescription] = useState<string>("");
  const [formTrade, setFormTrade] = useState<string>("General");
  const [formSeverity, setFormSeverity] = useState<SnagSeverity>("High");
  const [formStatus, setFormStatus] = useState<SnagStatus>("Open");
  const [formAssignedTo, setFormAssignedTo] = useState<string>("");
  const [formNotes, setFormNotes] = useState<string>("");
  const [formPhotos, setFormPhotos] = useState<string[]>([]);
  const [formCaptions, setFormCaptions] = useState<string[]>([]);

  // In-form live camera state
  const [isCameraOpen, setIsCameraOpen] = useState<boolean>(false);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cooldownRef = useRef(new ActionCooldown());
  const isSavingSnagRef = useRef(false);
  const [isSavingSnag, setIsSavingSnag] = useState(false);

  // Lightbox state
  const [lightbox, setLightbox] = useState<{
    photos: string[];
    captions?: string[];
    index: number;
    title: string;
  } | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setIsCameraOpen(false);
  };

  const startCamera = async (mode: "environment" | "user" = facingMode) => {
    stopCamera();
    setCameraError(null);
    setIsCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch (err: any) {
      setCameraError(
        err?.message || "Camera unavailable. Use the 'Upload / Take Photo' button instead."
      );
    }
  };

  const handleCaptureCamera = async () => {
    if (!videoRef.current) return;
    if (!cooldownRef.current.acquire("captureCamera", 600)) return;
    try {
      const compressed = await compressImageElement(videoRef.current, 820, 0.68);
      setFormPhotos((prev) => [...prev, compressed].slice(0, 6));
      setFormCaptions((prev) => [...prev, ""].slice(0, 6));
      stopCamera();
    } catch {
      onShowToast?.("Could not capture camera frame", "error");
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const list = (Array.from(files) as File[]).slice(0, 6);
      const compressedList = await Promise.all(
        list.map((f) => compressImageFile(f, 820, 0.68))
      );
      setFormPhotos((prev) => [...prev, ...compressedList].slice(0, 6));
      setFormCaptions((prev) => [...prev, ...compressedList.map(() => "")].slice(0, 6));
    } catch {
      onShowToast?.("Failed to process selected image", "error");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const openNewSnagModal = () => {
    if (!cooldownRef.current.acquire("openSnagModal", 350)) return;
    isSavingSnagRef.current = false;
    setIsSavingSnag(false);
    setEditingSnagId(null);
    setFormSite(defaultSite);
    const siteUnits = Object.keys(sitesData[defaultSite] || {}).filter((u) => !u.startsWith("_"));
    setFormUnit(siteUnits[0] || "General");
    setFormFloor("Ground Floor");
    setFormArea("");
    setFormDescription("");
    setFormTrade("General");
    setFormSeverity("High");
    setFormStatus("Open");
    setFormAssignedTo("");
    setFormNotes("");
    setFormPhotos([]);
    setFormCaptions([]);
    stopCamera();
    setIsFormOpen(true);
  };

  useEffect(() => {
    if (externalAddSignal && externalAddSignal > 0) {
      openNewSnagModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalAddSignal]);

  const openEditSnagModal = (snag: SnagItem) => {
    if (!cooldownRef.current.acquire(`editSnag:${snag.id}`, 350)) return;
    isSavingSnagRef.current = false;
    setIsSavingSnag(false);
    setEditingSnagId(snag.id);
    setFormSite(snag.siteName);
    setFormUnit(snag.unitName);
    setFormFloor(snag.floorName);
    setFormArea(snag.area);
    setFormDescription(snag.description);
    setFormTrade(snag.trade);
    setFormSeverity(snag.severity);
    setFormStatus(snag.status);
    setFormAssignedTo(snag.assignedTo || "");
    setFormNotes(snag.notes || "");
    setFormPhotos(snag.photos || []);
    setFormCaptions(snag.photoCaptions || (snag.photos || []).map(() => ""));
    stopCamera();
    setIsFormOpen(true);
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingSnagRef.current) return;
    if (!formDescription.trim()) {
      onShowToast?.("Please describe the snag before saving", "error");
      return;
    }
    if (!cooldownRef.current.acquire("saveSnagForm", 700)) return;

    isSavingSnagRef.current = true;
    setIsSavingSnag(true);

    try {
      const nowIso = new Date().toISOString();
      const existing = editingSnagId ? snags.find((s) => s.id === editingSnagId) : null;

      // Compute next sequential code safely even if earlier snags were deleted
      let maxNum = 0;
      snags.forEach((s) => {
        const m = /^SNG-(\d+)$/i.exec(s.snagCode || "");
        if (m) {
          const n = parseInt(m[1], 10);
          if (!Number.isNaN(n) && n > maxNum) maxNum = n;
        }
      });
      const nextNumber = Math.max(snags.length, maxNum) + 1;
      const snagCode =
        existing?.snagCode || `SNG-${String(nextNumber).padStart(3, "0")}`;

      const snagRecord: SnagItem = {
        id: existing?.id || `snag_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        snagCode,
        siteName: formSite,
        unitName: formUnit.trim() || "General",
        floorName: formFloor.trim() || "General",
        area: formArea.trim() || "Site Area",
        description: formDescription.trim(),
        trade: formTrade.trim() || "General",
        severity: formSeverity,
        status: formStatus,
        assignedTo: formAssignedTo.trim(),
        reportedBy: existing?.reportedBy || "Site Inspector",
        notes: formNotes.trim(),
        photos: formPhotos.slice(0, 6),
        photoCaptions: formCaptions.slice(0, 6),
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
        resolvedAt:
          formStatus === "Resolved"
            ? existing?.resolvedAt || nowIso
            : undefined,
      };

      onSaveSnag(snagRecord);
      stopCamera();
      setIsFormOpen(false);
      onShowToast?.(
        existing ? `Updated ${snagRecord.snagCode}` : `Recorded ${snagRecord.snagCode}`,
        "success"
      );
    } finally {
      setTimeout(() => {
        isSavingSnagRef.current = false;
        setIsSavingSnag(false);
      }, 300);
    }
  };

  const handleQuickStatusCycle = (snag: SnagItem) => {
    if (!cooldownRef.current.acquire(`cycleSnag:${snag.id}`, 350)) return;
    const order: SnagStatus[] = ["Open", "In Progress", "Resolved"];
    const nextStatus = order[(order.indexOf(snag.status) + 1) % order.length];
    const nowIso = new Date().toISOString();
    onSaveSnag({
      ...snag,
      status: nextStatus,
      updatedAt: nowIso,
      resolvedAt: nextStatus === "Resolved" ? nowIso : undefined,
    });
  };

  const handleExportPdf = async () => {
    if (isExportingPdf) return;
    if (!cooldownRef.current.acquire("exportSnagsPdf", 1200)) return;
    if (filteredSnags.length === 0) {
      onShowToast?.("No snags in current view to export", "info");
      return;
    }
    setIsExportingPdf(true);
    try {
      const siteScopeLabel =
        siteFilter === "_scope"
          ? selectedSites.length > 0
            ? selectedSites.join(", ")
            : activeSiteName === "all"
            ? "All Active Sites"
            : activeSiteName
          : siteFilter === "all"
          ? "All Active Sites"
          : siteFilter;

      await generateSnagsPdfReport({
        title: `${siteScopeLabel} — Snag & Defect Inspection Report`,
        siteLabel: siteScopeLabel,
        preparedBy: "Site Supervision Team",
        snags: filteredSnags,
        includeResolved: includeResolvedInPdf,
      });
      onShowToast?.("Snags PDF report downloaded successfully", "success");
    } catch (err) {
      console.error("Snag PDF export error:", err);
      onShowToast?.("Failed to generate Snags PDF", "error");
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Determine active site scope for filtering
  const filteredSnags = useMemo(() => {
    return snags.filter((snag) => {
      if (siteFilter === "_scope") {
        if (selectedSites.length > 0 && !selectedSites.includes(snag.siteName)) {
          return false;
        }
        if (
          selectedSites.length === 0 &&
          activeSiteName !== "all" &&
          snag.siteName !== activeSiteName
        ) {
          return false;
        }
      } else if (siteFilter !== "all" && snag.siteName !== siteFilter) {
        return false;
      }

      if (statusFilter !== "all" && snag.status !== statusFilter) return false;
      if (severityFilter !== "all" && snag.severity !== severityFilter) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const hay = `${snag.snagCode} ${snag.siteName} ${snag.unitName} ${snag.floorName} ${snag.area} ${snag.description} ${snag.trade} ${snag.assignedTo || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snags, siteFilter, selectedSites, activeSiteName, statusFilter, severityFilter, searchQuery]);

  // Stats across scoped snags
  const scopedStats = useMemo(() => {
    const total = filteredSnags.length;
    const open = filteredSnags.filter((s) => s.status === "Open").length;
    const inProgress = filteredSnags.filter((s) => s.status === "In Progress").length;
    const resolved = filteredSnags.filter((s) => s.status === "Resolved").length;
    const photos = filteredSnags.reduce((acc, s) => acc + (s.photos?.length || 0), 0);
    return { total, open, inProgress, resolved, photos };
  }, [filteredSnags]);

  const availableUnitsForFormSite = useMemo(() => {
    const s = sitesData[formSite] || {};
    return Object.keys(s).filter((u) => !u.startsWith("_"));
  }, [sitesData, formSite]);

  return (
    <div className="space-y-5">
      {/* Top Banner: Clarifies Isolation & Quick PDF Export */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <AlertOctagon className="w-5 h-5 text-rose-600 shrink-0" />
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
              Snags & Inspection Register
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-500">
            Dedicated snag log with inspection photos & PDF export · Stored separately so normal close-out records remain unaffected.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 cursor-pointer min-h-[42px]">
            <input
              type="checkbox"
              checked={includeResolvedInPdf}
              onChange={(e) => setIncludeResolvedInPdf(e.target.checked)}
              className="w-4 h-4 rounded accent-indigo-600"
            />
            <span>Include Resolved in PDF</span>
          </label>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExportingPdf || filteredSnags.length === 0}
            className="flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer min-h-[44px] whitespace-nowrap"
          >
            <FileDown className="w-4 h-4 text-[#D4AF37]" />
            <span>{isExportingPdf ? "Generating PDF..." : "Save Snags as PDF"}</span>
          </button>

          <button
            type="button"
            onClick={openNewSnagModal}
            className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer min-h-[44px] whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Record Snag</span>
          </button>
        </div>
      </div>

      {/* Clean Single-Surface KPI Metrics Band */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-4">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Total Snags
            </span>
            <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {scopedStats.total}
            </div>
          </div>
          <div className="p-4">
            <span className="text-[11px] font-semibold text-rose-600 uppercase tracking-wider">
              Open Snags
            </span>
            <div className="text-2xl font-bold text-rose-600 tabular-nums mt-1">
              {scopedStats.open}
            </div>
          </div>
          <div className="p-4">
            <span className="text-[11px] font-semibold text-amber-700 uppercase tracking-wider">
              In Progress
            </span>
            <div className="text-2xl font-bold text-amber-600 tabular-nums mt-1">
              {scopedStats.inProgress}
            </div>
          </div>
          <div className="p-4">
            <span className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wider">
              Resolved
            </span>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-bold text-emerald-600 tabular-nums">
                {scopedStats.resolved}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                · {scopedStats.photos} photos
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Clean Filter Strip */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {/* Segmented Status Filter */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto no-scrollbar">
            {(["all", "Open", "In Progress", "Resolved"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer min-h-[34px] ${
                  statusFilter === st
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {st === "all" ? "All Status" : st}
              </button>
            ))}
          </div>

          <select
            value={siteFilter}
            onChange={(e) => setSiteFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 min-h-[40px]"
          >
            <option value="_scope">Current Site Scope</option>
            <option value="all">All Sites ({allSitesList.length})</option>
            {allSitesList.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value as any)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 min-h-[40px]"
          >
            <option value="all">All Severities</option>
            {SEVERITIES.map((sev) => (
              <option key={sev} value={sev}>
                {sev}
              </option>
            ))}
          </select>
        </div>

        <div className="relative flex-1 lg:max-w-xs">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search snags, unit, trade..."
            className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 min-h-[40px]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Snag Cards Grid */}
      {filteredSnags.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <div className="w-14 h-14 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto text-slate-400">
            <Camera className="w-7 h-7" />
          </div>
          <h3 className="text-base font-bold text-slate-900">No Snags Recorded Yet</h3>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
            Capture site defects with live photos, assign trades, and export a formatted Snag PDF inspection report without modifying your main outstanding works table.
          </p>
          <button
            type="button"
            onClick={openNewSnagModal}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs sm:text-sm font-bold cursor-pointer min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>Record First Snag</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredSnags.map((snag) => (
            <div
              key={snag.id}
              className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col justify-between transition-colors hover:border-slate-300"
            >
              <div className="p-4 sm:p-5 space-y-3">
                {/* Top Metadata Line (Clean unboxed typography) */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-500 flex-wrap">
                      <span className="font-mono font-bold text-slate-900">{snag.snagCode}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-700">{snag.siteName}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {snag.unitName} / {snag.floorName}
                      </span>
                    </div>
                    <h4 className="text-sm sm:text-base font-bold text-slate-900 mt-1 leading-snug">
                      {snag.description}
                    </h4>
                  </div>

                  {/* Interactive Status Button */}
                  <button
                    type="button"
                    onClick={() => handleQuickStatusCycle(snag)}
                    title="Tap to cycle status"
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold shrink-0 cursor-pointer transition-colors flex items-center gap-1 min-h-[32px] ${
                      snag.status === "Resolved"
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : snag.status === "In Progress"
                        ? "bg-amber-50 text-amber-800 border border-amber-200"
                        : "bg-rose-50 text-rose-700 border border-rose-200"
                    }`}
                  >
                    {snag.status === "Resolved" ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : snag.status === "In Progress" ? (
                      <Clock className="w-3.5 h-3.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5" />
                    )}
                    <span>{snag.status}</span>
                  </button>
                </div>

                {/* Unboxed Detail Line */}
                <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
                  <span>Area: <strong className="text-slate-700">{snag.area}</strong></span>
                  <span aria-hidden="true">·</span>
                  <span>Trade: <strong className="text-slate-700">{snag.trade}</strong></span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`font-bold ${
                      snag.severity === "Critical"
                        ? "text-rose-700"
                        : snag.severity === "High"
                        ? "text-amber-700"
                        : "text-slate-600"
                    }`}
                  >
                    {snag.severity} Priority
                  </span>
                  {snag.assignedTo && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Assigned: {snag.assignedTo}</span>
                    </>
                  )}
                </div>

                {snag.notes && (
                  <p className="text-xs text-slate-600 bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                    {snag.notes}
                  </p>
                )}

                {/* Attached Photos Grid */}
                {snag.photos && snag.photos.length > 0 && (
                  <div
                    className={`grid gap-2 pt-1 ${
                      snag.photos.length === 1 ? "grid-cols-1" : "grid-cols-2"
                    }`}
                  >
                    {snag.photos.map((photoUrl, pIdx) => (
                      <div
                        key={pIdx}
                        onClick={() =>
                          setLightbox({
                            photos: snag.photos,
                            captions: snag.photoCaptions,
                            index: pIdx,
                            title: `${snag.snagCode} · ${snag.area}`,
                          })
                        }
                        className="group relative bg-slate-100 border border-slate-200 rounded-xl overflow-hidden cursor-pointer aspect-video"
                      >
                        <img
                          src={photoUrl}
                          alt={`Snag ${snag.snagCode} photo ${pIdx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          loading="lazy"
                        />
                        <div className="absolute bottom-1.5 right-1.5 p-1.5 bg-slate-900/75 text-white rounded-lg opacity-80 group-hover:opacity-100">
                          <Maximize2 className="w-3.5 h-3.5" />
                        </div>
                        {snag.photoCaptions?.[pIdx] && (
                          <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-2.5 py-1.5 text-[11px] text-white truncate">
                            {snag.photoCaptions[pIdx]}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Card Footer Actions */}
              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-400 tabular-nums">
                  {new Date(snag.createdAt).toLocaleDateString()}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditSnagModal(snag)}
                    className="px-3 py-1.5 rounded-lg text-slate-700 hover:bg-white border border-transparent hover:border-slate-200 font-semibold flex items-center gap-1 cursor-pointer min-h-[34px]"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Edit / Photos</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!cooldownRef.current.acquire(`deleteSnag:${snag.id}`, 500)) return;
                      onDeleteSnag(snag.id);
                    }}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer min-h-[34px] min-w-[34px] flex items-center justify-center"
                    title="Delete snag"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Record / Edit Snag Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto overscroll-contain flex items-center justify-center p-0 sm:p-4 bg-slate-950/70 backdrop-blur-xs touch-pan-y">
          <div className="bg-white sm:rounded-2xl shadow-2xl w-full max-w-2xl h-[100dvh] sm:h-auto sm:max-h-[90vh] flex flex-col overflow-hidden border-0 sm:border border-slate-200">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-5 h-5 text-[#D4AF37]" />
                <h3 className="font-bold text-base">
                  {editingSnagId ? "Edit Snag Record" : "Record New Snag with Photos"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setIsFormOpen(false);
                }}
                className="p-2 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveForm}
              className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4 min-h-0"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Site</label>
                  <select
                    value={formSite}
                    onChange={(e) => setFormSite(e.target.value)}
                    className="w-full p-2.5 border border-slate-200 rounded-xl text-sm bg-white min-h-[44px]"
                  >
                    {allSitesList.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Unit / Block</label>
                  <input
                    type="text"
                    list="snag-units-suggestions"
                    value={formUnit}
                    onChange={(e) => setFormUnit(e.target.value)}
                    placeholder="e.g. Unit 2"
                    className="w-full p-2.5 border border-slate-200 rounded-xl text-sm min-h-[44px]"
                  />
                  <datalist id="snag-units-suggestions">
                    {availableUnitsForFormSite.map((u) => (
                      <option key={u} value={u} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Floor / Level</label>
                  <input
                    type="text"
                    list="snag-floors-suggestions"
                    value={formFloor}
                    onChange={(e) => setFormFloor(e.target.value)}
                    placeholder="e.g. First Floor"
                    className="w-full p-2.5 border border-slate-200 rounded-xl text-sm min-h-[44px]"
                  />
                  <datalist id="snag-floors-suggestions">
                    <option value="Ground Floor" />
                    <option value="First Floor" />
                    <option value="Second Floor" />
                    <option value="Third Floor" />
                    <option value="External / Compound" />
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Exact Area / Room</label>
                  <input
                    type="text"
                    value={formArea}
                    onChange={(e) => setFormArea(e.target.value)}
                    placeholder="e.g. Master Bedroom Bathroom"
                    className="w-full p-2.5 border border-slate-200 rounded-xl text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Trade Responsible</label>
                  <select
                    value={formTrade}
                    onChange={(e) => setFormTrade(e.target.value)}
                    className="w-full p-2.5 border border-slate-200 rounded-xl text-sm bg-white min-h-[44px]"
                  >
                    {DEFAULT_TRADES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Snag Description <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Describe the defect clearly (e.g. Cracked floor tile beside vanity, uneven paint finish...)"
                  className="w-full p-2.5 border border-slate-200 rounded-xl text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Severity</label>
                  <select
                    value={formSeverity}
                    onChange={(e) => setFormSeverity(e.target.value as SnagSeverity)}
                    className="w-full p-2.5 border border-slate-200 rounded-xl text-sm bg-white min-h-[44px]"
                  >
                    {SEVERITIES.map((sev) => (
                      <option key={sev} value={sev}>
                        {sev}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as SnagStatus)}
                    className="w-full p-2.5 border border-slate-200 rounded-xl text-sm bg-white min-h-[44px]"
                  >
                    {STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Assigned Artisan</label>
                  <input
                    type="text"
                    value={formAssignedTo}
                    onChange={(e) => setFormAssignedTo(e.target.value)}
                    placeholder="Optional name"
                    className="w-full p-2.5 border border-slate-200 rounded-xl text-sm min-h-[44px]"
                  />
                </div>
              </div>

              {/* Camera & Photos Capture Section */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    Inspection Photos ({formPhotos.length}/6)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => (isCameraOpen ? stopCamera() : startCamera())}
                      className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer min-h-[38px]"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{isCameraOpen ? "Close Camera" : "Use Camera"}</span>
                    </button>

                    <label className="px-3 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer min-h-[38px]">
                      <Upload className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Take / Upload Photo</span>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleFileChange}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {/* Live Camera Preview */}
                {isCameraOpen && (
                  <div className="space-y-2">
                    <div className="relative bg-black rounded-xl overflow-hidden aspect-video">
                      {cameraError ? (
                        <div className="p-4 text-center text-xs text-rose-300">{cameraError}</div>
                      ) : (
                        <video
                          ref={videoRef}
                          autoPlay
                          playsInline
                          muted
                          className="w-full h-full object-cover"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const next = facingMode === "environment" ? "user" : "environment";
                          setFacingMode(next);
                          startCamera(next);
                        }}
                        className="absolute top-2 right-2 p-2 bg-slate-900/80 text-white rounded-lg cursor-pointer"
                        title="Flip Camera"
                      >
                        <RotateCw className="w-4 h-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={handleCaptureCamera}
                      disabled={!!cameraError}
                      className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs cursor-pointer min-h-[42px]"
                    >
                      Capture Photo Now
                    </button>
                  </div>
                )}

                {formPhotos.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {formPhotos.map((p, idx) => (
                      <div
                        key={idx}
                        className="bg-white border border-slate-200 rounded-xl p-2 space-y-2"
                      >
                        <div className="relative aspect-video rounded-lg overflow-hidden bg-slate-100">
                          <img
                            src={p}
                            alt={`Snag preview ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setFormPhotos((prev) => prev.filter((_, i) => i !== idx));
                              setFormCaptions((prev) => prev.filter((_, i) => i !== idx));
                            }}
                            className="absolute top-1.5 right-1.5 p-1.5 bg-rose-600 text-white rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={formCaptions[idx] || ""}
                          onChange={(e) => {
                            const val = e.target.value;
                            setFormCaptions((prev) => prev.map((c, i) => (i === idx ? val : c)));
                          }}
                          placeholder={`Caption for photo #${idx + 1} (optional)`}
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Additional Notes</label>
                <input
                  type="text"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Optional rectification instructions or deadline..."
                  className="w-full p-2.5 border border-slate-200 rounded-xl text-sm min-h-[44px]"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setIsFormOpen(false);
                  }}
                  className="px-4 py-2.5 border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingSnag}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer min-h-[44px]"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {isSavingSnag
                      ? "Saving..."
                      : editingSnagId
                      ? "Save Changes"
                      : "Save Snag Record"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Lightbox Modal */}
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
              <span className="text-xs sm:text-sm font-bold">{lightbox.title}</span>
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
                alt="Snag inspection"
                className="max-w-full max-h-[75vh] object-contain"
              />
            </div>
            {lightbox.captions?.[lightbox.index] && (
              <div className="px-4 py-2.5 text-xs text-slate-300 bg-slate-900 border-t border-slate-800">
                {lightbox.captions[lightbox.index]}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
