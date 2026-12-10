// Copy and structure for the /faceliftpreview homepage. The story follows the
// Popular Consulting commercials: disconnected systems, one accountable
// person, four services, and "Tell us what needs to work, and we'll make it pop!"
//
// Porthole scenes use the three studies that crossfade inside one renderer
// (Metabloom 0, Tidal Weave 1, Contour Drift 3), so switching services never
// rebuilds a WebGL context.
//
// The preview keeps exactly four snap sections so each one lands on the same
// live scene as the current homepage (Ripples, Waves, Mandala, Plasma in light;
// the black hole's camera path in dark). Index 4 is reserved for Sign in.
import { PUBLIC_LINKS } from "../../content/siteCopy";

export const FACELIFT_SECTIONS = Object.freeze({
  HERO: 0,
  STORY: 1,
  SERVICES: 2,
  CONTACT: 3,
});

export const FACELIFT_SECTION_LABELS = Object.freeze([
  "Hero",
  "How it works",
  "Services",
  "Contact",
]);

export const FACELIFT_NAV_LINKS = Object.freeze([
  Object.freeze({ label: "How it works", section: FACELIFT_SECTIONS.STORY }),
  Object.freeze({ label: "Services", section: FACELIFT_SECTIONS.SERVICES }),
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
    proofLabel: "DY Concrete Pumps’ storefront, wired into Microsoft Dynamics NAV",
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
    id: "software",
    title: "Custom software",
    lede: "Built around the process you actually run.",
    body: "Web apps, customer portals, internal tools and APIs, designed around how your team works and handed over documented.",
    tags: Object.freeze(["Web apps", "Portals", "Internal tools", "APIs"]),
    scene: Object.freeze({ mode: 3, contourPalette: "spectral" }),
    fallback: "contour",
  }),
  Object.freeze({
    id: "integration",
    title: "AI integration & automation",
    lede: "Wired into your systems, with review points.",
    body: "Document and knowledge workflows, search, classification and reporting, connected to the tools you already use. AI suggests; your records stay the source of truth.",
    tags: Object.freeze(["Workflows", "Search", "Classification", "Reporting"]),
    scene: Object.freeze({ mode: 0, metabloomPalette: "spectral" }),
    fallback: "metabloom",
  }),
  Object.freeze({
    id: "ecommerce",
    title: "E-commerce & payments",
    lede: "Storefront to fulfillment, as one system.",
    body: "Catalogs, checkout, Stripe and enterprise payments, Microsoft Dynamics NAV and shipping, delivered and supported in production.",
    tags: Object.freeze(["Catalog", "Checkout", "Payments", "Dynamics NAV"]),
    scene: Object.freeze({ mode: 1, tidalPalette: "spectral" }),
    fallback: "tidal",
    link: Object.freeze({ label: "See a live storefront", href: PUBLIC_LINKS.liveStorefront.href }),
  }),
  Object.freeze({
    id: "training",
    title: "AI strategy & training",
    lede: "So your team adopts it with confidence.",
    body: "We start with the work your team already does, find where AI genuinely helps, and train people on their own workflows and data boundaries.",
    tags: Object.freeze(["Workflow review", "Risk & data", "Hands-on training"]),
    scene: Object.freeze({ mode: 0, metabloomPalette: "metalbloom" }),
    fallback: "metal",
  }),
]);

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
  topics: Object.freeze(["Software", "AI & automation", "E-commerce", "Not sure"]),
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
