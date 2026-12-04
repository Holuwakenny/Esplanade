import React, { useState, useEffect, useRef } from "react";
import { X, Plus, Check, Building, Layers, Camera, Upload, Trash2, Pencil, AlertCircle } from "lucide-react";
import { WorkStatus, WorkPriority, WorkItem, SitesMap } from "../types";
import { compressImageFile } from "../utils/imageCompressor";

export interface EditingWorkTarget {
  siteName: string;
  unit: string;
  floor: string;
  index: number;
  item: WorkItem;
}

interface AddWorkModalProps {
  isOpen: boolean;
  onClose: () => void;
  sites: SitesMap;
  currentSite: string;
  trades: string[];
  editingItem?: EditingWorkTarget | null;
  onAdd: (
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
  ) => void;
  onSaveEdit?: (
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
  ) => void;
}

export const AddWorkModal: React.FC<AddWorkModalProps> = ({
  isOpen,
  onClose,
  sites,
  currentSite,
  trades,
  editingItem = null,
  onAdd,
  onSaveEdit,
}) => {
  const isEditMode = Boolean(editingItem);
  const siteList = Object.keys(sites);

  const [selectedSite, setSelectedSite] = useState<string>(
    currentSite || siteList[0] || "Esplanade 6"
  );
  const [customSite, setCustomSite] = useState("");

  const siteData = sites[selectedSite] || {};
  const availableUnits = Object.keys(siteData).filter((u) => !u.startsWith("_"));

  const [unit, setUnit] = useState<string>(availableUnits[0] || "Unit 1");
  const [customUnit, setCustomUnit] = useState("");

  const unitFloors =
    siteData[unit] && Object.keys(siteData[unit]).length > 0
      ? Object.keys(siteData[unit])
      : ["Ground Floor", "First Floor", "Second Floor", "General"];

  const [floor, setFloor] = useState<string>(unitFloors[0] || "Ground Floor");
  const [customFloor, setCustomFloor] = useState("");

  const [area, setArea] = useState("");
  const [work, setWork] = useState("");
  const [trade, setTrade] = useState("Tiler");
  const [customTrade, setCustomTrade] = useState("");
  const [status, setStatus] = useState<WorkStatus>("Pending");
  const [priority, setPriority] = useState<WorkPriority>("Medium");
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const prevOpenKeyRef = useRef<string>("");
  const isSubmittingRef = useRef(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const openKey = isOpen
      ? editingItem
        ? `edit:${editingItem.siteName}:${editingItem.unit}:${editingItem.floor}:${editingItem.item.id || editingItem.index}`
        : `add:${currentSite}`
      : "";

    if (isOpen && openKey !== prevOpenKeyRef.current) {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
      setValidationError(null);
      setCustomSite("");
      setCustomUnit("");
      setCustomFloor("");

      if (editingItem) {
        const it = editingItem.item;
        setSelectedSite(editingItem.siteName);
        setUnit(editingItem.unit);
        setFloor(editingItem.floor);
        setArea(it.area || "");
        setWork(it.work || "");
        const itemTrade = it.trade || "General";
        if (trades.includes(itemTrade)) {
          setTrade(itemTrade);
          setCustomTrade("");
        } else {
          setTrade("Other");
          setCustomTrade(itemTrade);
        }
        setStatus(it.status || "Pending");
        setPriority(it.priority || "Medium");
        setNotes(it.notes || "");
        setPhotos(Array.isArray(it.photos) ? [...it.photos] : []);
      } else {
        const keys = Object.keys(sites);
        const initialSite =
          currentSite && sites[currentSite] ? currentSite : keys[0] || "Esplanade 6";
        setSelectedSite(initialSite);
        const units = Object.keys(sites[initialSite] || {}).filter((u) => !u.startsWith("_"));
        const initialUnit = units[0] || "Unit 1";
        setUnit(initialUnit);

        const floors = sites[initialSite]?.[initialUnit]
          ? Object.keys(sites[initialSite][initialUnit])
          : ["Ground Floor", "First Floor", "Second Floor", "General"];
        setFloor(floors[0] || "Ground Floor");
        setArea("");
        setWork("");
        setTrade(trades[0] || "Tiler");
        setCustomTrade("");
        setStatus("Pending");
        setPriority("Medium");
        setNotes("");
        setPhotos([]);
      }
    } else if (!isOpen) {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
      setValidationError(null);
    }
    prevOpenKeyRef.current = openKey;
  }, [isOpen, currentSite, sites, editingItem, trades]);

  if (!isOpen) return null;

  const handleSiteChange = (newSite: string) => {
    setSelectedSite(newSite);
    if (newSite !== "ADD_NEW_SITE") {
      const newSiteUnits = Object.keys(sites[newSite] || {}).filter((u) => !u.startsWith("_"));
      const firstUnit = newSiteUnits[0] || "Unit 1";
      setUnit(firstUnit);

      const firstUnitFloors = sites[newSite]?.[firstUnit]
        ? Object.keys(sites[newSite][firstUnit])
        : ["Ground Floor", "First Floor", "Second Floor", "General"];
      setFloor(firstUnitFloors[0] || "Ground Floor");
    }
  };

  const handleUnitChange = (newUnit: string) => {
    setUnit(newUnit);
    if (newUnit !== "ADD_NEW_UNIT") {
      const uFloors = sites[selectedSite]?.[newUnit]
        ? Object.keys(sites[selectedSite][newUnit])
        : ["Ground Floor", "First Floor", "Second Floor", "General"];
      setFloor(uFloors[0] || "Ground Floor");
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsProcessingPhoto(true);
    try {
      const list = (Array.from(files) as File[]).slice(0, 4);
      const compressed = await Promise.all(list.map((f) => compressImageFile(f, 780, 0.66)));
      setPhotos((prev) => [...prev, ...compressed].slice(0, 4));
    } finally {
      setIsProcessingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = "";
    }
  };

  // Prevent Android/mobile keyboard Enter/Done key on single-line inputs from prematurely submitting or duplicating
  const preventEnterSubmit = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      (e.currentTarget as HTMLInputElement).blur();
    }
  };

  const handleSave = () => {
    if (isSubmittingRef.current || isProcessingPhoto) return;

    const finalSite = selectedSite === "ADD_NEW_SITE" ? customSite.trim() : selectedSite;
    const finalUnit = unit === "ADD_NEW_UNIT" ? customUnit.trim() : unit;
    const finalFloor = floor === "ADD_NEW_FLOOR" ? customFloor.trim() : floor;
    const finalTrade = trade === "Other" ? customTrade.trim() || "General" : trade;

    if (!finalSite) {
      setValidationError("Please enter or select a site name.");
      return;
    }
    if (!finalUnit || !finalFloor) {
      setValidationError("Please enter or select both a unit and a floor.");
      return;
    }
    if (!area.trim()) {
      setValidationError("Please enter the Area / Location.");
      return;
    }
    if (!work.trim()) {
      setValidationError("Please enter the Outstanding Work description.");
      return;
    }

    setValidationError(null);
    isSubmittingRef.current = true;
    setIsSubmitting(true);

    if (isEditMode && editingItem && onSaveEdit) {
      onSaveEdit(editingItem, {
        siteName: finalSite,
        unit: finalUnit,
        floor: finalFloor,
        area: area.trim(),
        work: work.trim(),
        trade: finalTrade,
        status,
        priority,
        notes: notes.trim(),
        photos: photos.length > 0 ? photos : undefined,
      });
    } else {
      onAdd(
        finalSite,
        finalUnit,
        finalFloor,
        area.trim(),
        work.trim(),
        finalTrade,
        status,
        priority,
        notes.trim(),
        photos.length > 0 ? photos : undefined
      );
    }

    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto overscroll-contain flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/60 backdrop-blur-xs touch-pan-y"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[92dvh] sm:max-h-[85vh] flex flex-col sm:my-auto overflow-hidden animate-in fade-in duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Fixed Header */}
        <div className="bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2">
            {isEditMode ? (
              <Pencil className="w-4 h-4 text-[#D4AF37]" />
            ) : (
              <Plus className="w-5 h-5 text-indigo-400" />
            )}
            <h3 className="font-bold text-base sm:text-lg">
              {isEditMode ? "Edit Work Item" : "Add New Work Item"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1.5 rounded-lg transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-4 sm:p-5 space-y-4 text-xs sm:text-sm">
          {validationError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          {/* Site Selector */}
          <div>
            <label className="block font-bold text-slate-800 mb-1 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Building className="w-4 h-4 text-indigo-600" /> Site / Project Name *
              </span>
              <span className="text-[11px] font-normal text-indigo-600">Select or custom</span>
            </label>
            <select
              value={selectedSite}
              onChange={(e) => handleSiteChange(e.target.value)}
              className="w-full p-2.5 bg-indigo-50/60 border border-indigo-200 rounded-xl text-slate-900 font-bold focus:bg-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 min-h-[42px]"
            >
              {siteList.map((s) => (
                <option key={s} value={s}>
                  {s} {s === "Esplanade 6" ? "(6 Units × 3 Floors)" : s === "EGC3" ? "(4 Units × 8 Floors)" : ""}
                </option>
              ))}
              <option value="ADD_NEW_SITE">+ Type New Custom Site Name...</option>
            </select>

            {selectedSite === "ADD_NEW_SITE" && (
              <input
                type="text"
                placeholder="Type site name (e.g. Victoria Island Tower A)"
                value={customSite}
                onChange={(e) => setCustomSite(e.target.value)}
                onKeyDown={preventEnterSubmit}
                className="w-full mt-2 p-2.5 border border-indigo-300 rounded-xl bg-indigo-50/30 text-slate-900 font-semibold focus:outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500/20"
              />
            )}
          </div>

          {/* Unit & Floor */}
          <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200/80">
            <div>
              <label className="block font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-slate-500" /> Unit *
              </label>
              <select
                value={unit}
                onChange={(e) => handleUnitChange(e.target.value)}
                className="w-full p-2 border border-slate-200 rounded-lg bg-white text-slate-900 font-semibold focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 min-h-[40px]"
              >
                {!availableUnits.includes(unit) && unit !== "ADD_NEW_UNIT" && (
                  <option value={unit}>{unit}</option>
                )}
                {availableUnits.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
                <option value="ADD_NEW_UNIT">+ Custom Unit...</option>
              </select>

              {unit === "ADD_NEW_UNIT" && (
                <input
                  type="text"
                  placeholder="e.g. Unit 12 / Suite 4B"
                  value={customUnit}
                  onChange={(e) => setCustomUnit(e.target.value)}
                  onKeyDown={preventEnterSubmit}
                  className="w-full mt-2 p-2 border border-indigo-300 rounded-lg bg-indigo-50/30 text-slate-800 focus:outline-none focus:bg-white"
                />
              )}
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-slate-500" /> Floor *
              </label>
              <select
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
                className="w-full p-2 border border-slate-200 rounded-lg bg-white text-slate-900 font-semibold focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 min-h-[40px]"
              >
                {!unitFloors.includes(floor) && floor !== "ADD_NEW_FLOOR" && (
                  <option value={floor}>{floor}</option>
                )}
                {unitFloors.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
                <option value="ADD_NEW_FLOOR">+ Custom Floor...</option>
              </select>

              {floor === "ADD_NEW_FLOOR" && (
                <input
                  type="text"
                  placeholder="e.g. 3rd Floor / Mezzanine"
                  value={customFloor}
                  onChange={(e) => setCustomFloor(e.target.value)}
                  onKeyDown={preventEnterSubmit}
                  className="w-full mt-2 p-2 border border-indigo-300 rounded-lg bg-indigo-50/30 text-slate-800 focus:outline-none focus:bg-white"
                />
              )}
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Area / Location *</label>
            <input
              type="text"
              placeholder="e.g. Guest Toilet, Kitchen Entrance, Balcony"
              value={area}
              onChange={(e) => {
                setArea(e.target.value);
                if (validationError) setValidationError(null);
              }}
              onKeyDown={preventEnterSubmit}
              className="w-full p-2.5 border border-slate-200 rounded-xl bg-slate-50/80 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 min-h-[42px]"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Outstanding Work *</label>
            <textarea
              rows={3}
              placeholder="Describe work item required..."
              value={work}
              onChange={(e) => {
                setWork(e.target.value);
                if (validationError) setValidationError(null);
              }}
              className="w-full p-2.5 border border-slate-200 rounded-xl bg-slate-50/80 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Trade / Artisan</label>
              <select
                value={trade}
                onChange={(e) => setTrade(e.target.value)}
                className="w-full p-2 border border-slate-200 rounded-xl bg-slate-50/80 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 min-h-[40px]"
              >
                {trades.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
                <option value="Other">Other (Custom)</option>
              </select>

              {trade === "Other" && (
                <input
                  type="text"
                  placeholder="Specify trade..."
                  value={customTrade}
                  onChange={(e) => setCustomTrade(e.target.value)}
                  onKeyDown={preventEnterSubmit}
                  className="w-full mt-2 p-2 border border-slate-200 rounded-xl bg-slate-50/80 focus:bg-white"
                />
              )}
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as WorkPriority)}
                className="w-full p-2 border border-slate-200 rounded-xl bg-slate-50/80 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 min-h-[40px]"
              >
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
                <option value="Critical">Critical</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as WorkStatus)}
                className="w-full p-2 border border-slate-200 rounded-xl bg-slate-50/80 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 min-h-[40px]"
              >
                <option value="Pending">Pending</option>
                <option value="In Progress">In Progress</option>
                <option value="Completed">Completed</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Notes / Specs</label>
              <input
                type="text"
                placeholder="Optional notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                onKeyDown={preventEnterSubmit}
                className="w-full p-2 border border-slate-200 rounded-xl bg-slate-50/80 focus:bg-white min-h-[40px]"
              />
            </div>
          </div>

          {/* Attach Task Photos */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-700 flex items-center gap-1.5 text-xs">
                <Camera className="w-4 h-4 text-indigo-600" />
                <span>Task Pictures ({photos.length}/4)</span>
              </span>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 cursor-pointer min-h-[36px]">
                <Upload className="w-3.5 h-3.5 text-indigo-600" />
                <span>{isProcessingPhoto ? "Processing..." : "Take / Upload Photo"}</span>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
            </div>

            {photos.length > 0 && (
              <div className="grid grid-cols-4 gap-2">
                {photos.map((p, idx) => (
                  <div
                    key={idx}
                    className="relative aspect-square rounded-lg overflow-hidden border border-slate-200 bg-white"
                  >
                    <img
                      src={p}
                      alt={`Task attachment ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-1 right-1 p-1 bg-rose-600 text-white rounded-md cursor-pointer"
                      title="Remove photo"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Sticky Modal Footer */}
        <div className="bg-white px-4 sm:px-5 py-3 border-t border-slate-200 flex items-center justify-end gap-2.5 shrink-0 pb-5 sm:pb-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-semibold transition-colors cursor-pointer min-h-[44px]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSubmitting || isProcessingPhoto}
            className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 text-white rounded-xl font-bold shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 min-h-[44px]"
          >
            {isEditMode ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>
              {isSubmitting
                ? isEditMode
                  ? "Saving..."
                  : "Adding..."
                : isEditMode
                ? "Save Changes"
                : "Add Work Item"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
