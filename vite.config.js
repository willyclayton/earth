import { defineConfig } from "vite";

export default defineConfig(({ command, isPreview }) => ({
  root: "app",
  base: command === "build" || isPreview ? "/earth/dist/" : "/",
  build: { outDir: "../dist", emptyOutDir: true, chunkSizeWarningLimit: 900 },
  // The aircraft relay: npm run relay
  server: {
    fs: { allow: [".."] },
    proxy: {
      "/relay": {
        target: "http://127.0.0.1:8787",
        rewrite: (path) => path.replace(/^\/relay/, ""),
      },
    },
  },
}));
