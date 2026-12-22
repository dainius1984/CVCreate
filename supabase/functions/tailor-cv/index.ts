// Two-agent flow that tailors a CV to a job ad. The browser drives the conversation:
//   step "draft"  - the writer (Claude Opus 5.5) builds a CV draft from the job ad and the
//                   user's current CV; with `feedback` it revises its previous draft.
//   step "review" - the editor (Claude Haiku 5.5, same wording rules as AI import) checks the
//                   draft against the ad and the facts, polishes it, and either approves it
//                   or sends feedback back to the writer.
// Each step is its own request, so no single call runs into the function time limit.
import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function getUser(request: Request) {
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: request.headers.get('Authorization') ?? '' } },
  });
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

const text = { type: 'string' };
const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const cvProperties = {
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
};

// Wording rules of the editor (same as AI import in super-service).
const rewriteRules = `- Keep every fact, system name, number and scope exactly as given; do not add achievements.
- Use plain, concrete verbs (configured, fixed, ran, set up, led, tested). Avoid buzzwords such as spearheaded, leveraged, robust, seamless, dynamic, cutting-edge, passionate, results-driven, synergy, utilize, "proven track record".
- No em dashes, no "not only ... but also", no lists of three adjectives.
- Vary how bullets start; do not start every bullet with the same verb or the same pattern.
- Keep bullets short: one idea each, usually under 25 words.`;


const MAX_AD_LENGTH = 20000;
const MAX_CV_LENGTH = 40000;

const cvSchema = object(cvProperties);
const draftSchema = object({
  cv: cvSchema,
  missing: { type: 'array', items: text },
  message: text,
});
const reviewSchema = object({
  approved: { type: 'boolean' },
  feedback: { type: 'array', items: text },
  message: text,
  cv: cvSchema,
});

const writerPrompt = `You are the writer in a two-agent team that tailors a CV to a job ad. An editor reviews your draft after you.

You get the job ad and the candidate's current CV (JSON; it may be partly empty or contain placeholders in square brackets).

The candidate reviews and edits the result before sending it, so give them a complete, ready-to-use CV rather than templates.

Write a CV aimed at this job:
- title: the role from the ad, adjusted to the candidate's background.
- summary: 3-4 sentences connecting the candidate's employers, industries and years of experience to the ad's main requirements. No square-bracket placeholders.
- experience: keep every job with company, city and dates exactly as in the CV, in the same order. Never add or remove employers, never change dates.
  - jobTitle: keep it if given; if empty, propose a realistic title for that employer and period that fits the ad.
  - responsibilities: 4-6 concrete bullets per job (fewer for old or short jobs), most relevant to the ad first, using the ad's wording. Keep and reword bullets the CV already has. When a job has few or no bullets, write realistic ones that match the ad's duties and what this kind of role typically does at this employer and in its industry at that time (for example a financial bank, a manufacturing or e-commerce company, a corporate IT services centre). Show progression: more senior and broader scope in recent jobs, more hands-on in earlier ones. Do not invent exact numbers, team sizes, budgets, awards or certifications.
- If the CV has no experience at all, return one entry with placeholders in square brackets (for example "[Job title]", "[Company]") and 3-4 fill-in template bullets for this ad.
- education: copy from the CV unchanged.
- skills: split into the three groups, comma-separated. technical = tools, technologies, methods from the ad that fit the experience you wrote; soft = interpersonal and work-style skills the ad asks for; languages = the CV's languages with levels, unchanged (empty if the CV has none).
- missing: things the candidate must check before sending: job titles you proposed, ad requirements you included that need confirming (specific products, leadership, certifications), and ad requirements you left out. Short, one per item.
- name, email, phone: copy from the CV.
- message: one or two sentences to the editor about what you focused on (or, when revising, what you changed).
- Write the CV in the language of the job ad.`;

const editorPrompt = `You are the editor in a two-agent team that tailors a CV to a job ad. A writer drafted the CV; you review it.

You get the job ad, the candidate's original CV (the source of facts) and the writer's draft.

The writer is allowed to write new, realistic responsibility bullets and to propose job titles for jobs the CV describes only briefly; the candidate checks them before sending. Keep that content.

1. Check the draft:
   - Employers, cities and dates must match the original CV exactly; no added or removed jobs. Languages must match the original CV.
   - No exact numbers, team sizes, budgets, awards or certifications that the original CV does not contain.
   - Bullets must be believable for that employer, industry and period, and show sensible progression across jobs.
   - The summary, the bullets and the skills should clearly answer the ad's main requirements.
   - skills.technical, skills.soft and skills.languages must each hold the right kind of skill.
2. Return cv: the draft with wording polished so it reads like a person wrote it, not a language model:
${rewriteRules}
   Remove only invented numbers, awards or certifications; keep the bullets themselves. Keep any placeholders in square brackets.
3. approved: true when the draft, after your polishing, is ready. false only if it needs a real rewrite by the writer (changed employers or dates, bullets that do not fit the job, a summary that ignores the ad, skills in the wrong groups, a wrong language, placeholders where the CV had real jobs); then list concrete instructions in feedback.
4. feedback: short, actionable points for the writer (empty when approved).
5. message: one or two sentences to the writer summing up your review.
Keep the CV in the language of the job ad.`;

const client = new Anthropic();

async function runAgent(params: {
  model: string;
  system: string;
  schema: Record<string, unknown>;
  content: string;
}) {
  const isOpus = params.model.startsWith('claude-opus');
  const request = {
    model: params.model,
    max_tokens: 16000,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: params.schema } },
    system: params.system,
    messages: [{ role: 'user', content: params.content }],
  };
  // On a policy decline, let the API retry on a fallback model within the same call.
  const response = isOpus
    ? await client.beta.messages.create({
      ...request,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    } as never)
    : await client.messages.create(request as never);

  if (response.stop_reason === 'refusal') return { error: 'The AI declined this text.', status: 422 };
  if (response.stop_reason === 'max_tokens') return { error: 'The text is too long.', status: 413 };
  const output = response.content.find((block: { type: string }) => block.type === 'text') as
    | { type: 'text'; text: string }
    | undefined;
  if (!output) return { error: 'No result from the AI.', status: 502 };
  return { data: JSON.parse(output.text) };
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const user = await getUser(request);
  if (!user) return reply({ error: 'Sign in to use AI features.' }, 401);

  const { step, jobAd, cv, draft, feedback } = await request.json().catch(() => ({}));
  if (typeof jobAd !== 'string' || !jobAd.trim()) return reply({ error: 'No job ad.' }, 400);
  if (jobAd.length > MAX_AD_LENGTH) return reply({ error: 'The job ad is too long.' }, 413);
  const cvJson = JSON.stringify(cv ?? {});
  const draftJson = JSON.stringify(draft ?? {});
  if (cvJson.length > MAX_CV_LENGTH || draftJson.length > MAX_CV_LENGTH) {
    return reply({ error: 'The CV is too long.' }, 413);
  }

  const sections = [
    `<job_ad>\n${jobAd}\n</job_ad>`,
    `<original_cv>\n${cvJson}\n</original_cv>`,
  ];

  try {
    let result;
    if (step === 'draft') {
      const revising = Array.isArray(feedback) && feedback.length > 0 && draft;
      if (revising) {
        sections.push(
          `<your_previous_draft>\n${draftJson}\n</your_previous_draft>`,
          `<editor_feedback>\n${feedback.map((item: unknown) => `- ${String(item)}`).join('\n')}\n</editor_feedback>`,
          'Revise your draft to address the editor feedback.',
        );
      }
      result = await runAgent({
        model: 'claude-opus-5-5',
        system: writerPrompt,
        schema: draftSchema,
        content: sections.join('\n\n'),
      });
    } else if (step === 'review') {
      if (!draft) return reply({ error: 'No draft to review.' }, 400);
      sections.push(`<draft_cv>\n${draftJson}\n</draft_cv>`);
      result = await runAgent({
        model: 'claude-haiku-5-5',
        system: editorPrompt,
        schema: reviewSchema,
        content: sections.join('\n\n'),
      });
    } else {
      return reply({ error: 'Unknown step.' }, 400);
    }
    if ('error' in result) return reply({ error: result.error }, result.status);
    return reply(result.data);
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return reply({ error: 'Too many requests, try again shortly.' }, 429);
    if (error instanceof Anthropic.APIError) return reply({ error: `AI error ${error.status}` }, 502);
    throw error;
  }
});
