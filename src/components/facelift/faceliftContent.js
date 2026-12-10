// Copy and structure for the /faceliftpreview homepage. The story follows the
// Popular Consulting commercials: disconnected systems, one accountable
// person, four services, and "Tell us what needs to work, and we'll make it pop!"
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
  eyebrow: "Popular Consulting · Kelowna, BC",
  title: "Technology built around your business.",
  lede: "Custom software, AI and e-commerce, from one accountable person.",
  primaryAction: "Tell us what needs to work",
  secondaryAction: "See how it works",
});

export const FACELIFT_STORY = Object.freeze({
  problem: Object.freeze({
    eyebrow: "The problem",
    title: "Your systems don’t talk.",
    follow: "So your team does it for them.",
    body: "Orders live in one place, invoices in another, inventory in a spreadsheet. Every handoff is someone copying, retyping and double-checking.",
  }),
  fix: Object.freeze({
    eyebrow: "The fix",
    title: "One accountable person.",
    follow: "From discovery through launch. Yours to run after handoff.",
    body: "We connect the tools you already depend on, build what’s missing, and leave it documented so your team owns it.",
    proofLabel: "See one running: an industrial storefront connected to Microsoft Dynamics NAV",
    proofHref: PUBLIC_LINKS.liveStorefront.href,
    promise: ["Tested", "Documented", "Handed over"],
  }),
  beats: Object.freeze(["Copy.", "Retype.", "Repeat."]),
  systems: Object.freeze(["Invoices", "Orders", "Inventory"]),
  connectAction: "Connect them",
  replayAction: "Replay the problem",
});

export const FACELIFT_SERVICES = Object.freeze([
  Object.freeze({
    id: "software",
    title: "Custom software",
    lede: "Built around the process you actually run.",
    body: "Web apps, customer portals, internal tools and APIs, designed around how your team works and handed over documented.",
    tags: Object.freeze(["Web apps", "Portals", "Internal tools", "APIs"]),
    scene: "bloom",
  }),
  Object.freeze({
    id: "integration",
    title: "AI integration & automation",
    lede: "Wired into your systems, with review points.",
    body: "Document and knowledge workflows, search, classification and reporting, connected to the tools you already use. AI suggests; your records stay the source of truth.",
    tags: Object.freeze(["Workflows", "Search", "Classification", "Reporting"]),
    scene: "current",
  }),
  Object.freeze({
    id: "ecommerce",
    title: "E-commerce & payments",
    lede: "Storefront to fulfillment, as one system.",
    body: "Catalogs, checkout, Stripe and enterprise payments, Microsoft Dynamics NAV and shipping, delivered and supported in production.",
    tags: Object.freeze(["Catalog", "Checkout", "Payments", "Dynamics NAV"]),
    scene: "plasma",
    link: Object.freeze({ label: "See a live storefront", href: PUBLIC_LINKS.liveStorefront.href }),
  }),
  Object.freeze({
    id: "training",
    title: "AI strategy & training",
    lede: "So your team adopts it with confidence.",
    body: "We start with the work your team already does, find where AI genuinely helps, and train people on their own workflows and data boundaries.",
    tags: Object.freeze(["Workflow review", "Risk & data", "Hands-on training"]),
    scene: "aurora",
  }),
]);

export const FACELIFT_CONTACT = Object.freeze({
  titleLead: "Tell us what needs to work, and we’ll make it",
  pop: "pop!",
  intro: "Share the problem, the systems involved and what a good outcome looks like. You’ll get a direct answer on feasibility and sensible next steps.",
  steps: Object.freeze([
    "You tell us what needs to work.",
    "You get a straight answer on feasibility and next steps.",
    "We build it, test it and hand it over.",
  ]),
  email: "shae@popcon.dev",
  emailHref: PUBLIC_LINKS.email,
  signature: "Custom software · AI · E-commerce",
  formAction: "https://formspree.io/f/mrgvbgww",
  formLabel: "Project inquiry form",
  topicsLegend: "What’s it about?",
  topics: Object.freeze(["Custom software", "AI & automation", "E-commerce", "Not sure yet"]),
  nameLabel: "Name",
  emailLabel: "Email",
  messageLabel: "What needs to work?",
  messagePlaceholder: "The problem, the systems involved, and what good looks like.",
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
