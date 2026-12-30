import { createHash } from 'node:crypto';
import { readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const projectRoot = import.meta.dirname;
const outputDirectory = resolve(projectRoot, 'dist');

async function listFiles(directory, parent = '') {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const relativePath = parent ? `${parent}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await listFiles(resolve(directory, entry.name), relativePath)));
    } else {
      files.push(relativePath);
    }
  }

  return files;
}

function offlineWorkerPlugin() {
  return {
    name: 'campus-reset-offline-worker',
    apply: 'build',
    async closeBundle() {
      const files = await listFiles(outputDirectory);
      const precache = [
        '/',
        ...files
          .filter((file) => !['sw.js', '_headers'].includes(file) && /\.(html|css|js|mjs|wasm|gz|svg|png|webmanifest|woff2)$/i.test(file))
          .map((file) => `/${file}`),
      ];
      const version = createHash('sha256').update(precache.join('\n')).digest('hex').slice(0, 12);
      const source = `const CACHE_NAME = 'campus-reset-${version}';
const PRECACHE_URLS = ${JSON.stringify(precache)};

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(PRECACHE_URLS);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('campus-reset-') && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;

    try {
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      if (request.mode === 'navigate') {
        const shell = await caches.match('/');
        if (shell) return shell;
      }
      throw error;
    }
  })());
});
`;
      await writeFile(resolve(outputDirectory, 'sw.js'), source);
    },
  };
}

const contentSecurityPolicy =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; " +
  "object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

export default defineConfig({
  root: resolve(projectRoot, 'public'),
  publicDir: resolve(projectRoot, 'public/static'),
  server: {
    host: '127.0.0.1',
    port: 3000,
    strictPort: true,
    headers: {
      'Content-Security-Policy': contentSecurityPolicy.replace("connect-src 'self'", "connect-src 'self' ws:"),
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 3000,
    strictPort: true,
    headers: {
      'Content-Security-Policy': contentSecurityPolicy,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  },
  build: {
    outDir: outputDirectory,
    emptyOutDir: true,
    target: 'es2022',
  },
  plugins: [offlineWorkerPlugin()],
});
