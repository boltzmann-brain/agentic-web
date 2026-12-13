# City of Pittsburgh Resident Services — Open Agentic Website

A self-contained, static **Open Agentic Web (MVP Profile 0.3)** companion website covering all 11 sections of [City of Pittsburgh Resident Services](https://www.pittsburghpa.gov/Resident-Services), paired with live CORS-enabled City of Pittsburgh GIS lookups (`pghbridgis.pittsburghpa.gov`) and agent-driven page panels.

## Run Locally

From the `agentic-web` repository root (requires Node.js 22+):

```shell
node skills/agentify-website/scripts/serve_site.mjs examples/pittsburgh_resident_services --port 8080
```

Open `http://127.0.0.1:8080/`, expand **⚙ AI model settings**, and configure your LLM provider:
- **OpenRouter** (default router: `https://openrouter.ai/api/v1`, default model `google/gemma-4-31b-it:free`, or click **Connect with OpenRouter**)
- **Otari** (`https://api.otari.ai/api/v1`, or click **Connect with Otari**)
- **DeepInfra** (`https://api.deepinfra.com/v1/openai`, `meta-llama/Llama-3.3-70B-Instruct-Turbo`)
- Any other CORS-enabled OpenAI-compatible router (OpenAI, Anthropic, Groq, Google AI Studio, Ollama, LiteLLM).

Your chat messages and the public City data the assistant reads are sent to the AI provider you select. On `localhost`/`127.0.0.1`, saved keys are also stored in a host cookie; use a key with a low spending limit, and when finished delete the saved setup under **Advanced settings (optional)** and close the tab.

## Live Pittsburgh 311 Submission Relay (All 146 Service Types)

Pittsburgh's official Salesforce 311 backend (`pittsburghpa.my.site.com/311/`) does not send CORS headers for third-party browser origins. This bundle includes a zero-dependency generic 311 relay supporting all 146 submittable Pittsburgh 311 service types (dynamic service search, live required question lookup, dry-run validation, and real ticket submission with confirmation numbers):

**Run locally:**
```shell
node examples/pittsburgh_resident_services/server/pgh311-relay.mjs --port 8311
```
When serving the site on `localhost`/`127.0.0.1`, it connects to `http://127.0.0.1:8311` automatically.

**Deploy publicly as a Cloudflare Worker:**
```shell
npx wrangler deploy examples/pittsburgh_resident_services/server/cloudflare-worker.js --name pgh-311-relay
```
Then paste the `https://pgh-311-relay.<your-subdomain>.workers.dev` URL into the **Live Pittsburgh 311 Submission Relay** box on the site.

## Standalone Export / Static Hosting

This folder is completely self-contained. To deploy it anywhere (GitHub Pages, Netlify, Cloudflare Pages, Vercel, S3/CloudFront), copy `examples/pittsburgh_resident_services/` as your site root. The included `_headers` file configures `Access-Control-Allow-Origin: *` on the 6 public JSON discovery/network artifacts and the required CSP on `/runtime/sandbox-worker.js`.

## Network & Peer Interoperability

- **Network URL:** `<site-base>/pittsburgh_resident_services`
- **Agents:**
  - `pittsburgh_services_guide` (front agent) — general Resident Services guidance, snapshot search, structured records, filtering the page's directory panel (`filter_service_directory`), CRUSE presentation, and delegating address/GIS work.
  - `address_and_gis_specialist` (specialist) — live City GIS lookups (`lookup_address_services`, `check_nearby_trees`, `check_ada_parking`, `check_snow_treatment`) and updating the page's live Address & Jurisdiction Lookup panel (`show_address_on_page`).
- **Callable by every peer site:** `bridge/bridge-actions.js` shares all 6 public read-only actions (`search_site_content`, `get_site_records`, `lookup_address_services`, `check_nearby_trees`, `check_ada_parking`, `check_snow_treatment`) with `callerOrigins: ["*"]`.
- **Self-contained:** `peer_policy.mode` is `"closed"` with `allowed_peers: []`.

## Build & Test

From the `agentic-web` repository root:

```shell
node skills/agentify-website/scripts/build_network.mjs \
  examples/pittsburgh_resident_services/pittsburgh_resident_services.hocon \
  --manifest examples/pittsburgh_resident_services/agent-manifest.json --check

node --test "examples/pittsburgh_resident_services/tests/*.test.mjs"
```
