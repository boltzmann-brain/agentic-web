// Standalone page controller for the Pittsburgh Resident Services Open Agentic Website.
// Both the page's own buttons/forms and the assistant's website_* tools call App.page.
import { PghServices } from "./js/pgh-services.js";

const VALID_311_CATEGORIES = [
  "pothole",
  "missed-pickup",
  "tree-work",
  "snow-ice",
  "ada-parking-sign",
  "animal-control",
  "illegal-dumping",
  "park-maintenance",
  "general-311",
];

const CATEGORY_LABELS = {
  "pothole": "Pothole / Street Maintenance",
  "missed-pickup": "Missed Trash or Recycling Pickup",
  "tree-work": "City Street Tree Work / Fallen Limb",
  "snow-ice": "Snow / Ice Street Treatment",
  "ada-parking-sign": "Accessible Parking Sign Request or Removal",
  "animal-control": "Animal Care & Control (Non-Emergency)",
  "illegal-dumping": "Illegal Dumping / Environmental Enforcement",
  "park-maintenance": "Park, Playground, or City Steps Maintenance",
  "general-311": "General Non-Emergency City Inquiry",
};

export class App {
  static page = null;
  static VALID_311_CATEGORIES = VALID_311_CATEGORIES;

  constructor() {
    this.draft311 = null;
    this.draftVersion = 0;
    this.lastLookup = null;
    this.lastSearchQuery = "";
    this.bindEvents();
  }

  bindEvents() {
    if (typeof document === "undefined") {
      return;
    }
    const lookupForm = document.getElementById("address-lookup-form");
    if (lookupForm) {
      lookupForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const input = document.getElementById("address-input");
        const statusEl = document.getElementById("lookup-status");
        if (statusEl) {
          statusEl.textContent = "Looking up City of Pittsburgh GIS records...";
        }
        try {
          const result = await this.lookupAddress(input ? input.value : "");
          if (!result.ok && statusEl) {
            statusEl.textContent = result.reason;
          } else if (statusEl) {
            statusEl.textContent = `Matched: ${result.matchedAddress}`;
          }
        } catch (err) {
          if (statusEl) {
            statusEl.textContent = `Lookup unavailable: ${err.message}`;
          }
        }
      });
    }

    const searchForm = document.getElementById("directory-search-form");
    if (searchForm) {
      searchForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const input = document.getElementById("directory-search-input");
        const result = await this.searchDirectory(input ? input.value : "");
        this.renderSearchResults(result);
      });
    }

    const draftForm = document.getElementById("draft-311-form");
    if (draftForm) {
      draftForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const category = document.getElementById("draft-category")?.value || "";
        const address = document.getElementById("draft-address")?.value || "";
        const details = document.getElementById("draft-details")?.value || "";
        const anonymous = Boolean(document.getElementById("draft-anonymous")?.checked);
        const result = this.prepare311Draft({ category, address, details, anonymous });
        const errEl = document.getElementById("draft-error");
        if (!result.ok && errEl) {
          errEl.textContent = result.reason;
        }
      });
    }

    const clearBtn = document.getElementById("clear-draft-btn");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        this.clear311Draft();
      });
    }
  }

  getPageState() {
    const today = new Date();
    const isoDate = today.toISOString().slice(0, 10);
    const weekdayDate = today.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "America/New_York",
    });
    return {
      today: isoDate,
      todayReadable: weekdayDate,
      officialSite: PghServices.OFFICIAL_LINKS.residentServices,
      official311Portal: PghServices.OFFICIAL_LINKS.portal311,
      emergencyNote: "For emergencies or life-safety hazards, dial 911 immediately. 311 is non-emergency only.",
      draftVersion: this.draftVersion,
      draft311: this.draft311 ? { ...this.draft311 } : null,
      lastAddressLookup: this.lastLookup
        ? {
            matchedAddress: this.lastLookup.matchedAddress,
            inCityLimits: this.lastLookup.inCityLimits,
            neighborhood: this.lastLookup.neighborhood,
            environmentalServicesDivision: this.lastLookup.environmentalServicesDivision,
          }
        : null,
    };
  }

  async lookupAddress(address) {
    const result = await PghServices.lookupAddressServices(address);
    if (result.ok) {
      this.lastLookup = result;
      this.renderAddressLookup(result);
    }
    return result;
  }

  async searchDirectory(query, limit = 5) {
    this.lastSearchQuery = String(query || "").trim();
    return PghServices.searchContent(query, limit);
  }

  validate311Draft(args) {
    const category = String(args?.category || "").trim();
    const address = String(args?.address || "").trim();
    const details = String(args?.details || "").trim();
    const anonymous = Boolean(args?.anonymous);

    if (!VALID_311_CATEGORIES.includes(category)) {
      return {
        ok: false,
        field: "category",
        reason: `Choose a valid 311 category: ${VALID_311_CATEGORIES.join(", ")}.`,
      };
    }
    if (address.length < 3 || address.length > 200) {
      return {
        ok: false,
        field: "address",
        reason: "Provide a street address or intersection between 3 and 200 characters.",
      };
    }
    if (details.length < 10 || details.length > 1000) {
      return {
        ok: false,
        field: "details",
        reason: "Provide issue details between 10 and 1000 characters.",
      };
    }
    return {
      ok: true,
      draft: {
        category,
        categoryLabel: CATEGORY_LABELS[category],
        address,
        details,
        anonymous,
        submissionPortal: PghServices.OFFICIAL_LINKS.portal311,
        phoneAlternative: "Dial 311 or 412-255-2621 (press *67 first to block caller ID).",
        submittedToCity: false,
      },
    };
  }

  prepare311Draft(args) {
    const check = this.validate311Draft(args);
    if (!check.ok) {
      return check;
    }
    this.draftVersion += 1;
    this.draft311 = {
      ...check.draft,
      version: this.draftVersion,
      updatedAt: new Date().toISOString(),
    };
    this.render311Draft();
    return {
      ok: true,
      draftVersion: this.draftVersion,
      draft: { ...this.draft311 },
      nextStep: "This draft is saved locally in your browser only and has NOT been submitted to the City of Pittsburgh. Copy these details into the official 311 portal or call 311 / 412-255-2621.",
    };
  }

  clear311Draft() {
    this.draftVersion += 1;
    this.draft311 = null;
    this.render311Draft();
    return { ok: true, draftVersion: this.draftVersion, cleared: true };
  }

  renderAddressLookup(result) {
    if (typeof document === "undefined") {
      return;
    }
    const container = document.getElementById("lookup-results");
    if (!container) {
      return;
    }
    const rec = result.recyclingSchedule
      ? `${result.recyclingSchedule.divisionGroup} (${result.recyclingSchedule.recyclingWeeks.join("; ")})`
      : "Unavailable outside City ES divisions";
    container.textContent = [
      `Address: ${result.matchedAddress}`,
      `City Limits: ${result.inCityLimits ? "Yes — City of Pittsburgh" : "No — Outside City limits"}`,
      `Neighborhood: ${result.neighborhood || "N/A"} | Ward: ${result.ward || "N/A"} | Council District: ${result.councilDistrict || "N/A"} | Police Zone: ${result.policeZone || "N/A"}`,
      `Water Service: ${result.waterServiceArea || "N/A"} | DPW Division: ${result.dpwDivision || "N/A"} | DOMI ROW Division: ${result.domiRowDivision || "N/A"}`,
      `Trash & Recycling ES Division: ${result.environmentalServicesDivision || "N/A"} — ${rec}`,
    ].join("\n");
  }

  renderSearchResults(result) {
    if (typeof document === "undefined") {
      return;
    }
    const container = document.getElementById("directory-search-results");
    if (!container) {
      return;
    }
    if (!result.ok) {
      container.textContent = result.reason;
      return;
    }
    if (!result.results.length) {
      container.textContent = "No matching Resident Services pages found.";
      return;
    }
    container.textContent = result.results
      .map((item) => `${item.title} — ${item.url}\n${item.excerpt}`)
      .join("\n\n");
  }

  render311Draft() {
    if (typeof document === "undefined") {
      return;
    }
    const errEl = document.getElementById("draft-error");
    if (errEl) {
      errEl.textContent = "";
    }
    const outEl = document.getElementById("draft-311-preview");
    if (!outEl) {
      return;
    }
    if (!this.draft311) {
      outEl.textContent = "No 311 draft prepared yet.";
      return;
    }
    const d = this.draft311;
    outEl.textContent = [
      `Status: Local draft only (NOT submitted to City of Pittsburgh)`,
      `Category: ${d.categoryLabel}`,
      `Location: ${d.address}`,
      `Anonymous: ${d.anonymous ? "Yes (no response required)" : "No (provide email on official portal for Ticket Number)"}`,
      `Details: ${d.details}`,
      `Submit online: ${d.submissionPortal}`,
      `Or call: ${d.phoneAlternative}`,
    ].join("\n");
  }
}

App.page = new App();
