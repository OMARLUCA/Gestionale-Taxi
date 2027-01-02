/*
  Gestionale Taxi
  Copyright (c) 2026 Omar Cazzaniga. Tutti i diritti riservati. All Rights Reserved.
  Software proprietario: è vietato copiarlo, riprodurlo, modificarlo, distribuirlo o usarlo,
  in tutto o in parte, senza il permesso scritto dell'autore. Licenza completa nel file LICENSE.
*/
/* Gestionale Taxi — Service Worker
   Alza il numero di versione quando cambi index.html o gli asset,
   così il vecchio cache viene ripulito e i client prendono la nuova versione. */
const VERSION = 'taxi31-v73';
const SHELL_CACHE = 'shell-' + VERSION;
const RUNTIME_CACHE = 'runtime-' + VERSION;

// File "guscio" dell'app, precaricati all'installazione: bastano per aprirla offline.
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './supabase.min.js',
  './icon-192.png?v=2',
  './icon-512.png?v=2',
  './icon-maskable-512.png?v=2',
  './apple-touch-icon.png?v=2',
  './modelli/corrispettivi-pagina-1.png',        // modelli del registro corrispettivi: servono anche offline
  './modelli/corrispettivi-intestazione-1.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))  // sempre dal server, mai dalla memoria del browser
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      // Tolgo solo le MIE cassette vecchie (shell-taxi31…, runtime-taxi31…): quelle della versione di prova,
      // che vive sullo stesso indirizzo omarluca.github.io, non le tocco.
      keys.filter((k) => /^(shell|runtime)-taxi31-/.test(k) && k !== SHELL_CACHE && k !== RUNTIME_CACHE)
          .map((k) => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;                 // POST/PUT ecc. → rete diretta

  const url = new URL(req.url);

  // Supabase (auth + database): SEMPRE rete, mai cache. Offline fallisce e l'app
  // continua coi dati locali, com'è già progettata.
  if (url.hostname.endsWith('.supabase.co')) return;

  // Solo la pagina principale dell'app passa dalla memoria: tutto il resto va in rete.
  const base = new URL(self.registration.scope).pathname;
  if (url.origin === self.location.origin && url.pathname.startsWith(base + 'area/')) return;
  if (req.mode === 'navigate' && url.pathname !== base && url.pathname !== base + 'index.html') return;

  // Navigazioni (apertura pagina): la pagina arriva SUBITO dalla memoria del telefono (così il logo
  // d'avvio non sparisce e l'app si apre anche con poco segnale) e intanto la riscarico in sottofondo.
  // Quando carichi una versione nuova e alzi VERSION qui sopra, la vedi dalla riapertura successiva.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cached = await caches.match('./index.html');
      const rete = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put('./index.html', copy));
        }
        return res;
      });
      if (cached) { event.waitUntil(rete.catch(() => {})); return cached; }
      return rete.catch(() => caches.match('./index.html'));
    })());
    return;
  }

  // Tutto il resto (asset locali + librerie CDN): cache-first, con aggiornamento in rete.
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetching = fetch(req).then((res) => {
        if (res && res.status === 200 && (res.type === 'basic' || res.type === 'cors')) {
          const copy = res.clone();
          caches.open(RUNTIME_CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || fetching;
    })
  );
});
