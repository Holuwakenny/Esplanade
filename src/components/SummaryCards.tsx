import React from "react";
import { Calendar, Filter, Building2 } from "lucide-react";
import { TrackerSummary, FilterState, SiteStat } from "../types";
import { getDateFilterLabel } from "../utils/dateUtils";

interface SummaryCardsProps {
  summary: TrackerSummary;
  filters?: FilterState;
}

export const SummaryCards: React.FC<SummaryCardsProps> = ({ summary, filters }) => {
  const isDateFiltered = filters && filters.dateFilter !== "all";
  const isPriorityFiltered =
    filters && ((filters.priorities && filters.priorities.length > 0) || (filters.priority && filters.priority !== "all"));
  const isUnitFiltered =
    filters && ((filters.units && filters.units.length > 0) || filters.unit !== "all");
  const isFloorFiltered =
    filters && ((filters.floors && filters.floors.length > 0) || filters.floor !== "all");
  const isTradeFiltered =
    filters && ((filters.trades && filters.trades.length > 0) || filters.trade !== "all");
  const isStatusFiltered =
    filters && ((filters.statuses && filters.statuses.length > 0) || filters.status !== "all");

  const hasAnyFilter =
    isDateFiltered ||
    isPriorityFiltered ||
    isUnitFiltered ||
    isFloorFiltered ||
    isTradeFiltered ||
    isStatusFiltered;

  const sitesArray: [string, SiteStat][] = summary.siteStats
    ? (Object.entries(summary.siteStats) as [string, SiteStat][])
    : [];

  return (
    <div className="space-y-4 mb-5">
      {/* Compact Filtered Scope Line */}
      {hasAnyFilter && (
        <div className="bg-indigo-50/60 border border-indigo-200/70 px-4 py-2 rounded-xl flex items-center justify-between gap-3 text-xs flex-wrap">
          <div className="flex items-center gap-2 flex-wrap text-indigo-950 font-medium">
            <Filter className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span className="font-semibold">Filtered Scope:</span>
            {isDateFiltered && (
              <span className="inline-flex items-center gap-1 text-indigo-700 font-semibold">
                <Calendar className="w-3 h-3" />
                {getDateFilterLabel(filters?.dateFilter)}
              </span>
            )}
            {isPriorityFiltered && (
              <span>· Priority: {(filters?.priorities?.length ? filters.priorities.join(", ") : filters?.priority)}</span>
            )}
            {isUnitFiltered && (
              <span>· Unit: {(filters?.units?.length ? filters.units.join(", ") : filters?.unit)}</span>
            )}
            {isFloorFiltered && (
              <span>· Floor: {(filters?.floors?.length ? filters.floors.join(", ") : filters?.floor)}</span>
            )}
            {isTradeFiltered && (
              <span>· Trade: {(filters?.trades?.length ? filters.trades.join(", ") : filters?.trade)}</span>
            )}
            {isStatusFiltered && (
              <span>· Status: {(filters?.statuses?.length ? filters.statuses.join(", ") : filters?.status)}</span>
            )}
          </div>
          <span className="text-[11px] text-indigo-700/80">Metrics reflect current filters</span>
        </div>
      )}

      {/* Clean Single-Surface 4-KPI Metric Band (Zero card clutter / Zero icon boxes) */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="p-4 sm:p-5">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Total Works
            </span>
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums mt-1 tracking-tight">
              {summary.total}
            </div>
          </div>

          <div className="p-4 sm:p-5">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Pending
            </span>
            <div className="text-2xl sm:text-3xl font-bold text-slate-600 tabular-nums mt-1 tracking-tight">
              {summary.pending}
            </div>
          </div>

          <div className="p-4 sm:p-5">
            <span className="text-[11px] font-semibold text-amber-600 uppercase tracking-wider">
              In Progress
            </span>
            <div className="text-2xl sm:text-3xl font-bold text-amber-600 tabular-nums mt-1 tracking-tight">
              {summary.inProgress}
            </div>
          </div>

          <div className="p-4 sm:p-5">
            <span className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wider">
              Completed
            </span>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl sm:text-3xl font-bold text-emerald-600 tabular-nums tracking-tight">
                {summary.completed}
              </span>
              <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                ({summary.overallPct}%)
              </span>
            </div>
          </div>
        </div>

        {/* Clean Single Progress Section by Site (No nested cards, No pill sandwiches) */}
        <div className="border-t border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Overall Close-Out Completion
              </h3>
              <p className="text-xs text-slate-500">
                {sitesArray.length} active {sitesArray.length === 1 ? "site" : "sites"} ·{" "}
                <span className="tabular-nums">
                  {summary.completed} of {summary.total} works completed
                </span>
              </p>
            </div>
            <div className="text-xl font-bold text-emerald-700 tabular-nums">
              {summary.overallPct}%
            </div>
          </div>

          <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
            <div
              className="bg-emerald-500 h-full rounded-full transition-all duration-500 ease-out"
              style={{ width: `${summary.overallPct}%` }}
            />
          </div>

          {sitesArray.length > 0 && (
            <div className="pt-2 border-t border-slate-100 divide-y divide-slate-100">
              {sitesArray.map(([siteName, siteStat]) => (
                <div key={siteName} className="py-3 first:pt-1 last:pb-0 space-y-1.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                      <span className="font-semibold text-slate-900 text-sm truncate">
                        {siteName}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-xs text-slate-500 tabular-nums shrink-0 flex-wrap">
                      <span>
                        <strong className="text-emerald-700 font-semibold">{siteStat.completed}</strong> Done
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        <strong className="text-amber-600 font-semibold">{siteStat.inProgress}</strong> Active
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        <strong className="text-slate-700 font-semibold">{siteStat.pending}</strong> Pending
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-bold text-slate-900 min-w-[36px] text-right">
                        {siteStat.pct}%
                      </span>
                    </div>
                  </div>

                  <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-emerald-500 h-full rounded-full transition-all duration-500 ease-out"
                      style={{ width: `${siteStat.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
