// Runs the relay on this computer, the way Vercel runs it: npm run relay
import { createServer } from "node:http";
import { GET } from "./api/planes.js";

createServer(async (req, res) => {
  if (!req.url.startsWith("/api/planes?")) return res.writeHead(404).end();
  const r = await GET(new Request("http://localhost" + req.url));
  res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
}).listen(8787, "127.0.0.1", () => console.log("Relay on port 8787"));
