import { AuthContext } from "../contexts/AuthContext";
import React from "react";
import { fireEvent, render as renderComponent, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { axe } from "jest-axe";
import InvoiceGeneratorPage, { InvoiceGeneratorContent } from "./InvoiceGeneratorPage";
import { invoiceChatDraft } from "../testHelpers/invoiceChatFixtures";
import { invoiceDraftView } from "./metabloomInvoiceDraft";
import { INVOICE_DRAFT_KEY } from "../utils/invoice";

jest.mock("./BlackHoleBackground", () => () => <div data-testid="unwanted-background" />);

const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const complete = () => {
  fill("Invoice number", "INV-TEST");
  fill("Client name", "Fictional Pumps Ltd.");
  fill("Item 1 description", "Engineering services");
  fill("Rate (CAD)", "65");
};

const render = element => renderComponent(<AuthContext.Provider value={{ status: "authenticated", user: { id: "a".repeat(64), role: "admin" }, logoutRevision: 0 }}>{element}</AuthContext.Provider>);

beforeEach(() => {
  localStorage.clear();
  window.print = jest.fn();
  window.confirm = jest.fn(() => true);
});

test("provides an accessible editor without the immersive background", async () => {
  const { container } = render(<InvoiceGeneratorPage />);
  expect(screen.queryByTestId("unwanted-background")).not.toBeInTheDocument();
  const result = await axe(container);
  expect(result.violations).toEqual([]);
});

test("renders descriptions as text, includes invoice description, and validates before printing", () => {
  render(<InvoiceGeneratorPage />);
  fireEvent.click(screen.getByRole("button", { name: /^Print$/ }));
  expect(window.print).not.toHaveBeenCalled();
  complete();
  const payload = '<img src=x onerror="alert(1)">';
  fill("Item 1 description", payload);
  fill("Project / invoice description", "September implementation");
  const preview = screen.getByRole("article", { name: "Invoice preview" });
  expect(within(preview).getByText(payload)).toBeInTheDocument();
  expect(preview.querySelector("img[src=x]")).toBeNull();
  expect(within(preview).getByText("September implementation")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Print$/ }));
  expect(window.print).toHaveBeenCalledTimes(1);
  fireEvent(window, new Event("afterprint"));
  expect(document.title).toBe("Invoice Generator | Popular Consulting");
});

test("adds/removes items, preserves at least one, and supports independent taxes", () => {
  render(<InvoiceGeneratorPage />); complete();
  expect(screen.getByRole("button", { name: "Remove item 1" })).toBeDisabled();
  fireEvent.click(screen.getByLabelText("Apply GST to all current items"));
  expect(screen.getByLabelText("Apply GST to item 1")).toBeChecked();
  expect(screen.getByLabelText("Apply PST to item 1")).not.toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: /Add line item/ }));
  expect(screen.getByLabelText("Apply GST to item 2")).not.toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Remove item 1" }));
  expect(screen.getByLabelText("Item 1 description")).toHaveValue("");
  expect(screen.queryByLabelText("Item 2 description")).not.toBeInTheDocument();
});

test("saves only on request and reloads the same invoice number", () => {
  render(<InvoiceGeneratorPage />); complete();
  expect(localStorage.getItem(INVOICE_DRAFT_KEY)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  expect(JSON.parse(localStorage.getItem(INVOICE_DRAFT_KEY)).invoiceNumber).toBe("INV-TEST");
  fill("Client name", "Changed");
  fireEvent.click(screen.getByRole("button", { name: "Load saved" }));
  expect(screen.getByLabelText("Client name")).toHaveValue("Fictional Pumps Ltd.");
  expect(screen.getByLabelText("Invoice number")).toHaveValue("INV-TEST");
});

test("a corrupt saved draft leaves the editor untouched", () => {
  render(<InvoiceGeneratorPage />); complete();
  localStorage.setItem(INVOICE_DRAFT_KEY, '{"version":1,"items":[]}');
  fireEvent.click(screen.getByRole("button", { name: "Load saved" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Draft not loaded");
  expect(screen.getByLabelText("Item 1 description")).toHaveValue("Engineering services");
});

test("restores root styles when leaving the page", () => {
  const oldOverflow = document.documentElement.style.overflow;
  const oldFontSize = document.documentElement.style.fontSize;
  const { unmount } = render(<InvoiceGeneratorPage />);
  expect(document.documentElement).toHaveClass("invoice-route");
  unmount();
  expect(document.documentElement).not.toHaveClass("invoice-route");
  expect(document.documentElement.style.overflow).toBe(oldOverflow);
  expect(document.documentElement.style.fontSize).toBe(oldFontSize);
});

// A wholesale local replacement is no longer the imported chat revision.
// Subsequent clicks on the old card must ask before replacing this new invoice.
test.each(["New invoice", "Load saved"])("clears chat identity after %s but preserves it for local edits", action => {
  const invoice = invoiceDraftView(invoiceChatDraft()).invoice;
  const onWorkspaceChange = jest.fn();
  const chatDraftKey = `${invoiceChatDraft().id}:1`;
  render(<InvoiceGeneratorContent initialWorkspace={{ invoice, chatDraftKey, dirty: true }} onWorkspaceChange={onWorkspaceChange} />);
  fill("Client name", "Locally edited client");
  expect(onWorkspaceChange.mock.calls.at(-1)[0].chatDraftKey).toBe(chatDraftKey);
  localStorage.setItem(INVOICE_DRAFT_KEY, JSON.stringify(invoice));
  fireEvent.click(screen.getByRole("button", { name: action, exact: true }));
  expect(onWorkspaceChange.mock.calls.at(-1)[0]).not.toHaveProperty("chatDraftKey");
});

test("a saved client profile fills Bill to and prices new and unpriced lines through the editor", async () => {
  const profile = { id: "44444444-4444-4444-8444-444444444444", version: 1, createdAt: "2026-11-30T21:00:00.000Z",
    updatedAt: "2026-11-30T21:00:00.000Z", name: "Fictional Pumps Ltd.", contactName: "", email: "ap@fictional.example",
    phone: "", address: "1 Fixture Way", currency: "CAD", rate: "120", rateUnit: "hour", gst: true, pst: false,
    paymentTermsDays: null, defaultDescription: "Development", invoiceNotes: "" };
  const originalFetch = global.fetch;
  // Sender profiles load too; this fixture has none saved.
  global.fetch = jest.fn(async (url) => ({ ok: true, status: 200, headers: { get: () => "application/json" },
    text: async () => JSON.stringify({ profiles: url === "/api/invoice-clients" ? [profile] : [] }) }));
  try {
    render(<InvoiceGeneratorPage />);
    const select = await screen.findByRole("option", { name: /Fictional Pumps Ltd\./ });
    fill("Item 1 description", "Kept as typed");
    fireEvent.change(select.closest("select"), { target: { value: profile.id } });
    expect(screen.getByLabelText("Client name")).toHaveValue("Fictional Pumps Ltd.");
    expect(screen.getByLabelText("Rate (CAD)")).toHaveValue("120");
    expect(screen.getByLabelText("Item 1 description")).toHaveValue("Kept as typed");
    expect(screen.getByLabelText("Apply GST to item 1")).toBeChecked();
    expect(screen.getByText("New items start with Fictional Pumps Ltd.'s rate and taxes.", { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add line item/ }));
    expect(screen.getByLabelText("Item 2 description")).toHaveValue("Development");
    expect(screen.getByLabelText("Apply GST to item 2")).toBeChecked();
    expect(global.fetch.mock.calls.map(([url]) => url).sort()).toEqual(["/api/invoice-clients", "/api/invoice-senders"]);
  } finally {
    global.fetch = originalFetch;
  }
});

test("Bill to starts empty, the blank profile clears it, and New invoice resets the client", async () => {
  const dy = { id: "55555555-5555-4555-8555-555555555555", version: 1, createdAt: "2026-11-30T21:00:00.000Z",
    updatedAt: "2026-11-30T21:00:00.000Z", name: "Fictional Pumps Ltd.", contactName: "", email: "", phone: "",
    address: "1 Fixture Way", currency: "CAD", rate: "", rateUnit: "hour", gst: false, pst: false,
    paymentTermsDays: null, defaultDescription: "", invoiceNotes: "" };
  const originalFetch = global.fetch, originalConfirm = window.confirm;
  global.fetch = jest.fn(async (url) => ({ ok: true, status: 200, headers: { get: () => "application/json" },
    text: async () => JSON.stringify({ profiles: url === "/api/invoice-clients" ? [dy] : [] }) }));
  window.confirm = jest.fn(() => true);
  try {
    render(<InvoiceGeneratorPage />);
    expect(screen.getByLabelText("Client name")).toHaveValue("");
    expect(screen.getByLabelText("Client name")).toHaveAttribute("placeholder", "Client or company name");
    expect(screen.getByLabelText("Client address")).toHaveValue("");
    const select = (await screen.findByRole("option", { name: /Fictional Pumps Ltd\./ })).closest("select");

    fireEvent.change(select, { target: { value: dy.id } });
    expect(screen.getByLabelText("Client name")).toHaveValue("Fictional Pumps Ltd.");
    fireEvent.change(select, { target: { value: "" } });
    expect(screen.getByLabelText("Client name")).toHaveValue("");
    expect(screen.getByLabelText("Client address")).toHaveValue("");

    fireEvent.change(select, { target: { value: dy.id } });
    fireEvent.click(screen.getByRole("button", { name: "New invoice" }));
    expect(screen.getByLabelText("Client name")).toHaveValue("");
    expect(screen.getByLabelText("Client address")).toHaveValue("");
    expect(select).toHaveValue("");
  } finally {
    global.fetch = originalFetch; window.confirm = originalConfirm;
  }
});

test("Download PDF validates, then saves a real PDF file through a normal download", async () => {
  const { TextEncoder, TextDecoder } = require("util");
  Object.assign(global, { TextEncoder, TextDecoder });
  const created = [];
  const originalCreate = URL.createObjectURL, originalRevoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(blob => { created.push(blob); return "blob:invoice-pdf"; });
  URL.revokeObjectURL = jest.fn();
  const clicks = [];
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function record() { clicks.push({ download: this.download, href: this.href }); });
  try {
    render(<InvoiceGeneratorPage />);
    fireEvent.click(screen.getByRole("button", { name: /Download PDF/ }));
    expect(clicks).toHaveLength(0);
    complete();
    fireEvent.click(screen.getByRole("button", { name: /Download PDF/ }));
    // The PDF writer loads on demand and builds the file; CI machines are slow.
    await waitFor(() => expect(clicks).toHaveLength(1), { timeout: 15000 });
    expect(clicks[0].download).toBe("Invoice_INV-TEST.pdf");
    expect(created[0].type).toBe("application/pdf");
    const buffer = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsArrayBuffer(created[0]); });
    const head = new TextDecoder().decode(new Uint8Array(buffer).slice(0, 5));
    expect(head).toBe("%PDF-");
    expect(await screen.findByText(/Downloaded Invoice_INV-TEST\.pdf/)).toBeInTheDocument();
  } finally {
    click.mockRestore(); URL.createObjectURL = originalCreate; URL.revokeObjectURL = originalRevoke;
  }
}, 30000);
