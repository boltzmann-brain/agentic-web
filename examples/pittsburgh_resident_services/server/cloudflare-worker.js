// Cloudflare Worker entry for the Pittsburgh 311 CORS relay.
// Deploy: npx wrangler deploy examples/pittsburgh_resident_services/server/cloudflare-worker.js --name pgh-311-relay
import { handleRelayRequest } from "./pgh311-client.mjs";

export default {
  async fetch(request) {
    return handleRelayRequest(request);
  },
};
