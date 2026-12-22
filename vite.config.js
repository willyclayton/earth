import { defineConfig } from "vite";

export default defineConfig(({ command, isPreview }) => ({
  root: "app",
  base: command === "build" || isPreview ? "/earth/dist/" : "/",
  build: { outDir: "../dist", emptyOutDir: true },
}));
