// Which OpenAI model background work runs on: deep research, research briefs,
// visuals and tool flows always use OpenAI, whatever provider the visitor
// picked for chat. The choice follows the same live catalog as the model
// picker (server/metabloomModels.js), so a model OpenAI retires stops being
// used instead of failing every call with model_not_found, as happened when
// gpt-5-mini was shut down on 2026-12-11. In order:
//   1. a tool-specific setting (METABLOOM_RESEARCH_MODEL, METABLOOM_VISUAL_MODEL)
//      if the live catalog lists it;
//   2. the visitor's own OpenAI pick for this request, already validated;
//   3. METABLOOM_OPENAI_MODEL if the live catalog lists it;
//   4. the catalog's default, else its newest model;
//   5. only when the catalog cannot be read: the settings as written, then
//      DEFAULT_METABLOOM_OPENAI_MODEL (gpt-6.1-terra, OpenAI's named
//      replacement for gpt-5-mini).
// A setting the catalog no longer lists is logged once per process with the
// model used in its place.
const { AsyncLocalStorage } = require('node:async_hooks');

const DEFAULT_METABLOOM_OPENAI_MODEL = 'gpt-6.1-terra';
const requestSelection = new AsyncLocalStorage();
const reported = new Set();

// Required lazily: metabloomModels reads DEFAULT_METABLOOM_OPENAI_MODEL from here.
const catalog = () => require('./metabloomModels').modelCatalog;
const setting = name => process.env[name]?.trim() || null;

function liveOpenAICatalog() {
  try { return catalog().peekProvider('openai'); } catch { return null; }
}

function reportStale(name, configured, using) {
  const key = `${name}:${configured}`;
  if (reported.has(key)) return;
  reported.add(key);
  console.warn(JSON.stringify({ event: 'metabloom_openai_model_unlisted', setting: name, configured, using }));
}

function metabloomOpenAIModel(...overrides) {
  const live = liveOpenAICatalog();
  const listed = live ? new Set(live.models.map(model => model.id)) : null;
  const fallback = live ? live.defaultModel || live.latestModel || live.models[0].id : null;
  for (const name of overrides) {
    const value = setting(name);
    if (!value) continue;
    if (!listed || listed.has(value)) return value;
    reportStale(name, value, requestSelection.getStore()?.model || fallback);
  }
  const pick = requestSelection.getStore()?.model;
  if (pick) return pick;
  const configured = setting('METABLOOM_OPENAI_MODEL');
  if (configured && (!listed || listed.has(configured))) return configured;
  if (configured) reportStale('METABLOOM_OPENAI_MODEL', configured, fallback);
  return fallback || DEFAULT_METABLOOM_OPENAI_MODEL;
}

// Loads the live OpenAI catalog (usually already cached by the picker) so the
// synchronous choice above can check settings against it. Never throws: an
// unreadable catalog leaves the settings as written.
async function prepareMetabloomOpenAIModel({ signal } = {}) {
  try { await catalog().getProvider('openai', { signal }); } catch { /* settings stand */ }
}

// The async form every background call uses: loads the live catalog only when
// a setting needs checking against it (a tool-specific setting is set, or the
// request carries no OpenAI pick), then chooses.
async function resolveMetabloomOpenAIModel(overrides = [], { signal } = {}) {
  if (overrides.some(setting) || !requestSelection.getStore()?.model) await prepareMetabloomOpenAIModel({ signal });
  return metabloomOpenAIModel(...overrides);
}

// Scopes a request so its validated OpenAI pick (set once known) applies to
// every background call it makes.
const runWithMetabloomOpenAIRequest = run => requestSelection.run({ model: null }, run);
function setMetabloomOpenAISelection(selection) {
  const store = requestSelection.getStore();
  if (store) store.model = selection?.provider === 'openai' && selection.model ? selection.model : null;
}

module.exports = { DEFAULT_METABLOOM_OPENAI_MODEL, metabloomOpenAIModel, prepareMetabloomOpenAIModel, resolveMetabloomOpenAIModel,
  runWithMetabloomOpenAIRequest, setMetabloomOpenAISelection };
