import { PDFDocument, degrees, rgb, LineCapStyle } from "pdf-lib";
import { fromBase64, readBytes, sampleRoot } from "./roster.js";
import { measureRuns, useFont, RecipientIssue } from "./fonts.js";

const libRoot = "/workshop-certificate-generator/lib/";
let lastTemplate;

export async function loadTemplate(data) {
  const theme = data.christmas ? "christmas" : "standard";
  const key = data.template || theme;
  if (lastTemplate?.key === key) return lastTemplate;
  const bytes = data.template ? fromBase64(data.template) : await readBytes(sampleRoot + theme + "-template.pdf");
  let doc;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch {
    throw new Error("Choose a readable, unencrypted, single-page PDF.");
  }
  if (doc.getPageCount() !== 1 || doc.isEncrypted) throw new Error("Choose a readable, unencrypted, single-page PDF.");
  const page = doc.getPage(0);
  const box = page.getCropBox();
  const rotation = (page.getRotation().angle % 360 + 360) % 360;
  const sideways = rotation === 90 || rotation === 270;
  lastTemplate = { key, page, box, rotation, width: sideways ? box.height : box.width, height: sideways ? box.width : box.height };
  return lastTemplate;
}

function color(hex) {
  return rgb(...[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255));
}

export async function planCertificate(group, template, data, version) {
  const { width, height } = template;
  if (group.skills.length > 5) throw new RecipientIssue("More than five skills. Shorten the list and review again.");
  const values = [
    [group.name, "name", 36, 16, 45],
    [group.course, "course", 19, 11, 57],
    ["Issued by " + data.issuer.trim(), "issuer", 11, 8, 83],
    [[group.student, group.course_id, "v" + version].filter(Boolean).join(" / "), null, 10, 8, 89],
    ...group.skills.map((skill, index) => [skill, null, 12, 8, 64 + index * 3.7]),
  ];
  const fields = [];
  for (const [value, key, nominal, minimum, initialTop] of values) {
    const style = data.layout?.[key];
    const { x = 50, y = initialTop, size = nominal, align = "center", color: ink = "#172b24" } = style || {};
    if (!(x >= 10 && x <= 90 && y >= 12 && y <= 90 && size >= 8 && size <= 54) ||
        !/^#[0-9a-f]{6}$/i.test(ink) || !["left", "center", "right"].includes(align)) {
      throw new RecipientIssue("Invalid text placement, font size, color or alignment.");
    }
    const runs = await measureRuns(value);
    const unitWidth = runs.reduce((sum, run) => sum + run.width, 0);
    const left = x / 100 - 0.06, right = 0.94 - x / 100;
    const room = align === "left" ? right : align === "right" ? left : 2 * Math.min(left, right);
    const fit = Math.min(size, width * Math.min(0.78, room) / Math.max(unitWidth, 0.0001));
    if (fit < (style ? 8 : minimum) || height < 340) throw new RecipientIssue("Text or page size does not fit the certificate layout.");
    const shift = align === "center" ? unitWidth * fit / 2 : align === "right" ? unitWidth * fit : 0;
    fields.push({ runs, size: fit, x: width * x / 100 - shift, y: height * (1 - y / 100), ink });
  }
  const qr = data.layout?.qr;
  const qrText = qr?.value.replace(/\{\{(student|course_id|name)\}\}/g, (_, field) => group[field]);
  if (qr && (!qrText?.trim() || new TextEncoder().encode(qrText).length > 500)) {
    throw new RecipientIssue("QR text must contain 1 to 500 bytes after replacing learner fields.");
  }
  return { fields, qrText };
}

function position(item, page, width, height) {
  return {
    x: Math.max(0, Math.min(page.width - width, page.width * item.x / 100 - width / 2)),
    y: Math.max(0, Math.min(page.height - height, page.height * (1 - item.y / 100) - height / 2)),
  };
}

async function drawQR(page, template, qr, text) {
  const { default: QRCode } = await import("qrcode");
  const grid = QRCode.create(text, { errorCorrectionLevel: "M" }).modules;
  const side = Math.min(template.width, template.height) * 0.16;
  const at = position(qr, template, side, side);
  page.drawRectangle({ ...at, width: side, height: side, color: rgb(1, 1, 1) });
  const unit = side / (grid.size + 8);
  for (let row = 0; row < grid.size; row++) {
    for (let col = 0; col < grid.size;) {
      if (!grid.get(row, col)) { col++; continue; }
      const start = col++;
      while (col < grid.size && grid.get(row, col)) col++;
      page.drawRectangle({ x: at.x + (4 + start) * unit, y: at.y + (grid.size + 3 - row) * unit,
        width: (col - start) * unit, height: unit, color: rgb(0, 0, 0) });
    }
  }
}

export async function renderCertificate(template, data, plan) {
  const { width, height, page: source, box, rotation } = template;
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([width, height]);
  if (source.node.Contents()) {
    const background = await doc.embedPage(source, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
    const origins = { 0: [0, 0], 90: [0, box.width], 180: [box.width, box.height], 270: [box.height, 0] };
    const [x, y] = origins[rotation] || [0, 0];
    page.drawPage(background, { x, y, rotate: degrees(-rotation) });
  }
  for (const field of plan.fields) {
    let x = field.x;
    for (const run of field.runs) {
      page.drawText(run.text, { x, y: field.y, size: field.size, color: color(field.ink), font: await useFont(doc, run.key) });
      x += run.width * field.size;
    }
  }
  if (data.template && data.christmas) {
    for (const x of [width * 0.16, width * 0.84]) {
      for (let i = 0; i < 3; i++) {
        const half = 9 + 4 * i;
        page.drawSvgPath("M " + -half + " 0 L 0 -20 L " + half + " 0 Z", { x, y: height * 0.64 - 8 * i, color: rgb(.05,.36,.26) });
      }
    }
  }
  const signature = data.layout?.signature;
  if (signature) {
    const w = width * 0.19, h = height * 0.10, at = position(signature, template, w, h);
    const point = ([px, py]) => ({ x: at.x + px * w, y: at.y + (1 - py) * h });
    for (const stroke of signature.strokes) {
      for (let i = 1; i < stroke.length; i++) {
        page.drawLine({ start: point(stroke[i - 1]), end: point(stroke[i]), thickness: 1.6, lineCap: LineCapStyle.Round, color: color("#172b24") });
      }
    }
  }
  if (plan.qrText) await drawQR(page, template, data.layout.qr, plan.qrText);
  return doc.save();
}

export async function previewPNG(bytes) {
  const pdfjs = await import("/workshop-certificate-generator/lib/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = libRoot + "pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ data: bytes, isEvalSupported: false, enableXfa: false,
    cMapUrl: libRoot + "cmaps/", cMapPacked: true, standardFontDataUrl: libRoot + "standard_fonts/" });
  const documentPDF = await task.promise;
  try {
    const page = await documentPDF.getPage(1);
    const normal = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(1.15, 1800 / Math.max(normal.width, normal.height)) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    return await new Promise((resolve, reject) => canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error("Could not render the certificate preview."));
    }, "image/png"));
  } finally {
    await documentPDF.destroy();
  }
}
