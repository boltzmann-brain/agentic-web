// Registers site actions for the Pittsburgh Resident Services open agentic website.
// Listed in agent-manifest.json under actions.module and actions.agentTools.
import { App } from "./app.js";
import { PghServices } from "./js/pgh-services.js";

const RECORD_COLLECTIONS = [
  "services",
  "recycling_schedules",
  "food_programs",
  "community_programs",
  "ada_resources",
  "contacts_and_portals",
  "service_categories_311",
];

export class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_portal_state",
      description: "Read today's date, official Pittsburgh Resident Services links, emergency notice, the currently displayed address lookup, and the active directory filter on this page. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {},
      },
      execute: () => App.page.getPageState(),
    });

    actions.register({
      name: "search_site_content",
      description: "Keyword search over the saved 42-page snapshot of pittsburghpa.gov/Resident-Services. Changes nothing. Returns matching page titles, official URLs, excerpts, and the snapshot date.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: {
            type: "string",
            minLength: 1,
            maxLength: 200,
            description: "Search keywords from the visitor's question.",
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 10,
            description: "Maximum pages to return (default 5).",
          },
        },
      },
      execute: (args) => PghServices.searchContent(args.query, args.limit),
    });

    actions.register({
      name: "get_site_records",
      description: "Read a structured record collection from the Pittsburgh Resident Services snapshot (services, recycling_schedules, food_programs, community_programs, ada_resources, contacts_and_portals, or service_categories_311). Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["collection"],
        properties: {
          collection: {
            type: "string",
            enum: RECORD_COLLECTIONS,
            description: "Collection name to read.",
          },
          id: {
            type: "string",
            maxLength: 120,
            description: "Optional record id to filter to one item.",
          },
        },
      },
      execute: (args) => PghServices.getRecords(args.collection, args.id),
    });

    actions.register({
      name: "lookup_address_services",
      description: "Query live City of Pittsburgh GIS for a street address: checks City limits, neighborhood, ward, council district, police zone, water service area, DPW/DOMI divisions, and Environmental Services recycling division and schedule. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["address"],
        properties: {
          address: {
            type: "string",
            minLength: 3,
            maxLength: 200,
            description: "Pittsburgh street address, e.g. '414 Grant St'.",
          },
        },
      },
      execute: (args) => PghServices.lookupAddressServices(args.address),
    });

    actions.register({
      name: "check_nearby_trees",
      description: "Query live City of Pittsburgh GIS Tree Inventory for street trees near an address. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["address"],
        properties: {
          address: {
            type: "string",
            minLength: 3,
            maxLength: 200,
            description: "Pittsburgh street address.",
          },
          radiusMeters: {
            type: "integer",
            minimum: 25,
            maximum: 300,
            description: "Search radius in meters (default 100).",
          },
        },
      },
      execute: (args) => PghServices.checkNearbyTrees(args.address, args.radiusMeters),
    });

    actions.register({
      name: "check_ada_parking",
      description: "Query live City of Pittsburgh GIS for ADA accessible parking signs near an address. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["address"],
        properties: {
          address: {
            type: "string",
            minLength: 3,
            maxLength: 200,
            description: "Pittsburgh street address.",
          },
          radiusMeters: {
            type: "integer",
            minimum: 50,
            maximum: 1000,
            description: "Search radius in meters (default 300).",
          },
        },
      },
      execute: (args) => PghServices.checkAdaParking(args.address, args.radiusMeters),
    });

    actions.register({
      name: "check_snow_treatment",
      description: "Query live City of Pittsburgh GIS winter operations (samsara_salted) for recent road salting/deicing segments near an address. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["address"],
        properties: {
          address: {
            type: "string",
            minLength: 3,
            maxLength: 200,
            description: "Pittsburgh street address.",
          },
          radiusMeters: {
            type: "integer",
            minimum: 50,
            maximum: 1000,
            description: "Search radius in meters (default 250).",
          },
        },
      },
      execute: (args) => PghServices.checkSnowTreatment(args.address, args.radiusMeters),
    });

    actions.register({
      name: "show_address_on_page",
      description: "Run a live City of Pittsburgh GIS lookup for a street address AND display the City-limits, neighborhood, council district, recycling division, and DPW/DOMI results in the Address & Jurisdiction Lookup panel on the page.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["address"],
        properties: {
          address: {
            type: "string",
            minLength: 3,
            maxLength: 200,
            description: "Pittsburgh street address to look up and display on the page.",
          },
        },
      },
      execute: (args) => App.page.showAddressOnPage(args.address),
    });

    actions.register({
      name: "filter_service_directory",
      description: "Filter the Resident Services Directory search box and results panel on the page for a topic so the visitor can browse matching official City pages and links directly.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: {
            type: "string",
            minLength: 1,
            maxLength: 200,
            description: "Keywords to display in the page's Resident Services Directory search panel.",
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 10,
            description: "Maximum pages to display (default 5).",
          },
        },
      },
      execute: (args) => App.page.filterDirectory(args.query, args.limit),
    });
  }
}

export const registerActions = SiteActions.registerActions;
