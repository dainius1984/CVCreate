import { useId, useRef, useState } from 'react';
import { parseCVText } from '../utils/parseCVText.js';
import { supabase } from '../lib/supabaseClient.js';

const isFilled = value => (Array.isArray(value) ? value.length > 0 : typeof value === 'string' && value.trim());

const clean = ({ unmatched = [], skills = {}, ...rest }) => {
  const fields = {};
  for (const [key, value] of Object.entries(rest)) {
    if (isFilled(value)) fields[key] = value;
  }
  const filledSkills = Object.fromEntries(Object.entries(skills || {}).filter(([, value]) => isFilled(value)));
  if (Object.keys(filledSkills).length) fields.skills = filledSkills;
  return { fields, unmatched: Array.isArray(unmatched) ? unmatched.filter(Boolean) : [] };
};

async function detectWithAI(text, rewrite) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('signed-out');
  const { data, error } = await supabase.functions.invoke('super-service', { body: { text, rewrite } });
  if (error) throw error;
  return clean(data);
}

const copy = {
  en: {
    title: 'Paste CV', instructions: 'Paste the text of your CV.',
    label: 'CV text', detect: 'Detect fields', detecting: 'Detecting…', close: 'Cancel',
    rewrite: 'Improve wording with AI (keeps facts, avoids AI-sounding phrases)',
    aiFailed: 'AI detection is unavailable, so basic detection was used. Check the result.',
    signedOut: 'Sign in to use AI detection. Basic detection was used.',
    preview: 'Detected fields', unmatched: 'Text to review',
    empty: 'No fields detected. Try including section headings and line breaks.',
    fill: 'Fill empty fields', replace: 'Replace current CV',
    notice: 'Replacing clears CV content that was not detected.',
    name: 'Name', titleField: 'Job title', email: 'Email', phone: 'Phone', summary: 'Summary',
    experience: 'Experience', education: 'Education', technical: 'Skills',
    soft: 'Soft skills', languages: 'Languages',
  },
  pl: {
    title: 'Wklej CV', instructions: 'Wklej tekst swojego CV.',
    label: 'Tekst CV', detect: 'Wykryj pola', detecting: 'Wykrywanie…', close: 'Anuluj',
    rewrite: 'Popraw sformułowania przez AI (zachowuje fakty, bez sztucznego stylu AI)',
    aiFailed: 'AI jest niedostępne, użyto prostego wykrywania. Sprawdź wynik.',
    signedOut: 'Zaloguj się, aby użyć AI. Użyto prostego wykrywania.',
    preview: 'Wykryte pola', unmatched: 'Tekst do sprawdzenia',
    empty: 'Nie wykryto pól. Spróbuj wkleić tekst z nagłówkami sekcji i podziałem na wiersze.',
    fill: 'Uzupełnij puste pola', replace: 'Zastąp bieżące CV',
    notice: 'Zastąpienie usuwa treść CV, której nie wykryto.',
    name: 'Imię i nazwisko', titleField: 'Stanowisko', email: 'E-mail', phone: 'Telefon',
    summary: 'Podsumowanie', experience: 'Doświadczenie', education: 'Wykształcenie',
    technical: 'Umiejętności', soft: 'Umiejętności miękkie', languages: 'Języki',
  },
};

const button = 'rounded-md px-3 py-2 text-sm font-medium disabled:opacity-50';
const primary = `${button} bg-blue-600 text-white hover:bg-blue-700`;
const secondary = `${button} bg-gray-100 text-gray-800 hover:bg-gray-200`;

const PasteCVImport = ({ language, onImport, triggerClassName, icon = null }) => {
  const dialog = useRef(null);
  const headingId = useId();
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [rewrite, setRewrite] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const labels = copy[language] || copy.en;
  const fields = result?.fields || {};
  const hasFields = Object.keys(fields).length > 0;
  const scalarFields = { ...fields, ...fields.skills };

  const apply = (replace) => {
    if (!hasFields) return;
    onImport(fields, replace);
    dialog.current.close();
  };

  return (
    <>
      <button type="button" className={triggerClassName || primary} onClick={() => dialog.current.showModal()}>
        {icon}
        {labels.title}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={headingId}
        onClose={() => {
          setText('');
          setResult(null);
          setNotice('');
        }}
        className="m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 text-gray-800 shadow-xl backdrop:bg-black/50"
      >
        <h2 id={headingId} className="text-xl font-semibold">{labels.title}</h2>
        <p className="mt-1 text-sm text-gray-600">{labels.instructions}</p>
        <form className="mt-4" onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setNotice('');
          try {
            setResult(supabase ? await detectWithAI(text, rewrite) : parseCVText(text));
          } catch (error) {
            setNotice(error.message === 'signed-out' ? labels.signedOut : labels.aiFailed);
            setResult(parseCVText(text));
          } finally {
            setBusy(false);
          }
        }}>
          <label className="block text-sm font-medium">
            {labels.label}
            <textarea
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setResult(null);
                setNotice('');
              }}
              rows={7}
              className="mt-1 block w-full rounded-md border border-gray-300 p-2 text-sm"
            />
          </label>
          {supabase && (
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={rewrite} onChange={(event) => setRewrite(event.target.checked)} />
              {labels.rewrite}
            </label>
          )}
          <button type="submit" disabled={!text.trim() || busy} className={`${primary} mt-3`}>
            {busy ? labels.detecting : labels.detect}
          </button>
          {notice && <p role="status" className="mt-2 text-sm text-amber-700">{notice}</p>}
        </form>

        {result && (
          <section className="mt-4 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
            <h3 className="font-semibold">{labels.preview}</h3>
            {!hasFields && <p role="status" className="mt-2">{labels.empty}</p>}
            <dl className="mt-2 space-y-3 break-words">
              {['name', 'title', 'email', 'phone', 'summary', 'technical', 'soft', 'languages'].map(key =>
                scalarFields[key] && (
                  <div key={key}>
                    <dt className="font-medium">{labels[key === 'title' ? 'titleField' : key]}</dt>
                    <dd className="whitespace-pre-wrap">{scalarFields[key]}</dd>
                  </div>
                ))}
              {['experience', 'education'].map(key => fields[key] && (
                <div key={key}>
                  <dt className="font-medium">{labels[key]}</dt>
                  <dd>
                    <ul className="space-y-2">
                      {fields[key].map((entry, index) => (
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
            {result.unmatched.length > 0 && (
              <details className="mt-3">
                <summary className="cursor-pointer font-medium">{labels.unmatched}</summary>
                <p className="mt-1 whitespace-pre-wrap break-words">{result.unmatched.join('\n')}</p>
              </details>
            )}
          </section>
        )}

        {hasFields && <p className="mt-3 text-sm text-gray-600">{labels.notice}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className={secondary} onClick={() => dialog.current.close()}>{labels.close}</button>
          {hasFields && (
            <>
              <button type="button" className={secondary} onClick={() => apply(true)}>{labels.replace}</button>
              <button type="button" className={primary} onClick={() => apply(false)}>{labels.fill}</button>
            </>
          )}
        </div>
      </dialog>
    </>
  );
};

export default PasteCVImport;
