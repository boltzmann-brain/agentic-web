// Standalone page controller for the Pittsburgh Resident Services Open Agentic Website.
// Both the page's own forms and the assistant's website_* write tools call App.page.
import { PghServices } from "./js/pgh-services.js";

export class App {
  static page = null;

  constructor() {
    this.panelVersion = 0;
    this.lastLookup = null;
    this.lastSearchQuery = "";
    this.lastSearchCount = 0;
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
          await this.showAddressOnPage(input ? input.value : "");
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
        await this.filterDirectory(input ? input.value : "");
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
      panelVersion: this.panelVersion,
      displayedAddressLookup: this.lastLookup
        ? {
            matchedAddress: this.lastLookup.matchedAddress,
            inCityLimits: this.lastLookup.inCityLimits,
            neighborhood: this.lastLookup.neighborhood,
            councilDistrict: this.lastLookup.councilDistrict,
            environmentalServicesDivision: this.lastLookup.environmentalServicesDivision,
          }
        : null,
      activeDirectoryFilter: this.lastSearchQuery
        ? { query: this.lastSearchQuery, matchCount: this.lastSearchCount }
        : null,
    };
  }

  async showAddressOnPage(address) {
    const clean = String(address || "").trim();
    const result = await PghServices.lookupAddressServices(clean);
    if (!result.ok) {
      const statusEl = typeof document !== "undefined" ? document.getElementById("lookup-status") : null;
      if (statusEl) {
        statusEl.textContent = result.reason;
      }
      return result;
    }
    this.panelVersion += 1;
    this.lastLookup = result;
    if (typeof document !== "undefined") {
      const input = document.getElementById("address-input");
      if (input) {
        input.value = clean;
      }
      const statusEl = document.getElementById("lookup-status");
      if (statusEl) {
        statusEl.textContent = `Matched: ${result.matchedAddress}`;
      }
    }
    this.renderAddressLookup(result);
    return {
      ...result,
      displayedOnPage: true,
      panelVersion: this.panelVersion,
    };
  }

  async filterDirectory(query, limit = 5) {
    const clean = String(query || "").trim();
    const result = await PghServices.searchContent(clean, limit);
    if (!result.ok) {
      return result;
    }
    this.panelVersion += 1;
    this.lastSearchQuery = clean;
    this.lastSearchCount = result.results.length;
    if (typeof document !== "undefined") {
      const input = document.getElementById("directory-search-input");
      if (input) {
        input.value = clean;
      }
    }
    this.renderSearchResults(result);
    return {
      ...result,
      query: clean,
      displayedOnPage: true,
      panelVersion: this.panelVersion,
    };
  }

  clearPagePanels() {
    this.panelVersion += 1;
    this.lastLookup = null;
    this.lastSearchQuery = "";
    this.lastSearchCount = 0;
    if (typeof document !== "undefined") {
      const lookupOut = document.getElementById("lookup-results");
      if (lookupOut) {
        lookupOut.textContent = "Enter a Pittsburgh street address to see live jurisdiction and division details.";
      }
      const statusEl = document.getElementById("lookup-status");
      if (statusEl) {
        statusEl.textContent = "";
      }
      const dirOut = document.getElementById("directory-search-results");
      if (dirOut) {
        dirOut.textContent = "Search above or browse official links below.";
      }
    }
    return { ok: true, panelVersion: this.panelVersion };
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
}

App.page = new App();
