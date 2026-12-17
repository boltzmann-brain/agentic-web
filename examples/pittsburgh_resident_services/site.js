// Mounts the open agentic browser runtime in the Pittsburgh Resident Services page.
export class AssistantMount {
  static GREETING = "Ask me about City of Pittsburgh Resident Services — 311 (all 146 request types), trash & recycling schedules, live address GIS lookups, street trees, ADA parking, snow treatment, food programs, pets, or community programs.";

  // Irreversible actions (real 311 submissions) always open a confirmation dialog before running.
  static DIALOGS = {
    submit_311_request: {
      title: (args) => (args.dryRun
        ? `Validate 311 dry run (${args.serviceCode})?`
        : `Submit real 311 request (${args.serviceCode}) to City of Pittsburgh?`),
      summary: (args) => {
        const mode = args.dryRun
          ? "Dry run (validation only — will NOT submit a ticket)"
          : "LIVE submission to City of Pittsburgh 311";
        const who = args.contact?.email || args.contact?.phone
          ? `${args.contact.firstName || ""} ${args.contact.lastName || "Resident"} (${args.contact.email || args.contact.phone})`.trim()
          : "Anonymous";
        return `${mode} · Address: ${args.address} · Contact: ${who}`;
      },
      confirmLabel: (args) => (args.dryRun ? "Run dry-run validation" : "Submit to Pittsburgh 311"),
      cancelLabel: "Cancel",
    },
    submit_program_form: {
      title: (args) => (args.dryRun
        ? `Validate program form dry run (${args.formId})?`
        : `Submit real City program form (${args.formId})?`),
      summary: (args) => {
        const mode = args.dryRun
          ? "Dry run (validation only — will NOT submit)"
          : "LIVE submission to City of Pittsburgh ArcGIS Survey123";
        return `${mode} · Form: ${args.formId} · Fields: ${(args.answers || []).length}`;
      },
      confirmLabel: (args) => (args.dryRun ? "Run dry-run validation" : "Submit to City of Pittsburgh"),
      cancelLabel: "Cancel",
    },
  };

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      const needsKey = AssistantMount.needsKey(booted.engine);
      if (status) {
        status.textContent = needsKey
          ? "Assistant needs an AI provider key. Connect with OpenRouter, Otari, DeepInfra, or another provider in AI model settings below."
          : "Assistant connected to this page.";
      }
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      if (status) {
        status.textContent = "The assistant could not load. You can still use the live address lookup and service directory below.";
      }
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  static needsKey(engine) {
    return !engine.mockLLM
      && !engine.publisherFundedLLM
      && (!engine.byokKey || engine.byokKey === "demo");
  }

  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  static async review(items) {
    const confirmed = await AssistantMount.defaultReview(items);
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    AssistantMount.keepFocusInChat();
    return decision;
  }

  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    title.tabIndex = -1;
    title.focus();
  }

  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
