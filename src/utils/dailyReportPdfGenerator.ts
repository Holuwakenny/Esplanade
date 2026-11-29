import jsPDF from "jspdf";
import { DailyReportRecord, ReportPeriodType, SitesMap, WorkItem } from "../types";
import { formatDateDisplay, isItemInReportPeriod } from "./dateUtils";
import { getSitePlans } from "../lib/plansUtils";

const NAVY = [11, 21, 40] as const;
const GOLD = [212, 175, 55] as const;
const SLATE_900 = [15, 23, 42] as const;
const SLATE_600 = [71, 85, 105] as const;
const SLATE_200 = [226, 232, 240] as const;
const SLATE_50 = [248, 250, 252] as const;

export interface IntegratedReportPdfOptions {
  report: DailyReportRecord;
  sitesData?: SitesMap;
  period?: ReportPeriodType;
  includedSites?: string[];
  includeScopeSummary?: boolean;
  includePlans?: boolean;
}

export async function generateSimpleDailyReportPdf(
  input: DailyReportRecord | IntegratedReportPdfOptions
): Promise<void> {
  const opts: IntegratedReportPdfOptions =
    "report" in input ? input : { report: input };

  const report = opts.report;
  const period: ReportPeriodType = opts.period || report.reportPeriod || "daily";
  const includedSites =
    opts.includedSites && opts.includedSites.length > 0
      ? opts.includedSites
      : report.selectedSites && report.selectedSites.length > 0
      ? report.selectedSites
      : [report.siteName];

  const includeScopeSummary =
    opts.includeScopeSummary !== undefined
      ? opts.includeScopeSummary
      : report.includeScopeSummary !== false;

  const includePlans =
    opts.includePlans !== undefined ? opts.includePlans : report.includePlans !== false;

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 16) {
      doc.addPage();
      y = margin;
    }
  };

  // Compute scope metrics across selected sites if sitesData is provided
  const siteStatsRows: Array<{
    siteName: string;
    total: number;
    completed: number;
    inProgress: number;
    pending: number;
    pct: number;
  }> = [];

  const tradeMap: Record<string, { total: number; completed: number; pending: number }> = {};
  let scopeTotal = 0;
  let scopeCompleted = 0;
  let scopeInProgress = 0;

  if (opts.sitesData) {
    includedSites.forEach((sName) => {
      const sObj = opts.sitesData?.[sName] || {};
      let sTotal = 0;
      let sCompleted = 0;
      let sInProgress = 0;
      let sPending = 0;

      Object.entries(sObj).forEach(([uName, floors]) => {
        if (uName.startsWith("_")) return;
        Object.entries(floors || {}).forEach(([, items]) => {
          (items as WorkItem[]).forEach((item) => {
            if (isItemInReportPeriod(item.updatedAt, period, report.date)) {
              sTotal++;
              scopeTotal++;
              if (item.status === "Completed") {
                sCompleted++;
                scopeCompleted++;
              } else if (item.status === "In Progress") {
                sInProgress++;
                scopeInProgress++;
              } else {
                sPending++;
              }

              const trade = item.trade || "General";
              if (!tradeMap[trade]) tradeMap[trade] = { total: 0, completed: 0, pending: 0 };
              tradeMap[trade].total++;
              if (item.status === "Completed") tradeMap[trade].completed++;
              else tradeMap[trade].pending++;
            }
          });
        });
      });

      siteStatsRows.push({
        siteName: sName,
        total: sTotal,
        completed: sCompleted,
        inProgress: sInProgress,
        pending: sPending,
        pct: sTotal > 0 ? Math.round((sCompleted / sTotal) * 100) : 0,
      });
    });
  }

  const periodLabel =
    period === "weekly"
      ? "WEEKLY SITE PROGRESS REPORT"
      : period === "monthly"
      ? "MONTHLY SITE PROGRESS REPORT"
      : "DAILY SITE PROGRESS REPORT";

  const siteTitle =
    includedSites.length === 1
      ? includedSites[0]
      : `${includedSites.length} Sites (${includedSites.slice(0, 2).join(", ")}${
          includedSites.length > 2 ? "..." : ""
        })`;

  const totalTaskPhotos = report.entries.reduce(
    (sum, e) => sum + (e.photos?.filter(Boolean).length || 0),
    0
  );
  const totalGeneralPhotos = (report.photos || []).filter(Boolean).length;
  const totalPhotosCount = totalTaskPhotos + totalGeneralPhotos;

  // Header Banner
  doc.setFillColor(...NAVY);
  doc.roundedRect(margin, y, contentWidth, 29, 2.5, 2.5, "F");
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.7);
  doc.line(margin + 4, y + 24.5, margin + contentWidth - 4, y + 24.5);

  doc.setTextColor(...GOLD);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text(`GMH LUXURY · ${periodLabel}`, margin + 6, y + 7.5);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14.5);
  doc.text(siteTitle, margin + 6, y + 15);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `Date: ${formatDateDisplay(report.date)} (${report.date})   |   Prepared By: ${
      report.preparedBy || "Site Coordinator"
    }`,
    margin + 6,
    y + 21.5
  );

  y += 34;

  // Overview KPI Summary Row (5 compact crisp boxes)
  const doneEntries = report.entries.filter((e) => e.status === "Done").length;
  const scopePct = scopeTotal > 0 ? Math.round((scopeCompleted / scopeTotal) * 100) : 0;

  const stats = [
    { label: "WEATHER", val: report.weather },
    { label: "WORKERS", val: String(report.totalWorkers || 0) },
    { label: "TASKS LOGGED", val: `${report.entries.length} (${doneEntries} Done)` },
    {
      label: scopeTotal > 0 ? "PERIOD COMPLETION" : "ATTACHED PHOTOS",
      val: scopeTotal > 0 ? `${scopePct}% (${scopeCompleted}/${scopeTotal})` : String(totalPhotosCount),
    },
    { label: "TOTAL PHOTOS", val: String(totalPhotosCount) },
  ];

  const boxW = (contentWidth - 12) / 5;
  stats.forEach((st, idx) => {
    const bx = margin + idx * (boxW + 3);
    doc.setFillColor(...SLATE_50);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.3);
    doc.roundedRect(bx, y, boxW, 15, 1.8, 1.8, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(...SLATE_600);
    doc.text(st.label, bx + 3, y + 5);
    doc.setFontSize(9.5);
    doc.setTextColor(...SLATE_900);
    doc.text(st.val, bx + 3, y + 11.5);
  });

  y += 20;

  // Optional Section: Integrated Site & Trade Scope Matrix
  if (includeScopeSummary && siteStatsRows.some((r) => r.total > 0)) {
    ensureSpace(26);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...NAVY);
    doc.text(
      `1. ${period.charAt(0).toUpperCase() + period.slice(1)} Site & Trade Progress Summary`,
      margin,
      y
    );
    y += 4;

    // Site matrix header
    doc.setFillColor(...NAVY);
    doc.rect(margin, y, contentWidth, 7.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    doc.text("SITE / PROJECT", margin + 3, y + 5);
    doc.text("TOTAL", margin + 96, y + 5);
    doc.text("COMPLETED", margin + 116, y + 5);
    doc.text("IN PROGRESS", margin + 142, y + 5);
    doc.text("COMPLETION RATE", margin + 168, y + 5);
    y += 7.5;

    siteStatsRows
      .filter((r) => r.total > 0)
      .forEach((row, idx) => {
        ensureSpace(7.5);
        if (idx % 2 === 1) {
          doc.setFillColor(...SLATE_50);
          doc.rect(margin, y, contentWidth, 7.5, "F");
        }
        doc.setDrawColor(...SLATE_200);
        doc.rect(margin, y, contentWidth, 7.5, "S");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(...SLATE_900);
        doc.text(row.siteName.slice(0, 44), margin + 3, y + 5);
        doc.setFont("helvetica", "normal");
        doc.text(String(row.total), margin + 98, y + 5);
        doc.setTextColor(21, 128, 61);
        doc.text(String(row.completed), margin + 122, y + 5);
        doc.setTextColor(180, 83, 9);
        doc.text(String(row.inProgress), margin + 148, y + 5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(...SLATE_900);
        doc.text(`${row.pct}%`, margin + 174, y + 5);
        y += 7.5;
      });

    // Concise Trade summary line
    const topTrades = Object.entries(tradeMap)
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, 8);

    if (topTrades.length > 0) {
      ensureSpace(12);
      y += 3;
      const tradeSummaryText = topTrades
        .map(([tr, st]) => `${tr}: ${st.completed}/${st.total} done`)
        .join("   ·   ");
      const trLines = doc.splitTextToSize(`Trade Breakdown: ${tradeSummaryText}`, contentWidth - 6);
      const boxH = Math.max(8, trLines.length * 4 + 4);
      doc.setFillColor(...SLATE_50);
      doc.setDrawColor(...SLATE_200);
      doc.roundedRect(margin, y, contentWidth, boxH, 1.5, 1.5, "FD");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.8);
      doc.setTextColor(...SLATE_600);
      doc.text(trLines, margin + 3, y + 5);
      y += boxH + 4;
    } else {
      y += 4;
    }
  }

  // Section 2: Task-by-Task Activity Log WITH Pictures Embedded Directly Under Each Task
  const sectionNum = includeScopeSummary && siteStatsRows.some((r) => r.total > 0) ? 2 : 1;
  ensureSpace(18);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...NAVY);
  doc.text(
    `${sectionNum}. Recorded Tasks & Activities with Photographic Evidence (${report.entries.length})`,
    margin,
    y
  );
  y += 4;

  if (report.entries.length === 0) {
    doc.setDrawColor(...SLATE_200);
    doc.rect(margin, y, contentWidth, 10);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_600);
    doc.text("No tasks or activities recorded for this period.", margin + 4, y + 6.5);
    y += 12;
  } else {
    report.entries.forEach((entry, idx) => {
      const taskPhotos = (entry.photos || []).filter(Boolean);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      const headerText = `${String(idx + 1).padStart(2, "0")}. ${entry.location || "General Area"}  (${
        entry.trade || "General"
      })`;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      const descLines = doc.splitTextToSize(entry.description || "-", contentWidth - 36);

      const textBlockHeight = Math.max(13, 8 + descLines.length * 4.2);

      // Pre-compute photo row height if task has attached photos
      const photoDims: Array<{ dataUrl: string; w: number; h: number }> = [];
      if (taskPhotos.length > 0) {
        const cols = Math.min(3, taskPhotos.length);
        const gap = 3;
        const maxCellW =
          taskPhotos.length === 1
            ? 84
            : taskPhotos.length === 2
            ? (contentWidth - 8 - gap) / 2
            : (contentWidth - 8 - gap * 2) / 3;
        const maxCellH = taskPhotos.length === 1 ? 52 : 42;

        taskPhotos.slice(0, 3).forEach((dataUrl) => {
          let w = maxCellW;
          let h = maxCellH;
          try {
            const props = doc.getImageProperties(dataUrl);
            if (props && props.width && props.height) {
              const ratio = props.width / props.height;
              w = maxCellW;
              h = maxCellW / ratio;
              if (h > maxCellH) {
                h = maxCellH;
                w = maxCellH * ratio;
              }
            }
          } catch {
            w = maxCellW;
            h = 36;
          }
          photoDims.push({ dataUrl, w, h });
        });
        void cols;
      }

      const maxPhotoH = photoDims.length > 0 ? Math.max(...photoDims.map((d) => d.h)) + 4 : 0;
      const cardHeight = textBlockHeight + maxPhotoH + (photoDims.length > 0 ? 3 : 2);

      ensureSpace(cardHeight + 2);

      // Card container
      doc.setFillColor(idx % 2 === 1 ? 249 : 255, idx % 2 === 1 ? 250 : 255, idx % 2 === 1 ? 252 : 255);
      doc.setDrawColor(...SLATE_200);
      doc.setLineWidth(0.3);
      doc.roundedRect(margin, y, contentWidth, cardHeight, 1.8, 1.8, "FD");

      // Task Title + Status pill on top right
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...SLATE_900);
      doc.text(headerText.slice(0, 88), margin + 3.5, y + 5.5);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.8);
      if (entry.status === "Done") doc.setTextColor(21, 128, 61);
      else if (entry.status === "Blocked") doc.setTextColor(185, 28, 28);
      else doc.setTextColor(180, 83, 9);
      doc.text(entry.status.toUpperCase(), pageWidth - margin - 3.5, y + 5.5, {
        align: "right",
      });

      // Description
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.4);
      doc.setTextColor(...SLATE_600);
      doc.text(descLines, margin + 3.5, y + 10.5);

      // Render task's attached photos right inside the task card
      if (photoDims.length > 0) {
        const photoY = y + textBlockHeight + 1;
        let cursorX = margin + 3.5;
        photoDims.forEach((pd, pIdx) => {
          try {
            doc.setFillColor(241, 245, 249);
            doc.setDrawColor(...SLATE_200);
            doc.rect(cursorX, photoY, pd.w, pd.h, "FD");
            doc.addImage(pd.dataUrl, "JPEG", cursorX, photoY, pd.w, pd.h, undefined, "FAST");
          } catch {
            // ignore corrupted photo frame
          }
          cursorX += pd.w + 3;
          void pIdx;
        });
      }

      y += cardHeight + 2.5;
    });
  }

  y += 4;

  // Section 3: Challenges / Action Plans & Next Working Day Plan (Side-by-Side)
  let actionIssuesText = "";
  let actionNextPlanText = "";
  if (includePlans && opts.sitesData) {
    const issueLines: string[] = [];
    const planItemsLines: string[] = [];
    includedSites.forEach((sName) => {
      const plans = getSitePlans(opts.sitesData!, sName);
      plans.issuesAndChallenges
        .filter((p) => p.status !== "Resolved" && p.status !== "Completed")
        .slice(0, 4)
        .forEach((p) => issueLines.push(`• [${sName}] ${p.title}`));
      plans.nextDayPlan
        .filter((p) => p.status !== "Completed" && p.status !== "Resolved")
        .slice(0, 4)
        .forEach((p) => planItemsLines.push(`• [${sName}] ${p.title}`));
    });
    if (issueLines.length > 0) actionIssuesText = `\n\nOpen Site Issues:\n${issueLines.join("\n")}`;
    if (planItemsLines.length > 0) actionNextPlanText = `\n\nScheduled Targets:\n${planItemsLines.join("\n")}`;
  }

  const colW = (contentWidth - 4) / 2;
  const chalText =
    (report.challenges?.trim() || "No critical delays or blockers logged.") + actionIssuesText;
  const planText =
    (report.nextDayPlan?.trim() || "Continue scheduled close-out activities.") + actionNextPlanText;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  const chalLines = doc.splitTextToSize(chalText, colW - 7);
  const planLines = doc.splitTextToSize(planText, colW - 7);
  const boxHeight = Math.max(24, Math.max(chalLines.length, planLines.length) * 4.2 + 13);
  ensureSpace(boxHeight + 6);

  // Challenges Card
  doc.setFillColor(255, 241, 242);
  doc.setDrawColor(254, 205, 211);
  doc.roundedRect(margin, y, colW, boxHeight, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.8);
  doc.setTextColor(159, 18, 57);
  doc.text("Challenges / Delays / Material Needs", margin + 3.5, y + 5.8);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...SLATE_900);
  doc.text(chalLines, margin + 3.5, y + 11);

  // Next Day Plan Card
  const rightX = margin + colW + 4;
  doc.setFillColor(238, 242, 255);
  doc.setDrawColor(199, 210, 254);
  doc.roundedRect(rightX, y, colW, boxHeight, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.8);
  doc.setTextColor(...NAVY);
  doc.text("Plan for Next Working Day / Period", rightX + 3.5, y + 5.8);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...SLATE_900);
  doc.text(planLines, rightX + 3.5, y + 11);

  y += boxHeight + 7;

  // Section 4: General Site Progress Photos (if uploaded separately from task rows)
  const validPhotos = (report.photos || []).filter(Boolean);
  if (validPhotos.length > 0) {
    ensureSpace(16);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...NAVY);
    doc.text(`Additional Site Overview Photos (${validPhotos.length})`, margin, y);
    y += 5;

    const imgColW = validPhotos.length === 1 ? 128 : (contentWidth - 4) / 2;
    const maxImgH = validPhotos.length === 1 ? 74 : 56;

    for (let i = 0; i < validPhotos.length; i += 2) {
      const pair = validPhotos.slice(i, i + 2);
      const dims = pair.map((dataUrl) => {
        let w = imgColW;
        let h = maxImgH;
        try {
          const props = doc.getImageProperties(dataUrl);
          if (props && props.width && props.height) {
            const ratio = props.width / props.height;
            w = imgColW;
            h = imgColW / ratio;
            if (h > maxImgH) {
              h = maxImgH;
              w = maxImgH * ratio;
            }
          }
        } catch {
          w = imgColW;
          h = 44;
        }
        return { dataUrl, w, h };
      });

      const rowH = Math.max(...dims.map((d) => d.h)) + 8;
      ensureSpace(rowH);

      dims.forEach((d, cIdx) => {
        const px = margin + cIdx * (imgColW + 4);
        const cap = report.photoCaptions?.[i + cIdx] || `Site Photo #${i + cIdx + 1}`;
        try {
          doc.setFillColor(...SLATE_50);
          doc.setDrawColor(...SLATE_200);
          doc.rect(px, y, d.w, d.h, "FD");
          doc.addImage(d.dataUrl, "JPEG", px, y, d.w, d.h, undefined, "FAST");
        } catch {
          // skip
        }
        doc.setFont("helvetica", "italic");
        doc.setFontSize(7.5);
        doc.setTextColor(...SLATE_600);
        doc.text(cap.slice(0, 50), px, y + d.h + 4);
      });

      y += rowH;
    }
  }

  // Sign-off Strip
  ensureSpace(22);
  y += 5;
  doc.setDrawColor(...SLATE_200);
  doc.line(margin, y, margin + contentWidth, y);
  y += 6;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_600);
  doc.text(`Prepared By: ${report.preparedBy || "________________"}`, margin, y);
  doc.text("Project Director Sign-Off: _____________________", pageWidth - margin, y, {
    align: "right",
  });

  // Page numbers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(130, 140, 155);
    doc.text(
      `GMH ${period.toUpperCase()} Report · ${siteTitle} · ${report.date}`,
      margin,
      pageHeight - 8
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 8, {
      align: "right",
    });
  }

  const safeSite = includedSites[0].replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 28);
  doc.save(`GMH_${period.toUpperCase()}_Report_${safeSite}_${report.date}.pdf`);
}
