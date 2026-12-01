import { build } from "esbuild";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const output = "dist/workshop-certificate-generator";
const lib = path.join(output, "lib");
const fontDir = path.join(lib, "fonts");
const packages = "node_modules/";
const pdfjs = packages + "pdfjs-dist/";
const noto = packages + "@fontsource/noto-sans-sc/";
await mkdir(fontDir, { recursive: true });
await build({
  entryPoints: ["workshop/engine.js"],
  outdir: output,
  format: "esm",
  target: "es2022",
  platform: "browser",
  bundle: true,
  splitting: true,
  chunkNames: "lib/chunks/[name]-[hash]",
  external: ["/workshop-certificate-generator/lib/pdf.min.mjs"],
  minify: true,
  legalComments: "eof",
});
for (const name of ["pdf.min.mjs", "pdf.worker.min.mjs"]) {
  await cp(pdfjs + "legacy/build/" + name, path.join(lib, name));
}
for (const dir of ["cmaps", "standard_fonts"]) await cp(pdfjs + dir, path.join(lib, dir), { recursive: true });

// Only load the font subsets needed for names outside the standard PDF character set.
const subsets = JSON.parse(await readFile(noto + "unicode.json", "utf8"));
const index = [];
for (const [subset, coverage] of Object.entries(subsets)) {
  const name = "noto-sans-sc-" + subset.replace(/[\[\]]/g, "") + "-400-normal.woff";
  const ranges = coverage.split(",").map(token => {
    const [first, last = first] = token.trim().slice(2).split("-");
    return [parseInt(first, 16), parseInt(last, 16)];
  });
  await cp(noto + "files/" + name, path.join(fontDir, name));
  index.push({ name, ranges });
}
await writeFile(path.join(fontDir, "ranges.json"), JSON.stringify(index));
const notices = {
  "pdf-lib": "pdf-lib/LICENSE.md",
  "PDF.js": "pdfjs-dist/LICENSE",
  "Noto Sans SC": "@fontsource/noto-sans-sc/LICENSE",
  "ExcelJS": "exceljs/LICENSE",
  "JSZip": "jszip/LICENSE.markdown",
  "PapaParse": "papaparse/LICENSE",
  "node-qrcode": "qrcode/license",
};
const texts = await Promise.all(Object.entries(notices).map(async ([label, file]) =>
  label + "\n" + await readFile(packages + file, "utf8")));
texts.push("Fontkit\n" + await readFile("workshop/fontkit-license.txt", "utf8"));
await writeFile(path.join(lib, "third-party-notices.txt"), texts.join("\n\n"));
