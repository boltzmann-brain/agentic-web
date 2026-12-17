// Pure data and live City of Pittsburgh GIS service layer.
// Has no DOM dependency so both app.js and bridge/bridge-actions.js can import it.

const GIS_BASE = "https://pghbridgis.pittsburghpa.gov/hosting/rest/services";
const GEOCODER_URL = `${GIS_BASE}/PGH_Geocoder_2025_2/GeocodeServer/findAddressCandidates`;
const IDENTIFY_URL = `${GIS_BASE}/ThreeOneOneServices/MapServer/identify`;
const TREES_URL = `${GIS_BASE}/ThreeOneOneServices/MapServer/0/query`;
const ADA_SIGNS_URL = `${GIS_BASE}/StreetSigns_ADAParking/FeatureServer/0/query`;
const SNOW_SALTED_URL = `${GIS_BASE}/Hosted/samsara_salted/FeatureServer/0/query`;

const OFFICIAL_LINKS = {
  residentServices: "https://www.pittsburghpa.gov/Resident-Services",
  portal311: "https://pittsburghpa.my.site.com/311/",
  pghSt: "https://pgh.st/",
  snowPlowTracker: "https://pittsburgh.plowtracker.com/",
  adaAccommodations: "https://us.openforms.com/Form/2a5ae044-7e90-4a42-aae6-04fd61c1de52",
  adaGrievance: "https://us.openforms.com/Form/deff0e88-80a5-41e3-8434-42fae172b0dd",
  pavingSchedule: "https://www.pittsburghpa.gov/Resident-Services/Road-Maintenance/Paving-Schedule",
  dogLicense: "https://www.pittsburghpa.gov/Resident-Services/Pets-Animals/Dog-License",
  bigBurgh: "https://bigburgh.com/",
  snowAngels: "https://engage.pittsburghpa.gov/snow-angels",
  oca: "https://engage.pittsburghpa.gov/OCA",
};

const REQUEST_TIMEOUT_MS = 10000;

export class PghServices {
  static snapshotPromise = null;
  static customFetcher = null;
  static OFFICIAL_LINKS = OFFICIAL_LINKS;

  static setFetcher(fn) {
    PghServices.customFetcher = fn || null;
  }

  static useSnapshot(snapshot) {
    PghServices.snapshotPromise = Promise.resolve(snapshot);
  }

  static async loadSnapshot() {
    if (!PghServices.snapshotPromise) {
      PghServices.snapshotPromise = PghServices.fetchSnapshot();
    }
    return PghServices.snapshotPromise;
  }

  static async fetchSnapshot() {
    const fetcher = PghServices.customFetcher || fetch;
    const response = await fetcher(new URL("../site-content.json", import.meta.url), {
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`site-content.json is unavailable: HTTP ${response.status}.`);
    }
    return response.json();
  }

  static async fetchJson(url) {
    const fetcher = PghServices.customFetcher || fetch;
    const options = { credentials: "omit" };
    if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
      options.signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    }
    const response = await fetcher(url, options);
    if (!response.ok) {
      throw new Error(`City GIS service returned HTTP ${response.status}.`);
    }
    const data = await response.json();
    if (data && data.error) {
      throw new Error(data.error.message || "City GIS service returned an error.");
    }
    return data;
  }

  static words(query) {
    const out = [];
    for (const word of String(query || "").toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
      if (word.length > 1) {
        out.push(word);
      }
    }
    return out;
  }

  static score(page, words) {
    const title = String(page.title || "").toLowerCase();
    const text = String(page.text || "").toLowerCase();
    let total = 0;
    for (const word of words) {
      total += 3 * (title.split(word).length - 1);
      total += text.split(word).length - 1;
    }
    return total;
  }

  static excerpt(text, words) {
    const lower = String(text || "").toLowerCase();
    let start = 0;
    for (const word of words) {
      const idx = lower.indexOf(word);
      if (idx >= 0) {
        start = Math.max(0, idx - 140);
        break;
      }
    }
    return String(text || "").slice(start, start + 480);
  }

  static async searchContent(query, limit = 5) {
    const cleanQuery = String(query || "").trim();
    if (!cleanQuery) {
      return { ok: false, reason: "Please enter a search query.", field: "query" };
    }
    const snapshot = await PghServices.loadSnapshot();
    const words = PghServices.words(cleanQuery);
    const matches = [];
    for (const page of snapshot.pages || []) {
      const score = PghServices.score(page, words);
      if (score > 0) {
        matches.push({
          title: page.title,
          url: page.url,
          score,
          excerpt: PghServices.excerpt(page.text || "", words),
        });
      }
    }
    matches.sort((a, b) => b.score - a.score);
    const capped = Math.max(1, Math.min(10, Number(limit) || 5));
    return {
      ok: true,
      source: snapshot.source,
      fetchedAt: snapshot.fetchedAt,
      results: matches.slice(0, capped),
    };
  }

  static async getRecords(collection, id) {
    const snapshot = await PghServices.loadSnapshot();
    const collections = snapshot.records || {};
    if (!Object.hasOwn(collections, collection)) {
      return {
        ok: false,
        reason: `Unknown collection "${collection}". Available: ${Object.keys(collections).join(", ")}.`,
        field: "collection",
      };
    }
    const all = collections[collection] || [];
    const selected = id === undefined || id === ""
      ? all
      : all.filter((item) => item.id === id);
    return {
      ok: true,
      source: snapshot.source,
      fetchedAt: snapshot.fetchedAt,
      collection,
      truncated: selected.length > 50,
      records: selected.slice(0, 50),
    };
  }

  static async geocodeAddress(address) {
    const clean = String(address || "").trim();
    if (clean.length < 3) {
      return { ok: false, reason: "Please provide a Pittsburgh street address (for example, 414 Grant St).", field: "address" };
    }
    const params = new URLSearchParams({
      SingleLine: clean,
      outSR: "4326",
      maxLocations: "3",
      f: "json",
    });
    let data;
    try {
      data = await PghServices.fetchJson(`${GEOCODER_URL}?${params.toString()}`);
    } catch (err) {
      return {
        ok: false,
        reason: `Could not reach City of Pittsburgh GIS right now (${err.message}). Try again or use https://pittsburghpa.my.site.com/311/.`,
      };
    }
    const candidates = (data.candidates || []).filter((c) => c && c.location);
    if (!candidates.length) {
      return {
        ok: false,
        reason: `No Pittsburgh address match found for "${clean}". Try a street number and name such as "414 Grant St".`,
        field: "address",
      };
    }
    const best = candidates[0];
    return {
      ok: true,
      matchedAddress: best.address,
      score: best.score,
      lon: best.location.x,
      lat: best.location.y,
    };
  }

  static async lookupAddressServices(address) {
    const geo = await PghServices.geocodeAddress(address);
    if (!geo.ok) {
      return geo;
    }
    const params = new URLSearchParams({
      geometry: `${geo.lon},${geo.lat}`,
      geometryType: "esriGeometryPoint",
      sr: "4326",
      layers: "all:2,3,4,6,7,9,11,12,13,15",
      tolerance: "0",
      mapExtent: "-80.1,40.36,-79.86,40.5",
      imageDisplay: "600,550,96",
      returnGeometry: "false",
      f: "json",
    });
    const data = await PghServices.fetchJson(`${IDENTIFY_URL}?${params.toString()}`);
    const byLayer = new Map();
    for (const item of data.results || []) {
      if (!byLayer.has(item.layerId)) {
        byLayer.set(item.layerId, item.attributes || {});
      }
    }

    const cityBoundary = byLayer.get(15);
    const inCityLimits = Boolean(cityBoundary && cityBoundary.name);
    const hoodAttrs = byLayer.get(9) || {};
    const wardAttrs = byLayer.get(3) || {};
    const councilAttrs = byLayer.get(4) || {};
    const policeAttrs = byLayer.get(2) || {};
    const zipAttrs = byLayer.get(6) || {};
    const waterAttrs = byLayer.get(7) || {};
    const esAttrs = byLayer.get(11) || {};
    const dpwAttrs = byLayer.get(12) || {};
    const domiAttrs = byLayer.get(13) || {};

    const esDivision = esAttrs.division || null;
    let recyclingSchedule = null;
    if (esDivision) {
      const snapshot = await PghServices.loadSnapshot();
      const schedules = (snapshot.records && snapshot.records.recycling_schedules) || [];
      recyclingSchedule = schedules.find((s) =>
        Array.isArray(s.divisionsMatched) && s.divisionsMatched.includes(esDivision)
      ) || null;
    }

    return {
      ok: true,
      source: "City of Pittsburgh GIS (pghbridgis.pittsburghpa.gov)",
      queriedAddress: String(address).trim(),
      matchedAddress: geo.matchedAddress,
      coordinates: { lat: Number(geo.lat.toFixed(6)), lon: Number(geo.lon.toFixed(6)) },
      inCityLimits,
      jurisdictionNote: inCityLimits
        ? "Inside City of Pittsburgh limits — eligible for City 311, Environmental Services, and City resident programs."
        : "Outside City of Pittsburgh limits — City 311, City Cuts, and City trash pickup may not apply. For county ADA concerns, contact Allegheny County ADA Coordinator (412-350-2649).",
      neighborhood: hoodAttrs.hood || null,
      neighborhoodPlanner: hoodAttrs.plannerassign || null,
      zipCode: zipAttrs.zip5 || null,
      ward: wardAttrs.ward || null,
      councilDistrict: councilAttrs.DIST_NAME || councilAttrs.DIST_ID || null,
      policeZone: policeAttrs.zone || null,
      waterServiceArea: waterAttrs.servarea || null,
      environmentalServicesDivision: esDivision,
      recyclingSchedule: recyclingSchedule
        ? {
            divisionGroup: recyclingSchedule.divisionGroup,
            period: recyclingSchedule.period,
            recyclingWeeks: recyclingSchedule.recyclingWeeks,
            holidayNotes: recyclingSchedule.holidayNotes,
            exactPickupDayTool: OFFICIAL_LINKS.pghSt,
          }
        : null,
      dpwDivision: dpwAttrs.division || null,
      domiRowDivision: domiAttrs.division || null,
      officialLinks: {
        exactTrashDay: OFFICIAL_LINKS.pghSt,
        submit311: OFFICIAL_LINKS.portal311,
        snowPlowTracker: OFFICIAL_LINKS.snowPlowTracker,
      },
    };
  }

  static async checkNearbyTrees(address, radiusMeters = 100) {
    const geo = await PghServices.geocodeAddress(address);
    if (!geo.ok) {
      return geo;
    }
    const radius = Math.max(25, Math.min(300, Number(radiusMeters) || 100));
    const params = new URLSearchParams({
      geometry: `${geo.lon},${geo.lat}`,
      geometryType: "esriGeometryPoint",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      distance: String(radius),
      units: "esriSRUnit_Meter",
      outFields: "id,SPP_com,SPP_bot,status,trunk_diam,height,Cond,address,street,hood",
      returnGeometry: "false",
      resultRecordCount: "15",
      f: "json",
    });
    const data = await PghServices.fetchJson(`${TREES_URL}?${params.toString()}`);
    const trees = (data.features || []).map((f) => {
      const a = f.attributes || {};
      return {
        treeId: a.id,
        commonName: a.SPP_com || "Unknown",
        botanicalName: a.SPP_bot || null,
        status: a.status || null,
        condition: a.Cond || null,
        trunkDiameterInches: a.trunk_diam ?? null,
        heightFeet: a.height ?? null,
        streetAddress: [a.address, a.street].filter(Boolean).join(" ") || null,
        neighborhood: a.hood || null,
      };
    });
    return {
      ok: true,
      source: "City of Pittsburgh GIS Tree Inventory",
      matchedAddress: geo.matchedAddress,
      radiusMeters: radius,
      count: trees.length,
      trees,
      requestTreeWorkUrl: "https://www.pittsburghpa.gov/Resident-Services/Tree-Resources/Request-Tree-Work",
      submit311Url: OFFICIAL_LINKS.portal311,
    };
  }

  static async checkAdaParking(address, radiusMeters = 300) {
    const geo = await PghServices.geocodeAddress(address);
    if (!geo.ok) {
      return geo;
    }
    const radius = Math.max(50, Math.min(1000, Number(radiusMeters) || 300));
    const params = new URLSearchParams({
      geometry: `${geo.lon},${geo.lat}`,
      geometryType: "esriGeometryPoint",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      distance: String(radius),
      units: "esriSRUnit_Meter",
      outFields: "id,mutcd_code,mounting_fixture,sign_direction,last_edited_date",
      returnGeometry: "false",
      resultRecordCount: "15",
      f: "json",
    });
    const data = await PghServices.fetchJson(`${ADA_SIGNS_URL}?${params.toString()}`);
    const signs = (data.features || []).map((f) => {
      const a = f.attributes || {};
      return {
        signId: a.id,
        mutcdCode: a.mutcd_code || null,
        mountingFixture: a.mounting_fixture || null,
        signDirection: a.sign_direction || null,
        lastUpdated: a.last_edited_date ? new Date(a.last_edited_date).toISOString().slice(0, 10) : null,
      };
    });
    return {
      ok: true,
      source: "City of Pittsburgh GIS StreetSigns_ADAParking",
      matchedAddress: geo.matchedAddress,
      radiusMeters: radius,
      count: signs.length,
      signs,
      applyNote: "To apply for a residential accessible parking space, dial 311 or 412-255-2621 for eligibility screening.",
      removeNote: "To request removal of an accessible parking sign, submit a 311 request under Parking -> Handicap Parking Signs, Removal.",
      adaLinks: {
        accommodationsForm: OFFICIAL_LINKS.adaAccommodations,
        grievanceForm: OFFICIAL_LINKS.adaGrievance,
        submit311: OFFICIAL_LINKS.portal311,
      },
    };
  }

  static async checkSnowTreatment(address, radiusMeters = 250) {
    const geo = await PghServices.geocodeAddress(address);
    if (!geo.ok) {
      return geo;
    }
    const radius = Math.max(50, Math.min(1000, Number(radiusMeters) || 250));
    const params = new URLSearchParams({
      geometry: `${geo.lon},${geo.lat}`,
      geometryType: "esriGeometryPoint",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      distance: String(radius),
      units: "esriSRUnit_Meter",
      outFields: "segment_id,start_time,end_time,time_group,track_type",
      returnGeometry: "false",
      resultRecordCount: "15",
      f: "json",
    });
    const data = await PghServices.fetchJson(`${SNOW_SALTED_URL}?${params.toString()}`);
    const segments = (data.features || []).map((f) => {
      const a = f.attributes || {};
      return {
        segmentId: a.segment_id || null,
        startTime: a.start_time || null,
        endTime: a.end_time || null,
        timeGroup: a.time_group || null,
        trackType: a.track_type || null,
      };
    });
    return {
      ok: true,
      source: "City of Pittsburgh GIS Winter Operations (samsara_salted)",
      matchedAddress: geo.matchedAddress,
      radiusMeters: radius,
      treatedSegmentsFound: segments.length,
      segments,
      plowTrackerUrl: OFFICIAL_LINKS.snowPlowTracker,
      note: "Treatment indicates anti-icing or deicing material application on City-owned streets. State, County, and private roads are treated by their respective agencies.",
    };
  }

  static relayUrlOverride = null;

  static getRelayUrl() {
    if (PghServices.relayUrlOverride !== null) {
      return PghServices.relayUrlOverride;
    }
    if (typeof window !== "undefined") {
      try {
        const saved = window.localStorage?.getItem("pgh311_relay_url");
        if (saved && saved.trim()) {
          return saved.trim().replace(/\/+$/, "");
        }
      } catch {
        // Ignore storage errors in restricted contexts.
      }
      const host = window.location?.hostname || "";
      if (host === "localhost" || host === "127.0.0.1") {
        return "http://127.0.0.1:8311";
      }
    }
    return "";
  }

  static setRelayUrl(url) {
    const clean = String(url || "").trim().replace(/\/+$/, "");
    PghServices.relayUrlOverride = clean;
    if (typeof window !== "undefined") {
      try {
        if (clean) {
          window.localStorage?.setItem("pgh311_relay_url", clean);
        } else {
          window.localStorage?.removeItem("pgh311_relay_url");
        }
      } catch {
        // Ignore storage errors.
      }
    }
    return clean;
  }

  static _missingRelayResult() {
    return {
      ok: false,
      reason: "No Pittsburgh 311 relay URL is configured. Start the local relay (`node server/pgh311-relay.mjs`) or enter your deployed Cloudflare Worker relay URL in the Live 311 Submission Relay section, or submit directly at https://pittsburghpa.my.site.com/311/.",
    };
  }

  static async _relayFetch(path, init = {}) {
    const base = PghServices.getRelayUrl();
    if (!base) {
      return PghServices._missingRelayResult();
    }
    const fetcher = PghServices.customFetcher || fetch;
    const options = { credentials: "omit", ...init };
    if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
      options.signal = AbortSignal.timeout(25000);
    }
    try {
      const response = await fetcher(`${base}${path}`, options);
      const data = await response.json();
      return data;
    } catch (err) {
      return {
        ok: false,
        reason: `Could not reach the Pittsburgh 311 relay at ${base} (${err.message}). Verify the relay is running or submit directly at ${OFFICIAL_LINKS.portal311}.`,
      };
    }
  }

  static async list311ServiceTypes(query = "") {
    const q = encodeURIComponent(String(query || "").trim());
    return PghServices._relayFetch(`/api/311/services${q ? `?q=${q}` : ""}`);
  }

  static async get311ServiceQuestions(serviceCode) {
    const code = encodeURIComponent(String(serviceCode || "").trim().toUpperCase());
    if (!code) {
      return { ok: false, field: "serviceCode", reason: "Provide a Pittsburgh 311 serviceCode (e.g. PTHL, ILGLPARK, MSSDPICKUP)." };
    }
    return PghServices._relayFetch(`/api/311/services/${code}`);
  }

  static async submit311Request(payload) {
    const body = { ...(payload || {}) };
    if (Array.isArray(body.answers)) {
      const map = {};
      for (const item of body.answers) {
        if (item && item.code) {
          map[String(item.code)] = String(item.value ?? "");
        }
      }
      body.answers = map;
    }
    return PghServices._relayFetch("/api/311/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  static async check311TicketStatus(serviceRequestId) {
    const id = encodeURIComponent(String(serviceRequestId || "").trim());
    if (!id) {
      return { ok: false, field: "serviceRequestId", reason: "Provide a Pittsburgh 311 ticket number (e.g. 26-00000001)." };
    }
    return PghServices._relayFetch(`/api/311/status/${id}`);
  }

  static async upload311Photo({ filename, mimeType, base64 }) {
    return PghServices._relayFetch("/api/311/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename, mimeType, base64 }),
    });
  }

  static async checkTrashPickupDay(address, zip = "") {
    const clean = String(address || "").trim();
    const match = clean.match(/^(\d+)\s+(.+?)(?:,\s*(?:Pittsburgh|PA|15\d{3}).*)?$/i);
    if (!match) {
      return {
        ok: false,
        field: "address",
        reason: `Provide a street number and name (e.g. "2131 Centre Ave"). Got "${clean}".`,
      };
    }
    const house = match[1];
    const street = match[2].trim();
    let resolvedZip = String(zip || "").replace(/\D/g, "").slice(0, 5);
    if (!resolvedZip) {
      const zipInAddr = clean.match(/\b(15\d{3})\b/);
      if (zipInAddr) {
        resolvedZip = zipInAddr[1];
      } else {
        try {
          const lookup = await PghServices.lookupAddressServices(clean);
          if (lookup.ok && lookup.zipCode) {
            resolvedZip = String(lookup.zipCode).replace(/\D/g, "").slice(0, 5);
          }
        } catch {
          // Fall back to 0 if GIS is unavailable.
        }
      }
    }
    const params = new URLSearchParams({ house, street, zip: resolvedZip || "0" });
    return PghServices._relayFetch(`/api/pghst/locate?${params.toString()}`);
  }

  static async getProgramFormSchema(formId = "") {
    const clean = encodeURIComponent(String(formId || "").trim().toLowerCase());
    return PghServices._relayFetch(clean ? `/api/forms/${clean}` : "/api/forms");
  }

  static async submitProgramForm(payload) {
    return PghServices._relayFetch("/api/forms/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }
}
