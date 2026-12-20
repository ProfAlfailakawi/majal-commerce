import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import bidiFactory from 'bidi-js';

/*
 * PDF export for contracts and orders (server side).
 *
 * Arabic needs three things a plain PDF library does not do on its own:
 *   1. letter shaping (initial/medial/final forms)   -> fontkit does it when it lays a string out;
 *   2. right-to-left order with embedded Latin digits -> bidi-js gives embedding levels, and each
 *      wrapped line is reordered visually, run by run;
 *   3. line wrapping in logical order, right aligned  -> done here by measuring shaped runs.
 * The font is Tajawal (the app's own face, OFL) embedded as a subset, so the file looks the same
 * on every device and needs no system font. Brand: gold rule + the «مجال» wordmark as text; the
 * logo artwork itself is never redrawn here.
 */

const bidi = bidiFactory();

const FONT_DIR = ['node_modules/@fontsource/tajawal/files', '../node_modules/@fontsource/tajawal/files']
  .map(dir => path.resolve(process.cwd(), dir));
function fontFile(name: string): string {
  // The server bundle runs from /app (dist/server.cjs) and tests from the repo root: both have node_modules at cwd.
  for (const dir of FONT_DIR) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) return file;
  }
  throw new Error(`PDF font missing: ${name}`);
}
const FONTS = {
  arRegular: 'tajawal-arabic-400-normal.woff', arBold: 'tajawal-arabic-700-normal.woff',
  laRegular: 'tajawal-latin-400-normal.woff', laBold: 'tajawal-latin-700-normal.woff'
} as const;

const GOLD = '#8a6824', INK = '#1b2433', MUTED = '#5b6678', RULE = '#d9c9a3', PANEL = '#faf6ec';
const PAGE = { width: 595.28, height: 841.89, margin: 48 };

export type PdfBlock =
  | { type: 'heading'; text: string }
  | { type: 'para'; text: string }
  | { type: 'note'; text: string }
  | { type: 'kv'; rows: Array<[string, string]> }
  | { type: 'table'; columns: string[]; rows: string[][]; widths: number[] };

export interface PdfModel {
  title: string;
  subtitle?: string;
  meta: Array<[string, string]>;
  blocks: PdfBlock[];
  /** Short line printed at the bottom of every page (document id, hash, generation time). */
  footer: string;
  lang?: 'ar' | 'en';
}

const isArabicScript = (cp: number) =>
  (cp >= 0x0600 && cp <= 0x06ff) || (cp >= 0x0750 && cp <= 0x077f) || (cp >= 0xfb50 && cp <= 0xfdff) || (cp >= 0xfe70 && cp <= 0xfeff);

interface Piece { text: string; arabic: boolean; rtl: boolean }

/** Split one wrapped line into visually ordered pieces: bidi runs, then font runs inside each. */
export function visualPieces(line: string, baseRtl: boolean): Piece[] {
  if (!line) return [];
  const { levels } = bidi.getEmbeddingLevels(line, baseRtl ? 'rtl' : 'ltr');
  const chars = [...line];
  // `levels` is indexed by UTF-16 unit; walk by unit offset to stay correct for astral characters.
  const runs: Array<{ text: string; level: number }> = [];
  let offset = 0;
  for (const ch of chars) {
    const level = levels[offset] ?? (baseRtl ? 1 : 0);
    const rtl = level % 2 === 1;
    const mirrored = rtl ? (bidi.getMirroredCharacter(ch) ?? ch) : ch;
    const last = runs[runs.length - 1];
    if (last && last.level === level) last.text += mirrored; else runs.push({ text: mirrored, level });
    offset += ch.length;
  }
  // Rule L2: from the highest level down to the lowest odd level, reverse every sequence at that level or higher.
  const maxLevel = Math.max(...runs.map(r => r.level));
  const minOdd = Math.min(...runs.map(r => r.level).filter(l => l % 2 === 1), Infinity);
  const order = runs.map((_, i) => i);
  for (let level = maxLevel; level >= minOdd && Number.isFinite(minOdd); level--) {
    for (let i = 0; i < order.length; i++) {
      if (runs[order[i]].level < level) continue;
      let j = i;
      while (j + 1 < order.length && runs[order[j + 1]].level >= level) j++;
      const slice = order.slice(i, j + 1).reverse();
      order.splice(i, slice.length, ...slice);
      i = j;
    }
  }
  const pieces: Piece[] = [];
  for (const index of order) {
    const run = runs[index];
    const rtl = run.level % 2 === 1;
    // Font runs inside a bidi run, in logical order. Only Arabic-script characters use the Arabic face: its
    // subset has no usable space, digit or ASCII punctuation, so those always come from the Latin face.
    const parts: Array<{ text: string; arabic: boolean }> = [];
    for (const ch of run.text) {
      const arabic = isArabicScript(ch.codePointAt(0)!);
      const last = parts[parts.length - 1];
      if (last && last.arabic === arabic) last.text += ch; else parts.push({ text: ch, arabic });
    }
    const ordered = rtl ? parts.reverse() : parts;
    // A Latin-face piece inside a right-to-left run holds only neutrals (spaces, punctuation: letters and digits
    // form their own left-to-right runs), and the Latin face lays text out left to right, so flip it by hand.
    for (const part of ordered) pieces.push({ arabic: part.arabic, rtl, text: rtl && !part.arabic ? [...part.text].reverse().join('') : part.text });
  }
  return pieces;
}

export async function renderPdf(model: PdfModel): Promise<Buffer> {
  const rtl = (model.lang ?? 'ar') === 'ar';
  const doc = new PDFDocument({
    size: 'A4', margin: 0, bufferPages: true, autoFirstPage: true,
    info: { Title: model.title, Author: 'Majal', Producer: 'Majal', Creator: 'Majal' }
  });
  const chunks: Buffer[] = [];
  doc.on('data', chunk => chunks.push(chunk as Buffer));
  const done = new Promise<Buffer>((resolve, reject) => { doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });

  const contentLeft = PAGE.margin, contentRight = PAGE.width - PAGE.margin, contentWidth = contentRight - contentLeft;
  const bottom = PAGE.height - PAGE.margin - 28;

  const face = (piece: Piece, bold: boolean, size: number) => {
    doc.font(fontFile(FONTS[`${piece.arabic ? 'ar' : 'la'}${bold ? 'Bold' : 'Regular'}` as keyof typeof FONTS])).fontSize(size);
  };
  const widthOf = (piece: Piece, bold: boolean, size: number) => { face(piece, bold, size); return doc.widthOfString(piece.text); };
  const lineWidth = (line: string, bold: boolean, size: number) => visualPieces(line, rtl).reduce((sum, piece) => sum + widthOf(piece, bold, size), 0);

  /** Greedy word wrap in logical order, measured on the shaped, reordered line. */
  const wrap = (text: string, maxWidth: number, bold: boolean, size: number): string[] => {
    const lines: string[] = [];
    for (const paragraph of text.split('\n')) {
      const words = paragraph.split(/\s+/).filter(Boolean);
      let current = '';
      for (const word of words) {
        const candidate = current ? `${current} ${word}` : word;
        if (current && lineWidth(candidate, bold, size) > maxWidth) { lines.push(current); current = word; } else current = candidate;
      }
      lines.push(current);
    }
    return lines;
  };

  /** Draw one wrapped line, flush right (Arabic) or left (English), pieces in visual order. */
  const drawLine = (line: string, x: number, y: number, width: number, bold: boolean, size: number, color: string, align: 'start' | 'center' | 'end' = 'start') => {
    const pieces = visualPieces(line, rtl);
    const total = pieces.reduce((sum, piece) => sum + widthOf(piece, bold, size), 0);
    let cursor: number;
    const startSide = rtl ? 'right' : 'left';
    if (align === 'center') cursor = x + (width - total) / 2;
    else if ((align === 'start') === (startSide === 'right')) cursor = x + width - total; else cursor = x;
    doc.fillColor(color);
    for (const piece of pieces) {
      face(piece, bold, size);
      doc.text(piece.text, cursor, y, { lineBreak: false });
      cursor += doc.widthOfString(piece.text);
    }
  };

  let y = PAGE.margin;
  const ensure = (needed: number) => { if (y + needed > bottom) { doc.addPage(); y = PAGE.margin; } };
  const textBlock = (text: string, size: number, bold: boolean, color: string, gap = 4, indent = 0, align: 'start' | 'center' | 'end' = 'start') => {
    const lineHeight = size * 1.75;
    for (const line of wrap(text, contentWidth - indent, bold, size)) {
      ensure(lineHeight);
      drawLine(line, contentLeft + (rtl ? 0 : indent), y, contentWidth - indent, bold, size, color, align);
      y += lineHeight;
    }
    y += gap;
  };

  // Brand header: gold rule, wordmark as text, document title.
  doc.rect(0, 0, PAGE.width, 10).fill(GOLD);
  y = PAGE.margin + 4;
  drawLine('مجال', contentLeft, y, contentWidth, true, 22, GOLD, 'start');
  drawLine('Majal', contentLeft, y + 6, contentWidth, false, 11, MUTED, 'end');
  y += 40;
  textBlock(model.title, 18, true, INK, 2);
  if (model.subtitle) textBlock(model.subtitle, 10.5, false, MUTED, 6);
  doc.moveTo(contentLeft, y).lineTo(contentRight, y).lineWidth(0.8).strokeColor(RULE).stroke();
  y += 10;

  const kv = (rows: Array<[string, string]>) => {
    const labelWidth = contentWidth * 0.36, gap = 10, valueWidth = contentWidth - labelWidth - gap;
    const heights = rows.map(([label, value]) => Math.max(wrap(label, labelWidth, false, 9.5).length, wrap(value, valueWidth, true, 10.5).length) * 18 + 6);
    rows.forEach(([label, value], index) => {
      ensure(heights[index]);
      const labelX = rtl ? contentRight - labelWidth : contentLeft;
      const valueX = rtl ? contentLeft : contentLeft + labelWidth + gap;
      wrap(label, labelWidth, false, 9.5).forEach((line, i) => drawLine(line, labelX, y + i * 18, labelWidth, false, 9.5, MUTED, 'start'));
      wrap(value, valueWidth, true, 10.5).forEach((line, i) => drawLine(line, valueX, y + i * 18, valueWidth, true, 10.5, INK, 'start'));
      y += heights[index];
      doc.moveTo(contentLeft, y - 3).lineTo(contentRight, y - 3).lineWidth(0.4).strokeColor('#eadfc6').stroke();
    });
    y += 6;
  };

  if (model.meta.length) kv(model.meta);

  for (const block of model.blocks) {
    if (block.type === 'heading') { ensure(34); y += 8; textBlock(block.text, 13, true, GOLD, 3); }
    else if (block.type === 'para') textBlock(block.text, 10.5, false, INK, 6);
    else if (block.type === 'note') {
      const lines = wrap(block.text, contentWidth - 20, false, 9.5);
      ensure(lines.length * 17 + 16);
      doc.roundedRect(contentLeft, y - 4, contentWidth, lines.length * 17 + 12, 6).fill(PANEL);
      lines.forEach((line, i) => drawLine(line, contentLeft + 10, y + 2 + i * 17, contentWidth - 20, false, 9.5, MUTED, 'start'));
      y += lines.length * 17 + 14;
    }
    else if (block.type === 'kv') kv(block.rows);
    else {
      const total = block.widths.reduce((a, b) => a + b, 0);
      const widths = block.widths.map(w => (w / total) * contentWidth);
      const cellXs = (() => {
        const xs: number[] = []; let cursor = rtl ? contentRight : contentLeft;
        for (const w of widths) { xs.push(rtl ? cursor - w : cursor); cursor += rtl ? -w : w; }
        return xs;
      })();
      const drawRow = (cells: string[], bold: boolean, fill?: string) => {
        const lines = cells.map((cell, i) => wrap(cell, widths[i] - 10, bold, 9.5));
        const height = Math.max(...lines.map(l => l.length)) * 17 + 8;
        ensure(height);
        if (fill) doc.rect(contentLeft, y - 3, contentWidth, height).fill(fill);
        lines.forEach((cellLines, i) => cellLines.forEach((line, k) => drawLine(line, cellXs[i] + 5, y + 1 + k * 17, widths[i] - 10, bold, 9.5, INK, 'start')));
        y += height;
        doc.moveTo(contentLeft, y - 3).lineTo(contentRight, y - 3).lineWidth(0.4).strokeColor('#eadfc6').stroke();
      };
      drawRow(block.columns, true, PANEL);
      for (const row of block.rows) drawRow(row, false);
      y += 6;
    }
  }

  // Footer on every page: document reference + page number.
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const footerY = PAGE.height - PAGE.margin + 4;
    doc.moveTo(contentLeft, footerY - 6).lineTo(contentRight, footerY - 6).lineWidth(0.5).strokeColor(RULE).stroke();
    drawLine(model.footer, contentLeft, footerY, contentWidth, false, 8, MUTED, 'start');
    drawLine(`${i + 1}/${range.count}`, contentLeft, footerY, contentWidth, false, 8, MUTED, 'end');
  }
  doc.end();
  return done;
}
