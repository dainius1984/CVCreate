import { jsPDF } from 'jspdf';
import { getPageBreaks, getProtectedPageRanges } from './pageLayout.js';

// Text-based PDF export.
//
// The CV preview is laid out by the browser. Instead of screenshotting it, we read the
// layout (text line positions, fonts, colors, boxes, the photo) from the DOM and redraw
// it with real PDF text in an embedded Unicode font. The result looks like the preview,
// and its text is selectable, searchable and readable by ATS parsers.

const PAGE_MARGIN_PT = 54;

// The preview uses the same font files (see index.css), so the measured layout matches.
const FONT_FAMILY = 'CV Inter';
const PDF_FONTS = [
  { name: 'Inter400', file: 'Inter-Regular.ttf', weight: '400', style: 'normal' },
  { name: 'Inter400i', file: 'Inter-Italic.ttf', weight: '400', style: 'italic' },
  { name: 'Inter600', file: 'Inter-SemiBold.ttf', weight: '600', style: 'normal' },
  { name: 'Inter700', file: 'Inter-Bold.ttf', weight: '700', style: 'normal' },
  { name: 'Inter800', file: 'Inter-ExtraBold.ttf', weight: '800', style: 'normal' },
];

let fontDataPromise = null;

const arrayBufferToBase64 = (buffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

const loadFontData = () => {
  if (!fontDataPromise) {
    const base = import.meta.env.BASE_URL || '/';
    fontDataPromise = Promise.all(PDF_FONTS.map(async (font) => {
      const response = await fetch(`${base}fonts/${font.file}`);
      if (!response.ok) throw new Error(`Could not load font ${font.file} (${response.status})`);
      return { ...font, data: arrayBufferToBase64(await response.arrayBuffer()) };
    })).catch((error) => {
      fontDataPromise = null;
      throw error;
    });
  }
  return fontDataPromise;
};

const pdfFontFor = (style) => {
  if (style.fontStyle === 'italic' || style.fontStyle.startsWith('oblique')) return 'Inter400i';
  const weight = Number.parseInt(style.fontWeight, 10) || 400;
  if (weight <= 500) return 'Inter400';
  if (weight <= 650) return 'Inter600';
  if (weight <= 750) return 'Inter700';
  return 'Inter800';
};

// Any CSS color (including oklch from Tailwind) -> [r, g, b, alpha 0..1].
const colorCache = new Map();
let colorContext = null;
const parseColor = (cssColor) => {
  if (!cssColor || cssColor === 'transparent') return null;
  if (colorCache.has(cssColor)) return colorCache.get(cssColor);
  if (!colorContext) {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    colorContext = canvas.getContext('2d', { willReadFrequently: true });
  }
  colorContext.clearRect(0, 0, 1, 1);
  colorContext.fillStyle = '#000';
  colorContext.fillStyle = cssColor;
  colorContext.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = colorContext.getImageData(0, 0, 1, 1).data;
  const parsed = a === 0 ? null : [r, g, b, a / 255];
  colorCache.set(cssColor, parsed);
  return parsed;
};

// Distance from the top of a text box to its baseline, as a fraction of the font size.
const baselineCache = new Map();
const baselineRatio = (style) => {
  const key = `${style.fontFamily}|${style.fontWeight}|${style.fontStyle}`;
  if (baselineCache.has(key)) return baselineCache.get(key);
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden;line-height:normal;';
  const probe = document.createElement('span');
  probe.style.fontFamily = style.fontFamily;
  probe.style.fontWeight = style.fontWeight;
  probe.style.fontStyle = style.fontStyle;
  probe.style.fontSize = '100px';
  probe.textContent = 'Hg';
  const marker = document.createElement('span');
  marker.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline;';
  probe.appendChild(marker);
  host.appendChild(probe);
  document.body.appendChild(host);
  const ratio = (marker.getBoundingClientRect().bottom - probe.getBoundingClientRect().top) / 100;
  host.remove();
  baselineCache.set(key, ratio);
  return ratio;
};

const isRendered = (element, style) =>
  style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse' && Number(style.opacity) !== 0;

// Read everything we need to draw from the laid-out CV content.
// Must run synchronously while the content is temporarily visible.
const collectLayout = (content) => {
  const rootRect = content.getBoundingClientRect();
  const scale = rootRect.width / Math.max(1, content.offsetWidth);
  const local = (rect) => ({
    left: (rect.left - rootRect.left) / scale,
    top: (rect.top - rootRect.top) / scale,
    right: (rect.right - rootRect.left) / scale,
    bottom: (rect.bottom - rootRect.top) / scale,
  });

  const boxes = [];
  const images = [];
  const runs = [];

  const elements = [content, ...content.querySelectorAll('*')];
  const hidden = new Set();
  for (const element of elements) {
    if (element !== content && hidden.has(element.parentElement)) {
      hidden.add(element);
      continue;
    }
    const style = getComputedStyle(element);
    if (element !== content && !isRendered(element, style)) {
      hidden.add(element);
      continue;
    }
    if (element === content) continue;

    const rect = local(element.getBoundingClientRect());
    if (rect.right - rect.left <= 0 || rect.bottom - rect.top <= 0) continue;

    if (element.tagName === 'IMG') {
      if (element.complete && element.naturalWidth > 0) images.push({ element, rect, style });
      continue;
    }

    const background = parseColor(style.backgroundColor);
    if (background) boxes.push({ ...rect, color: background });

    const sides = [
      ['Top', (w) => ({ ...rect, bottom: rect.top + w })],
      ['Bottom', (w) => ({ ...rect, top: rect.bottom - w })],
      ['Left', (w) => ({ ...rect, right: rect.left + w })],
      ['Right', (w) => ({ ...rect, left: rect.right - w })],
    ];
    for (const [side, edge] of sides) {
      const width = Number.parseFloat(style[`border${side}Width`]) || 0;
      const lineStyle = style[`border${side}Style`];
      const color = parseColor(style[`border${side}Color`]);
      if (width > 0 && color && lineStyle !== 'none' && lineStyle !== 'hidden') {
        boxes.push({ ...edge(width), color });
      }
    }
  }

  // Text: one run per rendered line of each text node, in DOM (= reading) order.
  const range = document.createRange();
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || hidden.has(parent)) continue;
    const style = getComputedStyle(parent);
    const color = parseColor(style.color);
    if (!color) continue;

    let text = node.nodeValue;
    if (style.textTransform === 'uppercase') text = text.toUpperCase();
    else if (style.textTransform === 'lowercase') text = text.toLowerCase();

    // Measure word by word; a word broken across lines is measured per character.
    const pieces = [];
    const wordPattern = /\S+/g;
    let wordIndex = 0;
    for (let match = wordPattern.exec(node.nodeValue); match; match = wordPattern.exec(node.nodeValue)) {
      const start = match.index;
      const end = start + match[0].length;
      range.setStart(node, start);
      range.setEnd(node, end);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 || r.height > 0);
      if (rects.length === 1) {
        pieces.push({ text: text.slice(start, end), rect: local(rects[0]), word: wordIndex });
      } else if (rects.length > 1) {
        for (let i = start; i < end; i++) {
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const charRect = range.getClientRects()[0];
          if (charRect) pieces.push({ text: text[i], rect: local(charRect), word: wordIndex });
        }
      }
      wordIndex++;
    }

    let line = null;
    const flush = () => {
      if (line) runs.push(line);
      line = null;
    };
    for (const piece of pieces) {
      const sameLine = line
        && Math.abs(piece.rect.top - line.top) < 1
        && piece.rect.left >= line.right - 1;
      if (!sameLine) {
        flush();
        line = {
          text: piece.text,
          left: piece.rect.left,
          right: piece.rect.right,
          top: piece.rect.top,
          bottom: piece.rect.bottom,
          lastWord: piece.word,
          style,
          color,
        };
        continue;
      }
      line.text += (piece.word === line.lastWord ? '' : ' ') + piece.text;
      line.right = piece.rect.right;
      line.bottom = Math.max(line.bottom, piece.rect.bottom);
      line.lastWord = piece.word;
    }
    flush();
  }

  for (const run of runs) {
    run.fontSize = Number.parseFloat(run.style.fontSize) || 16;
    run.pdfFont = pdfFontFor(run.style);
    run.baseline = run.top + baselineRatio(run.style) * run.fontSize;
  }

  return { boxes, images, runs };
};

// Render an <img> as it appears (object-fit, rounded corners, border) to a JPEG on white.
const renderImage = ({ element, rect, style }) => {
  const width = rect.right - rect.left;
  const height = rect.bottom - rect.top;
  const pixelRatio = 3;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  const ctx = canvas.getContext('2d');
  ctx.scale(pixelRatio, pixelRatio);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const borderWidth = Number.parseFloat(style.borderLeftWidth) || 0;
  const borderColor = style.borderLeftStyle !== 'none' ? parseColor(style.borderLeftColor) : null;
  const radiusValue = style.borderTopLeftRadius;
  const radius = radiusValue.endsWith('%')
    ? (Number.parseFloat(radiusValue) / 100) * Math.min(width, height)
    : Number.parseFloat(radiusValue) || 0;
  const r = Math.min(radius, width / 2, height / 2);

  const roundedPath = (x, y, w, h, rr) => {
    ctx.beginPath();
    if (rr > 0) ctx.roundRect(x, y, w, h, rr);
    else ctx.rect(x, y, w, h);
  };

  const inset = borderColor ? borderWidth : 0;
  const boxW = width - inset * 2;
  const boxH = height - inset * 2;
  ctx.save();
  roundedPath(inset, inset, boxW, boxH, Math.max(0, r - inset));
  ctx.clip();
  const naturalW = element.naturalWidth;
  const naturalH = element.naturalHeight;
  let drawW = boxW;
  let drawH = boxH;
  if (style.objectFit === 'cover' || style.objectFit === 'contain') {
    const pick = style.objectFit === 'cover' ? Math.max : Math.min;
    const fit = pick(boxW / naturalW, boxH / naturalH);
    drawW = naturalW * fit;
    drawH = naturalH * fit;
  }
  ctx.drawImage(element, inset + (boxW - drawW) / 2, inset + (boxH - drawH) / 2, drawW, drawH);
  ctx.restore();

  if (borderColor && borderWidth > 0) {
    ctx.strokeStyle = `rgba(${borderColor.slice(0, 3).join(',')},${borderColor[3]})`;
    ctx.lineWidth = borderWidth;
    roundedPath(borderWidth / 2, borderWidth / 2, width - borderWidth, height - borderWidth, Math.max(0, r - borderWidth / 2));
    ctx.stroke();
  }

  // White corners outside the rounded shape are invisible on the white page.
  return canvas.toDataURL('image/jpeg', 0.92);
};

const waitForAssets = async (content) => {
  if (document.fonts) {
    await Promise.all(PDF_FONTS.map((font) =>
      document.fonts.load(`${font.style} ${font.weight} 16px "${FONT_FAMILY}"`).catch(() => null)));
    await document.fonts.ready;
  }
  await Promise.all([...content.querySelectorAll('img')].map((img) =>
    img.decode ? img.decode().catch(() => null) : null));
};

export class CVPdfExporter {
  static async exportToPdf(cvElement, cvData, language = 'en') {
    const fileName = `${cvData.simulation ? 'SIMULATION_' : ''}${String(cvData.name ?? '').trim().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '_') || 'CV'}_Resume.pdf`;
    const content = cvElement?.querySelector('[data-cv-content]') || cvElement;
    if (!content) throw new Error('CV preview not found');

    const [fonts] = await Promise.all([loadFontData(), waitForAssets(content)]);

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4', compress: true });
    for (const font of fonts) {
      pdf.addFileToVFS(font.file, font.data);
      pdf.addFont(font.file, font.name, 'normal');
    }

    const pageWidthPt = pdf.internal.pageSize.getWidth();
    const pageHeightPt = pdf.internal.pageSize.getHeight();
    const contentWidthPt = pageWidthPt - PAGE_MARGIN_PT * 2;
    const contentHeightPt = pageHeightPt - PAGE_MARGIN_PT * 2;

    // Lay out exactly like the on-screen page preview (same breaks, see CVPreview.jsx).
    // The source content is hidden on screen; make it visible only while measuring.
    // Everything below runs synchronously, so the browser never paints it.
    const previousVisibility = content.style.visibility;
    content.style.visibility = 'visible';
    let layout;
    let pageBreaks;
    let cssToPt;
    let totalHeight;
    try {
      const previewScaleY = content.getBoundingClientRect().height / Math.max(1, content.offsetHeight);
      const protectedRanges = getProtectedPageRanges(content, 1 / Math.max(previewScaleY, Number.EPSILON));
      cssToPt = contentWidthPt / content.clientWidth;
      totalHeight = content.scrollHeight;
      pageBreaks = getPageBreaks(totalHeight, contentHeightPt / cssToPt, protectedRanges);
      layout = collectLayout(content);
    } finally {
      content.style.visibility = previousVisibility;
    }

    const pageStarts = [0, ...pageBreaks];
    const pageEnds = [...pageBreaks, Math.max(totalHeight, pageStarts[pageStarts.length - 1] + 1)];
    const pageOf = (y) => {
      for (let i = pageEnds.length - 1; i >= 0; i--) if (y >= pageStarts[i]) return i;
      return 0;
    };
    const toX = (x) => PAGE_MARGIN_PT + x * cssToPt;
    const toY = (y, page) => PAGE_MARGIN_PT + (y - pageStarts[page]) * cssToPt;

    for (let i = 1; i < pageStarts.length; i++) pdf.addPage();

    // Backgrounds and borders, split across pages where they cross a break.
    for (const box of layout.boxes) {
      for (let page = 0; page < pageStarts.length; page++) {
        const top = Math.max(box.top, pageStarts[page]);
        const bottom = Math.min(box.bottom, pageEnds[page]);
        if (bottom <= top) continue;
        pdf.setPage(page + 1);
        const [r, g, b, alpha] = box.color;
        // Blend translucent colors onto the white page.
        const mix = (c) => Math.round(255 - (255 - c) * alpha);
        pdf.setFillColor(mix(r), mix(g), mix(b));
        pdf.rect(toX(box.left), toY(top, page), (box.right - box.left) * cssToPt, (bottom - top) * cssToPt, 'F');
      }
    }

    for (const image of layout.images) {
      let dataUrl;
      try {
        dataUrl = renderImage(image);
      } catch (error) {
        // A cross-origin photo without CORS headers cannot be read back from a canvas.
        console.warn('PDF export: could not embed the photo', error);
        continue;
      }
      const page = pageOf((image.rect.top + image.rect.bottom) / 2);
      pdf.setPage(page + 1);
      pdf.addImage(dataUrl, 'JPEG', toX(image.rect.left), toY(image.rect.top, page),
        (image.rect.right - image.rect.left) * cssToPt, (image.rect.bottom - image.rect.top) * cssToPt,
        undefined, 'FAST');
    }

    for (const run of layout.runs) {
      const page = pageOf((run.top + run.bottom) / 2);
      pdf.setPage(page + 1);
      const fontSizePt = run.fontSize * cssToPt;
      pdf.setFont(run.pdfFont, 'normal');
      pdf.setFontSize(fontSizePt);
      const [r, g, b, alpha] = run.color;
      const mix = (c) => Math.round(255 - (255 - c) * alpha);
      pdf.setTextColor(mix(r), mix(g), mix(b));

      // Stretch or shrink letter spacing slightly so the line has the browser's width
      // (kerning and CSS letter-spacing are not applied by the PDF text operator).
      const targetWidth = (run.right - run.left) * cssToPt;
      const naturalWidth = pdf.getTextWidth(run.text);
      const gaps = [...run.text].length - 1;
      let charSpace = gaps > 0 ? (targetWidth - naturalWidth) / gaps : 0;
      if (Math.abs(charSpace) > fontSizePt * 0.15) charSpace = 0;

      pdf.text(run.text, toX(run.left), toY(run.baseline, page), {
        baseline: 'alphabetic',
        ...(Math.abs(charSpace) > 0.001 ? { charSpace } : {}),
      });
    }

    const name = String(cvData.name ?? '').trim();
    pdf.setProperties({
      title: name ? `${name} – CV` : 'CV',
      subject: `${cvData.simulation ? 'SIMULATION (fictional) - ' : ''}${language === 'pl' ? 'Życiorys' : 'Curriculum Vitae'}`,
      author: name,
      creator: 'CV Builder',
    });
    pdf.setLanguage(language === 'pl' ? 'pl-PL' : 'en-US');

    return { blob: pdf.output('blob'), fileName };
  }
}
