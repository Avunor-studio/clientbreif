import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { WorkspaceBranding } from "./branding-model";
import type { Output } from "./model";
import type { SectionComment } from "./review-model";
import type { ScopeChange } from "./scope-model";
import { time } from "./utils";

const PAGE_WIDTH = 595.28; // A4
const PAGE_HEIGHT = 841.89;
const MARGIN = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;

function toWinAnsi(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "  ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u2022/g, "-")
    .replace(/\u00a0/g, " ")
    .replace(/[^\x20-\x7e\xa1-\xff\n]/g, "?");
}

function hexToRgb(hex: string | undefined) {
  const clean = hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#111111";
  return rgb(
    parseInt(clean.slice(1, 3), 16) / 255,
    parseInt(clean.slice(3, 5), 16) / 255,
    parseInt(clean.slice(5, 7), 16) / 255,
  );
}

function wrapLine(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const safe = toWinAnsi(text);
  const paragraphs = safe.split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push("");
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (font.widthOfTextAtSize(word, size) <= maxWidth) {
          current = word;
        } else {
          // Break long unbroken tokens (such as URLs) by character width.
          let chunk = "";
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

class PdfCursor {
  page: PDFPage;
  y: number;
  pages: PDFPage[] = [];

  constructor(
    private doc: PDFDocument,
    private regular: PDFFont,
    private bold: PDFFont,
    private accent: ReturnType<typeof rgb>,
    private brandName: string,
    private footerNote: string,
  ) {
    this.page = this.addPage(true);
    this.y = PAGE_HEIGHT - MARGIN;
  }

  private addPage(first = false): PDFPage {
    const page = this.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.pages.push(page);
    page.drawRectangle({
      x: 0,
      y: PAGE_HEIGHT - 6,
      width: PAGE_WIDTH,
      height: 6,
      color: this.accent,
    });
    if (first) {
      const initials =
        this.brandName
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase() || "")
          .join("") || "CB";
      page.drawRectangle({
        x: MARGIN,
        y: PAGE_HEIGHT - 54,
        width: 24,
        height: 24,
        color: this.accent,
      });
      page.drawText(toWinAnsi(initials), {
        x: MARGIN + 5,
        y: PAGE_HEIGHT - 46,
        size: 10,
        font: this.bold,
        color: rgb(1, 1, 1),
      });
      page.drawText(toWinAnsi(this.brandName).replace(/\s+/g, " ").trim(), {
        x: MARGIN + 34,
        y: PAGE_HEIGHT - 47,
        size: 13,
        font: this.bold,
        color: rgb(0.1, 0.1, 0.11),
      });
    }
    return page;
  }

  ensureSpace(needed: number) {
    if (this.y - needed < MARGIN + 26) {
      this.page = this.addPage(false);
      this.y = PAGE_HEIGHT - MARGIN;
    }
  }

  gap(points: number) {
    this.y -= points;
  }

  heading(text: string, size = 13) {
    const lines = wrapLine(text, this.bold, size, CONTENT_WIDTH).filter(Boolean);
    if (!lines.length) return;
    const lineHeight = size * 1.25;
    for (const line of lines) {
      this.ensureSpace(lineHeight + 4);
      this.page.drawText(line, {
        x: MARGIN,
        y: this.y,
        size,
        font: this.bold,
        color: rgb(0.1, 0.1, 0.11),
      });
      this.y -= lineHeight;
    }
    this.y -= 5;
  }

  eyebrow(text: string) {
    const lines = wrapLine(text.toUpperCase(), this.bold, 8.5, CONTENT_WIDTH).filter(Boolean);
    if (!lines.length) return;
    for (const line of lines) {
      this.ensureSpace(14);
      this.page.drawText(line, {
        x: MARGIN,
        y: this.y,
        size: 8.5,
        font: this.bold,
        color: this.accent,
      });
      this.y -= 12;
    }
    this.y -= 2;
  }

  paragraph(
    text: string,
    opts: { size?: number; bold?: boolean; muted?: boolean; indent?: number } = {},
  ) {
    const size = opts.size ?? 10.5;
    const font = opts.bold ? this.bold : this.regular;
    const indent = opts.indent ?? 0;
    const color = opts.muted ? rgb(0.36, 0.36, 0.4) : rgb(0.14, 0.14, 0.16);
    const lines = wrapLine(text, font, size, CONTENT_WIDTH - indent);
    const lineHeight = size * 1.45;
    for (const line of lines) {
      this.ensureSpace(lineHeight);
      if (line) {
        this.page.drawText(line, {
          x: MARGIN + indent,
          y: this.y,
          size,
          font,
          color,
        });
      }
      this.y -= lineHeight;
    }
  }

  bullet(text: string) {
    const size = 10.5;
    const lineHeight = size * 1.45;
    const lines = wrapLine(text, this.regular, size, CONTENT_WIDTH - 14);
    while (lines.length && !lines[0]) lines.shift();
    if (!lines.length) return;
    this.ensureSpace(lineHeight);
    this.page.drawText("-", {
      x: MARGIN + 2,
      y: this.y,
      size,
      font: this.bold,
      color: this.accent,
    });
    for (const line of lines) {
      this.ensureSpace(lineHeight);
      if (line) {
        this.page.drawText(line, {
          x: MARGIN + 14,
          y: this.y,
          size,
          font: this.regular,
          color: rgb(0.14, 0.14, 0.16),
        });
      }
      this.y -= lineHeight;
    }
    this.y -= 2;
  }

  rule() {
    this.ensureSpace(14);
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: PAGE_WIDTH - MARGIN, y: this.y },
      thickness: 0.75,
      color: rgb(0.87, 0.87, 0.89),
    });
    this.y -= 14;
  }

  finalize() {
    const total = this.pages.length;
    this.pages.forEach((page, index) => {
      page.drawLine({
        start: { x: MARGIN, y: MARGIN - 8 },
        end: { x: PAGE_WIDTH - MARGIN, y: MARGIN - 8 },
        thickness: 0.5,
        color: rgb(0.87, 0.87, 0.89),
      });
      const pageLabel = `Page ${index + 1} of ${total}`;
      const labelWidth = this.regular.widthOfTextAtSize(pageLabel, 8.5);
      const maxLeftWidth = Math.max(80, CONTENT_WIDTH - labelWidth - 12);
      const rawLeft = toWinAnsi(this.footerNote || `${this.brandName} - Saved project document`)
        .replace(/\s+/g, " ")
        .trim();
      let left = rawLeft;
      if (this.regular.widthOfTextAtSize(left, 8.5) > maxLeftWidth) {
        while (left.length > 1 && this.regular.widthOfTextAtSize(`${left}...`, 8.5) > maxLeftWidth) {
          left = left.slice(0, -1);
        }
        left = `${left.trimEnd()}...`;
      }
      page.drawText(left, {
        x: MARGIN,
        y: MARGIN - 22,
        size: 8.5,
        font: this.regular,
        color: rgb(0.4, 0.4, 0.45),
      });
      page.drawText(pageLabel, {
        x: PAGE_WIDTH - MARGIN - labelWidth,
        y: MARGIN - 22,
        size: 8.5,
        font: this.regular,
        color: rgb(0.4, 0.4, 0.45),
      });
    });
  }
}

export async function renderBriefPdf(input: {
  title: string;
  projectName?: string;
  versionId: string;
  versionDate: string;
  brief: Output["brief"];
  branding?: WorkspaceBranding | null;
  approval?: {
    decision: string;
    name: string;
    created_at: string;
    comments: string;
    section_comments?: SectionComment[];
  } | null;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const brandName = input.branding?.display_name?.trim() || "ClientBrief";
  const accent = hexToRgb(input.branding?.accent_color);
  const cursor = new PdfCursor(
    doc,
    regular,
    bold,
    accent,
    brandName,
    input.branding?.footer_note?.trim() || "",
  );

  cursor.y = PAGE_HEIGHT - 82;
  cursor.eyebrow(input.projectName ? `Project brief - ${input.projectName}` : "Project brief");
  cursor.heading(input.title, 20);
  cursor.paragraph(
    `Saved ${new Date(input.versionDate).toLocaleString("en-US", { timeZone: "UTC" })} UTC - Version ${input.versionId.slice(0, 8)}`,
    { size: 9.5, muted: true },
  );
  cursor.gap(10);
  cursor.rule();

  cursor.heading("Overview", 13);
  cursor.paragraph(input.brief.overview || "No overview provided.");
  cursor.gap(10);

  for (const [key, label] of [
    ["scope", "Scope"],
    ["deliverables", "Deliverables"],
    ["requirements", "Requirements"],
  ] as const) {
    cursor.heading(label, 13);
    if (input.brief[key].length) {
      for (const item of input.brief[key]) cursor.bullet(item.text);
    } else {
      cursor.paragraph("Not specified.", { muted: true });
    }
    cursor.gap(8);
  }

  for (const section of input.brief.customSections || []) {
    cursor.heading(section.label, 13);
    if (section.items.length) {
      for (const item of section.items) cursor.bullet(item.text);
    } else {
      cursor.paragraph("Not specified.", { muted: true });
    }
    cursor.gap(8);
  }

  cursor.heading("Open questions", 13);
  if (input.brief.openQuestions.length) {
    for (const q of input.brief.openQuestions) cursor.bullet(q);
  } else {
    cursor.paragraph("None listed.", { muted: true });
  }

  if (input.approval) {
    cursor.gap(10);
    cursor.rule();
    cursor.eyebrow("Client review record");
    const statusLabel =
      input.approval.decision === "approved"
        ? "Approved by client"
        : "Changes requested by client";
    cursor.heading(statusLabel, 13);
    cursor.paragraph(
      `Submitted by ${input.approval.name} on ${new Date(input.approval.created_at).toLocaleString("en-US", { timeZone: "UTC" })} UTC (self-reported).`,
      { size: 9.5, muted: true },
    );
    if (input.approval.comments?.trim()) {
      cursor.gap(4);
      cursor.paragraph(input.approval.comments.trim());
    }
    if (input.approval.section_comments?.length) {
      cursor.gap(6);
      cursor.paragraph("Section comments:", { bold: true, size: 10 });
      for (const comment of input.approval.section_comments) {
        const excerpt = comment.itemExcerpt ? ` ("${comment.itemExcerpt.slice(0, 90)}")` : "";
        cursor.bullet(`[${comment.sectionLabel}${excerpt}] ${comment.comment}`);
      }
    }
  }

  cursor.finalize();
  return doc.save();
}

export async function renderChangeOrderPdf(input: {
  projectName: string;
  changes: ScopeChange[];
  branding?: WorkspaceBranding | null;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const brandName = input.branding?.display_name?.trim() || "ClientBrief";
  const accent = hexToRgb(input.branding?.accent_color);
  const cursor = new PdfCursor(
    doc,
    regular,
    bold,
    accent,
    brandName,
    input.branding?.footer_note?.trim() || "",
  );

  cursor.y = PAGE_HEIGHT - 82;
  cursor.eyebrow("Scope change order draft");
  cursor.heading(input.projectName, 20);
  cursor.paragraph(
    "Draft for client confirmation. These changes are not yet approved and do not automatically amend the baseline brief.",
    { size: 9.5, muted: true },
  );
  cursor.gap(10);
  cursor.rule();

  const confirmed = input.changes.filter((c) => c.status === "confirmed");
  if (!confirmed.length) {
    cursor.paragraph("No confirmed scope changes in this comparison.", { muted: true });
  } else {
    confirmed.forEach((change, index) => {
      cursor.eyebrow(`${change.suggestion.category} - Baseline ${change.baseline_version_id.slice(0, 8)}`);
      cursor.heading(`${index + 1}. ${change.suggestion.title}`, 13);
      cursor.paragraph(change.suggestion.description);
      cursor.gap(4);
      cursor.paragraph(`Reason: ${change.suggestion.reason}`, { size: 9.5, muted: true });
      if (change.baseline_items.length) {
        cursor.paragraph(
          `Original scope: ${change.baseline_items.map((b) => b.text).join("; ")}`,
          { size: 9.5, muted: true },
        );
      }
      cursor.paragraph(
        `Budget impact: ${change.budget_impact || "Not assessed"}   |   Timeline impact: ${change.timeline_impact || "Not assessed"}`,
        { size: 10, bold: true },
      );
      if (change.review_note) {
        cursor.paragraph(`Agency note: ${change.review_note}`, { size: 9.5 });
      }
      if (change.source_segments.length) {
        cursor.paragraph("Meeting evidence:", { size: 9.5, bold: true });
        for (const seg of change.source_segments) {
          cursor.bullet(`[${time(seg.start_ms)}] ${seg.speaker}: ${seg.text}`);
        }
      }
      cursor.gap(8);
      cursor.rule();
    });
  }

  cursor.finalize();
  return doc.save();
}
