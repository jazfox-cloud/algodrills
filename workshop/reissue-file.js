const format = "algodrills-teacher-reissue";

export function teacherFile(settings, groups) {
  const { issuer, christmas, template = "", layout = null } = settings;
  const issued = groups.filter(group => !group.issue).map(group => ({
    student: group.student, course_id: group.course_id, name: group.name, course: group.course,
    skills: group.skills, rows: [group.rows[0]],
  }));
  return JSON.stringify({
    format, version: 1,
    settings: { issuer, christmas, template, layout, sample: settings.roster ? "" : settings.sample || "" },
    issued,
  });
}

export function readTeacherFile(text) {
  const invalid = "Choose the teacher reissue JSON saved after downloading your class ZIP.";
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error(invalid);
  }
  const settings = file?.settings;
  if (file?.format !== format || file.version !== 1 || typeof settings?.issuer !== "string" ||
      !settings.issuer.trim() || typeof settings.christmas !== "boolean" || typeof settings.template !== "string" ||
      !["", "standard", "skills", "christmas"].includes(settings.sample) ||
      (settings.layout !== null && (!settings.layout || typeof settings.layout !== "object" || Array.isArray(settings.layout))) ||
      !Array.isArray(file.issued) || !file.issued.length || !file.issued.every(validRecipient)) {
    throw new Error(invalid);
  }
  return file;
}

function validRecipient(group) {
  return group && ["student", "name", "course"].every(key => typeof group[key] === "string" && group[key].trim()) &&
    typeof group.course_id === "string" && Array.isArray(group.skills) && group.skills.every(skill => typeof skill === "string") &&
    !group.issue && Array.isArray(group.rows) && Number.isSafeInteger(group.rows[0]) && group.rows[0] >= 2;
}
