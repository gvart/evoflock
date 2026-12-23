/** Small price lists in the shapes of the real ones. */
export const TERRA = { input: 1, cached: 0.05, write: 1.25, output: 5, over: { above: 272_000, input: 2, cached: 0.1, write: 2.5, output: 7.5 } }
const or = (id: string, pricing: unknown, more: object = {}) => ({ id, name: id, context_length: 262_144, pricing, ...more })
export const OPENROUTER = { data: [
  or('z/plain', { prompt: '0.00000028', completion: '0.00000042', input_cache_read: '0.000000028', request: '0', image: '0' }, { supported_parameters: ['tools', 'reasoning'] }),
  or('z/night', { prompt: '0.0000025', completion: '0.00001', input_cache_read: '0.00000025', input_cache_write: '0.00000625', overrides: [
    { utc_start: 1630, utc_end: 30, prompt: '0.00000125', completion: '0.000005' }, { min_prompt_tokens: 200000, prompt: '0.000005', completion: '0.00002' }] }),
  or('z/thinker', { prompt: '0.000001', completion: '0.000004', internal_reasoning: '0.000009', request: '0.01' }),
  or('z/free', { prompt: '0', completion: '0' }),
  or('z/auto', { prompt: '-1', completion: '-1' }),
  or('z/auto-at-night', { prompt: '0.000001', completion: '0.000001', overrides: [{ utc_start: 0, utc_end: 600, prompt: '-1' }] }),
  or('z/odd', { prompt: 'cheap', completion: '0.000001' }),
  or('z/odd-override', { prompt: '0.000001', completion: '0.000001', overrides: ['x'] }),
  or('z/none', undefined),
] }
export const BAD_LISTS = [null, 7, [], {}, { data: {} }, { data: [null, 1, {}, { id: 5 }] }]
const cost = (input: number, output: number, cacheRead: number, cacheWrite: number, more: object = {}) => ({ input, output, cacheRead, cacheWrite, ...more })
const m = (id: string, contextWindow: number, reasoning: boolean, c: object, type = 'chat') => ({ [`${type}:${id}`]: { type, id, name: id, reasoning, contextWindow, maxTokens: 65_536, cost: c } })
export const INSTALLED = {
  'openai.json': {
    'openai-decisions': m('gpt-6-luna', 922_000, false, cost(0.1, 0, 0.1, 0.1), 'classifier'),
    'openai-responses': m('gpt-6.1-terra', 272_000, true, cost(1, 5, 0.05, 1.25, { tiers: [{ inputTokensAbove: 272_000, ...cost(2, 7.5, 0.1, 2.5) }] })),
  },
  'google.json': { 'google-generative-ai': { ...m('gemini-3.8-flash', 1_048_576, true, cost(1.5, 7.5, 0.15, 0)), ...m('gemma-4-31b-it', 262_144, false, cost(0, 0, 0, 0)) } },
}
