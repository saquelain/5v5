import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // relative paths: the build must work from any host folder (CrazyGames, GitHub Pages)
  worker: { format: "es" },
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
  server: { host: true },
});
