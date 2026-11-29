import React, { useState, useRef, useEffect } from "react";
import {
  Building2,
  Building,
  RefreshCw,
  ChevronDown,
  WifiOff,
  CheckCircle2,
  ListChecks,
  Sparkles,
  TrendingUp,
  Smartphone,
  Camera,
  Check,
  X,
  Search,
  PlusCircle,
  AlertOctagon,
  FileText,
} from "lucide-react";
import { SyncStatus } from "../lib/firebase";
import { MainViewTab } from "../types";
import { GmhLogo } from "./GmhLogo";

interface HeaderProps {
  currentSite: string;
  selectedSites?: string[];
  allSites: string[];
  isSyncing: boolean;
  syncStatus?: SyncStatus;
  mainViewTab?: MainViewTab;
  pendingPlansCount?: number;
  totalWorksCount?: number;
  openSnagsCount?: number;
  totalPhotosCount?: number;
  overallPct?: number;
  onSelectViewTab?: (tab: MainViewTab) => void;
  onSelectSite: (siteName: string) => void;
  onSelectSites?: (sites: string[]) => void;
  onOpenManageSites: () => void;
  onManualSync: () => void;
  onOpenMobileInstall?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentSite,
  selectedSites = [],
  allSites,
  isSyncing,
  syncStatus,
  mainViewTab = "works",
  pendingPlansCount = 0,
  totalWorksCount = 0,
  openSnagsCount = 0,
  totalPhotosCount = 0,
  overallPct = 0,
  onSelectViewTab,
  onSelectSite,
  onSelectSites,
  onOpenManageSites,
  onManualSync,
  onOpenMobileInstall,
}) => {
  const isOnline = syncStatus ? syncStatus.isOnline : true;
  const hasPending = syncStatus ? syncStatus.hasPendingSync : false;
  const lastSyncStr = syncStatus?.lastSyncedAt || syncStatus?.lastRemoteSyncAt;
  const lastSyncTimeLabel = lastSyncStr
    ? new Date(lastSyncStr).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : null;

  const [isSiteDropdownOpen, setIsSiteDropdownOpen] = useState(false);
  const [siteSearchQuery, setSiteSearchQuery] = useState("");
  const siteDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (siteDropdownRef.current && !siteDropdownRef.current.contains(event.target as Node)) {
        setIsSiteDropdownOpen(false);
      }
    };
    if (isSiteDropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isSiteDropdownOpen]);

  const isAllSitesExplicit = Boolean(selectedSites && selectedSites.length === allSites.length);
  const isAllSitesImplicit =
    (!selectedSites || selectedSites.length === 0) &&
    (currentSite === "all" || !allSites.includes(currentSite));
  const isAllSites = isAllSitesExplicit || isAllSitesImplicit;

  const activeSelectedSites =
    selectedSites && selectedSites.length > 0 && !isAllSitesExplicit
      ? selectedSites
      : currentSite !== "all" && allSites.includes(currentSite) && !isAllSitesImplicit
      ? [currentSite]
      : allSites;

  const handleToggleSite = (siteName: string) => {
    let next: string[];
    if (isAllSites && allSites.length > 1) {
      next = [siteName];
    } else if (activeSelectedSites.includes(siteName)) {
      next = activeSelectedSites.filter((s) => s !== siteName);
      if (next.length === 0) next = [];
    } else {
      next = [...activeSelectedSites, siteName];
      if (next.length === allSites.length) next = [];
    }

    if (onSelectSites) {
      onSelectSites(next);
    } else if (onSelectSite) {
      onSelectSite(next.length === 1 ? next[0] : "all");
    }
  };

  const handleSelectAllSites = () => {
    if (onSelectSites) onSelectSites([]);
    else if (onSelectSite) onSelectSite("all");
  };

  const filteredSites = siteSearchQuery.trim()
    ? allSites.filter((s) => s.toLowerCase().includes(siteSearchQuery.toLowerCase().trim()))
    : allSites;

  const navItems: Array<{
    id: MainViewTab;
    label: string;
    shortLabel: string;
    icon: React.FC<{ className?: string }>;
    badge?: string | number;
    badgeTone?: string;
  }> = [
    {
      id: "works",
      label: "Works",
      shortLabel: "Works",
      icon: ListChecks,
      badge: totalWorksCount,
    },
    {
      id: "snags",
      label: "Snags & PDF",
      shortLabel: "Snags",
      icon: AlertOctagon,
      badge: openSnagsCount > 0 ? openSnagsCount : undefined,
      badgeTone: "bg-rose-500/20 text-rose-300",
    },
    {
      id: "daily",
      label: "Daily Report",
      shortLabel: "Daily",
      icon: FileText,
    },
    {
      id: "photos",
      label: "Pictures",
      shortLabel: "Pictures",
      icon: Camera,
      badge: totalPhotosCount > 0 ? totalPhotosCount : undefined,
    },
    {
      id: "plans",
      label: "Action Plans",
      shortLabel: "Plans",
      icon: Sparkles,
      badge: pendingPlansCount > 0 ? pendingPlansCount : undefined,
    },
    {
      id: "pace",
      label: "Pace",
      shortLabel: "Pace",
      icon: TrendingUp,
      badge: `${overallPct}%`,
    },
  ];

  return (
    <header className="bg-slate-900 text-white sticky top-0 z-30 border-b border-slate-800 print:hidden">
      {/* Row 1: Compact Brand, Multi-Site Selector & Active Sync */}
      <div className="px-3 sm:px-6 py-2.5">
        <div className="max-w-[1400px] mx-auto flex items-center justify-between gap-3">
          {/* Left: Logo + Multi-Site Selector */}
          <div className="flex items-center gap-2.5 min-w-0">
            <GmhLogo className="h-8 sm:h-9 w-14 sm:w-16 border border-[#D4AF37]/50 hidden xs:inline-block shrink-0" />
            <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center text-white shrink-0 xs:hidden">
              <Building2 className="w-4 h-4" />
            </div>

            <div className="relative inline-flex items-center min-w-0" ref={siteDropdownRef}>
              <button
                type="button"
                onClick={() => setIsSiteDropdownOpen((prev) => !prev)}
                className="bg-slate-800 hover:bg-slate-700/90 text-white font-bold text-sm sm:text-base pr-8 pl-3 py-1.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/60 cursor-pointer transition-colors max-w-[190px] xs:max-w-[260px] sm:max-w-[340px] flex items-center gap-2 text-left min-h-[40px]"
                title="Select one or multiple construction sites"
              >
                <span className="truncate">
                  {isAllSites
                    ? `All Sites (${allSites.length})`
                    : activeSelectedSites.length === 1
                    ? activeSelectedSites[0]
                    : `${activeSelectedSites.length} Sites Selected`}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 absolute right-2.5 pointer-events-none transition-transform duration-150 ${
                    isSiteDropdownOpen ? "rotate-180 text-[#D4AF37]" : ""
                  }`}
                />
              </button>

              {isSiteDropdownOpen && (
                <div className="absolute top-full left-0 mt-2 w-80 max-w-[calc(100vw-24px)] bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-3 z-50">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800 text-xs">
                    <span className="font-bold text-slate-200 flex items-center gap-1.5">
                      <Building className="w-3.5 h-3.5 text-[#D4AF37]" />
                      Select Sites ({isAllSites ? allSites.length : activeSelectedSites.length}/{allSites.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleSelectAllSites}
                      className="text-indigo-400 hover:text-indigo-300 font-bold cursor-pointer"
                    >
                      All Sites
                    </button>
                  </div>

                  {allSites.length > 3 && (
                    <div className="relative mb-2">
                      <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
                      <input
                        type="text"
                        value={siteSearchQuery}
                        onChange={(e) => setSiteSearchQuery(e.target.value)}
                        placeholder="Search sites..."
                        className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-[#D4AF37]"
                        autoFocus
                      />
                      {siteSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setSiteSearchQuery("")}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  <div className="max-h-60 overflow-y-auto overscroll-contain space-y-1 pr-1">
                    <div
                      onClick={handleSelectAllSites}
                      className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs sm:text-sm cursor-pointer select-none min-h-[40px] ${
                        isAllSites
                          ? "bg-indigo-950/70 text-indigo-200 font-bold border border-indigo-500/40"
                          : "text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 truncate">
                        <div
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                            isAllSites
                              ? "bg-[#D4AF37] border-[#D4AF37] text-slate-950"
                              : "border-slate-600 bg-slate-800"
                          }`}
                        >
                          {isAllSites && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                        <span className="truncate">All Sites (All Active Projects)</span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400">{allSites.length}</span>
                    </div>

                    {filteredSites.map((site) => {
                      const isChecked = activeSelectedSites.includes(site);
                      return (
                        <div
                          key={site}
                          onClick={() => handleToggleSite(site)}
                          className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs sm:text-sm cursor-pointer select-none min-h-[40px] ${
                            isChecked
                              ? "bg-slate-800 text-white font-bold"
                              : "text-slate-300 hover:bg-slate-800/60"
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                              isChecked
                                ? "bg-[#D4AF37] border-[#D4AF37] text-slate-950"
                                : "border-slate-600 bg-slate-800"
                            }`}
                          >
                            {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                          </div>
                          <span className="truncate">{site}</span>
                        </div>
                      );
                    })}

                    <div className="pt-1.5 mt-1 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setIsSiteDropdownOpen(false);
                          onOpenManageSites();
                        }}
                        className="w-full text-left py-2 px-2.5 rounded-xl text-xs sm:text-sm text-indigo-400 hover:bg-slate-800 flex items-center gap-2 font-semibold cursor-pointer min-h-[40px]"
                      >
                        <PlusCircle className="w-4 h-4 shrink-0" />
                        <span>Add / Manage Sites...</span>
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 mt-2 border-t border-slate-800 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      {isAllSites ? "All sites visible" : `${activeSelectedSites.length} selected`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsSiteDropdownOpen(false)}
                      className="px-3.5 py-1.5 bg-[#D4AF37] hover:bg-[#c49f2e] text-slate-950 text-xs font-bold rounded-lg cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right: Live Active Sync Status & Essential Actions */}
          <div className="flex items-center gap-2 shrink-0 text-xs">
            {/* Live Sync Indicator + 1-Tap Force Sync */}
            <button
              type="button"
              onClick={onManualSync}
              disabled={isSyncing}
              title={
                !isOnline
                  ? "Device offline — edits saved locally and queued to sync automatically"
                  : lastSyncTimeLabel
                  ? `Active cloud sync · Last updated at ${lastSyncTimeLabel}. Tap to refresh.`
                  : "Tap to sync latest updates across mobile and desktop"
              }
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold transition-colors cursor-pointer whitespace-nowrap min-h-[38px] border ${
                !isOnline
                  ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                  : isSyncing || hasPending
                  ? "bg-sky-500/20 text-sky-200 border-sky-400/40"
                  : "bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30"
              }`}
            >
              {!isOnline ? (
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
              ) : isSyncing || hasPending ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {!isOnline
                  ? "Offline"
                  : isSyncing
                  ? "Syncing..."
                  : hasPending
                  ? "Pending Sync"
                  : lastSyncTimeLabel
                  ? `Synced · ${lastSyncTimeLabel}`
                  : "Live Synced"}
              </span>
              <span className="sm:hidden">
                {!isOnline ? "Offline" : isSyncing ? "Sync..." : "Sync"}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenManageSites}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold cursor-pointer min-h-[38px] whitespace-nowrap"
              title="Manage construction sites"
            >
              <Building className="w-3.5 h-3.5 text-slate-400" />
              <span>Sites ({allSites.length})</span>
            </button>

            {onOpenMobileInstall && (
              <button
                type="button"
                onClick={onOpenMobileInstall}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold cursor-pointer min-h-[38px] whitespace-nowrap"
                title="Install mobile shortcut"
              >
                <Smartphone className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span className="hidden md:inline">Mobile App</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Single Unified Desktop Navigation Strip (No Duplication!) */}
      {onSelectViewTab && (
        <div className="bg-slate-950/90 border-t border-slate-800/80 px-3 sm:px-6 py-1.5 hidden sm:block">
          <div className="max-w-[1400px] mx-auto flex items-center justify-between gap-4">
            <nav className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {navItems.map((tab) => {
                const Icon = tab.icon;
                const active = mainViewTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onSelectViewTab(tab.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[38px] ${
                      active
                        ? "bg-indigo-600 text-white"
                        : "text-slate-300 hover:text-white hover:bg-slate-800/80"
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? "text-white" : "text-slate-400"}`} />
                    <span>{tab.label}</span>
                    {tab.badge !== undefined && (
                      <span
                        className={`text-[11px] font-mono font-bold tabular-nums px-1.5 py-0.2 rounded-md ${
                          active
                            ? "bg-white/20 text-white"
                            : tab.badgeTone || "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="hidden lg:block text-xs text-slate-400 truncate max-w-xs">
              Scope:{" "}
              <strong className="text-slate-200">
                {isAllSites
                  ? "All Sites"
                  : activeSelectedSites.length === 1
                  ? activeSelectedSites[0]
                  : `${activeSelectedSites.length} Sites`}
              </strong>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
