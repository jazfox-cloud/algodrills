import Papa from "papaparse";

export const sampleRoot = "/workshop-certificate-generator/samples/";
const samples = {
  standard: "roster.csv",
  skills: "competencies.xlsx",
  christmas: "christmas-coding-workshop.csv",
};

export function fromBase64(encoded) {
  return Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
}

export async function readBytes(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Could not load the certificate resource. Please try again.");
  return new Uint8Array(await response.arrayBuffer());
}

function cellText(value) {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString().replace(/T00:00:00.000Z$/, "");
  if (typeof value !== "object") return String(value);
  if (value.richText) return value.richText.map(item => item.text).join("");
  if ("result" in value) return cellText(value.result);
  return value.text || value.error || "";
}

async function readTable(data) {
  const sample = samples[data.sample];
  if (!data.roster && !Object.hasOwn(samples, data.sample)) {
    throw new Error("Upload your Excel or CSV roster, or choose a fictional sample.");
  }
  const bytes = data.roster ? fromBase64(data.roster) : await readBytes(sampleRoot + sample);
  const excel = data.roster ? data.excel : sample.endsWith(".xlsx");
  let rows;
  if (excel) {
    const { default: ExcelJS } = await import("exceljs/dist/exceljs.min.js");
    const book = new ExcelJS.Workbook();
    try {
      await book.xlsx.load(bytes);
    } catch {
      throw new Error("Choose a readable Excel .xlsx workbook.");
    }
    const sheet = book.worksheets[book.views?.[0]?.activeTab || 0] || book.worksheets[0];
    if (!sheet?.rowCount) throw new Error("The roster is empty.");
    rows = [];
    const columns = sheet.getRow(1).cellCount;
    for (let i = 1; i <= sheet.rowCount; i++) {
      const row = sheet.getRow(i);
      rows.push(Array.from({ length: columns }, (_, j) => cellText(row.getCell(j + 1).value)));
    }
  } else {
    const text = new TextDecoder("utf-8").decode(bytes);
    const parsed = Papa.parse(text, { delimiter: ",", skipEmptyLines: false });
    if (parsed.errors.length) throw new Error("Check the CSV quoting and save the roster as UTF-8.");
    rows = parsed.data;
    // A trailing newline ends the last source row; it is not another learner.
    if (rows.at(-1)?.length === 1 && rows.at(-1)[0] === "") rows.pop();
  }
  if (!rows.length) throw new Error("The roster is empty.");
  return { headers: rows[0].map(h => String(h).trim()), rows: rows.slice(1) };
}

let lastTable;
export async function rosterTable(data) {
  const key = data.roster || data.sample;
  if (!lastTable || lastTable.key !== key || lastTable.excel !== data.excel) {
    const table = await readTable(data);
    lastTable = { key, excel: data.excel, table };
  }
  const { headers, rows } = lastTable.table;
  return { headers, rows: data.edited_rows || rows };
}

export function rosterColumns(headers, mapping) {
  if (!mapping) return Object.fromEntries(headers.map((h, i) => [h.toLowerCase(), i]));
  const indexes = Object.values(mapping);
  if (new Set(indexes).size !== indexes.length ||
      indexes.some(i => !Number.isInteger(i) || i < 0 || i >= headers.length)) {
    throw new Error("Map each certificate field to a different source column.");
  }
  return mapping;
}

export function rosterGroups(rows, columns) {
  const studentKey = "student" in columns ? "student" : "recipient_id";
  const grouped = "course_id" in columns;
  if (!(studentKey in columns && "name" in columns && "course" in columns) || ("skill" in columns && !grouped)) {
    throw new Error("Map the student ID, name and course. When listing skills, also map the course ID.");
  }
  const groups = new Map();
  rows.forEach((source, index) => {
    const read = field => String(source[columns[field]] ?? "").trim();
    if (!Object.keys(columns).some(field => read(field))) return;
    const [student, course_id, name, course, skill] = [studentKey, "course_id", "name", "course", "skill"].map(read);
    const row = index + 2;
    const key = student && (!grouped || course_id) ? JSON.stringify([student, course_id]) : "row:" + row;
    let group = groups.get(key);
    if (!group) {
      group = { student, course_id, name, course, skills: [], rows: [], issue: "" };
      groups.set(key, group);
    }
    group.rows.push(row);
    if (group.name !== name || group.course !== course || (!grouped && group.rows.length > 1)) {
      group.issue = "Conflicting name or course for these IDs.";
    } else if (!student || !name || !course || (grouped && !course_id)) {
      group.issue = "Missing ID, name or course.";
    } else if ("skill" in columns && !skill) {
      group.issue = "Missing skill.";
    }
    if (skill && !group.skills.includes(skill)) group.skills.push(skill);
  });
  if (!groups.size) throw new Error("The roster contains no student rows.");
  return [...groups.values()];
}

export function certificateName(group, version) {
  function part(value) {
    if (/^[a-zA-Z0-9_-]{1,48}$/.test(value)) return value;
    return Array.from(new TextEncoder().encode(value), byte => byte.toString(16).padStart(2, "0")).join("").slice(0, 48);
  }
  return [String(group.rows[0]).padStart(3, "0"), part(group.student), part(group.course_id) || "certificate", "v" + version].join("-") + ".pdf";
}

export function manifest(groups) {
  const rows = [["student_id", "course_id", "name", "course", "source_rows", "skills", "pdf", "hold_reason"]];
  for (const g of groups) rows.push([g.student, g.course_id, g.name, g.course, g.rows.join(" "),
    g.skills.join(" | "), g.issue ? "" : certificateName(g, 1), g.issue]);
  return "\uFEFF" + Papa.unparse(rows, { escapeFormulae: true, newline: "\r\n" }) + "\r\n";
}
