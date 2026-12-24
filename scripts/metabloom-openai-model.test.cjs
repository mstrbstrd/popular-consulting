// The OpenAI model background work runs on follows the live catalog, so a
// model OpenAI retires (gpt-5-mini, 2026-12-11) stops being used instead of
// failing every research, brief, visual and tool call with model_not_found.
const { test, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const { modelCatalog } = require("../server/metabloomModels");
const {
  DEFAULT_METABLOOM_OPENAI_MODEL, metabloomOpenAIModel, resolveMetabloomOpenAIModel,
  runWithMetabloomOpenAIRequest, setMetabloomOpenAISelection,
} = require("../server/metabloomOpenAIModel");

const SETTINGS = ["METABLOOM_OPENAI_MODEL", "METABLOOM_RESEARCH_MODEL", "METABLOOM_VISUAL_MODEL"];
const saved = Object.fromEntries(SETTINGS.map((key) => [key, process.env[key]]));
let live, warnings, catalogReads;

const catalog = (ids, { defaultModel = null } = {}) => ({
  id: "openai", status: "ready", defaultModel, latestModel: ids[0] || null,
  models: ids.map((id) => ({ id, label: id })),
});

beforeEach(() => {
  for (const key of SETTINGS) delete process.env[key];
  live = null; warnings = []; catalogReads = 0;
  mock.method(modelCatalog, "peekProvider", () => live);
  mock.method(modelCatalog, "getProvider", async () => { catalogReads++; return live || { status: "unavailable", models: [] }; });
  mock.method(console, "warn", (line) => warnings.push(JSON.parse(line)));
});
afterEach(() => {
  mock.restoreAll();
  for (const key of SETTINGS) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; }
});

test("a retired configured model is replaced by the live catalog's newest model, and logged once", () => {
  process.env.METABLOOM_OPENAI_MODEL = "gpt-5-mini";
  live = catalog(["gpt-6.1-terra", "gpt-6-luna"]);
  assert.equal(metabloomOpenAIModel(), "gpt-6.1-terra");
  assert.equal(metabloomOpenAIModel(), "gpt-6.1-terra");
  assert.deepEqual(warnings, [{ event: "metabloom_openai_model_unlisted", setting: "METABLOOM_OPENAI_MODEL", configured: "gpt-5-mini", using: "gpt-6.1-terra" }]);
});

test("a configured model the live catalog lists is used as written", () => {
  process.env.METABLOOM_OPENAI_MODEL = "gpt-6-luna";
  live = catalog(["gpt-6.1-terra", "gpt-6-luna"], { defaultModel: "gpt-6-luna" });
  assert.equal(metabloomOpenAIModel(), "gpt-6-luna");
  assert.deepEqual(warnings, []);
});

test("a tool-specific setting wins when listed and is skipped, with a log line, when not", () => {
  process.env.METABLOOM_OPENAI_MODEL = "gpt-6-luna";
  process.env.METABLOOM_RESEARCH_MODEL = "gpt-6.2-sol";
  live = catalog(["gpt-6.2-sol", "gpt-6-luna"]);
  assert.equal(metabloomOpenAIModel("METABLOOM_RESEARCH_MODEL"), "gpt-6.2-sol");
  process.env.METABLOOM_VISUAL_MODEL = "o3";
  assert.equal(metabloomOpenAIModel("METABLOOM_VISUAL_MODEL"), "gpt-6-luna");
  assert.equal(warnings[0].setting, "METABLOOM_VISUAL_MODEL");
});

test("the visitor's own OpenAI pick drives background work for that request only", async () => {
  process.env.METABLOOM_OPENAI_MODEL = "gpt-6-luna";
  live = catalog(["gpt-6.1-terra", "gpt-6-luna"]);
  await runWithMetabloomOpenAIRequest(async () => {
    setMetabloomOpenAISelection({ provider: "openai", model: "gpt-6.1-terra" });
    assert.equal(await resolveMetabloomOpenAIModel([], {}), "gpt-6.1-terra");
    assert.equal(catalogReads, 0, "a validated pick needs no catalog read");
  });
  await runWithMetabloomOpenAIRequest(async () => {
    // A DeepSeek or Anthropic pick cannot run OpenAI tools: the configured model is used.
    setMetabloomOpenAISelection({ provider: "deepseek", model: "deepseek-v4-pro" });
    assert.equal(await resolveMetabloomOpenAIModel([], {}), "gpt-6-luna");
  });
  assert.equal(metabloomOpenAIModel(), "gpt-6-luna");
});

test("background work loads the live catalog before choosing when the request has no OpenAI pick", async () => {
  process.env.METABLOOM_OPENAI_MODEL = "gpt-5-mini";
  let ready = null;
  modelCatalog.peekProvider.mock.mockImplementation(() => ready);
  modelCatalog.getProvider.mock.mockImplementation(async () => { catalogReads++; ready = catalog(["gpt-6.1-terra"]); return ready; });
  assert.equal(await resolveMetabloomOpenAIModel(["METABLOOM_RESEARCH_MODEL"], {}), "gpt-6.1-terra");
  assert.equal(catalogReads, 1);
});

test("without a readable catalog the settings stand, then the live default model", async () => {
  assert.equal(DEFAULT_METABLOOM_OPENAI_MODEL, "gpt-6.1-terra");
  assert.equal(await resolveMetabloomOpenAIModel([], {}), "gpt-6.1-terra");
  process.env.METABLOOM_OPENAI_MODEL = "  gpt-6-luna  ";
  assert.equal(await resolveMetabloomOpenAIModel([], {}), "gpt-6-luna");
  process.env.METABLOOM_OPENAI_MODEL = "   ";
  assert.equal(metabloomOpenAIModel(), "gpt-6.1-terra", "a blank setting is unset, never sent as a model");
});
