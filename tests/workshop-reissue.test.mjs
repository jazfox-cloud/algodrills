import test from "node:test";
import assert from "node:assert/strict";
import { rosterTable } from "../workshop/roster.js";
import { readTeacherFile, teacherFile } from "../workshop/reissue-file.js";

test("an empty roster cannot resolve to a sample", async () => {
  for (const sample of [undefined, "", "unknown"]) {
    await assert.rejects(rosterTable({ roster: "", sample }), /Upload your Excel or CSV roster/);
  }
});

test("teacher copy retains issued identities and design without the uploaded spreadsheet or held rows", () => {
  const settings = { issuer: "Test Studio", roster: "PRIVATE WORKBOOK", template: "template-bytes",
    christmas: false, sample: "", layout: { qr: { value: "Student {{student}}", x: 82, y: 81 } } };
  const original = { student: "A1", course_id: "C", name: "Jordan", course: "Coding", skills: ["Arrays"], rows: [3, 6], issue: "" };
  const file = teacherFile(settings, [original, { ...original, student: "A2" }, { ...original, name: "HELD ROW", issue: "Missing ID" }]);
  const saved = readTeacherFile(file);
  assert.deepEqual(saved.issued.map(group => [group.student, group.name]), [["A1", "Jordan"], ["A2", "Jordan"]]);
  assert.deepEqual(saved.issued[0].rows, [3]);
  assert.deepEqual(saved.settings.layout, settings.layout);
  assert.equal(saved.settings.template, settings.template);
  assert.doesNotMatch(file, /PRIVATE WORKBOOK|HELD ROW/);
  const invalid = { ...saved, issued: [{}] };
  for (const bad of ["not JSON", "null", "{}", JSON.stringify(invalid), JSON.stringify({ ...saved, version: 2 })]) {
    assert.throws(() => readTeacherFile(bad), /teacher reissue JSON/);
  }
});
