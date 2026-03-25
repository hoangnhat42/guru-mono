import path from "path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  base: process.env.VITE_CONTAINER_ID
    ? `/containers/${process.env.VITE_CONTAINER_ID}/preview/`
    : "/",
  server: {
    port: parseInt(process.env.PORT ?? "3000"),
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    hmr: {
      overlay: false, // Disable error overlay — GURU frontend handles error display
    },
  },
});
