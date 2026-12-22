import { defineConfig } from "vite";
import relay from "./relay/worker.js";

// Runs the aircraft relay inside the dev server.
const planes = {
  name: "planes-relay",
  configureServer(server) {
    server.middlewares.use("/planes", async (req, res) => {
      try {
        const r = await relay.fetch(new Request("http://localhost" + req.url));
        res.statusCode = r.status;
        res.setHeader("Content-Type", "application/json");
        res.end(Buffer.from(await r.arrayBuffer()));
      } catch {
        res.statusCode = 502;
        res.end();
      }
    });
  },
};
export default defineConfig(({ command, isPreview }) => ({
  root: "app",
  base: command === "build" || isPreview ? "/earth/dist/" : "/",
  build: { outDir: "../dist", emptyOutDir: true, chunkSizeWarningLimit: 800 },
  plugins: [planes],
}));
