import { useId, useRef, useState } from 'react';
import { supabase } from '../lib/supabaseClient.js';

// Three AI agents write the CV from a job ad that describes the user's own work: the analyst
// builds a career profile, the writer turns it into the CV, the editor polishes it. The user
// sees each agent's output and approves it (or asks for changes) before the next agent runs.

const copy = {
  en: {
    open: 'Tailor CV to a job ad',
    title: 'Build CV from a job ad',
    instructions: 'Paste a job ad that describes the work you do. Three agents build your CV step by step; you check and approve each step.',
    label: 'Job ad',
    start: 'Start', close: 'Close', restart: 'Start over', back: 'Back',
    steps: { analyst: 'Analyst', writer: 'Writer', editor: 'Editor', final: 'Final CV' },
    stepHints: { analyst: 'Career profile', writer: 'CV draft', editor: 'Polish & review', final: 'Apply' },
    working: { analyst: 'The analyst is building your career profile…', writer: 'The writer is turning the profile into a CV…', editor: 'The editor is reviewing and polishing…' },
    agentSays: 'Agent note',
    notes: 'Your comments (optional)', notesHint: 'e.g. "At PPG I led the team", "less about budgets"',
    approve: 'Approve and continue', redo: 'Redo with my comments', finish: 'Approve',
    sendBack: 'Send back to the writer',
    approved: 'The editor approved the CV', changes: 'The editor suggests changes',
    toCheck: 'Check before sending (the AI wrote or guessed these)',
    apply: 'Apply to CV',
    applyNotice: 'Applying replaces the title, summary, experience, education and the three skill groups. Contact details, photo and custom sections stay.',
    noJobs: 'No jobs found in your CV or CV settings, so the analyst creates an example career. Add your jobs in CV settings to use your real employers.',
    signedOut: 'Sign in to use the AI agents.',
    unavailable: 'AI is not available right now.',
    failed: 'The agent could not finish',
    retry: 'Try again',
    headline: 'Headline', titleField: 'Job title', summary: 'Summary', experience: 'Experience', education: 'Education',
    technical: 'Technical skills', soft: 'Soft skills', languages: 'Languages',
  },
  pl: {
    open: 'Dopasuj CV do ogłoszenia',
    title: 'Zbuduj CV z ogłoszenia',
    instructions: 'Wklej ogłoszenie opisujące pracę, którą wykonujesz. Trzech agentów zbuduje CV krok po kroku, a Ty sprawdzasz i zatwierdzasz każdy krok.',
    label: 'Ogłoszenie o pracę',
    start: 'Start', close: 'Zamknij', restart: 'Zacznij od nowa', back: 'Wstecz',
    steps: { analyst: 'Analityk', writer: 'Autor', editor: 'Redaktor', final: 'Gotowe CV' },
    stepHints: { analyst: 'Profil kariery', writer: 'Wersja CV', editor: 'Szlif i ocena', final: 'Zastosuj' },
    working: { analyst: 'Analityk buduje profil Twojej kariery…', writer: 'Autor zamienia profil na CV…', editor: 'Redaktor sprawdza i dopracowuje…' },
    agentSays: 'Notatka agenta',
    notes: 'Twoje uwagi (opcjonalnie)', notesHint: 'np. „w PPG prowadziłem zespół”, „mniej o budżetach”',
    approve: 'Zatwierdź i dalej', redo: 'Popraw wg moich uwag', finish: 'Zatwierdź',
    sendBack: 'Odeślij do autora',
    approved: 'Redaktor zatwierdził CV', changes: 'Redaktor proponuje zmiany',
    toCheck: 'Sprawdź przed wysłaniem (AI to dopisało lub zgadło)',
    apply: 'Zastosuj w CV',
    applyNotice: 'Zastosowanie zastąpi stanowisko, podsumowanie, doświadczenie, wykształcenie i trzy grupy umiejętności. Dane kontaktowe, zdjęcie i własne sekcje zostaną.',
    noJobs: 'Nie znaleziono prac w CV ani w Ustawieniach CV, więc analityk tworzy przykładową karierę. Dodaj swoje prace w Ustawieniach CV, żeby użyć prawdziwych pracodawców.',
    signedOut: 'Zaloguj się, aby użyć agentów AI.',
    unavailable: 'AI jest teraz niedostępne.',
    failed: 'Agent nie dokończył pracy',
    retry: 'Spróbuj ponownie',
    headline: 'Nagłówek', titleField: 'Stanowisko', summary: 'Podsumowanie', experience: 'Doświadczenie', education: 'Wykształcenie',
    technical: 'Umiejętności techniczne', soft: 'Umiejętności miękkie', languages: 'Języki',
  },
};

const STEPS = ['analyst', 'writer', 'editor', 'final'];
const AGENT_STYLE = {
  analyst: { dot: 'bg-violet-600', card: 'bg-violet-50 border-violet-200', text: 'text-violet-700' },
  writer: { dot: 'bg-blue-600', card: 'bg-blue-50 border-blue-200', text: 'text-blue-700' },
  editor: { dot: 'bg-emerald-600', card: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700' },
  final: { dot: 'bg-gray-900', card: 'bg-gray-50 border-gray-200', text: 'text-gray-900' },
};

const button = 'rounded-lg px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50';
const primary = `${button} bg-blue-600 text-white shadow-sm hover:bg-blue-700`;
const secondary = `${button} border border-gray-300 bg-white text-gray-800 hover:bg-gray-50`;
const fieldLabel = 'text-xs font-semibold uppercase tracking-wide text-gray-500';

// Only the written content goes to the AI: no photo, no layout settings.
const cvForAI = (cv) => ({
  name: cv.name === 'Your Name' ? '' : cv.name || '',
  title: cv.title || '',
  email: cv.email || '',
  phone: cv.phone || '',
  summary: cv.summary || '',
  experience: (cv.experience || []).map(({ jobTitle = '', company = '', cityState = '', dates = '', responsibilities = [] }) => ({
    jobTitle, company, cityState, dates,
    responsibilities: responsibilities.filter(item => String(item || '').trim()),
  })),
  education: (cv.education || []).map(({ degree = '', university = '', cityState = '', year = '' }) => ({ degree, university, cityState, year })),
  skills: {
    technical: cv.skills?.technical || '',
    soft: cv.skills?.soft || '',
    languages: cv.skills?.languages || '',
  },
});

const hasJobs = (experience = []) => experience.some(entry => entry.company?.trim() && !entry.company.startsWith('['));

// Fill what the CV lacks (jobs, languages) from the user's saved CV settings.
async function withSavedDefaults(cv, userId) {
  if (hasJobs(cv.experience) && cv.skills.languages.trim()) return cv;
  const { data } = await supabase.from('cv_defaults').select('settings').eq('user_id', userId).maybeSingle();
  const settings = data?.settings ?? {};
  const next = { ...cv, skills: { ...cv.skills } };
  if (!hasJobs(cv.experience) && Array.isArray(settings.experience) && hasJobs(settings.experience)) {
    next.experience = settings.experience
      .filter(entry => entry.company?.trim())
      .map(({ jobTitle = '', company = '', cityState = '', dates = '' }) => ({ jobTitle, company, cityState, dates, responsibilities: [] }));
  }
  if (!cv.skills.languages.trim() && typeof settings.languages === 'string') next.skills.languages = settings.languages;
  return next;
}

async function callStep(body) {
  const { data, error } = await supabase.functions.invoke('tailor-cv', { body });
  if (error) {
    const details = await error.context?.json?.().catch(() => null);
    throw new Error(details?.error || error.message);
  }
  return data;
}

const Stepper = ({ labels, current }) => {
  const currentIndex = STEPS.indexOf(current);
  return (
    <ol className="flex items-start">
      {STEPS.map((step, index) => {
        const isDone = index < currentIndex;
        const isCurrent = index === currentIndex;
        return (
          <li key={step} className="flex flex-1 flex-col items-center text-center">
            <div className="flex w-full items-center">
              <span className={`h-0.5 flex-1 ${index === 0 ? 'invisible' : index <= currentIndex ? 'bg-blue-500' : 'bg-gray-200'}`} />
              <span
                aria-current={isCurrent ? 'step' : undefined}
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                  isDone ? `${AGENT_STYLE[step].dot} text-white`
                    : isCurrent ? `bg-white ring-2 ring-blue-500 ring-offset-2 ${AGENT_STYLE[step].text}`
                      : 'bg-gray-100 text-gray-400'}`}
              >
                {isDone ? '✓' : index + 1}
              </span>
              <span className={`h-0.5 flex-1 ${index === STEPS.length - 1 ? 'invisible' : index < currentIndex ? 'bg-blue-500' : 'bg-gray-200'}`} />
            </div>
            <span className={`mt-1 text-xs font-semibold ${index <= currentIndex ? 'text-gray-900' : 'text-gray-400'}`}>{labels.steps[step]}</span>
            <span className="hidden text-[11px] text-gray-500 sm:block">{labels.stepHints[step]}</span>
          </li>
        );
      })}
    </ol>
  );
};

const Chips = ({ items }) => (
  <ul className="mt-1 flex flex-wrap gap-1.5">
    {items.map((item, index) => <li key={index} className="rounded-full bg-white px-2.5 py-0.5 text-xs ring-1 ring-gray-200">{item}</li>)}
  </ul>
);

const Entries = ({ entries, itemsKey }) => (
  <ul className="mt-1 space-y-2">
    {entries.map((entry, index) => (
      <li key={index} className="rounded-lg bg-white p-3 ring-1 ring-gray-200">
        <p className="font-semibold">{entry.jobTitle || entry.degree}</p>
        <p className="text-xs text-gray-500">{[entry.company || entry.university, entry.cityState, entry.dates || entry.year].filter(Boolean).join(' · ')}</p>
        {entry[itemsKey]?.length > 0 && (
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
            {entry[itemsKey].map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}
          </ul>
        )}
      </li>
    ))}
  </ul>
);

const Field = ({ label, children }) => (
  <div>
    <dt className={fieldLabel}>{label}</dt>
    <dd className="mt-0.5 whitespace-pre-wrap">{children}</dd>
  </div>
);

const ToCheck = ({ labels, items }) => items?.length > 0 && (
  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
    <p className="font-semibold text-amber-800">{labels.toCheck}</p>
    <ul className="mt-1 list-disc pl-5 text-amber-900">{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
  </div>
);

const ProfileView = ({ labels, profile }) => (
  <dl className="space-y-3">
    <Field label={labels.headline}>{profile.headline}</Field>
    <Field label={labels.summary}>{profile.summary}</Field>
    <Field label={labels.experience}><Entries entries={profile.jobs || []} itemsKey="achievements" /></Field>
    {profile.technical?.length > 0 && <Field label={labels.technical}><Chips items={profile.technical} /></Field>}
    {profile.soft?.length > 0 && <Field label={labels.soft}><Chips items={profile.soft} /></Field>}
  </dl>
);

const CVView = ({ labels, cv }) => (
  <dl className="space-y-3">
    {cv.title && <Field label={labels.titleField}>{cv.title}</Field>}
    {cv.summary && <Field label={labels.summary}>{cv.summary}</Field>}
    {cv.experience?.length > 0 && <Field label={labels.experience}><Entries entries={cv.experience} itemsKey="responsibilities" /></Field>}
    {cv.education?.length > 0 && <Field label={labels.education}><Entries entries={cv.education} /></Field>}
    {['technical', 'soft', 'languages'].map(key => cv.skills?.[key] && (
      <Field key={key} label={labels[key]}>
        <Chips items={cv.skills[key].split(',').map(item => item.trim()).filter(Boolean)} />
      </Field>
    ))}
  </dl>
);

const AgentCard = ({ agent, labels, message, children }) => (
  <section className={`rounded-xl border p-4 ${AGENT_STYLE[agent].card}`}>
    <header className="mb-3 flex items-center gap-2">
      <span className={`h-2.5 w-2.5 rounded-full ${AGENT_STYLE[agent].dot}`} />
      <h3 className={`font-semibold ${AGENT_STYLE[agent].text}`}>{labels.steps[agent]}</h3>
    </header>
    {message && (
      <p className="mb-3 rounded-lg bg-white/70 p-2.5 text-sm text-gray-700">
        <span className="font-medium">{labels.agentSays}: </span><span className="italic">{message}</span>
      </p>
    )}
    <div className="text-sm text-gray-800">{children}</div>
  </section>
);

const Working = ({ agent, labels }) => (
  <section className={`rounded-xl border p-4 ${AGENT_STYLE[agent].card}`} aria-live="polite">
    <div className="flex items-center gap-2">
      <span className={`h-2.5 w-2.5 rounded-full ${AGENT_STYLE[agent].dot} motion-safe:animate-ping`} />
      <p className={`font-medium ${AGENT_STYLE[agent].text}`}>{labels.working[agent]}</p>
    </div>
    <div className="mt-4 space-y-2 motion-safe:animate-pulse">
      {[90, 75, 85, 60].map(width => <div key={width} className="h-3 rounded bg-white" style={{ width: `${width}%` }} />)}
    </div>
  </section>
);

const JobTailorCV = ({ language, cvData, onApply }) => {
  const dialog = useRef(null);
  const headingId = useId();
  const notesId = useId();
  const labels = copy[language] || copy.en;

  const [jobAd, setJobAd] = useState('');
  const [stage, setStage] = useState('input'); // input | analyst | writer | editor | final
  const [running, setRunning] = useState(null); // agent currently working
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(null);
  const [notes, setNotes] = useState('');
  const [sourceCV, setSourceCV] = useState(null);
  const [profile, setProfile] = useState(null);
  const [draft, setDraft] = useState(null);
  const [review, setReview] = useState(null);

  const busy = Boolean(running);
  const current = running || (stage === 'input' ? 'analyst' : stage);
  const userNotes = () => (notes.trim() ? [notes.trim()] : []);

  const reset = () => {
    setStage('input');
    setError('');
    setRetry(null);
    setNotes('');
    setSourceCV(null);
    setProfile(null);
    setDraft(null);
    setReview(null);
  };

  const attempt = async (agent, action) => {
    setRunning(agent);
    setError('');
    setRetry(null);
    try {
      await action();
      setNotes('');
    } catch (caught) {
      setError(`${labels.failed}: ${caught.message}`);
      setRetry(() => () => attempt(agent, action));
    } finally {
      setRunning(null);
    }
  };

  const runAnalyst = (feedback = []) => attempt('analyst', async () => {
    let cv = sourceCV;
    if (!cv) {
      if (!supabase) throw new Error(labels.unavailable);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error(labels.signedOut);
      cv = await withSavedDefaults(cvForAI(cvData), session.user.id);
      setSourceCV(cv);
    }
    const result = await callStep({ step: 'profile', jobAd, cv, profile, feedback });
    setProfile(result);
    setDraft(null);
    setReview(null);
    setStage('analyst');
  });

  const runWriter = (feedback = []) => attempt('writer', async () => {
    const result = await callStep({ step: 'draft', jobAd, cv: sourceCV, profile, draft: draft?.cv, feedback });
    setDraft(result);
    setReview(null);
    setStage('writer');
  });

  const runEditor = () => attempt('editor', async () => {
    const result = await callStep({ step: 'review', jobAd, cv: sourceCV, draft: draft.cv });
    setReview(result);
    setStage('editor');
  });

  const apply = () => {
    onApply(review.cv);
    dialog.current.close();
    reset();
  };

  // Approval gate under each agent's output (a render helper, not a component, so the
  // textarea keeps focus while typing).
  const renderGate = ({ onApprove, approveLabel = labels.approve, onRedo, extra = null }) => (
    <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <label htmlFor={notesId} className="block text-sm font-medium">{labels.notes}</label>
      <textarea
        id={notesId}
        value={notes}
        onChange={event => setNotes(event.target.value)}
        placeholder={labels.notesHint}
        rows={2}
        className="mt-1 block w-full rounded-lg border border-gray-300 p-2 text-sm"
      />
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {extra}
        <button type="button" className={secondary} disabled={!notes.trim()} onClick={onRedo}>{labels.redo}</button>
        <button type="button" className={primary} onClick={onApprove}>{approveLabel} →</button>
      </div>
    </div>
  );

  const noJobs = sourceCV && !hasJobs(sourceCV.experience);

  return (
    <>
      <button type="button" className={primary} onClick={() => dialog.current.showModal()}>
        {labels.open}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={headingId}
        onCancel={event => { if (busy) event.preventDefault(); }}
        className="m-auto max-h-[92vh] w-[calc(100%-2rem)] max-w-3xl overflow-hidden rounded-2xl bg-white p-0 text-gray-800 shadow-2xl backdrop:bg-black/50"
      >
        <div className="flex max-h-[92vh] flex-col">
          <header className="border-b border-gray-200 bg-gradient-to-r from-violet-50 via-blue-50 to-emerald-50 px-5 pb-4 pt-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id={headingId} className="text-xl font-semibold">{labels.title}</h2>
                <p className="mt-1 text-sm text-gray-600">{labels.instructions}</p>
              </div>
              <button type="button" aria-label={labels.close} disabled={busy} onClick={() => dialog.current.close()}
                className="rounded-full p-1.5 text-gray-500 hover:bg-white disabled:opacity-40">✕</button>
            </div>
            <div className="mt-4"><Stepper labels={labels} current={current} /></div>
          </header>

          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {stage === 'input' && !busy && (
              <form onSubmit={(event) => { event.preventDefault(); runAnalyst(); }}>
                <label className="block text-sm font-medium">
                  {labels.label}
                  <textarea
                    value={jobAd}
                    onChange={(event) => setJobAd(event.target.value)}
                    rows={10}
                    maxLength={20000}
                    className="mt-1 block w-full rounded-lg border border-gray-300 p-2 text-sm"
                  />
                </label>
                <div className="mt-3 flex justify-end">
                  <button type="submit" disabled={!jobAd.trim()} className={primary}>{labels.start} →</button>
                </div>
              </form>
            )}

            {noJobs && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{labels.noJobs}</p>}

            {!busy && stage === 'analyst' && profile && (
              <>
                <AgentCard agent="analyst" labels={labels} message={profile.message}>
                  <ProfileView labels={labels} profile={profile} />
                  <ToCheck labels={labels} items={profile.toCheck} />
                </AgentCard>
                {renderGate({ onApprove: () => runWriter(), onRedo: () => runAnalyst(userNotes()) })}
              </>
            )}

            {!busy && stage === 'writer' && draft && (
              <>
                <AgentCard agent="writer" labels={labels} message={draft.message}>
                  <CVView labels={labels} cv={draft.cv} />
                </AgentCard>
                {renderGate({ onApprove: runEditor, onRedo: () => runWriter(userNotes()) })}
              </>
            )}

            {!busy && stage === 'editor' && review && (
              <>
                <AgentCard agent="editor" labels={labels} message={review.message}>
                  <p className={`mb-3 inline-block rounded-full px-3 py-1 text-xs font-semibold ${review.approved ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-800'}`}>
                    {review.approved ? `✓ ${labels.approved}` : labels.changes}
                  </p>
                  {!review.approved && review.feedback?.length > 0 && (
                    <ul className="mb-3 list-disc rounded-lg bg-white p-3 pl-8">{review.feedback.map((item, index) => <li key={index}>{item}</li>)}</ul>
                  )}
                  <CVView labels={labels} cv={review.cv} />
                </AgentCard>
                {renderGate({
                  approveLabel: labels.finish,
                  onApprove: () => setStage('final'),
                  onRedo: () => runWriter(userNotes()),
                  extra: !review.approved && review.feedback?.length > 0 && (
                    <button type="button" className={secondary} onClick={() => runWriter([...review.feedback, ...userNotes()])}>{labels.sendBack}</button>
                  ),
                })}
              </>
            )}

            {!busy && stage === 'final' && review && (
              <>
                <AgentCard agent="final" labels={labels}>
                  <CVView labels={labels} cv={review.cv} />
                  <ToCheck labels={labels} items={profile?.toCheck} />
                </AgentCard>
                <p className="text-sm text-gray-600">{labels.applyNotice}</p>
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" className={secondary} onClick={() => setStage('editor')}>← {labels.back}</button>
                  <button type="button" className={`${button} bg-emerald-600 text-white shadow-sm hover:bg-emerald-700`} onClick={apply}>✓ {labels.apply}</button>
                </div>
              </>
            )}

            {busy && <Working agent={running} labels={labels} />}

            {error && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                <span>{error}</span>
                {retry && <button type="button" className={secondary} onClick={retry}>{labels.retry}</button>}
              </div>
            )}
          </div>

          {(stage !== 'input' || error) && (
            <footer className="flex justify-between border-t border-gray-200 px-5 py-3">
              <button type="button" className={secondary} disabled={busy} onClick={reset}>{labels.restart}</button>
              <button type="button" className={secondary} disabled={busy} onClick={() => dialog.current.close()}>{labels.close}</button>
            </footer>
          )}
        </div>
      </dialog>
    </>
  );
};

export default JobTailorCV;
