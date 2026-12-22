import { useId, useRef, useState } from 'react';
import { supabase } from '../lib/supabaseClient.js';

// Three AI agents write the CV from a job ad that describes the user's own work: the analyst
// builds a career profile, the writer turns it into the CV, the editor reviews and polishes,
// and the writer revises once if the editor asks for it.
const MAX_REVISIONS = 1;

const copy = {
  en: {
    open: 'Tailor CV to a job ad',
    title: 'Tailor CV to a job ad',
    instructions: 'Paste a job ad that describes the work you do. The analyst builds your career from it (using your jobs from the CV or CV settings), the writer turns it into a CV, and the editor polishes it. Review the bullets before sending.',
    label: 'Job ad',
    start: 'Create tailored CV', working: 'Agents are working…', close: 'Cancel',
    analyst: 'Analyst', writer: 'Writer', editor: 'Editor',
    profiling: 'Building your career profile…',
    drafting: 'Writing the CV…', revising: 'Revising the draft…', reviewing: 'Reviewing and polishing…',
    approved: 'Approved', changes: 'Asked for changes',
    result: 'Tailored CV', missing: 'Check before sending (the AI wrote or guessed these)',
    apply: 'Apply to CV',
    applyNotice: 'Applying replaces the title, summary, experience, education and the three skill groups. Contact details, photo and custom sections stay.',
    signedOut: 'Sign in to use the AI agents.',
    unavailable: 'AI is not available right now.',
    failed: 'The agents could not finish',
    titleField: 'Job title', summary: 'Summary', experience: 'Experience', education: 'Education',
    technical: 'Technical skills', soft: 'Soft skills', languages: 'Languages',
  },
  pl: {
    open: 'Dopasuj CV do ogłoszenia',
    title: 'Dopasuj CV do ogłoszenia',
    instructions: 'Wklej ogłoszenie opisujące pracę, którą wykonujesz. Analityk zbuduje z niego Twoją karierę (na Twoich pracach z CV lub Ustawień CV), autor zamieni ją na CV, a redaktor dopracuje. Przejrzyj punkty przed wysłaniem.',
    label: 'Ogłoszenie o pracę',
    start: 'Stwórz dopasowane CV', working: 'Agenci pracują…', close: 'Anuluj',
    analyst: 'Analityk', writer: 'Autor', editor: 'Redaktor',
    profiling: 'Buduje profil Twojej kariery…',
    drafting: 'Pisze CV…', revising: 'Poprawia CV…', reviewing: 'Sprawdza i dopracowuje…',
    approved: 'Zatwierdzone', changes: 'Prosi o poprawki',
    result: 'Dopasowane CV', missing: 'Sprawdź przed wysłaniem (AI to dopisało lub zgadło)',
    apply: 'Zastosuj w CV',
    applyNotice: 'Zastosowanie zastąpi stanowisko, podsumowanie, doświadczenie, wykształcenie i trzy grupy umiejętności. Dane kontaktowe, zdjęcie i własne sekcje zostaną.',
    signedOut: 'Zaloguj się, aby użyć agentów AI.',
    unavailable: 'AI jest teraz niedostępne.',
    failed: 'Agenci nie dokończyli pracy',
    titleField: 'Stanowisko', summary: 'Podsumowanie', experience: 'Doświadczenie', education: 'Wykształcenie',
    technical: 'Umiejętności techniczne', soft: 'Umiejętności miękkie', languages: 'Języki',
  },
};

const button = 'rounded-md px-3 py-2 text-sm font-medium disabled:opacity-50';
const primary = `${button} bg-blue-600 text-white hover:bg-blue-700`;
const secondary = `${button} bg-gray-100 text-gray-800 hover:bg-gray-200`;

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

const JobTailorCV = ({ language, cvData, onApply }) => {
  const dialog = useRef(null);
  const headingId = useId();
  const [jobAd, setJobAd] = useState('');
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const labels = copy[language] || copy.en;

  const addEntry = (entry) => setLog(previous => [...previous, entry]);
  const finishEntry = (patch) => setLog(previous => previous.map((entry, index) =>
    index === previous.length - 1 ? { ...entry, ...patch, pending: false } : entry));

  const run = async () => {
    setBusy(true);
    setError('');
    setLog([]);
    setResult(null);
    try {
      if (!supabase) throw new Error(labels.unavailable);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error(labels.signedOut);

      const cv = await withSavedDefaults(cvForAI(cvData), session.user.id);
      addEntry({ agent: 'analyst', text: labels.profiling, pending: true });
      const profile = await callStep({ step: 'profile', jobAd, cv });
      finishEntry({ text: profile.message });
      const missing = profile.toCheck || [];

      let draft = null;
      let feedback = [];
      for (let round = 0; round <= MAX_REVISIONS; round++) {
        addEntry({ agent: 'writer', text: round === 0 ? labels.drafting : labels.revising, pending: true });
        const written = await callStep({ step: 'draft', jobAd, cv, profile, draft, feedback });
        draft = written.cv;
        finishEntry({ text: written.message });

        addEntry({ agent: 'editor', text: labels.reviewing, pending: true });
        const review = await callStep({ step: 'review', jobAd, cv, draft });
        draft = review.cv;
        feedback = review.feedback || [];
        finishEntry({ text: review.message, verdict: review.approved, feedback });
        if (review.approved || !feedback.length) break;
      }
      setResult({ cv: draft, missing });
    } catch (caught) {
      setLog(previous => previous.filter(entry => !entry.pending));
      setError(`${labels.failed}: ${caught.message}`);
    } finally {
      setBusy(false);
    }
  };

  const apply = () => {
    if (!result) return;
    onApply(result.cv);
    dialog.current.close();
  };

  const cv = result?.cv;
  return (
    <>
      <button type="button" className={primary} onClick={() => dialog.current.showModal()}>
        {labels.open}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={headingId}
        onCancel={event => { if (busy) event.preventDefault(); }}
        onClose={() => {
          setLog([]);
          setResult(null);
          setError('');
        }}
        className="m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 text-gray-800 shadow-xl backdrop:bg-black/50"
      >
        <h2 id={headingId} className="text-xl font-semibold">{labels.title}</h2>
        <p className="mt-1 text-sm text-gray-600">{labels.instructions}</p>
        <form className="mt-4" onSubmit={(event) => { event.preventDefault(); run(); }}>
          <label className="block text-sm font-medium">
            {labels.label}
            <textarea
              value={jobAd}
              onChange={(event) => setJobAd(event.target.value)}
              rows={7}
              disabled={busy}
              maxLength={20000}
              className="mt-1 block w-full rounded-md border border-gray-300 p-2 text-sm"
            />
          </label>
          <button type="submit" disabled={!jobAd.trim() || busy} className={`${primary} mt-3`}>
            {busy ? labels.working : labels.start}
          </button>
        </form>

        {log.length > 0 && (
          <ol aria-live="polite" className="mt-4 space-y-2 text-sm">
            {log.map((entry, index) => (
              <li key={index} className={`rounded-lg p-3 ${{ analyst: 'bg-violet-50', writer: 'bg-blue-50', editor: 'bg-emerald-50' }[entry.agent]}`}>
                <p className="font-semibold">
                  {labels[entry.agent]}
                  {entry.verdict !== undefined && (
                    <span className={`ml-2 font-normal ${entry.verdict ? 'text-emerald-700' : 'text-amber-700'}`}>
                      · {entry.verdict ? labels.approved : labels.changes}
                    </span>
                  )}
                </p>
                <p className={entry.pending ? 'text-gray-500 motion-safe:animate-pulse' : ''}>{entry.text}</p>
                {entry.feedback?.length > 0 && !entry.verdict && (
                  <ul className="mt-1 list-disc pl-5">
                    {entry.feedback.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}

        {cv && (
          <section className="mt-4 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
            <h3 className="font-semibold">{labels.result}</h3>
            <dl className="mt-2 space-y-3 break-words">
              {[['title', 'titleField'], ['summary', 'summary']].map(([key, label]) => cv[key] && (
                <div key={key}>
                  <dt className="font-medium">{labels[label]}</dt>
                  <dd className="whitespace-pre-wrap">{cv[key]}</dd>
                </div>
              ))}
              {['technical', 'soft', 'languages'].map(key => cv.skills?.[key] && (
                <div key={key}>
                  <dt className="font-medium">{labels[key]}</dt>
                  <dd className="whitespace-pre-wrap">{cv.skills[key]}</dd>
                </div>
              ))}
              {['experience', 'education'].map(key => cv[key]?.length > 0 && (
                <div key={key}>
                  <dt className="font-medium">{labels[key]}</dt>
                  <dd>
                    <ul className="space-y-2">
                      {cv[key].map((entry, index) => (
                        <li key={index}>
                          <p>{[entry.jobTitle || entry.degree, entry.company || entry.university, entry.cityState, entry.dates || entry.year].filter(Boolean).join(' · ')}</p>
                          {entry.responsibilities?.length > 0 && (
                            <ul className="list-disc pl-5">
                              {entry.responsibilities.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}
                            </ul>
                          )}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              ))}
            </dl>
            {result.missing.length > 0 && (
              <div className="mt-3 rounded-md bg-amber-50 p-2">
                <p className="font-medium text-amber-800">{labels.missing}</p>
                <ul className="list-disc pl-5">
                  {result.missing.map((item, index) => <li key={index}>{item}</li>)}
                </ul>
              </div>
            )}
          </section>
        )}

        {cv && <p className="mt-3 text-sm text-gray-600">{labels.applyNotice}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className={secondary} disabled={busy} onClick={() => dialog.current.close()}>{labels.close}</button>
          {cv && <button type="button" className={primary} onClick={apply}>{labels.apply}</button>}
        </div>
      </dialog>
    </>
  );
};

export default JobTailorCV;
