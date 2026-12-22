// Three-agent flow that turns a job ad into the candidate's CV. The ad is read as a
// description of the work the candidate already does. The browser drives the conversation:
//   step "profile" - the analyst (Claude Opus 5.5) turns the ad and the candidate's jobs into a
//                    career profile: titles with progression and achievements for each job.
//   step "draft"   - the writer (Claude Opus 5.5) turns the profile into CV fields; with
//                    `feedback` it revises its previous draft.
//   step "review"  - the editor (Claude Haiku 5.5) checks and polishes the CV, then approves it
//                    or sends feedback back to the writer.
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
const rewriteRules = `- Keep every company, date, system name and scope as given; do not add numbers, awards or certifications.
- Use plain, concrete verbs (configured, fixed, ran, set up, led, tested). Avoid buzzwords such as spearheaded, leveraged, robust, seamless, dynamic, cutting-edge, passionate, results-driven, synergy, utilize, "proven track record".
- No em dashes, no "not only ... but also", no lists of three adjectives.
- Vary how bullets start; do not start every bullet with the same verb or the same pattern.
- Keep bullets short: one idea each, usually under 25 words.`;


const MAX_AD_LENGTH = 20000;
const MAX_CV_LENGTH = 40000;

const list = { type: 'array', items: text };
const cvSchema = object(cvProperties);
const profileSchema = object({
  headline: text,
  summary: text,
  technical: list,
  soft: list,
  jobs: {
    type: 'array',
    items: object({ jobTitle: text, company: text, cityState: text, dates: text, achievements: list }),
  },
  toCheck: list,
  message: text,
});
const draftSchema = object({ cv: cvSchema, message: text });
const reviewSchema = object({
  approved: { type: 'boolean' },
  feedback: list,
  message: text,
  cv: cvSchema,
});

const careerFraming = `The job ad describes work the candidate already does: treat it as the candidate's own job description, not as a vacancy they are applying for. The goal is a CV that describes this career well.`;

const analystPrompt = `You are the career analyst, the first of three agents that write a candidate's CV.

${careerFraming}

You get the job ad and the candidate's CV data (JSON). It may list employers, cities, dates, education and languages, or be mostly empty.

Build the candidate's career profile:
- Read the ad for the role and seniority, the core duties, the systems, technologies and methods, the soft skills and the domain.
- jobs:
  - If the CV data lists jobs, use exactly those jobs: same companies, cities and dates, same order. Never add or drop employers, never change dates. jobTitle: keep it if given; otherwise propose a realistic title, with the most recent job matching the ad's role and earlier ones showing the path toward it.
  - If the CV data lists no jobs, create an example career of 2-3 jobs leading to the ad's role. Use placeholders only for the company ("[Company - international bank]") and dates ("[Start] - [End]"); cityState from the ad's location. Everything else is concrete.
  - achievements: 4-6 per job (3-4 for older ones), describing work the candidate did there, drawn from the ad's duties and fitted to that employer's industry and to the technology of that time. The most recent job carries the ad's full scope; earlier jobs are more hands-on and narrower. Write them as work done, never as requirements. No exact numbers, team sizes, budgets, awards or certifications.
- headline: the candidate's current job title.
- summary: 3-4 sentences describing the candidate as someone who does this work, with years of experience worked out from the dates when known. No "seeking", "keen to", "applying".
- technical: systems, tools, technologies and methods from the ad and the career. soft: interpersonal and work-style skills from the ad.
- toCheck: short items the candidate should verify: proposed job titles, specific products per job, leadership scope, placeholders to fill.
- message: one or two sentences to the writer.
Write in the language of the job ad.`;

const writerPrompt = `You are the CV writer, the second of three agents. An analyst built the candidate's career profile; an editor reviews your CV after you.

${careerFraming}

You get the job ad, the candidate's CV data and the analyst's profile. Turn the profile into CV fields:
- title: the profile headline. summary: from the profile, tightened.
- experience: the profile's jobs in the same order with the same companies, cities and dates. responsibilities come from the achievements: strongest and most relevant first, one idea each, usually under 25 words.
- education: copy from the CV data unchanged.
- skills: technical and soft from the profile, comma-separated; languages from the CV data unchanged.
- name, email, phone: copy from the CV data.
- Write it as the candidate's own career. Never use ad language such as "the ideal candidate", "you will", "required", "we offer", "keen to", "interested in", "applying for".
- Keep square-bracket placeholders only where the profile has them.
- message: one or two sentences to the editor about what you focused on (or, when revising, what you changed).
Write in the language of the job ad.`;

const editorPrompt = `You are the editor, the last of three agents. An analyst built the candidate's career from a job ad and a writer turned it into a CV; you review and polish it.

${careerFraming} The achievements were written from the ad on purpose; the candidate verifies them. Keep them.

You get the job ad, the candidate's CV data and the writer's CV.
1. Check:
   - Companies, cities and dates match the CV data; no jobs added or removed (if the CV data has no jobs, example jobs with placeholder companies are expected). Education and languages match the CV data.
   - It reads as the candidate's career, not as a job ad or an application letter.
   - No exact numbers, team sizes, budgets, awards or certifications that the CV data does not contain.
   - Bullets fit each employer and period and show progression; skills are in the right groups.
2. Return cv: polished so it reads like a person wrote it, not a language model:
${rewriteRules}
   Remove only invented numbers, awards or certifications and ad language. Keep the bullets themselves and any placeholders.
3. approved: true when the CV, after your polishing, is ready. false only if it needs a real rewrite (changed companies or dates, a CV that reads like an ad, placeholder bullets instead of concrete work, skills in the wrong groups, a wrong language); then list concrete instructions in feedback.
4. feedback: short, actionable points for the writer (empty when approved).
5. message: one or two sentences summing up your review.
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

  const { step, jobAd, cv, profile, draft, feedback } = await request.json().catch(() => ({}));
  if (typeof jobAd !== 'string' || !jobAd.trim()) return reply({ error: 'No job ad.' }, 400);
  if (jobAd.length > MAX_AD_LENGTH) return reply({ error: 'The job ad is too long.' }, 413);
  const cvJson = JSON.stringify(cv ?? {});
  const profileJson = JSON.stringify(profile ?? {});
  const draftJson = JSON.stringify(draft ?? {});
  if ([cvJson, profileJson, draftJson].some(json => json.length > MAX_CV_LENGTH)) {
    return reply({ error: 'The CV is too long.' }, 413);
  }

  const sections = [
    `<job_ad>\n${jobAd}\n</job_ad>`,
    `<cv_data>\n${cvJson}\n</cv_data>`,
  ];

  try {
    let result;
    const notes = Array.isArray(feedback) && feedback.length > 0
      ? `<feedback>\n${feedback.map((item: unknown) => `- ${String(item)}`).join('\n')}\n</feedback>`
      : '';
    if (step === 'profile') {
      if (notes && profile) {
        sections.push(`<your_previous_profile>\n${profileJson}\n</your_previous_profile>`, notes,
          'Revise your profile to address this feedback from the candidate.');
      }
      result = await runAgent({ model: 'claude-opus-5-5', system: analystPrompt, schema: profileSchema, content: sections.join('\n\n') });
    } else if (step === 'draft') {
      if (!profile) return reply({ error: 'No career profile.' }, 400);
      sections.push(`<career_profile>\n${profileJson}\n</career_profile>`);
      if (notes && draft) {
        sections.push(`<your_previous_cv>\n${draftJson}\n</your_previous_cv>`, notes,
          'Revise your CV to address this feedback (from the editor or the candidate).');
      }
      result = await runAgent({ model: 'claude-opus-5-5', system: writerPrompt, schema: draftSchema, content: sections.join('\n\n') });
    } else if (step === 'review') {
      if (!draft) return reply({ error: 'No CV to review.' }, 400);
      sections.push(`<writer_cv>\n${draftJson}\n</writer_cv>`);
      result = await runAgent({ model: 'claude-haiku-5-5', system: editorPrompt, schema: reviewSchema, content: sections.join('\n\n') });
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
