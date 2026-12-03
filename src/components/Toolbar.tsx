import React, { useState, useRef, useEffect } from "react";
import {
  Plus,
  Printer,
  RotateCcw,
  Download,
  PieChart,
  Search,
  Filter,
  Building2,
  Calendar,
  FileText,
  Building,
  FileDown,
  AlertCircle,
  Sparkles,
  Database,
  ArrowUpDown,
  Smartphone,
  X,
  Layers,
  CheckCircle2,
  Camera,
  ChevronDown,
  MoreHorizontal,
} from "lucide-react";
import { FilterState, DateFilterType } from "../types";
import { MultiSelectDropdown, MultiSelectOption } from "./MultiSelectDropdown";
import { getActiveFilterCount } from "../utils/filterUtils";

interface ToolbarProps {
  filters: FilterState;
  onFilterChange: (field: keyof FilterState, value: any) => void;
  sitesList: string[];
  units: string[];
  floors: string[];
  trades: string[];
  onAddWork: () => void;
  onOpenManageSites: () => void;
  onOpenManageUnits: () => void;
  onOpenTradeAnalytics: () => void;
  onOpenReports: () => void;
  onOpenQuickDaily?: () => void;
  onOpenExecutiveSummary?: () => void;
  onOpenStorageOptions?: () => void;
  onOpenPdfExport?: () => void;
  onOpenMobileInstall?: () => void;
  onOpenPicturesView?: () => void;
  onExportCsv: () => void;
  onPrint: () => void;
  onReset: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  filters,
  onFilterChange,
  sitesList,
  units,
  floors,
  trades,
  onAddWork,
  onOpenManageSites,
  onOpenManageUnits,
  onOpenTradeAnalytics,
  onOpenReports,
  onOpenQuickDaily,
  onOpenExecutiveSummary,
  onOpenStorageOptions,
  onOpenPdfExport,
  onOpenMobileInstall,
  onOpenPicturesView,
  onExportCsv,
  onPrint,
  onReset,
}) => {
  const activeFiltersCount = getActiveFilterCount(filters);
  const [isMobileFiltersOpen, setIsMobileFiltersOpen] = useState(false);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setIsToolsMenuOpen(false);
      }
    };
    if (isToolsMenuOpen) document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [isToolsMenuOpen]);

  const handleResetFilters = () => {
    onFilterChange("site", "all");
    onFilterChange("sites", []);
    onFilterChange("sortBy", "site");
    onFilterChange("dateFilter", "all");
    onFilterChange("unit", "all");
    onFilterChange("units", []);
    onFilterChange("floor", "all");
    onFilterChange("floors", []);
    onFilterChange("priority", "all");
    onFilterChange("priorities", []);
    onFilterChange("status", "all");
    onFilterChange("statuses", []);
    onFilterChange("trade", "all");
    onFilterChange("trades", []);
    onFilterChange("search", "");
  };

  const siteOptions: MultiSelectOption[] = sitesList.map((s) => ({ value: s, label: s }));
  const unitOptions: MultiSelectOption[] = units.map((u) => ({ value: u, label: u }));
  const floorOptions: MultiSelectOption[] = floors.map((f) => ({ value: f, label: f }));
  const tradeOptions: MultiSelectOption[] = trades.map((t) => ({ value: t, label: t }));

  const priorityOptions: MultiSelectOption[] = [
    { value: "Critical", label: "Critical" },
    { value: "High", label: "High" },
    { value: "Medium", label: "Medium" },
    { value: "Low", label: "Low" },
  ];

  const statusOptions: MultiSelectOption[] = [
    { value: "Pending", label: "Pending" },
    { value: "In Progress", label: "In Progress" },
    { value: "Completed", label: "Completed" },
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 mb-5 space-y-3 print:hidden">
      {/* Row 1: Search & Focused Primary Actions + Compact Tools Menu */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-1">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search work description, area, trade, or notes..."
              value={filters.search}
              onChange={(e) => onFilterChange("search", e.target.value)}
              className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:bg-white min-h-[42px]"
            />
            {filters.search && (
              <button
                type="button"
                onClick={() => onFilterChange("search", "")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Mobile Filters Accordion Button */}
          <button
            type="button"
            onClick={() => setIsMobileFiltersOpen((prev) => !prev)}
            className={`sm:hidden flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold min-h-[42px] shrink-0 cursor-pointer ${
              activeFiltersCount > 0 || isMobileFiltersOpen
                ? "bg-indigo-50 border-indigo-300 text-indigo-700"
                : "bg-slate-50 border-slate-200 text-slate-700"
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filters{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ""}</span>
          </button>
        </div>

        {/* Focused Action Buttons */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onAddWork}
            className="flex items-center justify-center sm:justify-start gap-1.5 px-3 sm:px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer min-h-[42px] whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Add Work</span>
          </button>

          {onOpenPdfExport && (
            <button
              type="button"
              onClick={onOpenPdfExport}
              className="flex items-center justify-center sm:justify-start gap-1.5 px-3 sm:px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer min-h-[42px] whitespace-nowrap"
            >
              <FileDown className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>Save PDF</span>
            </button>
          )}

          {onOpenQuickDaily && (
            <button
              type="button"
              onClick={onOpenQuickDaily}
              className="flex items-center justify-center sm:justify-start gap-1.5 px-3 sm:px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer min-h-[42px] whitespace-nowrap"
            >
              <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>Reports</span>
            </button>
          )}

          {/* Secondary Utilities Dropdown */}
          <div className="relative" ref={toolsMenuRef}>
            <button
              type="button"
              onClick={() => setIsToolsMenuOpen((prev) => !prev)}
              className="w-full sm:w-auto flex items-center justify-center sm:justify-start gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer min-h-[42px] whitespace-nowrap"
            >
              <MoreHorizontal className="w-4 h-4 text-slate-500 shrink-0" />
              <span>Tools</span>
              <ChevronDown className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${isToolsMenuOpen ? "rotate-180" : ""}`} />
            </button>

            {isToolsMenuOpen && (
              <div
                className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end justify-center sm:block sm:inset-auto sm:bg-transparent sm:backdrop-blur-none sm:absolute sm:right-0 sm:top-full sm:mt-2"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setIsToolsMenuOpen(false);
                }}
              >
                <div
                  className="w-full sm:w-64 bg-white border-t sm:border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-2xl sm:shadow-xl p-4 sm:p-1.5 pb-7 sm:pb-1.5 max-h-[82dvh] sm:max-h-[75vh] overflow-y-auto overscroll-contain text-sm sm:text-xs"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto mb-3 sm:hidden" />
                  <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-slate-100 sm:hidden">
                    <span className="font-extrabold text-slate-900 text-sm">Tools & Exports</span>
                    <button
                      type="button"
                      onClick={() => setIsToolsMenuOpen(false)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label="Close tools menu"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {onOpenPicturesView && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenPicturesView();
                      }}
                      className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 font-semibold text-slate-800 flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-0"
                    >
                      <Camera className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>Works with Pictures</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      onOpenReports();
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 font-semibold text-slate-800 flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-0"
                  >
                    <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span>Weekly / Monthly Report</span>
                  </button>
                  {onOpenExecutiveSummary && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenExecutiveSummary();
                      }}
                      className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 font-semibold text-slate-800 flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-0"
                    >
                      <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
                      <span>5-Point Word Summary</span>
                    </button>
                  )}
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      onOpenManageSites();
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-0"
                  >
                    <Building className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>Manage Sites ({sitesList.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      onOpenManageUnits();
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-0"
                  >
                    <Building2 className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>Manage Units ({units.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      onOpenTradeAnalytics();
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-0"
                  >
                    <PieChart className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>Trades Analytics</span>
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      onExportCsv();
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-0"
                  >
                    <Download className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>Export CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      onPrint();
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-0"
                  >
                    <Printer className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>Print Table</span>
                  </button>
                  {onOpenMobileInstall && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenMobileInstall();
                      }}
                      className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-0"
                    >
                      <Smartphone className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Install Mobile App</span>
                    </button>
                  )}
                  {onOpenStorageOptions && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        onOpenStorageOptions();
                      }}
                      className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-0"
                    >
                      <Database className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>Storage Options</span>
                    </button>
                  )}
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      onReset();
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-rose-50 font-semibold text-rose-600 flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-0"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>Reset Dataset</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Filters Strip (Always visible on Desktop, collapsible on Mobile) */}
      <div
        className={`bg-slate-50/90 border border-slate-200/80 rounded-xl p-3 space-y-2.5 ${
          isMobileFiltersOpen ? "block" : "hidden sm:block"
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-indigo-600" />
            <span className="font-bold text-slate-800">Filters</span>
            {activeFiltersCount > 0 && (
              <span className="font-mono text-[11px] font-bold text-indigo-700">
                · {activeFiltersCount} active
              </span>
            )}
          </div>
          {activeFiltersCount > 0 && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Clear Filters</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs">
          <div className="col-span-2 sm:col-span-1">
            <MultiSelectDropdown
              label="Site"
              icon={<Building className="w-3 h-3 text-indigo-600 shrink-0" />}
              options={siteOptions}
              selectedValues={
                filters.sites && filters.sites.length > 0
                  ? filters.sites
                  : filters.site !== "all"
                  ? [filters.site]
                  : []
              }
              onChange={(vals) => {
                onFilterChange("sites", vals);
                if (vals.length === 1) onFilterChange("site", vals[0]);
                else if (vals.length === 0) onFilterChange("site", "all");
              }}
              allLabel="All Sites"
              variant="primary"
            />
          </div>

          <div className="flex flex-col gap-1 col-span-2 sm:col-span-1">
            <label className="font-bold text-slate-700 flex items-center gap-1 text-[11px] truncate">
              <ArrowUpDown className="w-3 h-3 text-indigo-600 shrink-0" />
              <span>Sort By</span>
            </label>
            <select
              value={filters.sortBy || "site"}
              onChange={(e) => onFilterChange("sortBy", e.target.value)}
              className="w-full p-2 bg-white border border-slate-200 rounded-lg text-slate-900 text-xs font-semibold min-h-[40px] cursor-pointer"
            >
              <option value="site">Site & Location (A→Z)</option>
              <option value="priority">Priority (High → Low)</option>
              <option value="floor">Floor & Area</option>
              <option value="trade">Trade / Artisan</option>
              <option value="status">Status (Active first)</option>
              <option value="date">Recently Updated</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="font-bold text-slate-700 flex items-center gap-1 text-[11px] truncate">
              <Calendar className="w-3 h-3 text-slate-500 shrink-0" />
              <span>Date</span>
            </label>
            <select
              value={filters.dateFilter}
              onChange={(e) => onFilterChange("dateFilter", e.target.value as DateFilterType)}
              className="w-full p-2 bg-white border border-slate-200 rounded-lg text-slate-800 text-xs font-medium min-h-[40px] cursor-pointer"
            >
              <option value="all">All Dates</option>
              <option value="today">Today</option>
              <option value="this_week">This Week</option>
              <option value="this_month">This Month</option>
              <option value="custom">Custom Range</option>
            </select>
          </div>

          <MultiSelectDropdown
            label="Unit"
            icon={<Building2 className="w-3 h-3 text-slate-500 shrink-0" />}
            options={unitOptions}
            selectedValues={
              filters.units && filters.units.length > 0
                ? filters.units
                : filters.unit !== "all"
                ? [filters.unit]
                : []
            }
            onChange={(vals) => {
              onFilterChange("units", vals);
              if (vals.length === 1) onFilterChange("unit", vals[0]);
              else if (vals.length === 0) onFilterChange("unit", "all");
            }}
            allLabel="All Units"
          />

          <MultiSelectDropdown
            label="Floor"
            icon={<Layers className="w-3 h-3 text-slate-500 shrink-0" />}
            options={floorOptions}
            selectedValues={
              filters.floors && filters.floors.length > 0
                ? filters.floors
                : filters.floor !== "all"
                ? [filters.floor]
                : []
            }
            onChange={(vals) => {
              onFilterChange("floors", vals);
              if (vals.length === 1) onFilterChange("floor", vals[0]);
              else if (vals.length === 0) onFilterChange("floor", "all");
            }}
            allLabel="All Floors"
          />

          <MultiSelectDropdown
            label="Priority"
            icon={<AlertCircle className="w-3 h-3 text-amber-500 shrink-0" />}
            options={priorityOptions}
            selectedValues={
              filters.priorities && filters.priorities.length > 0
                ? filters.priorities
                : filters.priority && filters.priority !== "all"
                ? [filters.priority]
                : []
            }
            onChange={(vals) => {
              onFilterChange("priorities", vals);
              if (vals.length === 1) onFilterChange("priority", vals[0]);
              else if (vals.length === 0) onFilterChange("priority", "all");
            }}
            allLabel="All Priorities"
          />

          <MultiSelectDropdown
            label="Status"
            icon={<CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />}
            options={statusOptions}
            selectedValues={
              filters.statuses && filters.statuses.length > 0
                ? filters.statuses
                : filters.status !== "all"
                ? [filters.status]
                : []
            }
            onChange={(vals) => {
              onFilterChange("statuses", vals);
              if (vals.length === 1) onFilterChange("status", vals[0]);
              else if (vals.length === 0) onFilterChange("status", "all");
            }}
            allLabel="All Statuses"
          />

          <MultiSelectDropdown
            label="Trade"
            icon={<PieChart className="w-3 h-3 text-slate-500 shrink-0" />}
            options={tradeOptions}
            selectedValues={
              filters.trades && filters.trades.length > 0
                ? filters.trades
                : filters.trade !== "all"
                ? [filters.trade]
                : []
            }
            onChange={(vals) => {
              onFilterChange("trades", vals);
              if (vals.length === 1) onFilterChange("trade", vals[0]);
              else if (vals.length === 0) onFilterChange("trade", "all");
            }}
            allLabel="All Trades"
          />
        </div>

        {filters.dateFilter === "custom" && (
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-3 pt-2 border-t border-slate-200 text-xs bg-white p-2.5 rounded-lg">
            <span className="font-bold text-slate-700 shrink-0">Custom Range:</span>
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <input
                type="date"
                value={filters.startDate || ""}
                onChange={(e) => onFilterChange("startDate", e.target.value)}
                className="flex-1 min-w-0 p-1.5 border border-slate-300 rounded-md text-xs"
              />
              <span className="text-slate-400 shrink-0">to</span>
              <input
                type="date"
                value={filters.endDate || ""}
                onChange={(e) => onFilterChange("endDate", e.target.value)}
                className="flex-1 min-w-0 p-1.5 border border-slate-300 rounded-md text-xs"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
