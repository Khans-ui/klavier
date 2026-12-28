// Schreibt sw.js mit der Liste aller App-Dateien und ihren Prüfsummen.
// Beim Laden prüft der Browser jede Datei. So mischen sich nie alte und neue Dateien, auch wenn
// der Server gerade erst umstellt: Passt eine nicht, bleibt die bisherige Version.
// Nach jeder Änderung einmal ausführen: npm run build
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

async function filesIn(dir) {
  const entries = await readdir(join(root, dir), { withFileTypes: true });
  const found = await Promise.all(entries.map((e) => (e.isDirectory() ? filesIn(join(dir, e.name)) : [join(dir, e.name)])));
  return found.flat();
}

export async function build() {
  const files = ['index.html', 'manifest.webmanifest', ...(await Promise.all(['css', 'js', 'icons', 'sound'].map(filesIn))).flat()]
    .map((f) => relative('.', f).split(sep).join('/'))
    .filter((f) => !f.endsWith('.svg'))
    .sort();
  const sums = await Promise.all(files.map(async (f) => `sha256-${createHash('sha256').update(await readFile(join(root, f))).digest('base64')}`));
  const list = Object.fromEntries([['./', sums[files.indexOf('index.html')]], ...files.map((f, i) => [f, sums[i]])]);
  const version = createHash('sha256').update(JSON.stringify(list)).digest('hex').slice(0, 12);
  return `// Automatisch erzeugt mit „npm run build“. Nicht von Hand ändern.
const CACHE = 'klavier-${version}';
const FILES = ${JSON.stringify(list, null, 2)};

// Alles auf Vorrat laden, damit die App auch ohne Internet läuft.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(Object.entries(FILES).map(([f, integrity]) => new Request(f, { cache: 'reload', integrity })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('klavier-') && name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(event.request, { ignoreSearch: true })) ?? fetch(event.request);
  })());
});
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = await build();
  await writeFile(join(root, 'sw.js'), text);
  console.log('sw.js geschrieben:', text.match(/klavier-\w{12}/)[0]);
}
