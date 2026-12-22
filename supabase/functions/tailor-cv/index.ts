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

Write a first-draft CV aimed at this job:
- title: the role from the ad, adjusted to what the candidate actually does.
- summary: 2-4 sentences connecting the candidate's real experience to the ad's main requirements.
- experience: keep every job, with company, city and dates exactly as in the CV, in the same order. Rewrite and reorder each job's responsibilities so the ones most relevant to the ad come first and use the ad's wording where it truthfully fits. Never add jobs, employers, dates, numbers, tools or achievements the CV does not support.
- If the CV has no experience, return one entry whose fields are placeholders in square brackets (for example "[Job title]", "[Company]") and 3-4 responsibilities written as fill-in templates in square brackets that show what to describe for this ad.
- education: copy from the CV unchanged.
- skills: split into the three groups. technical = tools, technologies, methods, certifications; soft = interpersonal and work-style skills; languages = spoken languages with level. Comma-separated. Include a requirement from the ad only if the CV supports it.
- missing: requirements from the ad that the CV gives no evidence for, short, one per item. The candidate decides whether to add them; do not put them in the CV.
- name, email, phone: copy from the CV.
- message: one or two sentences to the editor about what you focused on (or, when revising, what you changed).
- Write the CV in the language of the job ad.`;

const editorPrompt = `You are the editor in a two-agent team that tailors a CV to a job ad. A writer drafted the CV; you review it.

You get the job ad, the candidate's original CV (the source of facts) and the writer's draft.

1. Check the draft:
   - Every fact (employers, job titles, dates, numbers, tools, achievements) must come from the original CV. Anything invented is a serious problem.
   - The summary, the order of responsibilities and the skills should clearly answer the ad's main requirements.
   - skills.technical, skills.soft and skills.languages must each hold the right kind of skill.
2. Return cv: the draft with wording polished so it reads like a person wrote it, not a language model:
${rewriteRules}
   Remove anything invented. Keep placeholders in square brackets as they are.
3. approved: true when the draft, after your polishing, is ready. false only if it needs a real rewrite by the writer (invented facts you could not simply remove, a summary that ignores the ad, skills in the wrong groups, a wrong language); then list concrete instructions in feedback.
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
