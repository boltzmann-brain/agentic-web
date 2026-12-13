// Checks that the Pittsburgh Resident Services open agentic website's network,
// manifest, actions, bridge, and two-agent runtime work together.
// Run from the repository root:
//   node --test "examples/pittsburgh_resident_services/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { buildToolTable, dispatchToolCall, runAgent } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { PghServices } from "../js/pgh-services.js";
import { StubDocument } from "./stub_document.mjs";
import { StubOption } from "./stub_option.mjs";
import { ScriptedModel } from "./scripted_model.mjs";

const NETWORK_NAME = "pittsburgh_resident_services";
const BASE = "http://localhost:8080";
const CALL_BUDGET = 16000;

globalThis.document = StubDocument.fromHtml(
  await readFile(new URL("../index.html", import.meta.url), "utf8"),
  `${BASE}/`,
);
globalThis.Option = StubOption;

const snapshot = JSON.parse(
  await readFile(new URL("../site-content.json", import.meta.url), "utf8"),
);
PghServices.useSnapshot(snapshot);

const { App } = await import("../app.js");
const { registerActions } = await import("../site-actions.js");
const { registerActions: registerBridgeActions } = await import("../bridge/bridge-actions.js");
await import("../site.js");

function makeMockGisFetcher({ inCity = true, emptyGeocode = false, failNetwork = false } = {}) {
  return async (url) => {
    if (failNetwork) {
      throw new Error("Simulated GIS outage");
    }
    if (url.includes("findAddressCandidates")) {
      if (emptyGeocode) {
        return { ok: true, status: 200, json: async () => ({ candidates: [] }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              address: inCity
                ? "0002J00002000000, 414 GRANT ST, PITTSBURGH, PA, 15219"
                : "999 COUNTY RD, WILKINSBURG, PA, 15221",
              score: 100,
              location: { x: -79.996933, y: 40.437989 },
            },
          ],
        }),
      };
    }
    if (url.includes("ThreeOneOneServices/MapServer/identify")) {
      const results = inCity
        ? [
            { layerId: 2, attributes: { zone: "2" } },
            { layerId: 3, attributes: { ward: "1" } },
            { layerId: 4, attributes: { DIST_NAME: "D6" } },
            { layerId: 6, attributes: { zip5: "15219" } },
            { layerId: 7, attributes: { servarea: "PWSA" } },
            { layerId: 9, attributes: { hood: "Central Business District", plannerassign: "Derek Dauphin" } },
            { layerId: 11, attributes: { division: "Central" } },
            { layerId: 12, attributes: { division: "2" } },
            { layerId: 13, attributes: { division: "Central" } },
            { layerId: 15, attributes: { name: "City of Pittsburgh" } },
          ]
        : [{ layerId: 6, attributes: { ZIP: "15221" } }];
      return { ok: true, status: 200, json: async () => ({ results }) };
    }
    if (url.includes("ThreeOneOneServices/MapServer/0/query")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          features: [
            {
              attributes: {
                id: 101,
                SPP_com: "London planetree",
                SPP_bot: "Platanus x acerifolia",
                status: "Active",
                trunk_diam: 14,
                height: 35,
                Cond: "Good",
                address: "414",
                street: "GRANT ST",
                hood: "Central Business District",
              },
            },
          ],
        }),
      };
    }
    if (url.includes("StreetSigns_ADAParking/FeatureServer/0/query")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          features: [
            {
              attributes: {
                id: 202,
                mutcd_code: "R7-8",
                mounting_fixture: "U-Channel",
                sign_direction: "North",
              },
            },
          ],
        }),
      };
    }
    if (url.includes("Hosted/samsara_salted/FeatureServer/0/query")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          features: [
            {
              attributes: {
                segment_id: "SEG-414",
                start_time: 1765600000000,
                end_time: 1765600600000,
                time_group: "0-6 hours",
                track_type: "Salted",
              },
            },
          ],
        }),
      };
    }
    throw new Error(`Unexpected fetch URL in test: ${url}`);
  };
}

class PghSiteTest {
  static async load() {
    const config = JSON.parse(
      await readFile(new URL(`../${NETWORK_NAME}.network.json`, import.meta.url), "utf8"),
    );
    const manifest = JSON.parse(
      await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"),
    );
    return {
      config,
      manifest,
      network: new AgentNetwork(config, NETWORK_NAME),
    };
  }

  static scope() {
    return { base: BASE, network: NETWORK_NAME };
  }

  static registry() {
    const registry = new ActionRegistry();
    registerActions({
      register: registry.register.bind(registry, PghSiteTest.scope()),
    });
    return registry;
  }

  static bridgeRegistry() {
    const registry = new ActionRegistry();
    registerBridgeActions({
      register: registry.register.bind(registry, PghSiteTest.scope()),
    });
    return registry;
  }

  static context(loaded, registry, model) {
    return {
      network: loaded.network,
      manifest: loaded.manifest,
      actions: registry,
      baseOrigin: BASE,
      displayOrigin: new URL(BASE).host,
      trace: new TraceBus(),
      isTop: true,
      frontMan: loaded.network.findFrontMan(),
      history: [],
      llm: model,
      confirmWebsiteActions: async () => true,
    };
  }

  static ref(registry, name) {
    const found = registry.catalog(PghSiteTest.scope()).find((entry) => entry.name === name);
    assert.ok(found, `Action not registered: ${name}`);
    return found.ref;
  }

  static async runAction(registry, name, args = {}) {
    const plan = registry.prepare({
      kind: "action",
      action: PghSiteTest.ref(registry, name),
      arguments: args,
    });
    const receipts = await registry.execute(plan, async () => true, `test-${name}`);
    return receipts[0];
  }
}

test("network, manifest, OpenRouter default, and provider presets are valid", async () => {
  const { network, manifest } = await PghSiteTest.load();
  const validation = validateNetwork(network);
  assert.deepEqual(validation.errors, []);

  assert.equal(manifest.llm_router.base_url, "https://openrouter.ai/api/v1");
  assert.equal(manifest.llm_router.byok_router, "https://openrouter.ai/api/v1");
  assert.equal(manifest.peer_policy.mode, "closed");
  assert.deepEqual(manifest.allowed_peers, []);
  assert.equal(manifest.deployment.mode, "static");

  const uiSource = await readFile(new URL("../runtime/ui.js", import.meta.url), "utf8");
  assert.match(uiSource, /name:\s*OpenRouterConnect\.NAME/);
  assert.match(uiSource, /name:\s*OtariConnect\.NAME/);
  assert.match(uiSource, /name:\s*"DeepInfra"/);
  assert.match(uiSource, /https:\/\/api\.deepinfra\.com\/v1\/openai/);
});

test("every manifest agentTool is registered local-only and both agents stay under CALL_BUDGET", async () => {
  const loaded = await PghSiteTest.load();
  const registry = PghSiteTest.registry();
  const listed = registry.catalog(PghSiteTest.scope());
  const byName = new Map(listed.map((a) => [a.name, a]));

  for (const toolName of loaded.manifest.actions.agentTools) {
    const action = byName.get(toolName);
    assert.ok(action, `Manifest tool missing from site-actions.js: ${toolName}`);
    assert.equal(action.availability, "local-only");
  }

  const ctx = PghSiteTest.context(loaded, registry, new ScriptedModel([]));
  for (const agentName of ["pittsburgh_services_guide", "address_and_gis_specialist"]) {
    const agent = loaded.network.getAgentSpec(agentName);
    const prompt = String(agent.instructions || "");
    const table = await buildToolTable(ctx, agent);
    const totalChars = prompt.length + JSON.stringify(table.toolSchemas).length;
    assert.ok(
      totalChars <= CALL_BUDGET,
      `${agentName} call payload ${totalChars} exceeds ${CALL_BUDGET}`,
    );
  }
});

test("read actions return grounded snapshot data and leave page state unchanged", async () => {
  PghServices.setFetcher(makeMockGisFetcher({ inCity: true }));
  const registry = PghSiteTest.registry();
  const before = JSON.stringify(App.page.getPageState());

  const search = await PghSiteTest.runAction(registry, "search_site_content", { query: "recycling holiday" });
  assert.equal(search.status, "succeeded");
  assert.equal(search.result.ok, true);
  assert.equal(search.result.fetchedAt, "2026-12-13");
  assert.ok(search.result.results.length > 0);

  for (const collection of [
    "services",
    "recycling_schedules",
    "food_programs",
    "community_programs",
    "ada_resources",
    "contacts_and_portals",
    "service_categories_311",
  ]) {
    const rec = await PghSiteTest.runAction(registry, "get_site_records", { collection });
    assert.equal(rec.status, "succeeded");
    assert.equal(rec.result.ok, true);
    assert.ok(rec.result.records.length > 0, `Empty collection: ${collection}`);
  }

  const addr = await PghSiteTest.runAction(registry, "lookup_address_services", { address: "414 Grant St" });
  assert.equal(addr.status, "succeeded");
  assert.equal(addr.result.ok, true);
  assert.equal(addr.result.inCityLimits, true);
  assert.equal(addr.result.neighborhood, "Central Business District");
  assert.equal(addr.result.councilDistrict, "D6");
  assert.equal(addr.result.environmentalServicesDivision, "Central");
  assert.ok(addr.result.recyclingSchedule);

  const trees = await PghSiteTest.runAction(registry, "check_nearby_trees", { address: "414 Grant St" });
  assert.equal(trees.result.ok, true);
  assert.equal(trees.result.count, 1);

  const ada = await PghSiteTest.runAction(registry, "check_ada_parking", { address: "414 Grant St" });
  assert.equal(ada.result.ok, true);
  assert.equal(ada.result.count, 1);

  const snow = await PghSiteTest.runAction(registry, "check_snow_treatment", { address: "414 Grant St" });
  assert.equal(snow.result.ok, true);
  assert.equal(snow.result.treatedSegmentsFound, 1);

  assert.equal(JSON.stringify(App.page.getPageState()), before);
});

test("GIS lookup handles outside-city addresses, unknown addresses, and outages honestly", async () => {
  const registry = PghSiteTest.registry();

  PghServices.setFetcher(makeMockGisFetcher({ inCity: false }));
  const outside = await PghSiteTest.runAction(registry, "lookup_address_services", {
    address: "999 County Rd",
  });
  assert.equal(outside.result.ok, true);
  assert.equal(outside.result.inCityLimits, false);
  assert.match(outside.result.jurisdictionNote, /outside City of Pittsburgh/i);

  PghServices.setFetcher(makeMockGisFetcher({ emptyGeocode: true }));
  const unknown = await PghSiteTest.runAction(registry, "lookup_address_services", {
    address: "0000 Nowhere Blvd",
  });
  assert.equal(unknown.result.ok, false);
  assert.equal(unknown.result.field, "address");

  PghServices.setFetcher(makeMockGisFetcher({ failNetwork: true }));
  const failed = await PghSiteTest.runAction(registry, "lookup_address_services", {
    address: "414 Grant St",
  });
  assert.equal(failed.result.ok, false);
  assert.match(failed.result.reason, /Simulated GIS outage|Could not reach/i);
});

test("prepare_311_draft validates inputs, saves locally without submitting, and refuses bad inputs", async () => {
  let fetchCalled = false;
  PghServices.setFetcher(async () => {
    fetchCalled = true;
    throw new Error("prepare_311_draft must not call fetch");
  });

  const registry = PghSiteTest.registry();
  App.page.clear311Draft();

  await assert.rejects(
    () => PghSiteTest.runAction(registry, "prepare_311_draft", {
      category: "pothole",
      address: "414 Grant St",
      details: "short",
    }),
    /Invalid arguments\.details/,
  );
  const directRefusal = App.page.prepare311Draft({
    category: "pothole",
    address: "414 Grant St",
    details: "short",
  });
  assert.equal(directRefusal.ok, false);
  assert.equal(directRefusal.field, "details");
  assert.equal(App.page.getPageState().draft311, null);

  const okDraft = await PghSiteTest.runAction(registry, "prepare_311_draft", {
    category: "pothole",
    address: "414 Grant St",
    details: "Deep pothole in the right northbound lane near the crosswalk.",
    anonymous: false,
  });
  assert.equal(okDraft.status, "succeeded");
  assert.equal(okDraft.result.ok, true);
  assert.equal(okDraft.result.draft.submittedToCity, false);
  assert.equal(okDraft.result.draft.category, "pothole");
  assert.equal(App.page.getPageState().draft311.address, "414 Grant St");
  assert.equal(fetchCalled, false);
});

test("two-agent delegation runs end-to-end with ScriptedModel", async () => {
  PghServices.setFetcher(makeMockGisFetcher({ inCity: true }));
  const loaded = await PghSiteTest.load();
  const registry = PghSiteTest.registry();
  App.page.clear311Draft();

  const model = new ScriptedModel([
    // Front agent delegates to address_and_gis_specialist
    {
      tool: "address_and_gis_specialist",
      arguments: {
        request: "Look up 414 Grant St and draft a pothole 311 request for a large pothole in the right lane.",
      },
    },
    // Specialist calls lookup_address_services
    {
      tool: "website_lookup_address_services",
      arguments: { address: "414 Grant St" },
    },
    // Specialist calls prepare_311_draft
    {
      tool: "website_prepare_311_draft",
      arguments: {
        category: "pothole",
        address: "414 Grant St",
        details: "Large pothole in the right lane near 414 Grant St.",
      },
    },
    // Specialist replies to front agent
    {
      text: "414 Grant St is in Central Business District (City limits, Council District D6, ES Central). Local 311 draft saved; not submitted to the City.",
    },
    // Front agent replies to visitor
    {
      text: "414 Grant St is inside City of Pittsburgh limits in the Central Business District (Council District D6, Environmental Services Central). I saved a local 311 draft on this page—it has not been submitted to the City; use https://pittsburghpa.my.site.com/311/ or dial 311.",
    },
  ]);

  const ctx = PghSiteTest.context(loaded, registry, model);
  const response = await runAgent(
    ctx,
    "pittsburgh_services_guide",
    "Look up 414 Grant St and draft a 311 request for a large pothole in the right lane.",
  );

  assert.match(response.text, /Central Business District/);
  assert.match(response.text, /not been submitted/i);
  assert.equal(App.page.getPageState().draft311.category, "pothole");
});

test("bridge shares all 6 public read actions with every peer origin and excludes writes", async () => {
  PghServices.setFetcher(makeMockGisFetcher({ inCity: true }));
  const bridge = PghSiteTest.bridgeRegistry();
  const entries = bridge.catalog(PghSiteTest.scope(), { callerOrigin: "https://any-peer.example" });
  const names = entries.map((a) => a.name).sort();
  assert.deepEqual(names, [
    "check_ada_parking",
    "check_nearby_trees",
    "check_snow_treatment",
    "get_site_records",
    "lookup_address_services",
    "search_site_content",
  ]);

  for (const action of entries) {
    assert.equal(action.effect, "read");
    assert.equal(action.availability, "bridge");
  }

  const receipt = await PghSiteTest.runAction(bridge, "lookup_address_services", {
    address: "414 Grant St",
  });
  assert.equal(receipt.status, "succeeded");
  assert.equal(receipt.result.inCityLimits, true);
});
