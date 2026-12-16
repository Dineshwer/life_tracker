import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'Ledger',
        short_name: 'Ledger',
        description: 'A personal tracker for tasks, habits, gym and routine.',
        id: '/',
        start_url: '/today',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0b0f0d',
        theme_color: '#0b0f0d',
        // long-press the app icon (Android): jump straight in
        shortcuts: [
          { name: 'Log mood', short_name: 'Mood', url: '/today?checkin=1', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Tasks', short_name: 'Tasks', url: '/tasks', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Gym', short_name: 'Gym', url: '/gym', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
        ],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/hackertube\.json/, /^\/courses\.json/, /^\/avatar\//, /^\/demos\//],
        cleanupOutdatedCaches: true,
        // glb models are NOT precached (keeps the install light); they are cached on first use instead
        globIgnores: ['**/avatar/**', '**/*.glb'],
        runtimeCaching: [
          { urlPattern: ({ url }) => url.pathname.startsWith('/avatar/'), handler: 'CacheFirst', options: { cacheName: 'avatar-models', expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 365 }, cacheableResponse: { statuses: [0, 200] }, rangeRequests: true } },
          { urlPattern: ({ url }) => url.pathname === '/hackertube.json', handler: 'NetworkFirst', options: { cacheName: 'hackertube-data', networkTimeoutSeconds: 4, expiration: { maxEntries: 4 } } },
          { urlPattern: ({ url }) => url.pathname === '/courses.json', handler: 'NetworkFirst', options: { cacheName: 'courses-data', networkTimeoutSeconds: 3, expiration: { maxEntries: 4 } } },
        ],
      },
    }),
  ],
});
