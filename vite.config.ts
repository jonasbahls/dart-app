import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './', // relative Pfade: läuft auch unter name.github.io/<repo>/
  build: { target: 'es2020' },
  plugins: [
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,svg}'],
        // OpenCV ist groß: erst laden, wenn die Kamera benutzt wird, danach offline verfügbar.
        globIgnores: ['**/opencv-*.js'],
        runtimeCaching: [{
          urlPattern: /\/assets\/opencv-.*\.js$/, handler: 'CacheFirst',
          options: { cacheName: 'opencv', expiration: { maxEntries: 1 }, cacheableResponse: { statuses: [200] } },
        }],
      },
      manifest: {
        name: 'Dart-Zähler', short_name: 'Dart', lang: 'de',
        description: 'Dart zählen mit Ansage und Finish-Hilfe',
        display: 'standalone', orientation: 'any',
        background_color: '#11130f', theme_color: '#11130f',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
