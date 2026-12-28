// Merkt, wenn eine neue Version der App bereitliegt. Geladen wird sie erst auf Knopfdruck,
// damit beim Üben nichts dazwischenkommt.

class Updates extends EventTarget {
  registration = null;
  get ready() {
    return Boolean(this.registration?.waiting);
  }
}
export const updates = new Updates();

let checked = 0;
let loading = false;

export async function watchUpdates() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    updates.registration = registration;
    checked = Date.now();
    const tell = () => updates.ready && navigator.serviceWorker.controller && updates.dispatchEvent(new Event('ready'));
    registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange', tell));
    tell();
  } catch (error) {
    console.warn('Offline-Betrieb nicht möglich:', error);
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => loading && location.reload());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - checked > 15 * 60_000) checkForUpdate();
  });
}

/** Sucht jetzt nach einer neuen Version. Ergibt true, wenn eine bereitliegt. Wirft einen Fehler, wenn das Laden nicht klappt. */
export async function checkForUpdate() {
  checked = Date.now();
  const { registration } = updates;
  if (!registration) return false;
  await registration.update();
  const fresh = registration.installing;
  if (fresh) {
    await new Promise((resolve) => fresh.addEventListener('statechange', () => fresh.state !== 'installing' && resolve()));
    if (fresh.state === 'redundant') throw new Error('Neue Version unvollständig');
  }
  return updates.ready;
}

export function applyUpdate() {
  loading = true;
  updates.registration.waiting.postMessage('activate');
}
