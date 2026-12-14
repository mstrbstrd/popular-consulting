// Copy and structure for the /faceliftpreview homepage. The story follows the
// Popular Consulting commercials: disconnected systems, one accountable
// person, four services, and "Tell us what needs to work, and we'll make it pop!"
//
// Service visuals share one localized field. Metabloom (0), Tidal Weave (1)
// and Contour Drift (3) crossfade inside one renderer; Forward Pass (7) is a
// separate program, so reaching it replaces that context (never adds one).
// The field changes shape per service instead of sitting in a porthole: the
// Metabloom with its chat, an app window, a river, and a band.
//
// The preview keeps exactly four snap sections so each one lands on the same
// live scene as the current homepage (Ripples, Waves, Mandala, Plasma in light;
// the black hole's camera path in dark). Index 4 is reserved for Sign in.
import { PUBLIC_LINKS } from "../../content/siteCopy";

// Seven snap sections: each service has a section of its own.
export const FACELIFT_SECTIONS = Object.freeze({
  HERO: 0,
  STORY: 1,
  SERVICES: 2, // the first service; the others follow in order
  CONTACT: 6,
});

export const FACELIFT_SECTION_LABELS = Object.freeze([
  "Hero",
  "How it works",
  "AI integration",
  "Custom software",
  "Custom flows",
  "AI training",
  "Contact",
]);

// The shared immersive background has four business looks (hero, about,
// services, contact) and reserves index 4 for the Sign in scene. The four
// service sections share the services look, so the page never reaches it.
export const FACELIFT_BACKGROUND_SECTIONS = Object.freeze([0, 1, 2, 2, 2, 2, 3]);
export const faceliftBackgroundSection = (index) => FACELIFT_BACKGROUND_SECTIONS[index] ?? 0;

export const FACELIFT_NAV_LINKS = Object.freeze([
  Object.freeze({ label: "How it works", section: FACELIFT_SECTIONS.STORY }),
  Object.freeze({ label: "Services", section: FACELIFT_SECTIONS.SERVICES, through: FACELIFT_SECTIONS.CONTACT - 1 }),
  Object.freeze({ label: "Work", href: PUBLIC_LINKS.work }),
  Object.freeze({ label: "Contact", section: FACELIFT_SECTIONS.CONTACT }),
]);

export const FACELIFT_HERO = Object.freeze({
  title: "Technology built around your business.",
  lede: "Custom software, AI and e-commerce, designed around how you actually work.",
  primaryAction: "Start a project",
  secondaryAction: "See how it works",
});

export const FACELIFT_STORY = Object.freeze({
  problem: Object.freeze({
    eyebrow: "The problem",
    title: "Your systems don’t talk.",
    follow: "So your team does it for them.",
    body: "Orders in one place, invoices in another, inventory in a spreadsheet.",
  }),
  fix: Object.freeze({
    eyebrow: "The fix",
    title: "One accountable person.",
    follow: "From discovery through launch. Yours to run after handoff.",
    body: "One person connects the tools you already use, builds what’s missing, and documents it so your team owns it.",
    proofEyebrow: "In production",
    proofLabel: "A B2B storefront, synced with the client’s ERP",
    proofHref: PUBLIC_LINKS.liveStorefront.href,
    promise: ["Tested", "Documented", "Handed over"],
  }),
  beats: Object.freeze(["Copy.", "Retype.", "Repeat."]),
  systems: Object.freeze(["Invoices", "Orders", "Inventory"]),
  connectAction: "Connect them",
  replayAction: "Replay",
});

export const FACELIFT_SERVICES = Object.freeze([
  Object.freeze({
    id: "integration",
    title: "AI integration & automation",
    lede: "An assistant wired into the tools you already use.",
    body: "Briefings, invoices, scheduling and email, done in chat and written back to your real systems. Every change shows its work, and nothing goes out without your say.",
    tags: Object.freeze(["Assistants", "Documents", "Scheduling", "Email"]),
    scene: Object.freeze({ mode: 0, metabloomPalette: "spectral", avatar: true }),
    // The field fills the section, as /orb fills the screen, so the creature
    // never sits in a box or meets a canvas edge.
    bleed: true,
    visual: "orb",
    // No stand-in: the space stays empty until the real Metabloom arrives.
    fallback: null,
  }),
  Object.freeze({
    id: "software",
    title: "Custom software",
    lede: "Built around the process you actually run.",
    body: "Web apps, customer portals, internal tools and APIs, designed around how your team works and handed over documented.",
    tags: Object.freeze(["Web apps", "Portals", "Internal tools", "APIs"]),
    scene: Object.freeze({ mode: 3, contourPalette: "spectral" }),
    visual: "screen",
    fallback: "contour",
  }),
  Object.freeze({
    id: "flow",
    title: "E-commerce & custom flows",
    lede: "Your process, as one flow.",
    body: "Storefronts, checkout and payments, or any process that crosses systems. We map how work actually moves through your business, then build the flow that carries it from first click to accounting and delivery.",
    tags: Object.freeze(["Storefronts", "Payments", "Back-office sync", "Fulfillment"]),
    scene: Object.freeze({ mode: 1, tidalPalette: "water" }),
    // The water fills the whole section, behind the copy and the flow.
    bleed: true,
    visual: "river",
    fallback: "tidal",
    link: Object.freeze({ label: "See a live storefront", href: PUBLIC_LINKS.liveStorefront.href }),
  }),
  Object.freeze({
    id: "training",
    title: "AI strategy & training",
    lede: "So your team adopts it with confidence.",
    body: "We start with the work your team already does, find where AI genuinely helps, and train people on their own workflows and data boundaries.",
    tags: Object.freeze(["Workflow review", "Risk & data", "Hands-on training"]),
    scene: Object.freeze({ mode: 7 }),
    // Forward Pass is a large band across the section with a clear ground,
    // so the background shows through around the network.
    bleed: true,
    clearGround: true,
    // The network appears fully formed as the section arrives.
    skipIntro: true,
    visual: "band",
    fallback: "forward",
  }),
]);

// Custom software: an app wireframe drawn over the contour terrain. The
// examples rotate to show software shaped around different processes.
export const FACELIFT_APPS = Object.freeze([
  Object.freeze({ name: "Dispatch board", nav: Object.freeze(["Today", "Crews", "Equipment"]), cards: Object.freeze(["Job 1042 · 8:00 AM", "Crew B · en route", "Truck 3 · ready"]) }),
  Object.freeze({ name: "Customer portal", nav: Object.freeze(["Orders", "Invoices", "Support"]), cards: Object.freeze(["Order 5512 · shipped", "Invoice 0142 · paid", "Ticket 88 · answered"]) }),
  Object.freeze({ name: "Quote builder", nav: Object.freeze(["Quotes", "Products", "Pricing"]), cards: Object.freeze(["Quote 311 · draft", "Margin · 32%", "Sent for approval"]) }),
]);

// AI strategy & training: the stages a team passes through, lit in turn as a
// pulse crosses the Forward Pass band.
export const FACELIFT_ADOPTION = Object.freeze({
  caption: "How adoption runs",
  start: "Your team’s work",
  end: "Confident team",
  steps: Object.freeze(["Review the work", "Find the fit", "Set guardrails", "Train on it"]),
});

// The custom-flow river: each example is five steps of a generic process.
// They rotate to show that the flow is shaped around the client's own steps.
export const FACELIFT_FLOWS = Object.freeze([
  Object.freeze({ name: "Online order", steps: Object.freeze(["Order placed", "Payment", "Your ERP", "Warehouse", "Customer notified"]) }),
  Object.freeze({ name: "Quote to invoice", steps: Object.freeze(["Request", "Quote", "Approval", "Job scheduled", "Invoice sent"]) }),
  Object.freeze({ name: "Restock", steps: Object.freeze(["Low stock", "Purchase order", "Supplier", "Receiving", "Inventory updated"]) }),
]);

// The Metabloom demo: a condensed replay of the real chat with sample data.
// Prompts are typed into the composer and land on the right; replies arrive
// on the left with an expression, followed by a condensed version of the real
// card (research briefing, invoice, calendar, Gmail with one-click
// confirmation). Nothing here calls a real account. `emotes` is the chain of
// /orb emotes (metabloomProtocol.json) the avatar plays as the reply arrives.
export const FACELIFT_DEMO = Object.freeze({
  label: "Metabloom demo",
  caption: "Sample conversation",
  note: "Sample data. Nothing here touches a real account.",
  scenes: Object.freeze([
    Object.freeze({
      id: "brief",
      title: "Morning brief",
      chip: "Brief",
      clock: "7:42 AM",
      prompt: "What’s new in my industry this morning?",
      working: "Reading 14 sources…",
      reply: "Three stories worth your coffee, each dated and linked to its source.",
      emotes: Object.freeze(["curious", "reflective"]),
      card: Object.freeze({
        kind: "Briefing",
        meta: "As of 7:42 AM",
        title: "Your industry, today",
        stories: Object.freeze([
          Object.freeze({ head: "Regional housing starts beat forecasts again", why: "Bookings tend to follow starts by about six weeks.", source: "Sample source · 2 h ago" }),
          Object.freeze({ head: "New equipment emissions rules arrive in spring", why: "Two of your fleet models fall in the first tier.", source: "Sample source · 5 h ago" }),
          Object.freeze({ head: "Steel prices ease after a volatile quarter", why: "A good window to quote the Q1 rebuilds.", source: "Sample source · 9 h ago" }),
        ]),
      }),
    }),
    Object.freeze({
      id: "invoice",
      title: "Invoice in a sentence",
      chip: "Invoice",
      clock: "1:52 PM",
      prompt: "Invoice Harbour Fab for 12 hours on the bracket drawings plus the setup fee.",
      working: "Applying Harbour Fab’s rate and terms…",
      reply: "Done, using their saved rate and Net 30 terms. The total is $1,459.50.",
      emotes: Object.freeze(["reassuring", "warm"]),
      card: Object.freeze({
        kind: "Invoice INV-0142",
        meta: "Due in 30 days",
        title: "Harbour Fabrication",
        lines: Object.freeze([
          Object.freeze({ item: "Bracket drawings", qty: "12 h × $95", amount: "$1,140.00" }),
          Object.freeze({ item: "Project setup", qty: "1 × $250", amount: "$250.00" }),
        ]),
        subtotal: "$1,390.00",
        tax: Object.freeze(["GST 5%", "$69.50"]),
        total: "$1,459.50",
        actions: Object.freeze(["Open in editor", "Download PDF"]),
      }),
    }),
    Object.freeze({
      id: "calendar",
      title: "Calendar, sorted",
      chip: "Calendar",
      clock: "1:55 PM",
      prompt: "Find an hour next week for a site walkthrough with Dana and Marco.",
      working: "Checking three calendars…",
      reply: "Tuesday at 10 is the first hour all three of you are free. It’s booked, and the invites are out.",
      emotes: Object.freeze(["celebratory", "warm"]),
      card: Object.freeze({
        kind: "Calendar",
        meta: "Your time zone",
        title: "Site walkthrough",
        days: Object.freeze(["Mon", "Tue", "Wed", "Thu", "Fri"]),
        busy: Object.freeze([[1, 1, 0], [0, 1, 1], [1, 1, 1], [1, 0, 1], [0, 1, 0]]),
        pick: Object.freeze([1, 0]),
        details: Object.freeze([
          Object.freeze(["When", "Tue · 10:00–11:00"]),
          Object.freeze(["Where", "Yard 2, gate entrance"]),
          Object.freeze(["Attendees", "Dana, Marco"]),
        ]),
        receipt: "Added to Calendar · invites sent",
        undo: "Undo",
      }),
    }),
    Object.freeze({
      id: "email",
      title: "Email, with a safety catch",
      chip: "Email",
      clock: "1:58 PM",
      prompt: "Send Priya the invoice with a quick thank-you.",
      working: "Drafting from the invoice…",
      reply: "Here’s the draft with the PDF attached. Check it over, then send it when you’re happy.",
      emotes: Object.freeze(["reflective", "resolute"]),
      card: Object.freeze({
        kind: "Email",
        meta: "1 attachment",
        title: "Ready to send",
        fields: Object.freeze([
          Object.freeze(["To", "accounts@harbourfab.example"]),
          Object.freeze(["Subject", "Invoice INV-0142"]),
        ]),
        body: "Hi Priya, attached is this month’s invoice for the bracket run, $1,459.50. Thanks again for the quick turnaround on the drawings.",
        send: "Send email",
        guard: "Nothing sends until you click.",
        sent: "Sent from your account",
      }),
    }),
  ]),
});

export const FACELIFT_CONTACT = Object.freeze({
  titleLead: "Tell us what needs to work, and we’ll make it",
  pop: "pop!",
  intro: "Share the problem, the systems involved and what good looks like. You’ll get a straight answer on feasibility and next steps.",
  email: "shae@popcon.dev",
  emailHref: PUBLIC_LINKS.email,
  signature: "Custom software · AI · E-commerce",
  formAction: "https://formspree.io/f/mrgvbgww",
  formLabel: "Project inquiry form",
  topicsLegend: "What’s it about?",
  topics: Object.freeze(["AI & automation", "Software", "E-commerce & flows", "Not sure"]),
  nameLabel: "Name",
  emailLabel: "Email",
  messageLabel: "What needs to work?",
  messagePlaceholder: "e.g. Our orders and invoices live in two systems and someone re-keys them every day.",
  emailLead: "Prefer email?",
  submitLabel: "Send project inquiry",
  legal: Object.freeze([
    Object.freeze(["/sms-consent", "Messaging consent"]),
    Object.freeze(["/terms", "Terms & Conditions"]),
    Object.freeze(["/privacy", "Privacy Policy"]),
  ]),
});

export const goToFaceliftSection = (index) => {
  document.querySelectorAll(".section-dot")[index]?.click();
};
