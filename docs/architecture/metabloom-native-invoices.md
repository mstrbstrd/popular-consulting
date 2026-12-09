# Native chat invoices (v2)

> **Status: implemented (phases 1–3), on by default.** This is the invoice contract for chat.
> The earlier paths — [metabloom-invoice-drafts.md](metabloom-invoice-drafts.md) (v1 chat
> drafts) and the page-bound proposal/receipt workspace in
> [metabloom-companion.md](metabloom-companion.md) — remain only as the fallback when v2 is
> switched off (`METABLOOM_INVOICES_V2=false` on the server, `REACT_APP_METABLOOM_INVOICES_V2=0`
> in the build), and for clients that still send `X-Metabloom-Invoice: 1`.
>
> **Decisions on the open questions (section 13):** retention is 180 days since last read or
> change; banking text is allowed in sender notes, with a caution in the editor; sender logos
> stay on each device; chat saves profiles immediately (the change is reported in the reply);
> invited customers get the same features scoped to their own account.
>
> **Where it lives:** `src/utils/invoiceDocument.js` (document, operations, merge, Undo, card),
> `server/metabloomInvoiceStore.js` (Redis), `server/metabloomInvoiceTools.js` (tools, defaults,
> prompt, amount check), `api/metabloom-invoices.js` (editor/card API), `src/utils/invoiceSenderProfiles.js`
> + `api/invoice-senders.js` + `InvoiceSenderProfiles.js` (sender profiles),
> `MetabloomInvoiceCard.js` (card), `useInvoiceDocumentBinding.js` (editor sync). Tests:
> `scripts/metabloom-invoices-v2.test.cjs` (runs with `npm run test:invoice-clients`) and the
> card, sender and binding Jest suites.
>
> **Since launch (from testing):** the editor reopens the account invoice it was showing after a
> reload (only its id, in this tab's session storage, cleared on account change); chat context
> lists the invoice open in the editor first (`invoiceFocus`), then this chat's, then the newest;
> line descriptions lose restated quantities or rates on the server ("Travel — 1 hour" →
> "Travel"); invoices can be deleted permanently (`delete_invoice`, the editor's "Your saved
> invoices" list with inline confirmation, API `delete`), which streams `invoice_deleted`, marks
> cards deleted and releases a bound editor (its content stays in the browser).
>
> **Not yet done:** phase 4 (inline card editing; removing the v1 tools and workspace protocol).

## 1. Why

You should be able to make and change an invoice by talking to Metabloom, from any page, in whatever
words come naturally. Right now that doesn't work, for these reasons:

| Today | Effect |
| --- | --- |
| Companion clients always get the workspace tools. Away from `/invoice-generator`, that is only `open_invoice_workspace`. The chat draft tools are switched off whenever the workspace is available (`invoiceAvailable = !workspaceAvailable`). | Away from the page, chat can only navigate. "Invoice DY for 6 h on the 4th at $95" opens a blank page, and the details are dropped. |
| Every value needs a `sourceText` excerpt from the **current** message, checked with regexes (`evidence`, `supportedValue`). | Dates must be typed as `2026-12-04`. "CAD" must be typed. "Plus tax" isn't GST. Anything said earlier in the chat or saved on a profile is unusable. |
| `targetsLine` decides which line is meant by line number or description words. | "Make it 4 hours" on a one-line invoice fails with `target_required`. |
| `blockedEditIntent` / `explicitOpenIntent` phrase filters. | "Add 2 h, don't change the rate" rejects the whole batch. Opening needs a message that starts with an open/create verb. |
| Invoice tools end the turn with a fixed host string, or the page receipt's message. | No natural confirmation, no useful follow-up question. Errors say "give exact values". |
| One workspace operation per turn. One chat draft per conversation. 20 lines. | You can't open and fill in one go. A second invoice needs a new chat. |
| Client profiles and sender details are invisible to chat. Guided invoices start with no invoice date. | You retype what the app already knows. |

What's worth keeping: exact scaled-integer maths (`invoiceCore`), revision checks, idempotent receipts,
Undo that never erases newer edits, account scoping, the private editor bundle, and **no sending,
issuing, payment or printing by the assistant**.

## 2. Decisions taken

1. **Invoices live as chat documents with an editor view.** An invoice made in chat is an
   account-scoped server document, linked to the conversation that created it. It shows up as a live
   card in chat on every page. When the private editor opens it, the editor is a view of the same
   document: edits made on the page are saved to the document, and chat edits show up on the page.
2. **Validation, a diff and Undo replace excerpt evidence.** The server validates types, limits and
   arithmetic, and keeps a record of who set each value. Each turn's card shows exactly what changed
   and offers one-tap Undo. The model resolves meaning (dates, which line, profile names). The server
   resolves money.
3. **Defaults** come from the sender profile (your studio), the client profile, today's date in your
   time zone, and the client's saved tax choices (or, failing that, their last invoice).
4. **Sender profiles** can be saved like client profiles. Chat and the editor can both use them.

## 3. What it feels like

```
You:  invoice DY for 6 hours of pump diagnostics on the 4th
Orb:  Started INV-20261209-3FA1 for DY Concrete Pumps Inc. from Popular Consulting.
      6 h × $95.00 (DY rate), GST 5%, due Jan 8 (net 30). Total CAD $598.50.
      [Invoice card: diff "added line 1", provenance chips: rate·DY profile, due·net 30, date·today]
You:  make it 7 and add $40 for parts, no tax on the parts
Orb:  Done: line 1 is now 7 h, and I added "Parts" at $40.00 with no GST. Total CAD $738.25.
You:  actually the diagnostics were on Dec 3
Orb:  Changed line 1's service date to 2026-12-03.            [Undo]
You:  save Kelowna Pump Works as a client, same rate as DY, net 15
Orb:  Saved client profile "Kelowna Pump Works": $95/hour, CAD, GST, net 15.
You:  open it in the editor
      → /invoice-generator opens on INV-…-3FA1. Edits there flow back to the same invoice.
```

The rate, terms and tax shown here are illustrative. The real DY seed profile has no rate yet, so
the first turn would ask for the hourly price and continue from there.

## 4. Data model

### 4.1 Invoice document (`server/metabloomInvoiceStore.js`, new)

```js
InvoiceDocV2 = {
  version: 2,
  id,                 // 32 hex
  conversationId,     // the creating thread (UUID); null for invoices pushed from the editor
  revision,           // integer, +1 per committed patch
  createdAt, updatedAt,
  senderProfileId,    // nullable; the profile last applied
  clientProfileId,    // nullable; the profile last applied
  fields: { /* the existing INVOICE_FIELDS: '' = empty, null = unknown */ },
  lines: [{ id /*16 hex*/, date, description, qty, cost, discount, gst, pst }],
  provenance: { [path]: 'chat' | 'editor' | 'default' | 'profile:client' | 'profile:sender' },
  fieldRevisions: { [path]: revision },   // drives merges (4.3)
  undo: [{ revision, source: 'chat' | 'editor', patches: [{ path, before, after }] }],  // ≤ 20 entries, ≤ 64 KB
}
// path examples: "fields.dueDate", "lines.<id>.qty", "lines.<id>" (add/remove), "lines.$order"
```

- **Keys:** `metabloom:invoice:v2:{scope}:{accountKey}:{id}`. There is also one per-account index,
  `metabloom:invoice-index:v2:{scope}:{accountKey}` (at most 200 entries: id, number, client name,
  client profile id, invoice date, total, currency, conversation id, updatedAt). The index powers
  `list_invoices`, "duplicate DY's last invoice" and the last-invoice tax default.
- **Limits:** 100 lines (the same as the editor, up from 20), 64 KB per document, and at most
  25 line operations per tool call. The logo is never stored; it stays device-local in the editor.
- **Retention:** proposed 180 days after the last update, refreshed on read (open question Q1).
- **Writes:** a single Lua `EVAL` does the compare-and-set on `revision` and the per-field merge. It
  also writes the receipt keyed by operation id and payload hash (the same idempotency pattern as the
  v1 draft store and the calendar store).

### 4.2 Sender profiles (`invoiceSenderProfiles.js` + store, new)

These mirror client profiles. They are one permanent compare-and-set record per account at
`invoice:senders:v1:{scope}:{accountKey}`: at most 20 profiles and 128 KB.

| Field | Fills invoice field | Notes |
| --- | --- | --- |
| `label` | none | What you call it ("Popular Consulting", "Personal") |
| `companyName`, `email`, `phone`, `address`, `website` | `company*` | |
| `businessNumber`, `taxNumber` | `businessNumber`, `taxNumber` | |
| `currency` | `currency` (when the client has none) | CAD / USD |
| `gstRate`, `pstRate` | `gstRate`, `pstRate` | Rates only. *Whether* tax applies stays a client/line choice |
| `invoiceNotes` | `notes` (when empty) | See Q2 on banking text |
| `isDefault` | none | Exactly one default; new invoices use it |

- **Seed:** the hard-coded owner defaults in `src/utils/invoice.js` (`createInvoice({ ownerDefaults })`)
  become an owner-only sender seed. It works like `invoiceClientSeeds.js`: added once, recorded in
  `seeds`, and it never comes back after deletion. `createInvoice` then reads the default sender
  profile instead of literals.
- **Apply rules** reuse `applyClientProfile`'s "only move what the previous profile set" logic,
  generalised into `applyInvoiceProfile(kind, invoice, profile, previous)`.
- **API:** `POST /api/invoice-senders` (`list`, `save`, `delete`). It has the same handler shape,
  auth, same-origin rule, 16 KB request cap and compare-and-set versions as `/api/invoice-clients`.
  The store factory is shared: `createInvoiceProfilesStore({ kind })`.
- **Editor:** "From your studio" gets the same compact row as Bill to: a **Sender profile** picker,
  **Manage** (a modal `<dialog>` portalled to `.invoice-page`, never inside the form), and a
  "Save … as a sender profile" link.

### 4.3 Patches and merging

Every change, from chat or from the editor, is a **patch**: `{ baseRevision, ops: [{ path, value }] }`.
The server applies it atomically:

1. Each op is validated with the existing `normalizeInvoiceChatValue` rules (lengths, dates, decimals,
   CAD/USD, quantity > 0, email).
2. **Conflict check:** an op conflicts only if `fieldRevisions[path] > baseRevision`, meaning someone
   else changed *that same value* since the writer last saw it. Ops on untouched paths merge cleanly,
   so chat and the page can edit different fields at the same time without any prompt.
3. Conflicting ops are rejected individually. The rest still apply (*atomic per path, not per batch*).
   The response lists the conflicts with the current values, so the model or the page can explain or
   retry.
4. The combined invoice is checked with `calculateInvoice` when every amount is known (as the
   controller does today), so overflow can't commit.
5. An undo entry is pushed with before/after values. Undo applies the inverse only if each path still
   holds its `after` value. Otherwise it reports which fields were edited since (as today).

## 5. Tools (one set, every page, every provider)

These replace `get_invoice_draft`/`create_invoice_draft` and the four `*_invoice_workspace` tools.
There are no `sourceText` arguments. Values use canonical forms that the model resolves: dates as
`YYYY-MM-DD` using the trusted clock, and decimals as strings.

| Tool | Arguments | Result to model |
| --- | --- | --- |
| `list_invoices` | `{ scope: 'chat' \| 'recent', client?: string }` | ≤ 20 index rows |
| `get_invoice` | `{ invoiceId }` | Full document, computed totals, `missing[]`, revision |
| `create_invoice` | `{ client?: string, sender?: string, copyFrom?: invoiceId, fields?: {…}, lines?: [{…}] }` | Same as `get_invoice`, plus `applied` defaults with provenance |
| `update_invoice` | `{ invoiceId, baseRevision, set?: {field: value\|null}, lines?: [{ op: 'add'\|'update'\|'remove', id?, values? , position? }], client?: string, sender?: string }` | `{ status: 'applied'\|'partial'\|'conflict'\|'invalid', revision, diff[], conflicts[], problems[], totals, missing[] }` |
| `undo_invoice_change` | `{ invoiceId }` | Same shape as `update_invoice` |
| `open_invoice_in_editor` | `{ invoiceId }` | `{ status: 'requested' }`. The browser shows an Opening/Opened receipt |
| `list_invoice_profiles` | `{ kind: 'client'\|'sender', query?: string }` | ≤ 20 profiles (no notes text unless asked for one) |
| `save_invoice_profile` | `{ kind, profileId?: string, baseVersion?: int, values: {…}, fromInvoiceId?: string }` | `{ status, profile, diff[] }` |

**Name resolution.** `client`/`sender` take a name or a profile id. The server matches
case-insensitively, then by unique prefix, then by unique token. An ambiguous or unknown name returns
`problems: [{ code: 'profile_ambiguous', candidates: [...] }]` and applies nothing for that part. The
model then asks. An unknown client with no profile just sets `clientName`.

**Defaults** on `create_invoice` (each one recorded in `provenance` and shown on the card):

| Field | Order of precedence |
| --- | --- |
| Sender fields | `sender` arg → default sender profile → empty (listed in `missing`) |
| Client fields | `client` profile (name, address, contact) → bare name |
| `invoiceDate` | arg → today in the user's IANA zone (`describeUserClock`) |
| `dueDate` | arg → invoice date + client `paymentTermsDays` → empty |
| `currency` | arg → client profile → sender profile → CAD |
| `gstRate`/`pstRate` | arg → sender profile → 5 / 7 (current editor defaults) |
| Line `cost` | value → client `rate` (when the unit matches or is unspecified) → **unknown, never guessed** |
| Line `gst`/`pst` | value → client profile → that client's most recent indexed invoice → unknown (asked once per invoice, not per line) |
| Line `date` | value → invoice date |
| Line `description` | value → client `defaultDescription` |
| `notes` | client `invoiceNotes` → sender `invoiceNotes` |
| `invoiceNumber` | generated once (`generateInvoiceNumber`) |

**Problems, not dead ends.** Validation failures return `problems[]` with a fixed `code` and `hint`,
for example `{ path: 'lines.ab12….date', code: 'date_invalid', hint: 'Use YYYY-MM-DD; resolve relative dates with the clock above.' }`.
This works like calendar hints, so the model can correct itself within the same turn's budget
instead of ending the turn.

**Budget.** Turns that offer invoice tools get the extended six-call budget (as calendar/Gmail do).
At most three invoice mutations per turn (`create`/`update`/`undo`/`save_invoice_profile`).

## 6. Agent and prompt changes (`server/metabloomAgent.js`)

- **Context injection, no extra round.** At request start the server reads, concurrently with the
  existing `readState` calls:
  - this chat's invoices (at most 3, newest first), as compact summaries with full line data for the
    newest one;
  - profile **names and ids** (clients ≤ 100, senders ≤ 20).

  These go into the instructions as untrusted data, like `invoiceState` today. Typical edits then need
  a single `update_invoice` call.
- **Trusted clock** (`describeUserClock`) is injected whenever invoice tools are offered, not only for
  calendar/Gmail.
- **No host-written replies.** `invoiceReply`/`workspaceReply` short-circuits are removed. After tool
  results, the loop continues to a normal model answer (streamed on OpenAI as today).
- **Money in prose is checked.** A new answer validator, alongside `validateMetabloomResearchCitations`,
  extracts currency amounts from the answer. It rejects any amount not present in this turn's invoice
  tool outputs (totals, line totals, rates, tax amounts). On DeepSeek it does one format retry, as
  today. The card stays the authoritative display.
- **Host fast path kept but widened.** A bare "start an invoice" (including the old phrases) maps to
  `create_invoice {}` without a model call. The model then asks who it's for on the next turn.
- **Removed:** `evidence`, `supportedValue`, `targetsLine`, `blockedEditIntent`, `explicitOpenIntent`,
  `prepareMetabloomWorkspaceOperation`, and the "one invoice tool call per turn" selection in
  `calls = workspaceCall ? … : invoiceCall ? …`.
- **Prompt** (`METABLOOM_INVOICE_PROMPT_V2`), in summary:
  - Resolve dates with the clock. Pick lines by id from context. Ask when the target or a price is
    genuinely unknown.
  - Never invent a quantity, price or tax rate; defaults come only from the server.
  - Describe what changed in plain words. Quote only amounts returned by tools.
  - Nothing is sent, issued, saved to the device, printed or marked paid.

  The shared system prompt (`invoiceDraftsEnabled` / `invoiceWorkspaceEnabled` flags) gets one
  `invoicesV2Enabled` flag. Both prompts are updated together, as `CLAUDE.md` requires.

## 7. The invoice card

The card follows the calendar/Gmail **message-attached card** pattern rather than the visual store.
It adds `invoiceCard` to `TOOL_CARD_FIELDS` in `metabloomThreadProtocol.js`. Because of that, it uses
no visual quota and doesn't compete with `create_visual`.

- **Payload:** the document snapshot at the committed revision, this turn's `diff[]`, `provenance`,
  totals from `invoiceCore`, `missing[]`, and `conflicts[]`. It is validated by `parseInvoiceCard`
  (bounded at 48 KB).
- **Layout:** header (number, client, sender, dates, currency), lines with per-line totals, then
  subtotal, GST, PST and total. Changed values get a spectral underline with the previous value in
  the tooltip and screen-reader text. Defaulted values get a small chip ("DY profile", "today",
  "net 30"). Missing items appear as one "Still needed" list.
- **Live vs superseded:** only the newest card for a given invoice id in the transcript is live. It
  offers **Undo this change**, **Open in editor**, and **Copy total**. Earlier cards for the same
  invoice collapse to a one-line "Revision n · superseded" disclosure. A restored thread re-derives
  "live" by asking the server for the current revision. It never replays actions.
- **Undo** on the card calls the same server undo as `undo_invoice_change`. It appends a small
  receipt line to the card instead of a new chat turn.
- Glass and accessibility follow the companion's rules: lens content inside replies, solid under
  reduced transparency, system colours under forced colours, and jest-axe coverage.
- **Phase 4 (optional):** inline edits on the live card (tap a value, type, Enter), sent as patches
  with `source: 'editor'`.

## 8. Editor as a view of the document

- **Opening:** `open_invoice_in_editor`, or the card button, loads the private module. It calls a new
  `stageInvoiceDocument(auth, { invoiceId })`, which fetches the document through
  `/api/metabloom-invoices` (`get`) and navigates to `/invoice-generator`. Navigation carries no
  invoice data, as today. An unrelated dirty local invoice still needs replacement approval.
- **Binding:** the controller gains `boundDocument = { id, revision }`. Every committed change (manual
  typing, Duplicate, profile apply, chat-free Undo) becomes a patch. Patches are pushed debounced
  (600 ms), and flushed on blur, route change and **before the companion sends a message**. The send
  path awaits `bridge.flush()` for at most 2 s, so the model reads current values.
- **Pulling:** when a chat reply carries an `invoiceCard` for the bound id with a newer revision, the
  page fetches the patch range (`get { sinceRevision }`) and applies it through the controller. It
  marks the changed fields with the same highlight the strip already uses. On a per-path conflict the
  page keeps the server value and shows a notice ("Metabloom changed Item 2 quantity to 7 while you
  were typing 5", with **Use mine**).
- **Retired:** the proposal/receipt protocol (`metabloomWorkspaceProtocol` proposal and receipt
  records, `bridge.apply`, payload hashes, binding epochs, the "Use this invoice in chat" scope
  disclosure). The server document is the single authority, so the browser no longer has to certify
  application.
- **Manual-only invoices** are unchanged. They stay device-local (Save draft / Export JSON) until you
  press **Use in chat**, which uploads the document (not the logo) and links it to the current
  conversation.
- **Print/PDF** remains editor-only, explicit, and works as today.

## 9. API

`POST /api/metabloom-invoices` uses the auth, same-origin, no-store headers and request-ref pattern of
`api/invoice-clients.js`, with a 64 KB request cap. The actions are:

- `get { id, sinceRevision? }`
- `patch { id, baseRevision, ops, operationId }`
- `undo { id, operationId }`
- `push { invoice, conversationId? }` (Use in chat)
- `list { scope }`

Chat tools call the store directly on the server. The endpoint exists for the editor and the card.

## 10. Invariants: kept, changed, removed

| Invariant | v2 |
| --- | --- |
| Exact scaled-integer maths; the model never authors totals | **Kept.** Strengthened by the money-in-prose validator |
| Nothing sent, issued, paid, printed or saved to the device by the assistant | **Kept** |
| Revision compare-and-set, idempotent receipts, bounded Undo that never erases newer edits | **Kept.** Moved to the server store; per-path merge instead of whole-batch rejection |
| Account scoping; session or account change revokes authority | **Kept.** Server-enforced on every call |
| Private editor bundle, middleware-protected; no invoice data in URLs, route state or telemetry | **Kept** |
| Logos never leave the device | **Kept** |
| Values must be excerpts of the current message (`sourceText` + regex) | **Removed.** Replaced by validation + diff + provenance + Undo |
| Explicit phrase gates for opening/editing | **Removed** |
| Prepared ≠ applied; the browser receipt is the only proof | **Changed.** Server commits are real, so the tool result is the receipt and the model may say "updated" |
| "Invoices themselves stay in the browser" | **Changed.** Chat invoices (and invoices pushed with Use in chat) are account-saved for the retention period. Manual local invoices are unchanged |
| Private fields excluded from chat context by default | **Changed.** All schema fields of a chat invoice are visible to the model, because you created or linked it through chat. The logo is still excluded |
| One draft per chat; 20 lines; one invoice operation per turn | **Removed.** Multiple invoices per chat, 100 lines, up to three mutations per turn |
| Council and Deep Research have no invoice mutation capability | **Kept** |

## 11. Rollout

Server flag `METABLOOM_INVOICES_V2`, client flag `REACT_APP_METABLOOM_INVOICES_V2` (added to
`build-private-invoice.mjs`'s `define`), negotiated with `X-Metabloom-Invoice: 2`. Clients without it
keep today's paths until removal. Existing v1 Redis drafts expire on their 7-day TTL. No migration is
needed. Local editor drafts and client profile records are untouched.

| Phase | Ships | Independent value |
| --- | --- | --- |
| 1 | Sender profiles: protocol, store, API, seed, editor picker/Manage; `createInvoice` reads the default sender | Yes, editor-only |
| 2 | Invoice doc store + API, v2 tools, defaults, card, prompt, money validator; Open in editor as a **copy** (one-way stage) | Native, iterative chat invoices on every page |
| 3 | Live editor binding (push/pull/merge, flush-before-send, Use in chat); retire the proposal/receipt protocol | Chat and page stay in sync |
| 4 | Inline card editing; remove v1 tools, workspace tools, `X-Metabloom-Workspace`; update docs and `CLAUDE.md` | Cleanup |

## 12. Verification plan

- **Store:** compare-and-set, per-path merge matrix (same/different path × chat/editor), receipt
  replay with an altered payload, undo after a newer edit, limits, TTL refresh, index pruning. Native
  Redis Lua when `redis-server` is present, as `test:invoice-clients` does.
- **Profiles:** sender protocol/store/API (mirroring `test:invoice-clients`), seed-once, single
  default, name resolution (exact, prefix, token, ambiguous).
- **Tools:**
  - defaults precedence table;
  - an unknown price stays unknown;
  - relative dates resolved from a fixed clock;
  - `problems[]` codes and hints;
  - partial apply with conflicts;
  - three-mutation cap.
- **Agent:** fictional provider fixtures for the section 3 conversation across OpenAI, Claude and
  DeepSeek adapters. Plus:
  - the money validator (accept tool amounts, reject invented ones);
  - streaming after tool rounds;
  - cancellation before and after commit (after commit: the change stays and Undo is offered);
  - lifecycle events per the UX invariants;
  - old clients without `X-Metabloom-Invoice: 2`.
- **Card:** render, diff and provenance chips, live vs superseded, Undo receipt, restore without
  replay, jest-axe, reduced transparency and forced colours.
- **Editor binding:** debounce/flush, flush-before-send ordering, pull and highlight, conflict notice,
  account switch mid-push, logout, Use in chat excludes the logo.
- **Built browser:** extend `verify-metabloom-invoice.mjs` with "create from Home → refine →
  open → edit on page → ask chat → page updates", on desktop and mobile, with fictional data only.

## 13. Open questions

1. **Retention:** how long should chat invoices live? The proposal is 180 days since last touch.
   The alternative is permanent until deleted, which needs a delete action and an invoice list in the
   editor.
2. **Banking text** in sender `invoiceNotes`: allow it (it's the practical place for e-transfer
   instructions), or keep today's "no bank details in profiles" rule and leave payment notes
   per-invoice?
3. **Logos per sender profile:** device-local only (this proposal), or stored server-side (Blob) so
   they follow you between devices?
4. **Chat saving profiles:** apply immediately with diff and Undo (this proposal), or show an Approve
   button first, because profiles affect every future invoice?
5. **Invited customers:** the same v2 features, scoped to their account? The proposal is yes, as
   client profiles are today.
