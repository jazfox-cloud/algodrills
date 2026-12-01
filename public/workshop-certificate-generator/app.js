const get = (id) => document.getElementById(id);
let reviewed;
let groups;
let lastExport;
let exportedGroups = [];
let busy = false;
let previewUrl;
const undoHistory = [];
const redoHistory = [];
let activeStep = "certificate";
let designSeen = false;
let zoom = null;
const defaultLayout = {
  name: { x: 50, y: 45, size: 36, color: "#172b24", align: "center" },
  course: { x: 50, y: 57, size: 19, color: "#172b24", align: "center" },
  issuer: { x: 50, y: 83, size: 11, color: "#172b24", align: "center" },
};
const designProps = ["x", "y", "size", "color", "align"];
let designField = "name";
const fieldButtons = [...document.querySelectorAll("button[data-field]")];
const handles = fieldButtons.filter((button) => button.classList.contains("design-handle"));
const dragText = get("drag-text");

function fieldStyle(key) {
  return reviewed?.layout?.[key] || defaultLayout[key];
}

function fieldText(key) {
  const group = groups?.[get("person").value];
  return key === "issuer" ? "Issued by " + reviewed?.issuer : group?.[key] || "";
}

function syncDesign() {
  const style = fieldStyle(designField);
  for (const key of designProps) get("design-" + key).value = style[key];
  get("design-hex").textContent = style.color.toUpperCase();
  get("studio-selection").textContent = document.querySelector(`.design-field-list [data-field="${designField}"] strong`).textContent;
  for (const button of fieldButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.field === designField));
  }
  for (const handle of handles) {
    const key = handle.dataset.field;
    const position = fieldStyle(key);
    handle.style.left = position.x + "%";
    handle.style.top = position.y + "%";
    handle.style.width = Math.max(9, Math.min(70, fieldText(key).length * position.size / 16)) + "%";
    handle.dataset.align = position.align;
  }
}

function status(message, error = false) {
  get("status").textContent = message;
  get("status").hidden = !message;
  get("status").toggleAttribute("data-error", error);
}

function buttons() {
  const ready = Boolean(reviewed && get("person").value !== "");
  const blocked = busy || !ready;
  const reopened = Boolean(lastExport && !reviewed && activeStep === "create");
  get("demo-note").hidden = !(reopened ? lastExport.sample : get("sample").value);
  get("class-export").hidden = reopened;
  get("export-back").hidden = reopened;
  get("save-for-later").hidden = !reviewed || lastExport !== reviewed;
  get("start-new-class").hidden = !reopened;
  get("save-reissue-file").disabled = busy || !lastExport;
  if (activeStep === "design" && ready && !get("figure").hidden) designSeen = true;
  document.querySelector("main").dataset.currentStep = activeStep;
  get("review").disabled = busy;
  get("preview").disabled = blocked;
  get("batch").disabled = blocked;
  get("email-draft").disabled = blocked;
  const exportReady = reviewed ? groups.filter((group) => !group.issue).length : 0;
  const held = reviewed ? groups.length - exportReady : 0;
  get("export-count").textContent = exportReady + (exportReady === 1 ? " certificate" : " certificates");
  get("export-held").textContent = held;
  get("export-held-row").hidden = held === 0;
  get("export-title").textContent = reviewed && lastExport === reviewed ?
    "Class certificates exported" : "Export your certificates";
  get("continue-design").disabled = blocked;
  get("continue-create").disabled = blocked;
  get("participant-grid").disabled = busy || !reviewed;
  get("undo").disabled = busy || !undoHistory.length;
  get("redo").disabled = busy || !redoHistory.length;
  get("signature").disabled = busy || (blocked && !reviewed?.layout?.signature);
  get("qr-code").disabled = busy || (blocked && !reviewed?.layout?.qr);
  get("data-grid").disabled = busy || !reviewed;
  for (const step of document.querySelectorAll("[data-step]")) {
    const key = step.dataset.step;
    step.disabled = busy || (key === "design" && !ready) || (key === "create" && !ready && !lastExport);
    const complete = key === "certificate" ? Boolean(get("issuer").value.trim()) :
      key === "create" ? Boolean(lastExport && (reopened || lastExport === reviewed)) :
      key === "design" ? Boolean(reviewed && designSeen) : Boolean(reviewed);
    step.toggleAttribute("data-complete", complete);
    step.setAttribute("aria-label", step.textContent.trim() + (complete ? ", complete" : ""));
    if (key === activeStep) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
  }
  const issuedGroup = exportedGroups[get("issued-person").value];
  get("reissue").disabled = busy || !issuedGroup || !get("corrected").value.trim() ||
    get("corrected").value.trim() === issuedGroup.name;
  get("setup").hidden = activeStep === "design" || activeStep === "create";
  get("certificate-panel").hidden = activeStep !== "certificate";
  get("participants-panel").hidden = activeStep !== "participants";
  get("results").hidden = activeStep === "certificate" || (activeStep === "participants" && !reviewed);
  get("designer").hidden = activeStep !== "design";
  document.querySelector(".studio-roster").hidden = activeStep !== "participants";
  get("create-certificate").hidden = activeStep !== "create";
  const progress = "Step " + (stepTargets.indexOf(activeStep) + 1) + " of 4 · " +
    (reopened ? "Reissue one certificate" : stepTitles[activeStep]);
  if (get("step-progress").textContent !== progress) get("step-progress").textContent = progress;
}

async function run(work) {
  if (busy) return;
  busy = true;
  get("setup").inert = true;
  get("person").disabled = true;
  get("corrected").disabled = true;
  get("designer").inert = true;
  buttons();
  try {
    await work();
  } catch (error) {
    status(error.message, true);
  } finally {
    busy = false;
    get("setup").inert = false;
    get("person").disabled = false;
    get("corrected").disabled = false;
    get("designer").inert = false;
    buttons();
  }
}

function fileData(file) {
  if (!file) return Promise.resolve("");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.readAsDataURL(file);
  });
}

async function request(action, settings, fields = {}) {
  const { processCertificate } = await import("./engine.js");
  return processCertificate(action, { ...settings, ...fields });
}

function clearPreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  get("figure").hidden = true;
  get("picture").removeAttribute("src");
}

function revisionSelection() {
  const group = exportedGroups[get("issued-person").value];
  get("revision").hidden = !group;
  if (group) {
    get("original").textContent = `Original: ${group.name} · ${group.student} · ${group.course}`;
    get("corrected").value = group.name;
  }
  buttons();
}

function setIssuedClass(settings, records, selected) {
  lastExport = settings;
  exportedGroups = records;
  const issued = get("issued-person");
  issued.replaceChildren();
  records.forEach((group, index) => {
    if (!group.issue) issued.add(new Option(`${group.name} — ${group.student} / ${group.course_id || group.course}`, index));
  });
  if (selected !== undefined) issued.value = selected;
  get("issued-issuer").textContent = settings ? "Issued by " + settings.issuer : "";
  revisionSelection();
}

function selection() {
  clearPreview();
  const group = groups?.[get("person").value];
  get("studio-chosen").textContent = group?.name || "";
  get("studio-student").textContent = group ? `Student ID · ${[group.student, group.course_id].filter(Boolean).join(" / ")}` : "";
  get("studio-student").title = group ? "Student ID and optional course ID" : "";
  get("field-value-name").textContent = group?.name || "";
  get("field-value-course").textContent = group?.course || "";
  get("field-value-issuer").textContent = reviewed?.issuer || "";
  const match = group && exportedGroups.findIndex((old) => !old.issue &&
    old.student === group.student && old.course_id === group.course_id);
  if (match >= 0 && group) {
    get("issued-person").value = String(match);
    revisionSelection();
  }
  buttons();
}

function showReview() {
  const body = get("groups");
  const select = get("person");
  body.replaceChildren();
  select.replaceChildren();
  groups.forEach((group, index) => {
    const row = body.insertRow();
    const fields = [group.name, [group.student, group.course_id].filter(Boolean).join(" / "),
      [group.course, ...group.skills].filter(Boolean).join(" · "), group.rows.join(", "), group.issue || "Ready"];
    for (const field of fields) row.insertCell().textContent = field || "(blank)";
    row.lastElementChild.className = group.issue ? "record-held" : "record-ready";
    if (!group.issue) {
      select.add(new Option(`${group.name} — ${group.student} / ${group.course_id || group.course}`, index));
    }
  });
  const ready = select.options.length;
  get("roster-count").textContent = `${ready} ready · ${groups.length - ready} held`;
  get("studio-template").textContent = reviewed.template ? "Custom PDF template" :
    reviewed.christmas ? "Christmas workshop" : "Standard workshop";
  get("paper-empty").textContent = ready ? "Choose Preview PDF to see this certificate." : "Check the held rows in the class roster to prepare a certificate.";
  status(ready ? "" : "No certificates are ready. Review the held rows in Participants.", !ready);
  selection();
  syncDesign();
}

async function download(response) {
  downloadBlob(await response.blob(), response.headers.get("X-Download-Name"));
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

get("sample").addEventListener("change", () => {
  get("roster").value = "";
  get("mapping").hidden = true;
  if (get("sample").value) get("theme").value = get("sample").value === "christmas" ? "christmas" : "standard";
  buttons();
});
get("roster").addEventListener("change", () => {
  get("mapping").hidden = true;
  get("sample").value = "";
  buttons();
  const file = get("roster").files[0];
  if (!file) return;
  run(async () => {
    if (!file.size) throw new Error("The selected roster is empty. Choose an Excel or CSV file with learners.");
    if (file.size > 17 * 1024 * 1024) throw new Error("Keep the roster below 17 MB.");
    if (!/\.(csv|xlsx)$/i.test(file.name)) throw new Error("Choose a .csv or .xlsx roster.");
    const headers = await (await request("columns", {
      roster: await fileData(file), excel: /\.xlsx$/i.test(file.name),
    })).json();
    const names = headers.map((header) => header.toLowerCase());
    if (names.includes("name") && names.includes("course") &&
        (names.includes("student") || names.includes("recipient_id")) &&
        (!names.includes("skill") || names.includes("course_id"))) {
      status(get("issuer").value.trim() ? "Roster loaded. Review the roster." :
        "Roster loaded. Set the issuer in Certificate before reviewing.");
      return;
    }
    const fields = get("mapping-fields");
    fields.replaceChildren();
    for (const [key, labelText, aliases] of [
      ["student", "Student ID", ["student", "recipient_id", "learner no"]],
      ["course_id", "Course ID (required with skills)", ["course_id", "course id", "workshop id"]],
      ["name", "Full name", ["name", "full name"]],
      ["course", "Course name", ["course", "workshop"]],
      ["skill", "Skill (optional)", ["skill", "competency"]],
    ]) {
      const label = document.createElement("label");
      label.textContent = labelText;
      const select = document.createElement("select");
      select.name = key;
      select.required = key !== "skill" && key !== "course_id";
      select.add(new Option("Select a column", ""));
      headers.forEach((header, index) => {
        if (header) select.add(new Option(`${header} (column ${index + 1})`, index));
      });
      const match = names.findIndex((name) => aliases.includes(name));
      select.value = match < 0 ? "" : String(match);
      label.append(select);
      fields.append(label);
    }
    const skill = fields.querySelector('[name="skill"]');
    const courseId = fields.querySelector('[name="course_id"]');
    const syncCourseId = () => { courseId.required = skill.value !== ""; };
    skill.addEventListener("change", syncCourseId);
    syncCourseId();
    get("mapping").hidden = false;
    status("Match the roster columns, then review the roster.");
  });
});
get("setup").addEventListener("input", (event) => {
  if (event.target.id === "restore-file") return;
  if (lastExport) setIssuedClass(undefined, []);
  if (reviewed) {
    reviewed = undefined;
    designSeen = false;
    clearPreview();
    status("Settings changed. Review the roster again.");
  }
  buttons();
});
get("setup").addEventListener("submit", (event) => {
  event.preventDefault();
  if (activeStep === "certificate") { goToStep("participants"); return; }
  if (!get("issuer").value.trim()) {
    goToStep("certificate");
    status("Enter your issuing organization before reviewing the roster.", true);
    get("issuer").focus();
    return;
  }
  const roster = get("roster").files[0];
  const sample = roster ? "" : get("sample").value;
  if (!roster?.size && !sample) {
    status(roster ? "The selected roster is empty. Choose a file with learners." :
      "Upload your Excel or CSV roster, or choose a fictional sample.", true);
    get("roster").focus();
    return;
  }
  if (reviewed) return;
  run(async () => {
    const template = get("template").files[0];
    if ((roster?.size || 0) + (template?.size || 0) > 17 * 1024 * 1024) {
      throw new Error("Keep the combined files below 17 MB.");
    }
    const settings = {
      roster: await fileData(roster), excel: Boolean(roster && /\.xlsx$/i.test(roster.name)),
      template: await fileData(template), sample,
      issuer: get("issuer").value, christmas: get("theme").value === "christmas",
      mapping: get("mapping").hidden ? null : Object.fromEntries(
        [...get("mapping-fields").querySelectorAll("select")].filter((select) => select.value !== "")
          .map((select) => [select.name, Number(select.value)])),
    };
    status("Reviewing roster…");
    groups = await (await request("review", settings)).json();
    reviewed = settings;
    undoHistory.length = redoHistory.length = 0;
    showReview();
    if (get("person").value !== "") await renderPreview();
  });
});
get("person").addEventListener("change", () => {
  const hadPreview = !get("figure").hidden;
  selection();
  if (hadPreview) run(renderPreview);
});
get("corrected").addEventListener("input", buttons);
get("issued-person").addEventListener("change", revisionSelection);
async function fetchPreview(settings, index) {
  const response = await request("preview", settings, { index });
  const blob = await response.blob();
  const image = await createImageBitmap(blob);
  image.close();
  return blob;
}

function showPreview(blob) {
  clearPreview();
  previewUrl = URL.createObjectURL(blob);
  get("picture").src = previewUrl;
  get("figure").hidden = false;
  syncDesign();
}

async function renderPreview() {
  showPreview(await fetchPreview(reviewed, Number(get("person").value)));
}

function selectField(key) {
  designField = key;
  syncDesign();
}
for (const button of fieldButtons) {
  button.addEventListener("click", (event) => {
    if (event.detail === 0 || !button.classList.contains("design-handle")) selectField(button.dataset.field);
  });
}

async function updateLayout(layout) {
  const settings = { ...reviewed, layout };
  const updated = await (await request("review", settings)).json();
  const selected = get("person").value;
  const index = selected !== "" && updated[selected] && !updated[selected].issue ?
    Number(selected) : updated.findIndex((group) => !group.issue);
  const preview = index >= 0 ? await fetchPreview(settings, index) : null;
  groups = updated;
  reviewed = settings;
  showReview();
  if (preview) {
    get("person").value = String(index);
    selection();
    showPreview(preview);
  }
}

async function commitLayout(layout) {
  const previous = reviewed.layout || null;
  await updateLayout(layout);
  undoHistory.push(previous);
  redoHistory.length = 0;
  buttons();
}

function applyDesign() {
  const style = {};
  for (const key of designProps) {
    const input = get("design-" + key);
    if (input.type === "number" && (input.value === "" || !input.reportValidity())) return;
    style[key] = input.type === "number" ? input.valueAsNumber : input.value;
  }
  run(() => commitLayout({ ...reviewed.layout, [designField]: style }));
}

get("design-color").addEventListener("input", (event) => {
  get("design-hex").textContent = event.target.value.toUpperCase();
});
get("design-apply").addEventListener("click", applyDesign);
get("design-reset").addEventListener("click", () => run(() => commitLayout(null)));
for (const [id, from, to] of [["undo", undoHistory, redoHistory], ["redo", redoHistory, undoHistory]]) {
  get(id).addEventListener("click", () => run(async () => {
    if (!from.length) return;
    const previous = reviewed.layout || null;
    await updateLayout(from.at(-1));
    from.pop();
    to.push(previous);
  }));
}
get("designer").addEventListener("keydown", (event) => {
  if (!(event.metaKey || event.ctrlKey) || event.altKey ||
      event.target.closest("input, textarea, select, [contenteditable]") || get("studio-dialog").open) return;
  const key = event.key.toLowerCase();
  if (key !== "z" && key !== "y") return;
  const action = get(key === "y" || event.shiftKey ? "redo" : "undo");
  if (action.disabled) return;
  event.preventDefault();
  action.click();
});
function placeField(x, y) {
  get("design-x").value = Math.max(10, Math.min(90, Math.round(x)));
  get("design-y").value = Math.max(12, Math.min(90, Math.round(y)));
}

for (const handle of handles) {
  let start;
  handle.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    selectField(handle.dataset.field);
    const style = fieldStyle(designField);
    start = { id: event.pointerId, x: event.clientX, y: event.clientY, style };
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener("pointermove", (event) => {
    if (event.pointerId !== start?.id) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (dragText.hidden && Math.hypot(dx, dy) < 4) return;
    const box = get("picture").getBoundingClientRect();
    placeField(start.style.x + dx / box.width * 100, start.style.y + dy / box.height * 100);
    dragText.textContent = fieldText(designField);
    dragText.style.left = get("design-x").value + "%";
    dragText.style.top = get("design-y").value + "%";
    dragText.style.color = start.style.color;
    dragText.style.fontSize = Math.max(11, start.style.size * box.width / 842) + "px";
    dragText.dataset.align = start.style.align;
    dragText.hidden = false;
  });
  handle.addEventListener("pointerup", (event) => {
    if (event.pointerId !== start?.id) return;
    start = undefined;
    if (dragText.hidden) return;
    dragText.hidden = true;
    applyDesign();
  });
  handle.addEventListener("pointercancel", () => {
    start = undefined;
    dragText.hidden = true;
    syncDesign();
  });
}
get("picture").addEventListener("click", (event) => {
  const box = get("picture").getBoundingClientRect();
  placeField((event.clientX - box.left) / box.width * 100, (event.clientY - box.top) / box.height * 100);
  applyDesign();
});

get("preview").addEventListener("click", () => run(async () => {
  await renderPreview();
  openDialog("Certificate preview", null);
  const image = document.createElement("img");
  image.src = get("picture").src;
  image.alt = get("picture").alt;
  get("dialog-body").append(image);
}));
get("batch").addEventListener("click", () => run(async () => {
  status("Preparing ZIP…");
  await download(await request("batch", reviewed));
  setIssuedClass(reviewed, groups, get("person").value);
  status("Class ZIP downloaded. Save the teacher reissue file to make corrections after closing this tab.");
}));
get("save-reissue-file").addEventListener("click", () => run(async () => {
  const { teacherFile } = await import("./engine.js");
  const contents = teacherFile(lastExport, exportedGroups);
  downloadBlob(new Blob([contents], { type: "application/json" }), "algodrills-teacher-reissue.json");
  status("Teacher reissue file downloaded. Keep it private for future corrections.");
}));
get("restore-file").addEventListener("change", () => {
  const input = get("restore-file");
  const file = input.files[0];
  if (!file) return;
  run(async () => {
    try {
      if (/\.zip$/i.test(file.name)) throw new Error("Open the separate teacher reissue JSON. A class ZIP contains the PDFs and manifest.");
      const { readTeacherFile } = await import("./engine.js");
      const saved = readTeacherFile(await file.text());
      get("setup").reset();
      get("mapping").hidden = true;
      get("person").replaceChildren();
      reviewed = groups = undefined;
      designSeen = false;
      undoHistory.length = redoHistory.length = 0;
      clearPreview();
      setIssuedClass(saved.settings, saved.issued);
      goToStep("create");
      status("Saved class opened. Select the learner by ID to correct one certificate.");
      get("issued-person").focus();
    } finally {
      input.value = "";
    }
  });
});
get("email-draft").addEventListener("click", () => {
  const body = openDialog("Prepare an email draft", async () => {
    const address = recipient.value.trim();
    if (/[\r\n]/.test(address)) throw new Error("Enter one email address.");
    const zip = await (await request("batch", reviewed)).blob();
    const attachment = (await fileData(zip)).match(/.{1,76}/g).join("\r\n");
    const boundary = "algodrills-" + crypto.randomUUID();
    const message = [
      "X-Unsent: 1",
      "To: " + address,
      "Subject: Your workshop certificates",
      "MIME-Version: 1.0",
      'Content-Type: multipart/mixed; boundary="' + boundary + '"',
      "", "--" + boundary, "Content-Type: text/plain; charset=utf-8", "",
      "Attached are the workshop certificates and issuance manifest.",
      "", "--" + boundary, 'Content-Type: application/zip; name="workshop-certificates.zip"',
      'Content-Disposition: attachment; filename="workshop-certificates.zip"',
      "Content-Transfer-Encoding: base64", "", attachment,
      "--" + boundary + "--", "",
    ].join("\r\n");
    downloadBlob(new Blob([message], { type: "message/rfc822" }), "workshop-certificates-draft.eml");
    setIssuedClass(reviewed, groups, get("person").value);
    status("Draft downloaded. Open it in your mail app to review and send. Save the teacher reissue file for later corrections.");
  });
  dialog.classList.add("email-dialog");
  const description = document.createElement("p");
  description.textContent = "Get a draft with the class ZIP attached. Review it in your mail app before sending.";
  body.append(description);
  const recipient = labeledInput(body, "Recipient email", "email", "");
  recipient.required = true;
  recipient.autocomplete = "email";
  get("dialog-save").textContent = "Download draft";
  recipient.focus();
});
get("revision").addEventListener("submit", (event) => {
  event.preventDefault();
  run(async () => {
    const index = Number(get("issued-person").value);
    const name = get("corrected").value.trim();
    const { reissueCertificate } = await import("./engine.js");
    await download(await reissueCertificate(lastExport, exportedGroups[index], name));
    status(`Corrected v2 sent to downloads for ${name}. The class ZIP still contains the original v1 PDFs.`);
  });
});

const stepTargets = ["certificate", "participants", "design", "create"];
const stepTitles = {
  certificate: "Choose the certificate",
  participants: "Review the roster",
  design: "Lay out the certificate",
  create: "Export certificates",
};
const steps = document.querySelector(".studio-steps");
new ResizeObserver(() => {
  document.querySelector("main").style.setProperty("--steps-height", steps.offsetHeight + "px");
}).observe(steps);
function goToStep(step, { allowImportFirst = false } = {}) {
  if (!allowImportFirst && activeStep === "certificate" && step === "participants" && !get("issuer").value.trim()) {
    status("Enter your issuing organization to continue.", true);
    get("issuer").focus();
    return;
  }
  if (step !== activeStep) status("");
  activeStep = step;
  buttons();
  window.scrollTo(0, 0);
  if (step === "design" && get("person").value !== "" && get("figure").hidden) run(renderPreview);
}
for (const button of document.querySelectorAll("[data-step]")) {
  button.addEventListener("click", () => goToStep(button.dataset.step));
}
for (const button of document.querySelectorAll("[data-next]")) {
  button.addEventListener("click", () => goToStep(button.dataset.next));
}
get("back-to-roster").addEventListener("click", () => goToStep("participants"));
get("participant-grid").addEventListener("click", () => get("data-grid").click());

const mat = document.querySelector(".paper-mat");
const picture = get("picture");
function fitRatio() {
  const style = getComputedStyle(mat);
  const inner = mat.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  return Math.min(860, inner) / (picture.naturalWidth / 1.15);
}
function updateZoom() {
  if (!picture.naturalWidth || !mat.clientWidth) return;
  const ratio = zoom ?? fitRatio();
  get("figure").style.width = (picture.naturalWidth / 1.15 * ratio) + "px";
  get("zoom-level").value = Math.round(ratio * 100) + "%";
  get("zoom-fit").setAttribute("aria-pressed", String(zoom === null));
  get("zoom-actual").setAttribute("aria-pressed", String(zoom === 1));
}
new ResizeObserver(updateZoom).observe(mat);
picture.addEventListener("load", updateZoom);
for (const [id, step] of [["zoom-out", -.1], ["zoom-in", .1]]) {
  get(id).addEventListener("click", () => {
    zoom = Math.max(.15, Math.min(2, (zoom ?? fitRatio()) + step));
    updateZoom();
  });
}
get("zoom-fit").addEventListener("click", () => { zoom = null; updateZoom(); });
get("zoom-actual").addEventListener("click", () => { zoom = 1; updateZoom(); });

const dialog = get("studio-dialog");
let saveDialog;
function openDialog(title, save) {
  dialog.classList.remove("email-dialog");
  get("dialog-title").textContent = title;
  get("dialog-body").replaceChildren();
  get("dialog-error").textContent = "";
  get("dialog-save").hidden = !save;
  get("dialog-save").textContent = "Apply";
  get("dialog-close").textContent = save ? "Cancel" : "Return to design";
  saveDialog = save;
  dialog.showModal();
  return get("dialog-body");
}
get("dialog-close").addEventListener("click", () => dialog.close());
get("dialog-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!saveDialog || busy) return;
  const controls = [get("dialog-save"), get("dialog-close")];
  controls.forEach((control) => { control.disabled = true; });
  try {
    await saveDialog();
    dialog.close();
  } catch (error) {
    get("dialog-error").textContent = error.message;
  } finally {
    controls.forEach((control) => { control.disabled = false; });
  }
});

function labeledInput(parent, title, type, value) {
  const label = document.createElement("label");
  label.textContent = title;
  const field = document.createElement("input");
  field.type = type;
  field.value = value;
  label.append(field);
  parent.append(label);
  return field;
}

get("data-grid").addEventListener("click", () => run(async () => {
  const { headers, rows, editable } = await (await request("grid", reviewed)).json();
  const body = openDialog("Edit source roster", async () => {
    const selected = groups[get("person").value];
    const settings = { ...reviewed, edited_rows: structuredClone(rows) };
    const updated = await (await request("review", settings)).json();
    const match = updated.findIndex((group) => !group.issue &&
      group.student === selected?.student && group.course_id === selected?.course_id);
    const index = match >= 0 ? match : updated.findIndex((group) => !group.issue);
    const preview = index >= 0 ? await fetchPreview(settings, index) : null;
    reviewed = settings;
    groups = updated;
    showReview();
    if (preview) {
      get("person").value = String(index);
      selection();
      showPreview(preview);
    }
    buttons();
  });
  const add = document.createElement("button");
  add.type = "button";
  add.textContent = "Add Recipient";
  add.addEventListener("click", () => addRow(Array(headers.length).fill("")));
  body.append(add);
  const scroller = document.createElement("div");
  scroller.className = "table roster-editor";
  const table = document.createElement("table");
  const header = table.createTHead().insertRow();
  for (const label of ["Source row", ...headers, "Actions"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    header.append(th);
  }
  const tableBody = table.createTBody();
  function addRow(values) {
    const index = rows.push(values) - 1;
    const row = renderRow(values, index);
    row.querySelector("input")?.focus();
  }
  function renderRow(values, index) {
    const row = tableBody.insertRow();
    row.insertCell().textContent = index + 2;
    headers.forEach((label, column) => {
      const cell = row.insertCell();
      if (!editable.includes(column)) {
        cell.textContent = values[column] ?? "";
        return;
      }
      const input = document.createElement("input");
      input.value = values[column] ?? "";
      input.setAttribute("aria-label", label + ", row " + (index + 2));
      input.addEventListener("input", () => { values[column] = input.value; });
      cell.append(input);
    });
    const actions = row.insertCell();
    for (const [label, act] of [
      ["Duplicate row", () => addRow([...values])],
      ["Delete row", () => { rows[index] = []; row.remove(); add.focus(); }],
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.setAttribute("aria-label", label + " " + (index + 2));
      button.addEventListener("click", act);
      actions.append(button);
    }
    return row;
  }
  rows.forEach((values, index) => {
    if (values.length) renderRow(values, index);
  });
  scroller.append(table);
  body.append(scroller);
}));

function decorationDialog(key, title, defaults, fields) {
  const existing = reviewed.layout?.[key];
  let read;
  const body = openDialog(title, () => commitLayout({
    ...reviewed.layout, [key]: { ...read(), x: x.valueAsNumber, y: y.valueAsNumber },
  }));
  read = fields(body, existing);
  const position = document.createElement("div");
  position.className = "dialog-position";
  body.append(position);
  const x = labeledInput(position, "Horizontal position (%)", "number", existing?.x ?? defaults[0]);
  const y = labeledInput(position, "Vertical position from top (%)", "number", existing?.y ?? defaults[1]);
  for (const input of [x, y]) {
    input.min = "0";
    input.max = "100";
    input.required = true;
  }
  if (existing) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove " + title;
    remove.addEventListener("click", () => run(async () => {
      const layout = { ...reviewed.layout };
      delete layout[key];
      await commitLayout(layout);
      dialog.close();
    }));
    body.append(remove);
  }
}

get("qr-code").addEventListener("click", () => decorationDialog("qr", "QR code", [83, 82], (body, existing) => {
  const value = labeledInput(body, "Text or link", "text", existing?.value ?? "");
  value.required = true;
  value.maxLength = 500;
  const help = document.createElement("p");
  help.textContent = "The code contains the text you enter, with learner fields filled in. For example, Student {{student}} becomes Student W01 for learner W01. You can also use {{course_id}} or {{name}}.";
  body.append(help);
  return () => {
    if (!value.value.trim()) throw new Error("Enter text or a link.");
    return { value: value.value };
  };
}));

get("signature").addEventListener("click", () => decorationDialog("signature", "Signature", [24, 81], (body, existing) => {
  const pad = document.createElement("canvas");
  pad.id = "signature-pad";
  pad.width = 580;
  pad.height = 150;
  pad.setAttribute("aria-label", "Draw your signature");
  const context = pad.getContext("2d");
  context.lineWidth = 2;
  context.lineCap = "round";
  const strokes = structuredClone(existing?.strokes || []);
  let stroke, pointer;
  function redraw() {
    context.clearRect(0, 0, pad.width, pad.height);
    for (const line of strokes) {
      context.beginPath();
      line.forEach(([x, y], index) => index ? context.lineTo(x * pad.width, y * pad.height) :
        context.moveTo(x * pad.width, y * pad.height));
      context.stroke();
    }
  }
  function point(event) {
    const rect = pad.getBoundingClientRect();
    return [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height]
      .map((n) => Math.max(0, Math.min(1, n)));
  }
  pad.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    pointer = event.pointerId;
    stroke = [point(event)];
    strokes.push(stroke);
    pad.setPointerCapture(pointer);
  });
  pad.addEventListener("pointermove", (event) => {
    if (event.pointerId !== pointer || stroke.length >= 2000) return;
    stroke.push(point(event));
    redraw();
  });
  for (const name of ["pointerup", "pointercancel"]) pad.addEventListener(name, () => { pointer = undefined; });
  const clear = document.createElement("button");
  clear.type = "button";
  clear.textContent = "Clear drawing";
  clear.addEventListener("click", () => { strokes.length = 0; redraw(); });
  body.append(pad, clear);
  redraw();
  return () => {
    const lines = strokes.filter((line) => line.length > 1);
    if (!lines.length) throw new Error("Draw a signature before applying it.");
    return { strokes: lines };
  };
}));

function openDemoAnchor() {
  const anchor = location.hash;
  if (anchor === "#restore-class") {
    goToStep("certificate");
    get("restore-class").open = true;
    get("restore-file").focus();
    return;
  }
  if (anchor === "#roster") {
    goToStep("participants", { allowImportFirst: true });
    if (!get("issuer").value) status("You can import your roster now. Set the issuer in Certificate before reviewing.");
    return;
  }
  if (!["#demo", "#designer-demo"].includes(anchor)) return;
  const next = anchor === "#designer-demo" ? "design" : "participants";
  if (reviewed) {
    goToStep(next);
    return;
  }
  if (busy) return;
  if (get("issuer").value || get("roster").files.length || get("template").files.length ||
      get("sample").value ||
      get("theme").selectedOptions[0]?.defaultSelected === false) {
    goToStep(get("issuer").value ? "participants" : "certificate");
    status("Review your current roster settings to open the certificate layout.");
    return;
  }
  const issuer = "AlgoDrills Demo Workshop";
  run(async () => {
    get("sample").value = get("theme").value === "christmas" ? "christmas" : "standard";
    const settings = {
      issuer,
      sample: get("sample").value,
      christmas: get("theme").value === "christmas",
    };
    status("Loading the sample class…");
    groups = await (await request("review", settings)).json();
    reviewed = settings;
    activeStep = location.hash === "#designer-demo" ? "design" : "participants";
    status("");
    get("issuer").value = issuer;
    showReview();
    if (get("person").value !== "") await renderPreview();
  });
}

window.addEventListener("hashchange", openDemoAnchor);
openDemoAnchor();
buttons();
