import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Inline the small entry stylesheet into index.html (allowed by production CSP
 * `style-src 'self' 'unsafe-inline'`) so the first paint never waits on a
 * separate render-blocking CSS round-trip. Lazy chunk CSS (e.g. MapLibre) stays
 * in assets/ as normal.
 */
function inlineEntryCss(): Plugin {
  return {
    name: 'solux-inline-entry-css',
    enforce: 'post',
    apply: 'build',
    transformIndexHtml(html, ctx) {
      if (!ctx.bundle) return html;
      return html.replace(
        /<link rel="stylesheet" crossorigin href="\/solux\/(assets\/index-[^"]+\.css)">/g,
        (tag, fileName: string) => {
          const asset = ctx.bundle?.[fileName];
          if (!asset || asset.type !== 'asset' || typeof asset.source !== 'string') return tag;
          delete ctx.bundle?.[fileName];
          return `<style>${asset.source}</style>`;
        },
      );
    },
  };
}

export default defineConfig({
  base: '/solux/',
  resolve: {
    alias: [
      { find: 'react-dom/client', replacement: 'preact/compat/client' },
      { find: 'react-dom/test-utils', replacement: 'preact/test-utils' },
      { find: 'react-dom', replacement: 'preact/compat' },
      { find: 'react/jsx-runtime', replacement: 'preact/jsx-runtime' },
      { find: 'react/jsx-dev-runtime', replacement: 'preact/jsx-dev-runtime' },
      { find: 'react', replacement: 'preact/compat' },
    ],
  },
  plugins: [
    react(),
    inlineEntryCss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png'],
      manifest: {
        name: 'Solux - Golden Hour Map',
        short_name: 'Solux',
        description: 'Golden hour and sun phase map for photographers.',
        theme_color: '#0b0d12', // Matches our dark mode bg
        background_color: '#0b0d12',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          // Since we don't have explicit PWA icons, we will just declare standard ones
          // to be generated or placed in public/ later.
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        // Cache MapLibre GL JS requests if needed, though they handle their own tiles.
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: false,
    allowedHosts: true, // Allow all hosts to fix the Tailscale wildcard issue
    hmr: {
      host: process.env.VITE_HMR_HOST || undefined,
      protocol: process.env.VITE_HMR_PROTOCOL || undefined,
      clientPort: process.env.VITE_HMR_CLIENT_PORT
        ? Number(process.env.VITE_HMR_CLIENT_PORT)
        : undefined,
    },
  },
});
