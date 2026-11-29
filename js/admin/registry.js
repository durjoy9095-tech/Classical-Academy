// Section registry: every admin/teacher/moderator page registers itself here.
export const sections = {};
export const reg = (name, fn) => { sections[name] = fn; };
