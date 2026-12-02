import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const apiTarget = process.env.RF_API_TARGET ?? "http://127.0.0.1:8000";
const proxy = {
  "/api": {
    target: apiTarget,
    changeOrigin: true,
  },
  "/_AMapService": {
    target: apiTarget,
    changeOrigin: true,
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5180,
    proxy,
    // The temporary HTTPS tunnel presents a non-local Host header.
    allowedHosts: true,
  },
  // The production preview is what other computers on the LAN open. Keeping
  // the same-origin proxy means accounts, traces and public records all reach
  // the FastAPI server without exposing its port or adding CORS.
  preview: {
    host: true,
    port: 4173,
    proxy,
    allowedHosts: true,
  },
});
