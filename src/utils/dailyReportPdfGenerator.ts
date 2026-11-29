import jsPDF from "jspdf";
import { DailyReportRecord } from "../types";

const NAVY = [7, 29, 73] as const;
const GOLD = [212, 175, 55] as const;
const SLATE_900 = [15, 23, 42] as const;
const SLATE_600 = [71, 85, 105] as const;
const SLATE_200 = [226, 232, 240] as const;
const SLATE_50 = [248, 250, 252] as const;

export async function generateSimpleDailyReportPdf(report: DailyReportRecord): Promise<void> {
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

  // Header Banner
  doc.setFillColor(...NAVY);
  doc.roundedRect(margin, y, contentWidth, 28, 3, 3, "F");
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.7);
  doc.line(margin + 4, y + 23.5, margin + contentWidth - 4, y + 23.5);

  doc.setTextColor(...GOLD);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text("DAILY SITE PROGRESS REPORT", margin + 6, y + 7.5);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.text(`${report.siteName} — Daily Report`, margin + 6, y + 15);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `Date: ${report.date}   |   Prepared By: ${report.preparedBy || "Site Supervisor"}`,
    margin + 6,
    y + 21
  );

  y += 33;

  // Overview Summary Boxes (Weather, Workers, Activities Count, Photos Count)
  const doneCount = report.entries.filter((e) => e.status === "Done").length;
  const stats = [
    { label: "WEATHER", val: report.weather },
    { label: "WORKERS ON SITE", val: String(report.totalWorkers || 0) },
    { label: "ACTIVITIES LOGGED", val: `${report.entries.length} (${doneCount} Done)` },
    { label: "SITE PHOTOS", val: String(report.photos?.length || 0) },
  ];

  const boxW = (contentWidth - 9) / 4;
  stats.forEach((st, idx) => {
    const bx = margin + idx * (boxW + 3);
    doc.setFillColor(...SLATE_50);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.3);
    doc.roundedRect(bx, y, boxW, 15, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(...SLATE_600);
    doc.text(st.label, bx + 4, y + 5);
    doc.setFontSize(11);
    doc.setTextColor(...SLATE_900);
    doc.text(st.val, bx + 4, y + 11.5);
  });

  y += 20;

  // Section 1: Activities / Work Done Today
  ensureSpace(22);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...NAVY);
  doc.text("1. Work Done & Activities Today", margin, y);
  y += 4;

  // Table header
  doc.setFillColor(...NAVY);
  doc.rect(margin, y, contentWidth, 8, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text("#", margin + 3, y + 5.3);
  doc.text("LOCATION / UNIT", margin + 10, y + 5.3);
  doc.text("ACTIVITY / WORK CARRIED OUT", margin + 52, y + 5.3);
  doc.text("TRADE", margin + 135, y + 5.3);
  doc.text("STATUS", margin + 165, y + 5.3);
  y += 8;

  if (report.entries.length === 0) {
    doc.setDrawColor(...SLATE_200);
    doc.rect(margin, y, contentWidth, 10);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_600);
    doc.text("No site activities recorded for this date.", margin + 4, y + 6.5);
    y += 10;
  } else {
    report.entries.forEach((entry, idx) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      const locLines = doc.splitTextToSize(entry.location || "General", 38);
      const descLines = doc.splitTextToSize(entry.description || "-", 80);
      const maxLines = Math.max(locLines.length, descLines.length);
      const rowH = Math.max(8.5, maxLines * 4.3 + 4);

      ensureSpace(rowH);

      if (idx % 2 === 1) {
        doc.setFillColor(...SLATE_50);
        doc.rect(margin, y, contentWidth, rowH, "F");
      }
      doc.setDrawColor(...SLATE_200);
      doc.rect(margin, y, contentWidth, rowH, "S");

      doc.setFont("helvetica", "bold");
      doc.setTextColor(...SLATE_600);
      doc.text(String(idx + 1), margin + 3, y + 5.2);

      doc.setFont("helvetica", "bold");
      doc.setTextColor(...SLATE_900);
      doc.text(locLines, margin + 10, y + 5.2);

      doc.setFont("helvetica", "normal");
      doc.text(descLines, margin + 52, y + 5.2);

      doc.setTextColor(...SLATE_600);
      doc.text((entry.trade || "General").slice(0, 16), margin + 135, y + 5.2);

      doc.setFont("helvetica", "bold");
      if (entry.status === "Done") doc.setTextColor(21, 128, 61);
      else if (entry.status === "Blocked") doc.setTextColor(185, 28, 28);
      else doc.setTextColor(180, 83, 9);
      doc.text(entry.status.toUpperCase(), margin + 165, y + 5.2);

      y += rowH;
    });
  }

  y += 7;

  // Section 2: Challenges & Next Day Plan (Side-by-Side)
  const colW = (contentWidth - 4) / 2;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  const chalLines = doc.splitTextToSize(
    report.challenges?.trim() || "No critical challenges or delays reported today.",
    colW - 6
  );
  const planLines = doc.splitTextToSize(
    report.nextDayPlan?.trim() || "Continue scheduled site close-out works.",
    colW - 6
  );
  const boxHeight = Math.max(24, Math.max(chalLines.length, planLines.length) * 4.5 + 14);
  ensureSpace(boxHeight + 6);

  // Challenges Card
  doc.setFillColor(255, 241, 242);
  doc.setDrawColor(254, 205, 211);
  doc.roundedRect(margin, y, colW, boxHeight, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(159, 18, 57);
  doc.text("2. Challenges / Delays / Needs", margin + 3.5, y + 6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_900);
  doc.text(chalLines, margin + 3.5, y + 11.5);

  // Next Day Plan Card
  const rightX = margin + colW + 4;
  doc.setFillColor(238, 242, 255);
  doc.setDrawColor(199, 210, 254);
  doc.roundedRect(rightX, y, colW, boxHeight, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...NAVY);
  doc.text("3. Plan for Next Working Day", rightX + 3.5, y + 6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_900);
  doc.text(planLines, rightX + 3.5, y + 11.5);

  y += boxHeight + 7;

  // Section 3: Site Photos
  const validPhotos = (report.photos || []).filter(Boolean);
  if (validPhotos.length > 0) {
    ensureSpace(16);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...NAVY);
    doc.text(`4. Daily Site Progress Photos (${validPhotos.length})`, margin, y);
    y += 5;

    const imgColW = validPhotos.length === 1 ? 130 : (contentWidth - 4) / 2;
    const maxImgH = validPhotos.length === 1 ? 75 : 58;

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
          h = 45;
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
  ensureSpace(24);
  y += 6;
  doc.setDrawColor(...SLATE_200);
  doc.line(margin, y, margin + contentWidth, y);
  y += 6;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_600);
  doc.text(`Prepared By: ${report.preparedBy || "________________"}`, margin, y);
  doc.text("Site Supervisor Sign-Off: _____________________", pageWidth - margin, y, {
    align: "right",
  });

  // Page numbers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(130, 140, 155);
    doc.text(
      `GMH Daily Site Report · ${report.siteName} · ${report.date}`,
      margin,
      pageHeight - 8
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 8, {
      align: "right",
    });
  }

  const safeSite = report.siteName.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 30);
  doc.save(`Daily_Report_${safeSite}_${report.date}.pdf`);
}
