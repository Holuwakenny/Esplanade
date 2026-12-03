import React, { useState, useRef, useEffect } from "react";
import { ChevronDown, Check, X, Search, RotateCcw } from "lucide-react";

export interface MultiSelectOption {
  value: string;
  label: string;
  badge?: React.ReactNode;
}

interface MultiSelectDropdownProps {
  label: string;
  icon?: React.ReactNode;
  options: MultiSelectOption[];
  selectedValues?: string[];
  onChange: (values: string[]) => void;
  allLabel?: string;
  placeholder?: string;
  variant?: "primary" | "default";
}

export const MultiSelectDropdown: React.FC<MultiSelectDropdownProps> = ({
  label,
  icon,
  options,
  selectedValues = [],
  onChange,
  allLabel = "All",
  variant = "default",
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  const toggleOption = (val: string) => {
    if (selectedValues.includes(val)) {
      onChange(selectedValues.filter((v) => v !== val));
    } else {
      onChange([...selectedValues, val]);
    }
  };

  const handleSelectAll = () => {
    onChange(options.map((o) => o.value));
  };

  const handleClearAll = () => {
    onChange([]);
  };

  // Filter options if search query exists
  const filteredOptions = searchQuery.trim()
    ? options.filter((o) =>
        o.label.toLowerCase().includes(searchQuery.toLowerCase().trim())
      )
    : options;

  // Selected label summary
  const isAllSelected = selectedValues.length === 0 || selectedValues.length === options.length;
  const isPartiallySelected = selectedValues.length > 0 && selectedValues.length < options.length;

  let displaySummary = allLabel;
  if (selectedValues.length === 1) {
    const matched = options.find((o) => o.value === selectedValues[0]);
    displaySummary = matched ? matched.label : selectedValues[0];
  } else if (selectedValues.length > 1 && !isAllSelected) {
    displaySummary = `${selectedValues.length} Selected`;
  }

  return (
    <div className="relative flex flex-col gap-1 w-full" ref={dropdownRef}>
      {/* Field Label */}
      <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-slate-700">
        <label className="flex items-center gap-1 truncate font-bold text-indigo-950">
          {icon}
          <span>{label}</span>
        </label>
        {isPartiallySelected && (
          <span className="text-[10px] font-black px-1.5 py-0.2 rounded-full bg-indigo-600 text-white shrink-0">
            {selectedValues.length}
          </span>
        )}
      </div>

      {/* Main Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`w-full p-2 rounded-lg text-xs sm:text-sm font-medium flex items-center justify-between gap-1.5 min-h-[42px] cursor-pointer transition-all border text-left ${
          isPartiallySelected
            ? "bg-indigo-50/80 border-indigo-400 text-indigo-950 font-bold ring-2 ring-indigo-500/10 shadow-2xs"
            : variant === "primary"
            ? "bg-white border-indigo-200 text-slate-900 font-bold hover:border-indigo-400"
            : "bg-white border-slate-200 text-slate-800 hover:border-slate-300"
        }`}
        title={`Filter by ${label}`}
      >
        <span className="truncate flex-1 font-semibold">{displaySummary}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
            isOpen ? "rotate-180 text-indigo-600" : ""
          }`}
        />
      </button>

      {/* Popover Dropdown (Bottom Sheet on Mobile, Anchored Popover on Desktop) */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end justify-center sm:block sm:inset-auto sm:bg-transparent sm:backdrop-blur-none sm:absolute sm:top-full sm:left-0 sm:mt-1.5"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsOpen(false);
          }}
        >
          <div
            className="w-full sm:w-72 bg-white rounded-t-3xl sm:rounded-xl shadow-2xl sm:shadow-xl border-t sm:border border-slate-200 p-4 sm:p-2.5 pb-7 sm:pb-2.5 max-h-[82dvh] sm:max-h-none flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto mb-3 sm:hidden shrink-0" />

            {/* Header Controls: Select All & Clear */}
            <div className="flex items-center justify-between pb-2.5 sm:pb-2 mb-2.5 sm:mb-2 border-b border-slate-100 text-xs sm:text-[11px] gap-2 shrink-0">
              <span className="font-extrabold text-slate-900 sm:text-slate-800 uppercase tracking-wider text-xs sm:text-[10px]">
                Filter: {label}
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="text-indigo-600 hover:text-indigo-800 font-bold cursor-pointer transition-colors py-1"
                >
                  All
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="text-slate-500 hover:text-rose-600 font-semibold cursor-pointer transition-colors py-1"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="sm:hidden p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={`Close ${label} filter`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Quick Search if options count > 6 */}
            {options.length > 6 && (
              <div className="relative mb-2.5 sm:mb-2 shrink-0">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${label.toLowerCase()}...`}
                  className="w-full pl-8 pr-7 py-2 sm:py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            {/* Options Checklist */}
            <div className="max-h-[48dvh] sm:max-h-56 overflow-y-auto overscroll-contain space-y-1 pr-1 custom-scrollbar">
              {filteredOptions.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-400 italic">
                  No matching options found
                </div>
              ) : (
                filteredOptions.map((opt) => {
                  const checked = selectedValues.includes(opt.value);
                  return (
                    <label
                      key={opt.value}
                      onClick={() => toggleOption(opt.value)}
                      className={`flex items-center justify-between gap-2 px-3 py-2.5 sm:px-2.5 sm:py-1.5 rounded-xl sm:rounded-lg text-xs cursor-pointer select-none transition-colors min-h-[44px] sm:min-h-0 ${
                        checked
                          ? "bg-indigo-50 text-indigo-950 font-bold"
                          : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 sm:gap-2 truncate">
                        <div
                          className={`w-4 h-4 rounded flex items-center justify-center border transition-all shrink-0 ${
                            checked
                              ? "bg-indigo-600 border-indigo-600 text-white"
                              : "border-slate-300 bg-white"
                          }`}
                        >
                          {checked && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                        <span className="truncate">{opt.label}</span>
                      </div>

                      {opt.badge && <div className="shrink-0">{opt.badge}</div>}
                    </label>
                  );
                })
              )}
            </div>

            {/* Footer Action */}
            <div className="pt-3 sm:pt-2 mt-2 border-t border-slate-100 flex items-center justify-between gap-2 shrink-0">
              <span className="text-[11px] text-slate-500 font-medium truncate">
                {selectedValues.length === 0
                  ? "Showing all"
                  : `${selectedValues.length} of ${options.length} selected`}
              </span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="px-4 py-2 sm:px-3 sm:py-1 bg-slate-900 hover:bg-black text-white text-xs sm:text-[11px] font-bold rounded-lg sm:rounded-md cursor-pointer transition-colors shadow-2xs min-h-[38px] sm:min-h-0"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
