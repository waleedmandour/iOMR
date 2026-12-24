import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: [
        "icons/pwa-192.png",
        "icons/pwa-512.png",
        "icons/pwa-maskable-512.png",
        "models/manifest.json",
      ],
      manifest: {
        name: "iOMR: offline sheet marking & Teacher Mode",
        short_name: "iOMR",
        description:
          "Privacy-first offline paper-assessment marking for students, plus an opt-in Teacher Mode that batch-scans a whole class — encrypted to the teacher's desktop. English and Arabic.",
        theme_color: "#14202e",
        background_color: "#f7f9fb",
        display: "standalone",
        start_url: "/",
        icons: [
          { src: "/icons/pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/pwa-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/pwa-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // the 64 MB model must never block install: app shell only
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        globIgnores: ["models/**", "ort/**"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
          {
            // TrOCR model files: cached on first download (D-9), CacheFirst
            urlPattern: /\/models\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "iomr-models-v1",
              cacheableResponse: { statuses: [200] },
              rangeRequests: false,
            },
          },
          {
            urlPattern: /\/ort\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "iomr-ort-v1",
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  worker: {
    format: "es",
  },
  build: {
    target: "es2022",
    sourcemap: false,
    chunkSizeWarningLimit: 1600,
  },
});
