// Stand-in for npm:@anthropic-ai/sdk used by the offline tests. It records every request and
// answers from a queue of scripted responses (or a default per agent).

class APIError extends Error {
  constructor(status, message = 'api error') {
    super(message);
    this.status = status;
  }
}
class RateLimitError extends APIError { constructor() { super(429, 'rate limited'); } }
class APIConnectionError extends Error {}
class APIConnectionTimeoutError extends APIConnectionError {}

export const calls = [];
export const queue = [];

const agentOf = (system) => {
  const text = Array.isArray(system) ? system.map(block => block.text).join('\n') : String(system);
  if (text.startsWith('You are an expert technology recruitment intelligence analyst')) return 'analyst';
  if (text.startsWith('You are an expert career strategist')) return 'architect';
  if (text.startsWith('You are an experienced professional CV writer')) return text.includes('You are revising one part') ? 'rewrite' : 'writer';
  if (text.startsWith('You are a sceptical senior technology recruiter')) return 'reviewer';
  return 'unknown';
};

async function respond(body, options, beta) {
  const agent = agentOf(body.system);
  calls.push({ agent, body, options, beta });
  const index = queue.findIndex(item => item.agent === agent || item.agent === '*');
  const scripted = index >= 0 ? queue.splice(index, 1)[0] : null;
  const value = scripted ? scripted.respond(body) : globalThis.__tailorDefaults[agent](body);
  if (value instanceof Error) throw value;
  if (value && value.__raw) return value.__raw;
  return {
    stop_reason: 'end_turn',
    content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
    usage: { input_tokens: 1000, output_tokens: 400, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  };
}

export default class Anthropic {
  static APIError = APIError;
  static RateLimitError = RateLimitError;
  static APIConnectionError = APIConnectionError;
  static APIConnectionTimeoutError = APIConnectionTimeoutError;
  constructor(options) {
    this.options = options;
    this.messages = { create: (body, requestOptions) => respond(body, requestOptions, false) };
    this.beta = { messages: { create: (body, requestOptions) => respond(body, requestOptions, true) } };
  }
}
