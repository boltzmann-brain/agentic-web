// Read-only actions shared with every peer agent website through the action bridge.
// Returns only public City of Pittsburgh Resident Services snapshot data and public GIS lookups.
import { PghServices } from "../js/pgh-services.js";

const EVERY_SITE = ["*"];

const RECORD_COLLECTIONS = [
  "services",
  "recycling_schedules",
  "food_programs",
  "community_programs",
  "ada_resources",
  "contacts_and_portals",
  "service_categories_311",
];

class BridgeActions {
  static registerActions(actions) {
    actions.register({
      name: "search_site_content",
      description: "Keyword search over the saved 42-page snapshot of pittsburghpa.gov/Resident-Services. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: { type: "string", minLength: 1, maxLength: 200, description: "Search keywords." },
          limit: { type: "integer", minimum: 1, maximum: 10, description: "Max pages (default 5)." },
        },
      },
      execute: (args) => PghServices.searchContent(args.query, args.limit),
    });

    actions.register({
      name: "get_site_records",
      description: "Read a structured record collection from the Pittsburgh Resident Services snapshot. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["collection"],
        properties: {
          collection: { type: "string", enum: RECORD_COLLECTIONS, description: "Collection name." },
          id: { type: "string", maxLength: 120, description: "Optional record id." },
        },
      },
      execute: (args) => PghServices.getRecords(args.collection, args.id),
    });

    actions.register({
      name: "lookup_address_services",
      description: "Query live City of Pittsburgh GIS for a street address (City limits, neighborhood, council district, police zone, ES recycling division, DPW/DOMI divisions). Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["address"],
        properties: {
          address: { type: "string", minLength: 3, maxLength: 200, description: "Pittsburgh street address." },
        },
      },
      execute: (args) => PghServices.lookupAddressServices(args.address),
    });

    actions.register({
      name: "check_nearby_trees",
      description: "Query live City of Pittsburgh GIS Tree Inventory near an address. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["address"],
        properties: {
          address: { type: "string", minLength: 3, maxLength: 200, description: "Pittsburgh street address." },
          radiusMeters: { type: "integer", minimum: 25, maximum: 300, description: "Radius in meters." },
        },
      },
      execute: (args) => PghServices.checkNearbyTrees(args.address, args.radiusMeters),
    });

    actions.register({
      name: "check_ada_parking",
      description: "Query live City of Pittsburgh GIS for ADA accessible parking signs near an address. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["address"],
        properties: {
          address: { type: "string", minLength: 3, maxLength: 200, description: "Pittsburgh street address." },
          radiusMeters: { type: "integer", minimum: 50, maximum: 1000, description: "Radius in meters." },
        },
      },
      execute: (args) => PghServices.checkAdaParking(args.address, args.radiusMeters),
    });

    actions.register({
      name: "check_snow_treatment",
      description: "Query live City of Pittsburgh GIS winter operations (samsara_salted) near an address. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["address"],
        properties: {
          address: { type: "string", minLength: 3, maxLength: 200, description: "Pittsburgh street address." },
          radiusMeters: { type: "integer", minimum: 50, maximum: 1000, description: "Radius in meters." },
        },
      },
      execute: (args) => PghServices.checkSnowTreatment(args.address, args.radiusMeters),
    });
  }
}

export const registerActions = BridgeActions.registerActions;
