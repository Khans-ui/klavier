// Kleine Helfer für die Oberfläche: Elemente bauen, Symbole, Fenster, kurze Meldungen.

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (typeof value === 'boolean' || typeof value === 'function') el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const SHAPES = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  left: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  right: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  undo: '<path d="M8 5L4 9l4 4M4 9h9a5.5 5.5 0 010 11H9"/>',
  again: '<path d="M5 4v5h5M5.6 9A7.5 7.5 0 114.6 14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M5 15.5V6a1.5 1.5 0 011.5-1.5H15"/>',
  pencil: '<path d="M4.5 19.5l1-4L16 5l3 3L8.5 18.5z"/>',
  options: '<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.5"/><circle cx="8" cy="16" r="2.5"/>',
  share: '<path d="M12 15V3.5M8 7l4-4 4 4M8 10.5H5.5v10h13v-10H16"/>',
  dots: '<circle cx="5.5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="18.5" cy="12" r="1" fill="currentColor"/>',
  addhome: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/>',
};

export function icon(name) {
  const box = h('span', { class: 'icon', 'aria-hidden': 'true' });
  box.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${SHAPES[name]}</svg>`;
  return box;
}

export const button = (label, onclick, { kind = '', symbol = null, ...rest } = {}) =>
  h('button', { type: 'button', class: `btn ${kind}`, onclick, ...rest }, symbol && icon(symbol), label && h('span', {}, label));

/** Knopf nur mit Symbol. `label` wird vorgelesen. */
export const iconButton = (symbol, label, onclick, { kind = '', ...rest } = {}) =>
  h('button', { type: 'button', class: `btn icon-only ${kind}`, 'aria-label': label, onclick, ...rest }, icon(symbol));

/** Auswahl aus wenigen Möglichkeiten, eine ist aktiv. options: [[Wert, Text], …] */
export function segments(options, value, onpick, { label, kind = '' } = {}) {
  const box = h('div', { class: `segments ${kind}`, role: 'group', 'aria-label': label });
  const paint = (current) => {
    for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.value === String(current)));
  };
  for (const [v, text] of options) {
    box.append(h('button', {
      type: 'button', 'data-value': String(v),
      onclick: () => {
        paint(v);
        onpick(v);
      },
    }, text));
  }
  paint(value);
  box.paint = paint;
  return box;
}

/** Zahl mit Minus und Plus. Gedrückt halten zählt weiter. */
export function stepper({ value, min, max, step, label, caption = label, onchange }) {
  const number = h('output', {}, String(value));
  const change = (dir) => {
    const next = Math.min(max, Math.max(min, (dir > 0 ? Math.floor(value / step) + 1 : Math.ceil(value / step) - 1) * step));
    if (next === value) return;
    value = next;
    number.textContent = value;
    onchange(value);
  };
  const holdable = (symbol, text, dir) => {
    let timer = null;
    const stop = () => clearTimeout(timer);
    const again = () => {
      change(dir);
      timer = setTimeout(again, 110);
    };
    return iconButton(symbol, text, (e) => e.detail === 0 && change(dir), {
      onpointerdown: () => {
        change(dir);
        timer = setTimeout(again, 450);
      },
      onpointerup: stop, onpointerleave: stop, onpointercancel: stop,
    });
  };
  return h('div', { class: 'stepper', role: 'group', 'aria-label': label },
    holdable('minus', `${label} langsamer`, -1),
    h('div', { class: 'value' }, number, caption && h('small', {}, caption)),
    holdable('plus', `${label} schneller`, 1));
}

/** Öffnet ein Fenster. `build(close)` liefert den Inhalt, `close(wert)` beendet es. */
export function openDialog(build, { kind = '' } = {}) {
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: kind });
    const close = (value = null) => {
      if (!dialog.isConnected) return;
      dialog.close();
      dialog.remove();
      resolve(value);
    };
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      close();
    });
    dialog.addEventListener('click', (e) => e.target === dialog && close());
    // Fokus auf das Fenster selbst, sonst springt auf dem iPhone gleich die Tastatur auf
    dialog.append(h('div', { class: 'dialog-body', tabindex: '-1', autofocus: '' }, build(close)));
    document.body.append(dialog);
    dialog.showModal();
  });
}

/** Frage mit Knöpfen. choices: [[Wert, Text, Art], …]. Abbrechen ergibt null. */
export const ask = (title, text, choices) => openDialog((close) => [
  h('h2', {}, title),
  text && h('p', {}, text),
  h('div', { class: 'choices' }, choices.map(([value, label, kind = '']) => button(label, () => close(value), { kind }))),
]);

export const askText = ({ title, value = '', placeholder = '', ok = 'Fertig' }) => openDialog((close) => {
  const input = h('input', { type: 'text', value, placeholder, maxlength: '80', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': title });
  const form = h('form', {
    class: 'line',
    onsubmit: (e) => {
      e.preventDefault();
      if (input.value.trim()) close(input.value.trim());
      else input.focus();
    },
  }, input, h('button', { class: 'btn primary', type: 'submit' }, ok));
  queueMicrotask(() => {
    input.focus();
    input.select();
  });
  return [h('h2', {}, title), form];
}, { kind: 'top' });

let toastTimer = null;
export function toast(text) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = h('div', { class: 'toast', role: 'status' });
    document.body.append(el);
  }
  // Über offenen Fenstern bleiben
  if (el.showPopover) {
    el.popover = 'manual';
    el.hidePopover?.();
    el.showPopover();
  }
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 2600);
}

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
