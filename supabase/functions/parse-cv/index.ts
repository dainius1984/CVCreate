import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'npm:@supabase/supabase-js@2';

const MAX_TEXT_LENGTH = 30000;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const text = { type: 'string' };
const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const schema = object({
  name: text,
  title: text,
  email: text,
  phone: text,
  summary: text,
  experience: {
    type: 'array',
    items: object({
      jobTitle: text,
      company: text,
      cityState: text,
      dates: text,
      responsibilities: { type: 'array', items: text },
    }),
  },
  education: {
    type: 'array',
    items: object({ degree: text, university: text, cityState: text, year: text }),
  },
  skills: object({ technical: text, soft: text, languages: text }),
  unmatched: { type: 'array', items: text },
});

const extractPrompt = `You turn pasted CV text into structured fields for a CV builder.

- Every job is its own experience entry, in the order it appears. A line like "Company | Job title" or "Job title – Company" starts a new job; work out which part is the company and which is the job title.
- Bullet points under a job belong to that job's responsibilities, never to skills.
- skills.technical, skills.soft and skills.languages are comma-separated lists, filled only from text that lists skills or languages.
- Use an empty string or empty list for anything the text does not contain. Never invent facts, numbers, employers or dates.
- Put text that fits no field (links, certificates, projects, interests) in unmatched, one item per line.
- Keep the language the CV is written in.`;

const rewritePrompt = `
Also edit the summary and responsibilities so they read like a person wrote them, not a language model:
- Keep every fact, system name, number and scope exactly as given; do not add achievements.
- Use plain, concrete verbs (configured, fixed, ran, set up, led, tested). Avoid buzzwords such as spearheaded, leveraged, robust, seamless, dynamic, cutting-edge, passionate, results-driven, synergy, utilize, "proven track record".
- No em dashes, no "not only ... but also", no lists of three adjectives.
- Vary how bullets start; do not start every bullet with the same verb or the same pattern.
- Keep bullets short: one idea each, usually under 25 words.`;

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: request.headers.get('Authorization') ?? '' } },
  });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return reply({ error: 'Sign in to use AI import.' }, 401);

  const { text: cvText, rewrite } = await request.json().catch(() => ({}));
  if (typeof cvText !== 'string' || !cvText.trim()) return reply({ error: 'No CV text.' }, 400);
  if (cvText.length > MAX_TEXT_LENGTH) return reply({ error: 'CV text is too long.' }, 413);

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      system: extractPrompt + (rewrite ? rewritePrompt : ''),
      messages: [{ role: 'user', content: cvText }],
    });
    if (response.stop_reason === 'refusal') return reply({ error: 'The AI declined this text.' }, 422);
    if (response.stop_reason === 'max_tokens') return reply({ error: 'CV text is too long.' }, 413);
    const output = response.content.find((block) => block.type === 'text');
    if (!output || output.type !== 'text') return reply({ error: 'No result from the AI.' }, 502);
    return reply(JSON.parse(output.text));
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return reply({ error: 'Too many requests, try again shortly.' }, 429);
    if (error instanceof Anthropic.APIError) return reply({ error: `AI error ${error.status}` }, 502);
    throw error;
  }
});
