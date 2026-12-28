import { go } from '../router.js';
import { button, h, icon } from '../ui.js';

/** Erscheint in Safari auf dem iPhone: zuerst auf den Home-Bildschirm, dann loslegen. */
export function installView(root) {
  const step = (symbol, ...text) => h('li', {}, icon(symbol), h('p', {}, ...text));
  root.append(h('main', { class: 'scroll install' },
    h('div', { class: 'why' },
      h('img', { src: 'icons/icon-180.png', alt: '', width: '88', height: '88' }),
      h('h1', {}, 'Leg die App zuerst auf den Home-Bildschirm'),
      h('p', {}, 'Safari und die App auf dem Home-Bildschirm speichern getrennt. Lieder, die du hier einträgst, tauchen dort nicht auf.')),
    h('div', {},
      h('ol', {},
        step('share', 'Tipp auf ', h('b', {}, 'Teilen'), '. Siehst du das Symbol nicht, tipp zuerst auf die drei Punkte.'),
        step('addhome', 'Wähl ', h('b', {}, 'Zum Home-Bildschirm'), '.'),
        step('check', 'Lass ', h('b', {}, 'Als Web-App öffnen'), ' an, falls es dasteht, und tipp auf ', h('b', {}, 'Hinzufügen'), '.'),
        step('play', 'Öffne ab jetzt immer das neue ', h('b', {}, 'Klavier'), '-Symbol.')),
      button('Trotzdem in Safari ansehen', () => go('library'), { kind: 'quiet' }))));
}
