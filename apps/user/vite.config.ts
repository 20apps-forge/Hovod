import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'icon.svg',
        'apple-touch-icon.png',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'pwa-maskable-512x512.png',
        'offline.html',
      ],
      manifest: {
        id: '/',
        name: 'StreamDock',
        short_name: 'StreamDock',
        description: 'StreamDock — Fast, clean self-hosted video streaming portal.',
        theme_color: '#0e1013',
        background_color: '#0e1013',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [
          /^\/admin(\/|$)/,
          /^\/_admin(\/|$)/,
          /^\/embed(\/|$)/,
          /^\/_embed(\/|$)/,
          /^\/v1(\/|$)/,
          /^\/health(\/|$)/,
          /^\/local-storage(\/|$)/,
        ],
        runtimeCaching: [
          {
            urlPattern: ({ url, request }) =>
              request.method === 'GET' && url.pathname.startsWith('/v1/public/'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'streamdock-public-catalog',
              networkTimeoutSeconds: 5,
              expiration: {
                maxEntries: 40,
                maxAgeSeconds: 60 * 60 * 24,
              },
              cacheableResponse: {
                statuses: [200],
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  envDir: '../../',
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/v1': 'http://localhost:3000',
      '/local-storage': 'http://localhost:3000',
      '/local-storage-upload': 'http://localhost:3000',
      '/demo-stream.webm': 'http://localhost:3000',
      '/admin': 'http://localhost:3000',
      '/_admin': 'http://localhost:3000',
      '/embed': 'http://localhost:3000',
      '/_embed': 'http://localhost:3000',
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/hls.js/')) return 'hls';
        },
      },
    },
  },
});
