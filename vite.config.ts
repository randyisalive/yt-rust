import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const host = process.env.TAURI_DEV_HOST;
const apiTarget = process.env.YT_API_URL || "http://127.0.0.1:3010";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    proxy: {
      "/api": {
        target: apiTarget,
        changeOrigin: true,
      },
      "/stream": {
        target: apiTarget,
        changeOrigin: true,
      },
      "/embed": {
        target: apiTarget,
        changeOrigin: true,
      },
    },
    watch: {
      ignored: ["**/src-tauri/**", "**/crates/**"],
    },
  },
});
