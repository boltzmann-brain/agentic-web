#!/usr/bin/env node
// Zero-dependency Node 22+ CORS relay for Pittsburgh 311 (all 146+ service types).
// Run: node examples/pittsburgh_resident_services/server/pgh311-relay.mjs --port 8311
import http from "node:http";
import { handleRelayRequest } from "./pgh311-client.mjs";

const args = process.argv.slice(2);
const portIdx = args.indexOf("--port");
const port = portIdx >= 0 ? Number(args[portIdx + 1]) : Number(process.env.PORT || 8311);
const hostIdx = args.indexOf("--host");
const host = hostIdx >= 0 ? args[hostIdx + 1] : (process.env.HOST || "127.0.0.1");

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const fullUrl = `http://${req.headers.host || `${host}:${port}`}${req.url || "/"}`;
  const webReq = new Request(fullUrl, {
    method: req.method,
    headers: req.headers,
    body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
  });
  const webRes = await handleRelayRequest(webReq);
  res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
  const out = await webRes.arrayBuffer();
  res.end(Buffer.from(out));
});

server.listen(port, host, () => {
  console.log(`Pittsburgh 311 CORS relay listening on http://${host}:${port}`);
});
