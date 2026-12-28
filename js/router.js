// Welche Ansicht gerade zu sehen ist. Kein Browser-Verlauf, damit Wischen am Rand nichts schließt.
const views = {};
let leave = null;

export const register = (all) => Object.assign(views, all);

export function go(name, params = {}) {
  leave?.();
  const root = document.getElementById('app');
  root.replaceChildren();
  root.dataset.view = name;
  leave = views[name](root, params) ?? null;
}
