// Auf welchem Gerät laufen wir, und wurde die App vom Home-Bildschirm gestartet?
const ua = navigator.userAgent;

export const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

/** iOS-Version als Zahl, zum Beispiel 18.4. Unbekannt ergibt 99. */
export const iosVersion = (() => {
  const [, major, minor] = ua.match(/OS (\d+)_(\d+)/) ?? [];
  return isIOS && major ? Number(major) + Number(minor) / 10 : 99;
})();
