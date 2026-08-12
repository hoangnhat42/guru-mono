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
  server: {
    port: 3399,
    proxy: {
      "/api/backend": {
        target: process.env.BACKEND_URL ?? "http://localhost:9933",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/backend/, ""),
      },
      "/containers": {
        target: process.env.BACKEND_URL ?? "http://localhost:9933",
        changeOrigin: true,
      },
    },
  },
});
