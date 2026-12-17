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

    actions.register({
      name: "list_311_service_types",
      description: "Search all 146 submittable City of Pittsburgh 311 service types via the configured 311 relay to find the exact serviceCode (e.g. PTHL, ILGLPARK, MSSDPICKUP, CTYTREEMAINT, SNOWICE). Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: {
            type: "string",
            maxLength: 120,
            description: "Keywords to filter 311 service types (e.g. 'pothole', 'parking', 'missed', 'tree').",
          },
        },
      },
      execute: (args) => PghServices.list311ServiceTypes(args.query || ""),
    });

    actions.register({
      name: "get_311_service_questions",
      description: "Fetch the live required and optional questions (codes, datatypes, allowed values, and conditional dependencies) for a Pittsburgh 311 serviceCode via the 311 relay. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["serviceCode"],
        properties: {
          serviceCode: {
            type: "string",
            minLength: 2,
            maxLength: 40,
            description: "Exact Pittsburgh 311 serviceCode from list_311_service_types (e.g. 'PTHL', 'ILGLPARK').",
          },
        },
      },
      execute: (args) => PghServices.get311ServiceQuestions(args.serviceCode),
    });

    actions.register({
      name: "submit_311_request",
      description: "Submit a real City of Pittsburgh 311 service request (or validate with dryRun: true) for any of the 146 service types via the configured 311 relay. Irreversible when dryRun is false: always prompts the visitor to confirm before sending.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["serviceCode", "address", "answers"],
        properties: {
          serviceCode: {
            type: "string",
            minLength: 2,
            maxLength: 40,
            description: "Exact Pittsburgh 311 serviceCode.",
          },
          address: {
            type: "string",
            minLength: 3,
            maxLength: 200,
            description: "Pittsburgh street address or intersection.",
          },
          answers: {
            type: "array",
            maxItems: 30,
            description: "List of {code, value} answers from get_311_service_questions (for multivaluelist, comma-separate values).",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["code", "value"],
              properties: {
                code: { type: "string", minLength: 1, maxLength: 60 },
                value: { type: "string", minLength: 1, maxLength: 500 },
              },
            },
          },
          description: {
            type: "string",
            maxLength: 1000,
            description: "Optional additional description of the issue.",
          },
          locationDetails: {
            type: "string",
            maxLength: 300,
            description: "Optional location details.",
          },
          contact: {
            type: "object",
            additionalProperties: false,
            description: "Optional contact info (omit for anonymous submission).",
            properties: {
              firstName: { type: "string", maxLength: 80 },
              lastName: { type: "string", maxLength: 80 },
              email: { type: "string", maxLength: 120 },
              phone: { type: "string", maxLength: 30 },
            },
          },
          dryRun: {
            type: "boolean",
            description: "If true, validate address, GIS layers, and answers without submitting a live ticket.",
          },
          mediaUrl: {
            type: "string",
            maxLength: 500,
            description: "Optional uploaded photo URL (if omitted, any photo selected on the page is uploaded automatically on live submission).",
          },
        },
      },
      execute: (args) => App.page.submit311Request(args),
    });

    actions.register({
      name: "check_311_ticket_status",
      description: "Look up the live status, dates, department, and closure notes of an existing City of Pittsburgh 311 request by ticket number (e.g. '26-00000001') via the 311 relay. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["serviceRequestId"],
        properties: {
          serviceRequestId: {
            type: "string",
            minLength: 4,
            maxLength: 40,
            description: "Pittsburgh 311 ticket number (e.g. '26-00000001').",
          },
        },
      },
      execute: (args) => PghServices.check311TicketStatus(args.serviceRequestId),
    });

    actions.register({
      name: "check_trash_pickup_day",
      description: "Look up the exact next trash, recycling, and yard debris pickup dates and holiday delay flags for a Pittsburgh street address via pgh.st through the 311 relay. Changes nothing.",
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
            description: "Pittsburgh street number and name (e.g. '2131 Centre Ave').",
          },
          zip: {
            type: "string",
            maxLength: 10,
            description: "Optional 5-digit Pittsburgh ZIP code (auto-resolved from GIS if omitted).",
          },
        },
      },
      execute: (args) => PghServices.checkTrashPickupDay(args.address, args.zip || ""),
    });

    actions.register({
      name: "get_program_form_schema",
      description: "List supported City of Pittsburgh ArcGIS Survey123 program forms (snow_angels_recipient, snow_angels_volunteer, city_cuts, managed_natural_landscapes) or fetch the live fields, required flags, and allowed choices for one formId via the relay. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          formId: {
            type: "string",
            enum: [
              "snow_angels_recipient",
              "snow_angels_volunteer",
              "city_cuts",
              "managed_natural_landscapes",
            ],
            description: "Omit to list all 4 forms, or pass one formId to fetch its live fields.",
          },
        },
      },
      execute: (args) => PghServices.getProgramFormSchema(args.formId || ""),
    });

    actions.register({
      name: "submit_program_form",
      description: "Submit a real City of Pittsburgh ArcGIS Survey123 program form (Snow Angels Recipients, Snow Angels Volunteers, City Cuts, or Managed Natural Landscapes Registry) or validate with dryRun: true via the relay. Irreversible when dryRun is false: always prompts the visitor to confirm before sending.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["formId", "answers"],
        properties: {
          formId: {
            type: "string",
            enum: [
              "snow_angels_recipient",
              "snow_angels_volunteer",
              "city_cuts",
              "managed_natural_landscapes",
            ],
            description: "Target Survey123 program formId.",
          },
          answers: {
            type: "array",
            maxItems: 50,
            description: "List of {fieldName, value} answers from get_program_form_schema.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["fieldName", "value"],
              properties: {
                fieldName: { type: "string", minLength: 1, maxLength: 80 },
                value: { type: "string", minLength: 1, maxLength: 1000 },
              },
            },
          },
          dryRun: {
            type: "boolean",
            description: "If true, validate required fields without submitting to City of Pittsburgh.",
          },
        },
      },
      execute: (args) => App.page.submitProgramForm(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
