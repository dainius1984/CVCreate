// Pure helpers for the CV tailoring workflow (no React, no network), so they can be tested in Node.

export const MAX_AUTO_REVISIONS = 2;
// Must match ENGINE_VERSION in supabase/functions/tailor-cv/index.ts.
export const ENGINE_VERSION = 4;
export const MAX_SKILLS = 10;
export const STAGES = ['analysis', 'architecture', 'writing', 'review', 'final'];

export const DEFAULT_PREFERENCES = {
  cvLanguage: 'English',
  englishVariant: 'british',
  length: 'standard',
  tone: 'natural',
  technicalDetail: 'medium',
  businessEmphasis: 'balanced',
  detailPerRole: 'standard',
  summaryLength: 'standard',
  keywordStrength: 'balanced',
  qualityThreshold: 80,
};

const clean = (value) => String(value ?? '').trim();
const isPlaceholder = (value) => /^\[.*\]$/.test(clean(value));
const sameCompany = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();

// The candidate's master profile: confirmed information that does not depend on a job ad.
// Employers come from CV settings; if there are none, from the employers in the current CV.
export function buildMasterProfile(settings = {}, cvData = {}) {
  const cvJobs = (cvData.experience || []).filter(job => clean(job.company) && !isPlaceholder(job.company));
  const savedJobs = (settings.experience || []).filter(job => clean(job.company));
  const source = savedJobs.length ? savedJobs : cvJobs;
  const employers = source.map((job, index) => {
    const cvMatch = cvJobs.find(item => sameCompany(item.company, job.company));
    return {
      employerId: `E${index + 1}`,
      company: clean(job.company),
      jobTitle: clean(job.jobTitle),
      dates: clean(job.dates),
      cityState: clean(job.cityState),
      industry: clean(job.industry),
      details: clean(job.details),
      confirmed: (job.confirmed || []).map(clean).filter(Boolean),
      cvBullets: (cvMatch?.responsibilities || job.responsibilities || []).map(clean).filter(Boolean),
    };
  });
  const cvLanguages = clean(cvData.skills?.languages);
  return {
    employers,
    skills: clean(settings.skills) || [cvData.skills?.technical, cvData.skills?.soft].map(clean).filter(Boolean).join(', '),
    certifications: clean(settings.certifications),
    education: (settings.education?.length ? settings.education : cvData.education || [])
      .filter(item => clean(item.degree) && !isPlaceholder(item.degree))
      .map(({ degree = '', university = '', cityState = '', year = '' }) => ({ degree, university, cityState, year })),
    languages: clean(settings.languages) || cvLanguages,
    careerDirections: clean(settings.careerDirections),
  };
}

// Saved CVs the user picked as raw material (sandbox). Compact, so the request stays small.
export const MAX_REFERENCE_CVS = 5;
export function buildReferenceCVs(rows = []) {
  return rows.slice(0, MAX_REFERENCE_CVS).map((row) => {
    const data = row.cv_data || {};
    return {
      label: clean(row.position_name || row.title).slice(0, 120),
      headline: clean(data.title).slice(0, 160),
      summary: clean(data.summary).slice(0, 1200),
      experience: (data.experience || [])
        .filter(job => clean(job.company) && !isPlaceholder(job.company))
        .slice(0, 8)
        .map(job => ({
          company: clean(job.company).slice(0, 120),
          jobTitle: clean(job.jobTitle).slice(0, 200),
          dates: clean(job.dates).slice(0, 60),
          cityState: clean(job.cityState).slice(0, 80),
          bullets: (job.responsibilities || []).map(clean).filter(Boolean).slice(0, 12).map(item => item.slice(0, 400)),
        })),
      skills: [data.skills?.technical, data.skills?.soft].map(clean).filter(Boolean).join(', ').slice(0, 1000),
    };
  });
}

export const candidateFacts = (profile) => ({
  languages: profile.languages || '',
  certifications: profile.certifications || '',
});

// Convert the writer's CV into the fields the editor's applyTailoredCV expects.
export function toEditorFields(cv, mode) {
  return {
    title: cv.title || '',
    summary: cv.summary || '',
    experience: (cv.experience || []).map(entry => ({
      jobTitle: [entry.jobTitle, entry.focus].map(clean).filter(Boolean).join(', '),
      company: entry.company || '',
      cityState: entry.cityState || '',
      dates: entry.dates || '',
      responsibilities: (entry.bullets || []).map(bullet => clean(bullet.text)).filter(Boolean),
    })),
    technical: (cv.technicalSkills || []).map(clean).filter(Boolean).slice(0, MAX_SKILLS).join(', '),
    soft: (cv.softSkills || []).map(clean).filter(Boolean).slice(0, MAX_SKILLS).join(', '),
    languages: cv.languages || '',
    simulation: mode === 'sandbox',
  };
}

// Apply the reviewer's text edits the user accepted. Each edit replaces the first field that
// contains its original text; edits whose text is no longer present are skipped.
export function applyEdits(cv, edits, acceptedIds) {
  const next = structuredClone(cv);
  const applied = [];
  const replaceIn = (value, edit) => (value.includes(edit.original) ? value.replace(edit.original, edit.revised) : null);
  for (const edit of edits || []) {
    if (!acceptedIds.has(edit.editId) || !edit.original) continue;
    let done = false;
    for (const key of ['title', 'summary']) {
      const replaced = !done && typeof next[key] === 'string' ? replaceIn(next[key], edit) : null;
      if (replaced !== null) { next[key] = replaced; done = true; }
    }
    for (const entry of next.experience || []) {
      if (done) break;
      const focus = replaceIn(entry.focus || '', edit);
      if (focus !== null) { entry.focus = focus; done = true; break; }
      for (const bullet of entry.bullets || []) {
        const replaced = replaceIn(bullet.text || '', edit);
        if (replaced !== null) { bullet.text = replaced; done = true; break; }
      }
    }
    for (const key of ['technicalSkills', 'softSkills']) {
      if (done) break;
      next[key] = (next[key] || []).map(item => {
        if (done) return item;
        const replaced = replaceIn(item, edit);
        if (replaced === null) return item;
        done = true;
        return replaced;
      });
    }
    if (done) applied.push(edit.editId);
  }
  return { cv: next, applied };
}

// Merge a targeted rewrite into the CV, leaving every other part untouched.
export function mergeRewrite(cv, target, result) {
  const next = structuredClone(cv);
  if (target.kind === 'summary' && clean(result.summary)) next.summary = result.summary;
  if (target.kind === 'skills' && (result.technicalSkills?.length || result.softSkills?.length)) {
    next.technicalSkills = result.technicalSkills || [];
    next.softSkills = result.softSkills || [];
  }
  const entry = next.experience?.find(item => item.employerId === target.employerId);
  if (entry && target.kind === 'employer' && result.bullets?.length) entry.bullets = result.bullets;
  if (entry && target.kind === 'bullet' && result.bullets?.[0] && entry.bullets?.[target.bulletIndex]) {
    entry.bullets[target.bulletIndex] = result.bullets[0];
  }
  return next;
}

export const findingsFor = (review, routes) =>
  (review?.findings || []).filter(finding => routes.includes(finding.route));

// Decide what happens after a review: automatic writer revision (bounded), a stop for the
// user, or a hand-back to the architect when facts need confirming.
export function nextAfterReview(review, autoRevisions, maxAuto = MAX_AUTO_REVISIONS) {
  if (!review) return 'show';
  if (review.verdict === 'APPROVED') return 'show';
  if (review.verdict === 'FACT_CONFIRMATION_REQUIRED') return 'show';
  if (review.verdict === 'REVISION_REQUIRED' && autoRevisions < maxAuto && findingsFor(review, ['writer']).length) return 'auto_revise';
  return 'show';
}

export function revisionFindings(review) {
  return findingsFor(review, ['writer']).map(finding => ({
    location: finding.location, excerpt: finding.excerpt, problem: finding.problem, severity: finding.severity,
  }));
}

export function architectFindings(review) {
  return findingsFor(review, ['architect', 'user']).map(finding => ({
    location: finding.location, excerpt: finding.excerpt, problem: finding.problem, severity: finding.severity,
  }));
}

// Default selection of reviewer edits: minor stylistic fixes are pre-accepted.
export const defaultAcceptedEdits = (review) =>
  new Set((review?.edits || []).filter(edit => edit.severity === 'minor').map(edit => edit.editId));

// Session persistence (survives a page refresh).
export const sessionKey = (userId) => `cvtailor:session:${userId || 'anon'}`;

export function saveSession(storage, userId, session) {
  try {
    storage.setItem(sessionKey(userId), JSON.stringify({ ...session, savedAt: Date.now() }));
  } catch {
    // Storage full or unavailable: the session simply is not persisted.
  }
}

export function loadSession(storage, userId, maxAgeMs = 1000 * 60 * 60 * 24 * 7) {
  try {
    const session = JSON.parse(storage.getItem(sessionKey(userId)) || 'null');
    if (!session || Date.now() - (session.savedAt || 0) > maxAgeMs) return null;
    return session;
  } catch {
    return null;
  }
}

export const clearSession = (storage, userId) => {
  try { storage.removeItem(sessionKey(userId)); } catch { /* ignore */ }
};

// Questions answered by the user, ready to store as confirmed facts in the master profile.
export function confirmedFactsFromAnswers(plan, answers) {
  const facts = [];
  for (const employer of plan?.employers || []) {
    for (const question of employer.questions || []) {
      const answer = clean(answers[question.questionId]?.text);
      if (answer && answers[question.questionId]?.save) {
        facts.push({ company: employer.company, fact: `${question.question} ${answer}` });
      }
    }
  }
  return facts;
}

export function addConfirmedFacts(settings, facts) {
  const experience = (settings.experience || []).map(entry => {
    const additions = facts.filter(item => sameCompany(item.company, entry.company)).map(item => item.fact);
    return additions.length ? { ...entry, confirmed: [...new Set([...(entry.confirmed || []), ...additions])] } : entry;
  });
  return { ...settings, experience };
}
