# Invoice generator

Route: `/invoice-generator`. Direct access only, absent from site navigation.
The hosted workspace is administrator-only. See `authentication.md` for session
configuration and release checks. It is not an accounting system.

## Boundaries

> Native chat invoices (on by default) change the first rule below for invoices made in
> chat or saved with **Use in chat**: those are account documents that chat and this editor
> both edit, kept for 180 days after last use. Manual invoices you never link still stay in
> this browser. See [Native chat invoices](architecture/metabloom-native-invoices.md).

- Manually entered editor data, logos and local drafts stay in the browser.
  Chat cannot read them. The optional chat invoice tool separately processes
  user-supplied details through the selected model and saves them with chat,
  with a seven-day TTL for structured intake state. Its explicit review-card
  button imports a validated draft into the protected editor. Existing open
  invoices require replacement approval. No third-party PDF script, email
  sending, automatic issuance, or payment collection. See
  [Chat invoice drafts](architecture/metabloom-invoice-drafts.md).
- No automatic draft loading or saving. Save/Load operate on one versioned
  localStorage key. Export/Import move JSON files. Saved data is unencrypted,
  browser-specific, and accessible to other same-origin scripts and device users.
  Clearing device storage does not clear the currently open invoice.
- Client profiles are the one exception: they are saved to the signed-in
  account, not the browser, so they follow you between devices. See
  [Client profiles](#client-profiles). Invoices themselves never go there.
- No active HTML or remote logo URLs. React escapes text. Logo input is bounded
  raster content, re-encoded to PNG; imports rebuild only the versioned schema.
- Never treat invalid numeric values as zero or reuse imported totals. Use exact
  scaled integers for decimal quantity, unit price and percentage calculations.
- Round half-up to cents for each gross line, its discount, and each independent
  tax on the discounted line. Sum rounded lines. GST and PST do not compound.
- The supplied 5% and 7% rates are editable input defaults, not tax eligibility
  decisions. Every new line starts untaxed. Duplicate creates an independent
  copy with the original rates and taxes. CAD/USD labels amounts; it does not
  convert currencies. Check tax applicability before issuing.
- Invoice numbers are stable and editable. Date plus a random 48-bit suffix
  reduces same-day collisions, but no centralized registry guarantees uniqueness.
  No crypto capability means a manually supplied number is required.
- Print only a complete document. Invalid browser-print attempts show a warning.
  No print, preview, save or export marks anything sent, paid, or issued.
- Only the reused Contour Drift field may render behind this workspace. It never
  receives invoice data, intercepts input, or appears in print. Pause is explicit;
  reduced motion renders a static scene, hidden tabs stop drawing, and safe mode
  or a failed context falls back locally without losing the draft. ThemeProvider's
  default background is still disabled here to avoid a second renderer.
- Use the shared NavMenu in standalone mode with the site's existing destinations.
  The invoice route is advertised only by the authenticated administrator account
  control, never to anonymous visitors or marked as another page.
  Navigation and action-bar heights must not cover focused fields or the preview.
- New CSS is route-scoped. Print uses a named Letter page with 14mm margins,
  repeatable table headings and kept-together line rows/totals. Other pages keep
  their existing typography, backgrounds, navigation, and print behavior.

## Use

In ordinary Metabloom chat, say **Start an invoice draft.** Supply the requested
names, dates, currency, line details and tax choices, then select **Open in
invoice generator** on the calculated review card. Chat supports 20 line items;
the editor supports 100. Reopening the same revision preserves local edits.
A separate invoice starts in a new chat. Do not put sensitive payment credentials
in chat; add payment instructions privately in the editor if needed.

Edit the invoice details, client, line items and payment notes. Expand From your
studio for sender details and logo, or Tax settings for rates and bulk selection.
Save draft, Print and Download PDF remain in the action bar. Load saved, Export
draft, Import draft and New invoice are in Draft options. Saving, loading and
importing remain explicit actions; switching views never replaces invoice data.

On smaller screens, switch between Edit invoice and View preview. Mobile screen
previews use labelled line cards without sideways scrolling. Desktop shows the
editor alongside a scrollable document. PDFs always use the standard table.

Download PDF writes a Letter-size PDF in the browser (`src/utils/invoicePdf.js`,
pdf-lib with the standard Helvetica fonts) and saves it through a normal
download, so it appears in the browser's Downloads list as
`Invoice_<number>.pdf`. The text is real, selectable vector text; the layout
mirrors the printed paper (header, Bill to, item table with its header repeated
on each page, totals, notes, page numbers). Characters outside the standard
fonts' Western European set print as `?`. The PDF writer is a separate
on-demand chunk of the private bundle (esbuild splitting), so it loads on the
first download, not with the editor. Downloading never marks an invoice sent
or paid. Pressing Enter in a field still prints.

Print opens the browser dialog for paper copies. Its Save as PDF goes through
the operating system's save dialog and never appears in the browser's
Downloads list, which is why Download PDF exists. Choose Letter paper and
disable browser headers and footers. The tool cannot know whether that dialog
saved, printed or was cancelled. Long invoices flow onto additional pages.

Save draft explicitly to this device, or export JSON for a backup. Import accepts
version 1 drafts of at most 1 MB with at most 100 lines. Logos accept PNG, JPEG
or WebP up to 2 MB and are normalized to no more than 1024 by 512 pixels.

No credentials, tax registration numbers, account numbers or bank instructions
are prefilled. Business/client defaults come from the supplied starter and remain
editable. Keep sensitive banking or personal data out of shared-device drafts.

## Sender profiles

"From your studio" starts with a **Sender profile** picker and **Manage**, the same layout
and dialog as client profiles. A sender profile holds a profile name, company name, email,
phone, address, website, business and tax registration numbers, default GST/PST rates,
currency and payment notes. Exactly one is the default: new invoices made in chat start
from it. Choosing a sender replaces the sender fields, sets the rates it carries and moves
notes only when they are empty or still the previous sender's. Logos stay on the device.
Storage: `invoice:senders:v1:{scope:accountKey}`, permanent, at most 20 profiles and 128 KB,
through `POST /api/invoice-senders` with the client-profile contract (`senders_*` codes).
The owner's studio details are seeded once as the default sender.

## Client profiles

The Bill to section starts with one compact row: a **Client profile** picker and
**Manage**. A one-line status says what choosing a profile changed, and when the
invoice's client is not saved yet, a "Save … as a client profile" link opens the
editor already filled from the invoice (the saved profile then becomes the
invoice's profile).

Manage opens a modal dialog (regular glass, portalled to the page root so it is
never inside the invoice form, whose submit prints). Desktop shows the saved
clients beside the editor; phones show one screen at a time with an "All
clients" back link. Each profile holds a client's name, optional contact, phone,
email and address, your rate for that client (per hour, day, week, month, item
or project), currency, payment terms in days, GST/PST, and under a disclosure a
default line description and invoice notes. Delete sits in the editor footer
and asks for a second confirmation. Saving changes to the profile that is on the
open invoice re-applies it, so the lines it priced follow the new rate.

Choosing a profile changes only what it governs, through the invoice
controller (line identities are kept and the draft is marked unsaved):

- Client name and address (contact, email and phone are folded into the
  address; the invoice schema is unchanged) and the currency label.
- The due date, as the invoice date plus the payment terms, when terms are set.
- Notes, only when empty or still the previous profile's notes.
- Lines with no rate, or still at the previous profile's rate, take the new
  rate and taxes, and the default description when theirs is empty or still the
  previous default. Lines you priced yourself are never touched.
- New lines start with the active profile's rate, taxes and description.

Storage: one record per account in the saved-work Redis
(`invoice:clients:v1:{scope:accountKey}`), permanent, at most 100 profiles and
512 KB. `POST /api/invoice-clients` (`list`, `save`, `delete`) requires a
signed-in account (the owner or an invited customer), is same-origin and is
account-scoped by the server, so each account sees only its own profiles; the browser
never names an owner. Every write is a compare-and-set on the record it read;
replace and delete carry the version the browser last saw, so another tab's
change is reported, never overwritten. An exact retry of a landed save returns
the same receipt, and deleting what is already gone succeeds. A failed request
never changes the open invoice. Keep bank details out of profiles.

Owner seeds: `server/invoiceClientSeeds.js` lists profiles added once to the
owner's account (`isAdministratorAccount`); customers receive none. DY Concrete
Pumps Inc., formerly the hard-coded Bill to default, is the first; new
invoices now start with an empty Bill to for every account. The first list
after deploy adds it in the same compare-and-set as any write and records its key
in the record's `seeds`, so deleting it never brings it back and a profile with
the same name is never duplicated. Records without seeds keep their original
four-field shape.

Tests: `npm run test:invoice-clients` (store logic, native Redis Lua when
`redis-server` is present, and the API handler), plus
`invoiceClientProfiles.test.js`, `InvoiceClientProfiles.test.js` and the page
integration case in `InvoiceGeneratorPage.test.js`.

## Verification

Jest covers arithmetic, rounding, invalid input, bounds, draft schemas, XSS-safe
rendering, explicit persistence, line/tax controls, accessibility, print validation,
view preservation, duplicate independence, focus recovery and route cleanup.
The invoice workflow verifies the local production build with fictional items
and intercepted print calls. Its CDP checks use desktop/tablet/mobile viewports,
light/dark themes and print-media assertions, and produce a 40-line PDF.

The separately triggered live review is read-only and uses a new blank invoice
in a fresh Chrome profile. It never accesses a user's actual saved drafts.
Neither workflow certifies physical Safari/iOS or accounting/tax compliance.
See `invoice-workspace-review.md` for the original live review findings.
