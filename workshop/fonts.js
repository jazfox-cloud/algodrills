import { PDFDocument, StandardFonts } from "pdf-lib";
import { readBytes } from "./roster.js";

export class RecipientIssue extends Error {}

const fontRoot = "/workshop-certificate-generator/lib/fonts/";
const metrics = await PDFDocument.create({ updateMetadata: false });
const latin = metrics.embedStandardFont(StandardFonts.Helvetica);
const latinCodepoints = new Set(latin.getCharacterSet());
const sources = new Map();
const fontsByDocument = new WeakMap();
const characterKeys = new Map();
let ranges;

async function fontKey(char) {
  const code = char.codePointAt(0);
  if (latinCodepoints.has(code)) return "Helvetica";
  if (!characterKeys.has(code)) {
    if (!ranges) {
      const reply = await fetch(fontRoot + "ranges.json");
      if (!reply.ok) throw new Error("Could not load the international certificate font.");
      ranges = await reply.json();
    }
    const match = ranges.find(item => item.ranges.some(([start, end]) => start <= code && code <= end));
    characterKeys.set(code, match?.name);
  }
  const key = characterKeys.get(code);
  if (!key) throw new RecipientIssue("Some characters are unavailable in the certificate font.");
  return key;
}

export async function useFont(doc, key) {
  let cache = fontsByDocument.get(doc);
  if (!cache) {
    cache = new Map();
    fontsByDocument.set(doc, cache);
  }
  if (!cache.has(key)) {
    if (key === "Helvetica") {
      cache.set(key, doc === metrics ? latin : doc.embedStandardFont(StandardFonts.Helvetica));
    } else {
      const { default: fontkit } = await import("@pdf-lib/fontkit");
      doc.registerFontkit(fontkit);
      if (!sources.has(key)) sources.set(key, await readBytes(fontRoot + key));
      cache.set(key, await doc.embedFont(sources.get(key), { subset: true }));
    }
  }
  return cache.get(key);
}

export async function measureRuns(text) {
  if (/[\u0590-\u08ff]/u.test(text)) throw new RecipientIssue("Right-to-left text needs manual typesetting.");
  if (/[\p{Cc}\p{Cs}\p{Cf}\p{Zl}\p{Zp}]/u.test(text)) throw new RecipientIssue("Remove control characters from the certificate text.");
  const runs = [];
  for (const char of text) {
    const key = await fontKey(char);
    const previous = runs.at(-1);
    if (previous?.key === key) previous.text += char;
    else runs.push({ key, text: char });
  }
  for (const run of runs) {
    const font = await useFont(metrics, run.key);
    run.width = font.widthOfTextAtSize(run.text, 1);
  }
  return runs;
}
