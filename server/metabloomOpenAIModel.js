// The OpenAI model the server falls back to when METABLOOM_OPENAI_MODEL (or a
// more specific METABLOOM_*_MODEL) is unset. Background work (deep research,
// research briefs, visuals, tool flows) always runs on OpenAI with this model,
// whatever provider the visitor picked for chat, so it must be a live model:
// gpt-5-mini was shut down on 2026-12-11 and every one of those calls then
// failed with model_not_found. OpenAI names gpt-6.1-terra as its replacement;
// it serves v1/responses with web search and reasoning.effort.
const DEFAULT_METABLOOM_OPENAI_MODEL = 'gpt-6.1-terra';

const metabloomOpenAIModel = (...overrides) => {
  for (const name of [...overrides, 'METABLOOM_OPENAI_MODEL']) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return DEFAULT_METABLOOM_OPENAI_MODEL;
};

module.exports = { DEFAULT_METABLOOM_OPENAI_MODEL, metabloomOpenAIModel };
