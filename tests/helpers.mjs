// Werkzeug für die Ablauf-Tests: startet die App in einem simulierten iPhone.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { serve } from '../tools/serve.mjs';

const { chromium } = await import('playwright').catch(() => createRequire('/opt/node-tools/node_modules/')('playwright'));

export const PHONES = {
  'iPhone 15': { width: 852, height: 393, left: 59, right: 59, bottom: 21, top: 0 },
  'iPhone SE': { width: 667, height: 375, left: 0, right: 0, bottom: 0, top: 0 },
  'iPhone 13 mini': { width: 812, height: 375, left: 50, right: 50, bottom: 21, top: 0 },
  'iPhone 17 Pro Max': { width: 956, height: 440, left: 62, right: 62, bottom: 21, top: 0 },
  'iPhone 15 hoch': { width: 393, height: 852, left: 0, right: 0, bottom: 34, top: 59 },
};
const AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';

export const appDir = fileURLToPath(new URL('..', import.meta.url));
export const startServer = async (dir = appDir) => {
  const server = await serve(dir);
  return { url: `http://localhost:${server.address().port}/`, stop: () => server.close() };
};

const { url, stop } = await startServer();
export const appUrl = url;
const browser = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });

/** Öffnet die App auf einem Gerät. `standalone: false` heißt: in Safari statt vom Home-Bildschirm. */
export async function open({ phone = 'iPhone 15', standalone = true, init = null, to = url } = {}) {
  const { width, height, ...insets } = PHONES[phone];
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, userAgent: AGENT, acceptDownloads: true });
  await context.addInitScript((value) => Object.defineProperty(navigator, 'standalone', { value, configurable: true }), standalone);
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(`${e.message} ${e.stack}`));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
  await page.goto(to);

  const app = {
    page, context, cdp, errors, insets,
    tap: (name, options = {}) => page.getByRole('button', { name, exact: true, ...options }).first().tap(),
    sees: (text) => page.getByText(text).first().waitFor(),
    has: (text) => page.getByText(text).first().isVisible(),
    /** Tippt mit echten Berührungen auf Tasten, mehrere auf einmal sind ein Akkord. */
    async keys(...tones) {
      const points = [];
      for (const [id, m] of tones.entries()) {
        const box = await page.locator(`.key[data-m="${m}"]`).first().boundingBox();
        points.push({ x: box.x + box.width / 2, y: box.y + box.height - 12, id });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
    /** Leuchtende Tasten, zum Beispiel ['48l5', '60r1']. Gehaltene haben ein ~ davor. */
    lit: () => page.$$eval('.key[data-state]', (keys) => [...new Set(keys.map((k) => `${k.dataset.state === 'hold' ? '~' : ''}${k.dataset.m}${k.dataset.hand}${k.querySelector('.finger').textContent}`))].sort()),
    /** Alles, was gespeichert ist */
    saved: () => page.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open('klavier');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const tx = request.result.transaction(['songs', 'progress', 'settings']);
        const all = Object.fromEntries(['songs', 'progress'].map((n) => [n, tx.objectStore(n).getAll()]));
        tx.oncomplete = () => {
          request.result.close();
          resolve({ songs: all.songs.result, progress: all.progress.result });
        };
      };
    })),
    async newSong(title) {
      await app.tap('Neues Lied');
      await page.getByPlaceholder('Titel').fill(title);
      await app.tap('Anlegen');
      await page.locator('.board .key').first().waitFor();
    },
    close: () => context.close(),
  };
  return app;
}

export async function finish() {
  await browser.close();
  stop();
}
