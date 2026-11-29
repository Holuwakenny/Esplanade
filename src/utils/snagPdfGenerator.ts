import jsPDF from "jspdf";
import { SnagItem } from "../types";

export interface SnagPdfOptions {
  title: string;
  siteLabel: string;
  preparedBy: string;
  snags: SnagItem[];
  includeResolved: boolean;
}

const NAVY = [7, 29, 73] as const; // #071D49
const GOLD = [212, 175, 55] as const; // #D4AF37
const SLATE_900 = [15, 23, 42] as const;
const SLATE_600 = [71, 85, 105] as const;
const SLATE_200 = [226, 232, 240] as const;
const SLATE_50 = [248, 250, 252] as const;

function getSeverityColor(sev: SnagItem["severity"]): [number, number, number] {
  switch (sev) {
    case "Critical":
      return [185, 28, 28]; // crimson
    case "High":
      return [180, 83, 9]; // amber dark
    case "Medium":
      return [3, 105, 161]; // sky dark
    default:
      return [71, 85, 105];
  }
}

function getStatusColor(status: SnagItem["status"]): [number, number, number] {
  switch (status) {
    case "Resolved":
      return [21, 128, 61];
    case "In Progress":
      return [180, 83, 9];
    default:
      return [185, 28, 28];
  }
}

export async function generateSnagsPdfReport(options: SnagPdfOptions): Promise<void> {
  const { title, siteLabel, preparedBy, snags, includeResolved } = options;
  const filteredSnags = includeResolved
    ? snags
    : snags.filter((s) => s.status !== "Resolved");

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

  const drawPageFooter = (pageNum: number, totalPages: number) => {
    doc.setFontSize(8);
    doc.setTextColor(120, 130, 145);
    doc.text(
      `GMH Snag Inspection Report · ${siteLabel} · Generated ${new Date().toLocaleDateString()}`,
      margin,
      pageHeight - 8
    );
    doc.text(`Page ${pageNum} of ${totalPages}`, pageWidth - margin, pageHeight - 8, {
      align: "right",
    });
  };

  // Cover Header Banner
  doc.setFillColor(...NAVY);
  doc.roundedRect(margin, y, contentWidth, 30, 3, 3, "F");
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.7);
  doc.line(margin + 4, y + 25, margin + contentWidth - 4, y + 25);

  doc.setTextColor(212, 175, 55);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text("SITE INSPECTION & SNAG RECORD", margin + 6, y + 8);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.text(title.slice(0, 62), margin + 6, y + 16);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `Site: ${siteLabel}   |   Inspector: ${preparedBy || "Site Engineer"}   |   Date: ${new Date().toLocaleDateString()}`,
    margin + 6,
    y + 22
  );

  y += 34;

  // KPI Summary Strip
  const total = filteredSnags.length;
  const openCount = filteredSnags.filter((s) => s.status === "Open").length;
  const progressCount = filteredSnags.filter((s) => s.status === "In Progress").length;
  const resolvedCount = filteredSnags.filter((s) => s.status === "Resolved").length;
  const photoTotal = filteredSnags.reduce((acc, s) => acc + (s.photos?.length || 0), 0);

  const boxWidth = (contentWidth - 9) / 4;
  const stats = [
    { label: "TOTAL SNAGS", val: String(total), color: SLATE_900 },
    { label: "OPEN / ACTION", val: String(openCount), color: [185, 28, 28] as const },
    { label: "IN PROGRESS", val: String(progressCount), color: [180, 83, 9] as const },
    { label: "PHOTOS / RESOLVED", val: `${photoTotal} / ${resolvedCount}`, color: [21, 128, 61] as const },
  ];

  stats.forEach((st, idx) => {
    const bx = margin + idx * (boxWidth + 3);
    doc.setFillColor(...SLATE_50);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.3);
    doc.roundedRect(bx, y, boxWidth, 16, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(...SLATE_600);
    doc.text(st.label, bx + 4, y + 5.5);
    doc.setFontSize(12);
    doc.setTextColor(st.color[0], st.color[1], st.color[2]);
    doc.text(st.val, bx + 4, y + 12.5);
  });

  y += 22;

  if (filteredSnags.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(...SLATE_600);
    doc.text("No snag records match the selected export criteria.", margin, y + 10);
  }

  for (let i = 0; i < filteredSnags.length; i++) {
    const snag = filteredSnags[i];
    const photos = Array.isArray(snag.photos) ? snag.photos.filter(Boolean) : [];

    // Estimate height needed for text block
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    const descLines = doc.splitTextToSize(snag.description || "No description", contentWidth - 10);
    const notesLines = snag.notes
      ? doc.splitTextToSize(`Notes: ${snag.notes}`, contentWidth - 10)
      : [];

    const textBlockHeight = 20 + descLines.length * 4.8 + (notesLines.length > 0 ? notesLines.length * 4.2 + 2 : 0);

    // Compute photos grid height (max 2 per row, aspect ratio preserved)
    const photoRows: Array<Array<{ dataUrl: string; caption?: string; w: number; h: number }>> = [];
    if (photos.length > 0) {
      const colW = photos.length === 1 ? Math.min(contentWidth - 10, 125) : (contentWidth - 14) / 2;
      const maxH = photos.length === 1 ? 68 : 54;

      let currentRow: Array<{ dataUrl: string; caption?: string; w: number; h: number }> = [];
      for (let pIdx = 0; pIdx < photos.length; pIdx++) {
        const dataUrl = photos[pIdx];
        const caption = snag.photoCaptions?.[pIdx];
        let drawW = colW;
        let drawH = maxH;
        try {
          const props = doc.getImageProperties(dataUrl);
          if (props && props.width && props.height) {
            const ratio = props.width / props.height;
            drawW = colW;
            drawH = colW / ratio;
            if (drawH > maxH) {
              drawH = maxH;
              drawW = maxH * ratio;
            }
          }
        } catch {
          drawW = colW;
          drawH = 44;
        }
        currentRow.push({ dataUrl, caption, w: drawW, h: drawH });
        if (currentRow.length === 2 || pIdx === photos.length - 1) {
          photoRows.push(currentRow);
          currentRow = [];
        }
      }
    }

    const totalPhotosHeight = photoRows.reduce((sum, row) => {
      const rowMaxH = Math.max(...row.map((r) => r.h));
      const hasCap = row.some((r) => r.caption && r.caption.trim());
      return sum + rowMaxH + (hasCap ? 6 : 3);
    }, 0);

    const cardHeight = textBlockHeight + (totalPhotosHeight > 0 ? totalPhotosHeight + 4 : 4);

    // Add page break if card doesn't fit cleanly on remaining page space
    if (y + cardHeight > pageHeight - 16) {
      doc.addPage();
      y = margin;
    }

    // Card Background & Hairline Border
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.35);
    doc.roundedRect(margin, y, contentWidth, cardHeight, 2.5, 2.5, "FD");

    // Card Top Strip
    doc.setFillColor(...SLATE_50);
    doc.roundedRect(margin, y, contentWidth, 10, 2.5, 2.5, "F");
    doc.setDrawColor(...SLATE_200);
    doc.line(margin, y + 10, margin + contentWidth, y + 10);

    // Snag Code & Location
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...NAVY);
    doc.text(snag.snagCode || `SNG-${String(i + 1).padStart(3, "0")}`, margin + 4, y + 6.5);

    const locationText = [snag.siteName, snag.unitName, snag.floorName, snag.area]
      .filter(Boolean)
      .join(" · ");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_600);
    doc.text(locationText.slice(0, 64), margin + 26, y + 6.5);

    // Severity & Status on Right
    const sevColor = getSeverityColor(snag.severity);
    const statColor = getStatusColor(snag.status);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(sevColor[0], sevColor[1], sevColor[2]);
    doc.text(snag.severity.toUpperCase(), margin + contentWidth - 36, y + 6.5, { align: "right" });

    doc.setTextColor(statColor[0], statColor[1], statColor[2]);
    doc.text(snag.status.toUpperCase(), margin + contentWidth - 4, y + 6.5, { align: "right" });

    // Metadata Line (Trade · Assignee · Recorded Date)
    let curY = y + 15;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_600);
    const metaLine = [
      `Trade: ${snag.trade || "General"}`,
      snag.assignedTo ? `Assigned: ${snag.assignedTo}` : null,
      `Logged: ${new Date(snag.createdAt).toLocaleDateString()}`,
    ]
      .filter(Boolean)
      .join("   |   ");
    doc.text(metaLine, margin + 4, curY);
    curY += 5;

    // Description
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.8);
    doc.setTextColor(...SLATE_900);
    doc.text(descLines, margin + 4, curY);
    curY += descLines.length * 4.8;

    // Notes
    if (notesLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(...SLATE_600);
      doc.text(notesLines, margin + 4, curY + 1);
      curY += notesLines.length * 4.2 + 2;
    }

    // Photos Grid
    if (photoRows.length > 0) {
      curY += 2;
      const colW = photos.length === 1 ? Math.min(contentWidth - 10, 125) : (contentWidth - 14) / 2;

      for (const row of photoRows) {
        const rowMaxH = Math.max(...row.map((r) => r.h));
        row.forEach((cell, colIdx) => {
          const cellX =
            photos.length === 1
              ? margin + 4
              : margin + 4 + colIdx * (colW + 4);
          try {
            // Subtle frame around photo
            doc.setFillColor(248, 250, 252);
            doc.setDrawColor(226, 232, 240);
            doc.rect(cellX, curY, cell.w, cell.h, "FD");
            doc.addImage(cell.dataUrl, "JPEG", cellX, curY, cell.w, cell.h, undefined, "FAST");
          } catch {
            // skip invalid photo data URL
          }
          if (cell.caption && cell.caption.trim()) {
            doc.setFont("helvetica", "italic");
            doc.setFontSize(7.5);
            doc.setTextColor(...SLATE_600);
            doc.text(cell.caption.slice(0, 48), cellX, curY + cell.h + 3.5);
          }
        });
        const hasCap = row.some((r) => r.caption && r.caption.trim());
        curY += rowMaxH + (hasCap ? 6 : 3);
      }
    }

    y += cardHeight + 4;
  }

  // Stamp page numbers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawPageFooter(p, totalPages);
  }

  const safeSite = siteLabel.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 30);
  const fileName = `Snag_Report_${safeSite}_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(fileName);
}
