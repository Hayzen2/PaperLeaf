import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // Scan every source file at dev start so lazily imported dependencies are
  // pre-bundled up front instead of forcing a full page reload mid-session.
  optimizeDeps: { entries: ['index.html', 'src/**/*.{vue,ts}'] },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  plugins: [
    vue(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'Paperleaf',
        short_name: 'Paperleaf',
        description: 'Local-first notes and book writing.',
        start_url: './',
        display: 'standalone',
        theme_color: '#f6f1ef',
        background_color: '#f6f1ef',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,webmanifest,woff2}'],
        globIgnores: ['**/models/**', '**/dictionaries/**'],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  worker: { format: 'es' },
  build: { target: 'es2022' },
})
