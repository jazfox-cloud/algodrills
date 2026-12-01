import JSZip from "jszip";
import { rosterTable, rosterColumns, rosterGroups, certificateName, manifest } from "./roster.js";
import { loadTemplate, planCertificate, renderCertificate, previewPNG } from "./certificates.js";
import { RecipientIssue } from "./fonts.js";
export { teacherFile, readTeacherFile } from "./reissue-file.js";

function fileResponse(contents, type, name) {
  const headers = { "Content-Type": type };
  if (name) headers["X-Download-Name"] = name;
  return new Response(contents, { headers });
}

export async function processCertificate(action, data) {
  const { headers, rows } = await rosterTable(data);
  if (action === "columns") return Response.json(headers);
  const columns = rosterColumns(headers, data.mapping);
  if (action === "grid") {
    const keys = ["student", "recipient_id", "course_id", "name", "course", "skill"];
    return Response.json({ headers, rows, editable: keys.filter(key => key in columns).map(key => columns[key]) });
  }
  if (!data.issuer?.trim()) throw new Error("Enter the name of the issuing organization or instructor.");
  const groups = rosterGroups(rows, columns);
  if (action === "reissue") return reissueCertificate(data, groups[data.index], data.name);
  const template = await loadTemplate(data);
  if (action === "preview") {
    const group = groups[data.index];
    if (!group || group.issue) throw new Error("This record is held for review.");
    const plan = await planCertificate(group, template, data, 1);
    const pdf = await renderCertificate(template, data, plan);
    return fileResponse(await previewPNG(pdf), "image/png");
  }
  if (action !== "review" && action !== "batch") throw new Error("Unknown certificate action.");
  const zip = action === "batch" ? new JSZip() : null;
  for (const [index, group] of groups.entries()) {
    if (group.issue) continue;
    try {
      const plan = await planCertificate(group, template, data, 1);
      if (zip) zip.file(certificateName(group, 1), await renderCertificate(template, data, plan));
    } catch (error) {
      if (!(error instanceof RecipientIssue)) throw error;
      group.issue = error.message;
    }
    if (index % 12 === 11) await new Promise(resolve => setTimeout(resolve, 0));
  }
  if (!zip) return Response.json(groups);
  zip.file("issuance-manifest.csv", manifest(groups));
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return fileResponse(bytes, "application/zip", "workshop-certificates-v1.zip");
}

export async function reissueCertificate(settings, issued, name) {
  if (!issued || issued.issue) throw new Error("This record is held for review.");
  if (!name?.trim() || name.trim() === issued.name) throw new Error("Enter a corrected name to download v2.");
  const group = { ...issued, name: name.trim() };
  const template = await loadTemplate(settings);
  const plan = await planCertificate(group, template, settings, 2);
  return fileResponse(await renderCertificate(template, settings, plan), "application/pdf", certificateName(group, 2));
}
