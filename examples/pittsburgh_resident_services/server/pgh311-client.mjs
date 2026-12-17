// Generic Pittsburgh 311 Salesforce Aura / Visualforce client (all 146+ submittable types).
// Uses only standard Web Fetch API so it runs identically in Node 22+ and Cloudflare Workers.
// Ported from /Users/lhl/git/311-parking/report_parking.py and generalized across all service codes.

const BASE_URL = "https://pittsburghpa.my.site.com";
const SITE_URL = `${BASE_URL}/311/s/`;
const VF_PAGE_URL = `${BASE_URL}/311/Incap311CZ__esriMapVF`;
const AURA_URL = `${BASE_URL}/311/s/sfsites/aura`;
const APEX_REMOTE_URL = `${BASE_URL}/311/apexremote`;
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function extractBalancedJson(text, start) {
  if (start < 0 || start >= text.length || text[start] !== "{") {
    throw new Error("Could not locate JSON object in Visualforce response.");
  }
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
    } else if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  throw new Error("Unterminated JSON object in Visualforce response.");
}

function decodeAuraPayload(raw) {
  let text = String(raw || "").trim();
  if (text.startsWith("*/")) {
    text = text.slice(2);
  }
  if (text.endsWith("/*ERROR*/")) {
    text = text.slice(0, -"/*ERROR*/".length);
  }
  return JSON.parse(text);
}

function chooseBestAddressSuggestion(records) {
  const parcelPattern = /^\d+-[A-Z0-9]+-\d+\s*,/i;
  const nonParcel = records.find((r) => !parcelPattern.test(String(r.address || "").trim()));
  return nonParcel || records[0];
}

function normalizePhone(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) {
    digits = digits.slice(1);
  }
  if (digits.length !== 10) {
    throw new Error(`Phone number must contain 10 digits (got "${phone}"). Example: 412-555-1234`);
  }
  return `+1 (${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6, 10)}`;
}

export function evaluateDependency(dependencies, answers) {
  if (!dependencies || !Array.isArray(dependencies.conditions) || !dependencies.conditions.length) {
    return true;
  }
  const clause = String(dependencies.clause || "AND").toUpperCase();
  const check = (cond) => {
    const actual = answers[cond.attribute];
    const op = String(cond.op || "eq").toLowerCase();
    const expected = cond.value;
    if (op === "eq") {
      return Array.isArray(actual) ? actual.includes(expected) : actual === expected;
    }
    if (op === "neq") {
      return Array.isArray(actual) ? !actual.includes(expected) : actual !== expected;
    }
    if (op === "in") {
      const list = Array.isArray(expected) ? expected : [expected];
      return Array.isArray(actual) ? actual.some((v) => list.includes(v)) : list.includes(actual);
    }
    return true;
  };
  return clause === "OR"
    ? dependencies.conditions.some(check)
    : dependencies.conditions.every(check);
}

export class Pgh311Client {
  constructor(fetcher = fetch) {
    this.fetcher = fetcher;
    this.cookies = new Map();
    this.requestCounter = 0;
    this.auraContext = null;
    this.vfContext = null;
  }

  _cookieHeader() {
    if (!this.cookies.size) {
      return "";
    }
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  _captureCookies(response) {
    const rawList = typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : (response.headers.get("set-cookie") ? [response.headers.get("set-cookie")] : []);
    for (const raw of rawList) {
      const first = String(raw || "").split(";")[0];
      const eq = first.indexOf("=");
      if (eq > 0) {
        const name = first.slice(0, eq).trim();
        const value = first.slice(eq + 1).trim();
        if (name) {
          this.cookies.set(name, value);
        }
      }
    }
  }

  async _fetchText(url, init = {}) {
    const headers = {
      "User-Agent": USER_AGENT,
      ...(init.headers || {}),
    };
    const cookie = this._cookieHeader();
    if (cookie) {
      headers.Cookie = cookie;
    }
    const response = await this.fetcher(url, {
      ...init,
      headers,
      redirect: "follow",
    });
    this._captureCookies(response);
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from ${url}: ${text.slice(0, 300)}`);
    }
    return text;
  }

  async bootstrap() {
    const html = await this._fetchText(SITE_URL);
    const match = html.match(/sfsites\/l\/([^/]+)\/resources\.js/);
    if (!match) {
      throw new Error("Could not extract Salesforce Aura bootstrap context from PGH 311.");
    }
    const rawContext = JSON.parse(decodeURIComponent(match[1]));
    this.auraContext = {
      mode: rawContext.mode,
      fwuid: rawContext.fwuid,
      app: rawContext.app,
      loaded: rawContext.loaded,
      dn: [],
      globals: {},
      uad: true,
    };

    const vfHtml = await this._fetchText(VF_PAGE_URL);
    const marker = "Visualforce.remoting.Manager.add(new $VFRM.RemotingProviderImpl(";
    const idx = vfHtml.indexOf(marker);
    if (idx < 0) {
      throw new Error("Could not extract Visualforce remoting context from PGH 311.");
    }
    const provider = JSON.parse(extractBalancedJson(vfHtml, vfHtml.indexOf("{", idx)));
    const action = provider.actions["Incap311CZ.Base311CZ_JSOperationWrapper"].ms[0];
    this.vfContext = {
      csrf: action.csrf,
      vid: provider.vf.vid,
      ns: action.ns,
      ver: Number(action.ver),
      authorization: action.authorization,
    };
  }

  async _ensureBootstrapped() {
    if (!this.auraContext || !this.vfContext) {
      await this.bootstrap();
    }
  }

  async auraRemote(wrapperMethod, remoteMethod, params) {
    await this._ensureBootstrapped();
    this.requestCounter += 1;
    const message = {
      actions: [
        {
          id: `${this.requestCounter};a`,
          descriptor: "aura://ApexActionController/ACTION$execute",
          callingDescriptor: "UNKNOWN",
          params: {
            namespace: "Incap311CZ",
            classname: "Base311CZ_Service_Wrapper",
            method: wrapperMethod,
            params: {
              method: remoteMethod,
              params: JSON.stringify(params),
            },
            cacheable: false,
            isContinuation: false,
          },
        },
      ],
    };
    const body = new URLSearchParams({
      message: JSON.stringify(message),
      "aura.context": JSON.stringify(this.auraContext),
      "aura.pageURI": "/311/s/",
      "aura.token": "null",
    }).toString();

    const raw = await this._fetchText(
      `${AURA_URL}?r=${this.requestCounter}&aura.ApexAction.execute=1`,
      {
        method: "POST",
        body,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          Origin: BASE_URL,
          Referer: SITE_URL,
          "X-SFDC-LDS-Endpoints": `ApexActionController.execute:Base311CZ_Service_Wrapper.${wrapperMethod}`,
        },
      },
    );
    const response = decodeAuraPayload(raw);
    if (!response.actions || !response.actions.length) {
      const msg = response.exceptionMessage || JSON.stringify(response).slice(0, 300);
      throw new Error(`Aura request failed: ${msg}`);
    }
    const action = response.actions[0];
    if (action.state !== "SUCCESS") {
      const errs = (action.error || []).map((e) => (typeof e === "object" ? e.message : String(e)));
      throw new Error(`${remoteMethod} failed: ${errs.join("; ") || "Unknown Aura error"}`);
    }
    const val = action.returnValue?.returnValue;
    if (typeof val === "string") {
      try {
        return JSON.parse(val);
      } catch {
        return val;
      }
    }
    return val;
  }

  async vfRemote(remoteMethod, params) {
    await this._ensureBootstrapped();
    const body = JSON.stringify({
      action: "Incap311CZ.Base311CZ_JSOperationWrapper",
      method: "handleRemote",
      data: [remoteMethod, JSON.stringify(params)],
      type: "rpc",
      tid: 2,
      ctx: this.vfContext,
    });
    const raw = await this._fetchText(APEX_REMOTE_URL, {
      method: "POST",
      body,
      headers: {
        "Content-Type": "application/json",
        Origin: BASE_URL,
        Referer: VF_PAGE_URL,
      },
    });
    const parsed = JSON.parse(raw);
    const result = Array.isArray(parsed) ? parsed[0] : parsed;
    if (!result || result.statusCode !== 200) {
      throw new Error(`Visualforce ${remoteMethod} failed: ${JSON.stringify(result).slice(0, 300)}`);
    }
    return typeof result.result === "string" ? JSON.parse(result.result) : result.result;
  }

  async listServiceTypes(query = "") {
    const all = await this.auraRemote("handleRemote", "getServiceTypes", [{ language: "EN" }]);
    const submittable = (Array.isArray(all) ? all : [])
      .filter((t) => !(t.definitions && t.definitions.view_only_sr))
      .map((t) => ({
        serviceCode: t.service_code,
        serviceName: t.service_name,
        description: t.description || "",
        keywords: t.keywords || "",
        group: t.group || null,
      }));
    const q = String(query || "").trim().toLowerCase();
    if (!q) {
      return { ok: true, total: submittable.length, services: submittable };
    }
    const words = q.split(/\s+/).filter(Boolean);
    const filtered = submittable.filter((s) => {
      const hay = `${s.serviceCode} ${s.serviceName} ${s.description} ${s.keywords}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    return { ok: true, query: q, total: filtered.length, services: filtered.slice(0, 25) };
  }

  async getServiceQuestions(serviceCode) {
    const code = String(serviceCode || "").trim().toUpperCase();
    if (!code) {
      return { ok: false, field: "serviceCode", reason: "Provide a Pittsburgh 311 serviceCode (e.g. PTHL, ILGLPARK, MSSDPICKUP)." };
    }
    const svc = await this.auraRemote("handleRemoteWithoutCache", "getServiceTypeByCode", [
      { serviceCode: code, for_status: false, language: "EN" },
    ]);
    if (!svc || typeof svc !== "object" || !svc.service_code) {
      return { ok: false, field: "serviceCode", reason: `Unknown Pittsburgh 311 service code "${code}".` };
    }
    const questions = (svc.attributes || []).map((a) => ({
      code: a.code,
      description: a.description || "",
      datatype: a.datatype || "string",
      required: Boolean(a.required),
      order: a.order ?? 0,
      defaultAnswer: a.default_answer ?? null,
      values: (a.values || []).map((v) => v.key),
      dependencies: a.dependencies || null,
    }));
    questions.sort((a, b) => a.order - b.order);
    return {
      ok: true,
      serviceCode: svc.service_code,
      serviceName: svc.service_name,
      description: svc.description || "",
      questions,
    };
  }

  async submitServiceRequest({
    serviceCode,
    address,
    answers = {},
    description = "",
    locationDetails = "",
    contact = {},
    mediaUrl = "",
    dryRun = false,
  }) {
    const code = String(serviceCode || "").trim().toUpperCase();
    const cleanAddress = String(address || "").trim();
    if (!code) {
      return { ok: false, field: "serviceCode", reason: "Provide a valid 311 serviceCode." };
    }
    if (cleanAddress.length < 3) {
      return { ok: false, field: "address", reason: "Provide a Pittsburgh street address or intersection." };
    }

    const svcInfo = await this.getServiceQuestions(code);
    if (!svcInfo.ok) {
      return svcInfo;
    }

    // Validate active questions & enum values
    const normalizedAnswers = {};
    const missing = [];
    for (const q of svcInfo.questions) {
      const isActive = evaluateDependency(q.dependencies, { ...answers, ...normalizedAnswers });
      if (!isActive) {
        continue;
      }
      let val = answers[q.code];
      if (val === undefined || val === null || val === "") {
        if (q.defaultAnswer !== null && q.defaultAnswer !== "") {
          val = q.defaultAnswer;
        } else if (q.required) {
          missing.push({
            code: q.code,
            description: q.description,
            datatype: q.datatype,
            values: q.values,
          });
          continue;
        } else {
          continue;
        }
      }
      if (q.values.length > 0) {
        if (q.datatype === "multivaluelist") {
          const arr = Array.isArray(val) ? val : [String(val)];
          const invalid = arr.filter((v) => !q.values.includes(v));
          if (invalid.length) {
            return {
              ok: false,
              field: `answers.${q.code}`,
              reason: `Invalid option(s) for "${q.description}" (${q.code}): ${invalid.join(", ")}. Allowed: ${q.values.join(", ")}.`,
            };
          }
          normalizedAnswers[q.code] = arr.join(",");
        } else {
          const strVal = String(val);
          if (!q.values.includes(strVal)) {
            return {
              ok: false,
              field: `answers.${q.code}`,
              reason: `Invalid option for "${q.description}" (${q.code}): "${strVal}". Allowed: ${q.values.join(", ")}.`,
            };
          }
          normalizedAnswers[q.code] = strVal;
        }
      } else {
        normalizedAnswers[q.code] = String(val);
      }
    }

    if (missing.length > 0) {
      return {
        ok: false,
        field: "answers",
        reason: `Missing required 311 question answer(s) for ${svcInfo.serviceName} (${code}): ${missing.map((m) => `${m.code} ("${m.description}")`).join("; ")}.`,
        missingQuestions: missing,
      };
    }

    // Contact formatting (optional; anonymous if empty)
    const directContact = {};
    const hasContact = Boolean(contact?.firstName || contact?.lastName || contact?.email || contact?.phone);
    if (contact?.firstName) {
      directContact.first_name = String(contact.firstName).trim();
    }
    if (contact?.lastName || hasContact) {
      directContact.last_name = String(contact?.lastName || "Resident").trim();
    }
    if (contact?.email) {
      directContact.email = String(contact.email).trim();
    }
    if (contact?.phone) {
      try {
        directContact.phone = normalizePhone(contact.phone);
      } catch (err) {
        return { ok: false, field: "contact.phone", reason: err.message };
      }
    }

    // Address resolution + GIS layer check
    const rawAddresses = await this.vfRemote("fetchAddress", [
      {
        location_endpoint: null,
        address_string: cleanAddress,
        magic_key: null,
        language: "EN",
      },
    ]);
    const candidates = (Array.isArray(rawAddresses) ? rawAddresses : []).filter((r) => r && r.address);
    if (!candidates.length) {
      return {
        ok: false,
        field: "address",
        reason: `PGH 311 could not match the address "${cleanAddress}". Try a street number and name such as "414 Grant St".`,
      };
    }
    const chosen = chooseBestAddressSuggestion(candidates);
    await this.auraRemote("handleRemote", "getgeolayers", [
      {
        location_endpoint: null,
        lat: String(chosen.lat),
        lng: String(chosen.long),
        language: "EN",
        additionalOpParams: chosen,
      },
    ]);

    const settings = await this.auraRemote("handleRemote", "get311Settings", [{}]);
    let originIp = null;
    if (String(settings?.Capture_IP || "").toLowerCase() === "true") {
      try {
        const commUrl = String(settings.Community_Url || `${BASE_URL}/311`)
          .replace("/s/", "/")
          .replace(/\/+$/, "");
        originIp = JSON.parse(await this._fetchText(`${commUrl}/services/apexrest/Incap311CZ/userip`));
      } catch {
        originIp = null;
      }
    }

    const state = {
      attribute: normalizedAnswers,
      service_code: svcInfo.serviceCode,
      language: "EN",
      reported_lat: Number(chosen.lat),
      reported_lng: Number(chosen.long),
      address_string: chosen.address,
      Dynamic_Questions: [],
      contact: directContact,
      user_consent: false,
      consent_message: "",
    };
    if (originIp) {
      state.origin_ip = String(originIp);
    }
    if (mediaUrl) {
      state.media_url = String(mediaUrl).trim();
    }
    if (locationDetails) {
      state.address_details = String(locationDetails).trim();
    }
    if (description) {
      state.description = String(description).trim();
    }

    if (dryRun) {
      return {
        ok: true,
        dryRun: true,
        submitted: false,
        serviceCode: svcInfo.serviceCode,
        serviceName: svcInfo.serviceName,
        matchedAddress: chosen.address,
        anonymous: !hasContact,
        statePreview: state,
        note: "Dry run validated address, GIS layers, and all required 311 questions without submitting to Pittsburgh 311.",
      };
    }

    let created = await this.auraRemote("handleRemoteWithoutCache", "createServiceRequest", [state]);
    if (created === "QueryException") {
      created = await this.auraRemote("handleRemoteWithoutCache", "createServiceRequestNew", [state]);
    }
    if (typeof created === "string") {
      created = JSON.parse(created);
    }
    const record = Array.isArray(created) ? created[0] : created;
    const confirmationNumber =
      record?.service_request_id || record?.caseNumber || record?.CaseNumber || null;

    return {
      ok: true,
      dryRun: false,
      submitted: true,
      serviceCode: svcInfo.serviceCode,
      serviceName: svcInfo.serviceName,
      matchedAddress: chosen.address,
      anonymous: !hasContact,
      confirmationNumber,
      expectedResolutionDate: record?.expected_datetime || record?.expectedResolutionDate || null,
      rawResponse: record,
    };
  }

  async getServiceRequestStatus(serviceRequestId) {
    const id = String(serviceRequestId || "").trim();
    if (!id) {
      return { ok: false, field: "serviceRequestId", reason: "Provide a Pittsburgh 311 ticket number (e.g. 26-00000001)." };
    }
    const raw = await this.auraRemote("handleRemoteWithoutCache", "getServiceRequest", [
      { serviceRequestId: id, language: "EN" },
    ]);
    const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
    const rec = list[0];
    if (!rec || !rec.service_request_id) {
      return { ok: false, reason: `No Pittsburgh 311 request found for ticket "${id}".` };
    }
    return {
      ok: true,
      serviceRequestId: rec.service_request_id,
      status: rec.status || null,
      serviceCode: rec.service_code || null,
      serviceName: rec.service_name || null,
      address: rec.address || null,
      requestedDatetime: rec.requested_datetime || null,
      expectedDatetime: rec.expected_datetime || null,
      updatedDatetime: rec.updated_datetime || rec.last_updated_datetime || null,
      closedDatetime: rec.closed_datetime || null,
      canceledDatetime: rec.canceled_datetime || null,
      cancelReason: rec.cancel_reason || null,
      primaryDepartment: rec.primary_service_department || rec.agency_responsible || null,
      statusNotes: rec.status_notes || null,
      closureDetails: rec.closure_details || null,
      serviceNotice: rec.service_notice || null,
    };
  }

  async uploadPhoto({ filename, mimeType = "image/jpeg", base64 }) {
    const cleanName = String(filename || "photo.jpg").trim();
    const b64 = String(base64 || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!b64) {
      return { ok: false, field: "base64", reason: "Provide base64-encoded image data to upload." };
    }
    const uploadData = await this.auraRemote("handleRemote", "getFileUploadData", [{}]);
    const metadata = uploadData?.custom_metadata || {};
    const settings = metadata.FileLInk__Filelink_Setting__mdt || [];
    const endpoints = metadata.FileLInk__File_Upload_Setting__mdt || [];
    const endpoint = endpoints.find((e) => e.FileLInk__Is_Default__c) || endpoints[0];
    if (!endpoint) {
      return { ok: false, reason: "PGH 311 did not return a file upload endpoint." };
    }
    let apiKey = endpoint.FileLInk__API_Key__c;
    if (!apiKey && endpoint.FileLInk__Service_JSON__c) {
      apiKey = JSON.parse(endpoint.FileLInk__Service_JSON__c).API_Key__c;
    }
    const uploadUrl = endpoint.FileLInk__URL__c;
    if (!apiKey || !uploadUrl) {
      return { ok: false, reason: "PGH 311 returned incomplete file upload settings." };
    }

    let maxMb = 5.0;
    const allowedExt = new Set();
    for (const row of settings) {
      const dev = row.DeveloperName;
      const val = String(row.FileLInk__Value__c || "");
      if (dev === "Citizen_Portal_Max_File_Upload_Size" || dev === "Max_File_Upload_Size") {
        const m = val.match(/(\d+(?:\.\d+)?)\s*MB/i);
        if (m) maxMb = Number(m[1]);
      } else if (dev === "Citizen_Portal_Allowed_File_Extensions" || dev === "Allowed_File_Extensions") {
        for (const ext of val.split(",")) {
          const clean = ext.trim().toLowerCase();
          if (clean) allowedExt.add(clean);
        }
      }
    }

    const binary = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    if (binary.byteLength > Math.floor(maxMb * 1024 * 1024)) {
      return { ok: false, reason: `Photo exceeds PGH 311's ${maxMb} MB limit.` };
    }
    const ext = cleanName.includes(".") ? cleanName.split(".").pop().toLowerCase() : "";
    if (allowedExt.size && ext && !allowedExt.has(ext)) {
      return { ok: false, reason: `File type ".${ext}" is not allowed by PGH 311 (${Array.from(allowedExt).join(", ")}).` };
    }

    const form = new FormData();
    form.append("api_key", apiKey);
    form.append("cFile", new Blob([binary], { type: mimeType }), cleanName);
    const res = await this.fetcher(uploadUrl, {
      method: "POST",
      body: form,
      headers: {
        "User-Agent": USER_AGENT,
        Origin: BASE_URL,
        Referer: SITE_URL,
      },
    });
    const payload = await res.json();
    if (!res.ok || !payload?.public_url) {
      return { ok: false, reason: `PGH 311 photo upload failed: ${JSON.stringify(payload).slice(0, 200)}` };
    }
    return { ok: true, filename: cleanName, mediaUrl: payload.public_url };
  }
}

export async function lookupPghStPickup({ houseNumber, streetName, zip = "" }, fetcher = fetch) {
  const num = String(houseNumber || "").trim();
  const street = String(streetName || "").trim();
  const cleanZip = String(zip || "").trim().replace(/\D/g, "").slice(0, 5) || "0";
  if (!num || !street) {
    return { ok: false, reason: "Provide both houseNumber (e.g. '2131') and streetName (e.g. 'Centre Ave')." };
  }
  const url = `https://pgh.st/locate/${encodeURIComponent(num)}/${encodeURIComponent(street)}/${encodeURIComponent(cleanZip)}`;
  const res = await fetcher(url, { headers: { "User-Agent": USER_AGENT } });
  const text = await res.text();
  let rows;
  try {
    rows = JSON.parse(text);
  } catch {
    return { ok: false, reason: `pgh.st did not return a JSON schedule for "${num} ${street}" (ZIP ${cleanZip}).` };
  }
  if (!Array.isArray(rows) || !rows.length) {
    return {
      ok: false,
      reason: `pgh.st found no City curbside pickup schedule for "${num} ${street}"${cleanZip !== "0" ? ` (${cleanZip})` : ""}. Larger apartments/commercial buildings and addresses outside City limits are not served by City curbside collection.`,
    };
  }
  const r = rows[0];
  return {
    ok: true,
    source: "pgh.st (City of Pittsburgh DPW collection schedule)",
    matchedAddress: `${r.number} ${r.street}, ${r.zip}`,
    neighborhood: r.hood || null,
    division: r.division || null,
    nextTrashPickupDate: r.next_pickup_date || null,
    nextTrashPickupLong: r.next_pickup_date_long || null,
    nextRecyclingDate: r.next_recycling_date || null,
    nextRecyclingLong: r.next_recycling_date_long || null,
    nextYardDebrisDate: r.next_yard_date_long || r.next_yard_date || null,
    holidayCancellation: Boolean(r.holiday_cancellation),
    otherCancellation: Boolean(r.other_cancellation),
    pghStUrl: "https://pgh.st/",
  };
}

export const SURVEY123_FORMS = {
  snow_angels_recipient: {
    formId: "snow_angels_recipient",
    title: "Snow Angels Recipients",
    itemId: "3adc108eaa904fd09637adeaa190f758",
    officialUrl: "https://survey123.arcgis.com/share/3adc108eaa904fd09637adeaa190f758",
  },
  snow_angels_volunteer: {
    formId: "snow_angels_volunteer",
    title: "Snow Angels Volunteers",
    itemId: "72575abb76ef4f5598abf06c25731047",
    officialUrl: "https://survey123.arcgis.com/share/72575abb76ef4f5598abf06c25731047",
  },
  city_cuts: {
    formId: "city_cuts",
    title: "City Cuts Public (Lawn Care)",
    itemId: "f60e9f6fd1de428aaf65516c2b363470",
    officialUrl: "https://survey123.arcgis.com/share/f60e9f6fd1de428aaf65516c2b363470",
  },
  managed_natural_landscapes: {
    formId: "managed_natural_landscapes",
    title: "Managed Natural Landscapes Registry",
    itemId: "f45fa64e5c3844e29ea4b259a9b0797a",
    officialUrl: "https://survey123.arcgis.com/share/f45fa64e5c3844e29ea4b259a9b0797a",
  },
};

function flattenSurveyQuestions(list, out = []) {
  for (const q of list || []) {
    if (!q || typeof q !== "object") continue;
    if (Array.isArray(q.questions)) {
      flattenSurveyQuestions(q.questions, out);
      continue;
    }
    if (!q.fieldName || q.type === "esriQuestionTypeNote" || q.type === "esriQuestionTypeImage") {
      continue;
    }
    const choices = (q.choices?.items || []).map((c) => ({
      value: c.value ?? c.name ?? c.label,
      label: c.label ?? c.value ?? c.name,
    }));
    out.push({
      fieldName: q.fieldName,
      label: String(q.label || q.fieldName).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
      type: q.type || "esriQuestionTypeText",
      required: Boolean(q.isRequired),
      choices: choices.length ? choices : undefined,
    });
  }
  return out;
}

export async function getSurvey123FormSchema(formId = "", fetcher = fetch) {
  const key = String(formId || "").trim().toLowerCase();
  if (!key) {
    return {
      ok: true,
      forms: Object.values(SURVEY123_FORMS).map(({ formId: id, title, officialUrl }) => ({
        formId: id,
        title,
        officialUrl,
      })),
    };
  }
  const meta = SURVEY123_FORMS[key];
  if (!meta) {
    return {
      ok: false,
      field: "formId",
      reason: `Unknown program formId "${formId}". Supported forms: ${Object.keys(SURVEY123_FORMS).join(", ")}.`,
    };
  }
  const formRes = await fetcher(`https://www.arcgis.com/sharing/rest/content/items/${meta.itemId}/info/form.json`);
  if (!formRes.ok) {
    return { ok: false, reason: `Could not load Survey123 schema for ${meta.title} (HTTP ${formRes.status}).` };
  }
  const formJson = await formRes.json();
  const relRes = await fetcher(
    `https://www.arcgis.com/sharing/rest/content/items/${meta.itemId}/relatedItems?relationshipType=Survey2Service&direction=forward&f=json`,
  );
  const relJson = relRes.ok ? await relRes.json() : {};
  const featureServiceUrl = relJson.relatedItems?.[0]?.url || null;
  const questions = flattenSurveyQuestions(formJson.questions || []);
  return {
    ok: true,
    formId: meta.formId,
    title: meta.title,
    officialUrl: meta.officialUrl,
    featureServiceUrl,
    questionCount: questions.length,
    questions,
  };
}

export async function submitSurvey123Form({ formId, answers = {}, dryRun = false }, fetcher = fetch) {
  const schema = await getSurvey123FormSchema(formId, fetcher);
  if (!schema.ok) {
    return schema;
  }
  if (!schema.featureServiceUrl) {
    return { ok: false, reason: `No ArcGIS FeatureServer endpoint found for ${schema.title}.` };
  }
  const answerMap = Array.isArray(answers)
    ? Object.fromEntries(answers.filter((a) => a?.fieldName).map((a) => [a.fieldName, a.value]))
    : (answers || {});

  const attributes = {};
  const missing = [];
  for (const q of schema.questions) {
    const val = answerMap[q.fieldName];
    if (val === undefined || val === null || String(val).trim() === "") {
      if (q.required) {
        missing.push({ fieldName: q.fieldName, label: q.label, choices: q.choices });
      }
      continue;
    }
    const strVal = String(val).trim();
    if (q.choices && q.choices.length > 0 && q.type !== "esriQuestionTypeMultipleChoice") {
      const allowed = q.choices.map((c) => String(c.value));
      if (!allowed.includes(strVal)) {
        return {
          ok: false,
          field: `answers.${q.fieldName}`,
          reason: `Invalid option "${strVal}" for "${q.label}" (${q.fieldName}). Allowed values: ${allowed.join(", ")}.`,
        };
      }
    }
    attributes[q.fieldName] = strVal;
  }
  if (missing.length > 0) {
    return {
      ok: false,
      field: "answers",
      reason: `Missing required field(s) for ${schema.title}: ${missing.map((m) => `${m.fieldName} ("${m.label}")`).join("; ")}.`,
      missingFields: missing,
    };
  }

  const feature = { attributes };
  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      submitted: false,
      formId: schema.formId,
      title: schema.title,
      featureServiceUrl: `${schema.featureServiceUrl}/0/addFeatures`,
      featurePreview: feature,
      note: "Dry run validated all required Survey123 fields without submitting to City of Pittsburgh.",
    };
  }

  const body = new URLSearchParams({
    f: "json",
    features: JSON.stringify([feature]),
  }).toString();
  const res = await fetcher(`${schema.featureServiceUrl}/0/addFeatures`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
    body,
  });
  const data = await res.json();
  const addResult = data?.addResults?.[0];
  if (!res.ok || !addResult?.success) {
    return {
      ok: false,
      reason: `Survey123 submission failed: ${addResult?.error?.description || JSON.stringify(data).slice(0, 250)}`,
    };
  }
  return {
    ok: true,
    dryRun: false,
    submitted: true,
    formId: schema.formId,
    title: schema.title,
    objectId: addResult.objectId ?? null,
    globalId: addResult.globalId ?? null,
    officialUrl: schema.officialUrl,
  };
}

export async function handleRelayRequest(request) {
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8",
  };
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");

  try {
    if (request.method === "GET" && (path === "/api/311/health" || path === "/health")) {
      return new Response(JSON.stringify({ ok: true, service: "pgh-311-relay" }), {
        status: 200,
        headers: corsHeaders,
      });
    }

    const client = new Pgh311Client();

    if (request.method === "GET" && path === "/api/311/services") {
      const q = url.searchParams.get("q") || "";
      const data = await client.listServiceTypes(q);
      return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
    }

    const svcMatch = path.match(/^\/api\/311\/services\/([A-Za-z0-9_-]+)$/);
    if (request.method === "GET" && svcMatch) {
      const data = await client.getServiceQuestions(svcMatch[1]);
      return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
    }

    if (request.method === "POST" && path === "/api/311/submit") {
      const payload = await request.json();
      const data = await client.submitServiceRequest(payload || {});
      return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
    }

    const statusMatch = path.match(/^\/api\/311\/status\/([A-Za-z0-9_-]+)$/);
    if (request.method === "GET" && statusMatch) {
      const data = await client.getServiceRequestStatus(statusMatch[1]);
      return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
    }

    if (request.method === "POST" && path === "/api/311/upload") {
      const payload = await request.json();
      const data = await client.uploadPhoto(payload || {});
      return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
    }

    if (request.method === "GET" && path === "/api/pghst/locate") {
      const data = await lookupPghStPickup({
        houseNumber: url.searchParams.get("house") || "",
        streetName: url.searchParams.get("street") || "",
        zip: url.searchParams.get("zip") || "",
      });
      return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
    }

    if (request.method === "GET" && path === "/api/forms") {
      const data = await getSurvey123FormSchema("");
      return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
    }

    const formMatch = path.match(/^\/api\/forms\/([a-z0-9_]+)$/i);
    if (request.method === "GET" && formMatch) {
      const data = await getSurvey123FormSchema(formMatch[1]);
      return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
    }

    if (request.method === "POST" && path === "/api/forms/submit") {
      const payload = await request.json();
      const data = await submitSurvey123Form(payload || {});
      return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
    }

    return new Response(JSON.stringify({ ok: false, reason: "Not found" }), {
      status: 404,
      headers: corsHeaders,
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, reason: `PGH 311 relay error: ${err.message}` }),
      { status: 502, headers: corsHeaders },
    );
  }
}
