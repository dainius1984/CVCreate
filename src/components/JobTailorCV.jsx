import { useEffect, useId, useRef, useState } from 'react';
import { supabase } from '../lib/supabaseClient.js';
import { tailorCopy } from './tailor/tailorCopy.js';
import {
  AnalysisView, Card, CVView, MetaLine, NotesBox, PlanView, PreferencesForm, ReviewView,
} from './tailor/TailorViews.jsx';
import { buildReferenceCVs, MAX_REFERENCE_CVS, rankSavedCVs, suggestSavedCVs,
  DEFAULT_PREFERENCES, ENGINE_VERSION, MAX_AUTO_REVISIONS, STAGES, applyEdits, architectFindings, buildMasterProfile, candidateFacts,
  clearSession, confirmedFactsFromAnswers, defaultAcceptedEdits, loadSession, mergeRewrite, nextAfterReview,
  revisionFindings, saveSession, toEditorFields,
} from './tailor/tailorLogic.js';

// Four-agent CV tailoring workflow:
//   Job Intelligence Analyst -> Career Experience Architect -> (user approves plan)
//   -> Human CV Writer -> Critical Reviewer (up to two automatic writer revisions) -> Final CV.
// Each stage is one call to the tailor-cv Edge Function. The browser keeps the session (also in
// localStorage, so it survives a refresh) and passes each agent only the context it needs.

const PREFS_KEY = 'cvtailor:preferences';
const button = 'rounded-lg px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50';
const primary = `${button} bg-blue-600 text-white shadow-sm hover:bg-blue-700`;
const secondary = `${button} border border-gray-300 bg-white text-gray-800 hover:bg-gray-50`;
const storage = typeof window !== 'undefined' ? window.localStorage : null;

const loadPreferences = () => {
  try {
    return { ...DEFAULT_PREFERENCES, ...JSON.parse(storage?.getItem(PREFS_KEY) || '{}') };
  } catch {
    return DEFAULT_PREFERENCES;
  }
};

const newSession = () => ({
  sessionId: crypto.randomUUID(),
  stage: 'input',
  jobAd: '',
  mode: 'sandbox',
  sourceCVIds: [],
  sourceManual: false,
  profile: null,
  analysis: null,
  plan: null,
  cv: null,
  review: null,
  accepted: [],
  finalCV: null,
  autoRevisions: 0,
  answers: {},
  metas: {},
});

class StageFailure extends Error {
  constructor(message, retryable, meta) {
    super(message);
    this.retryable = retryable;
    this.meta = meta;
  }
}

async function callStage(stage, payload, sessionId, signal, outdatedMessage) {
  const { data, error } = await supabase.functions.invoke('tailor-cv', {
    body: { stage, sessionId, stageId: crypto.randomUUID(), ...payload },
    signal,
  });
  if (error) {
    const details = await error.context?.json?.().catch(() => null);
    if (details?.code === 'unknown_stage' || /unknown step/i.test(details?.error || '')) throw new StageFailure(outdatedMessage, false);
    throw new StageFailure(details?.error || error.message, details?.retryable ?? true, details?.meta);
  }
  if (!data?.data) throw new StageFailure('The AI returned no data.', true);
  // The Edge Function is deployed separately from the frontend: refuse mismatched versions.
  if (data.meta?.engineVersion !== ENGINE_VERSION) throw new StageFailure(outdatedMessage, false);
  return data;
}

const STAGE_TONE = { analysis: 'violet', architecture: 'blue', writing: 'gray', review: 'emerald', final: 'gray' };

export default function JobTailorCV({ language, cvData, onApply, masterProfile, userId, onSaveConfirmed, triggerClassName, icon = null, savedCVs = [] }) {
  const labels = tailorCopy[language] || tailorCopy.en;
  const dialog = useRef(null);
  const headingId = useId();
  const notesId = useId();
  const [session, setSession] = useState(() => (storage && loadSession(storage, userId)) || newSession());
  const [restored, setRestored] = useState(() => session.stage !== 'input');
  const [preferences, setPreferences] = useState(loadPreferences);
  const [showPreferences, setShowPreferences] = useState(false);
  const [notes, setNotes] = useState('');
  const [running, setRunning] = useState(null);
  const [error, setError] = useState(null);
  const [savedNotice, setSavedNotice] = useState('');
  const [library, setLibrary] = useState(null);
  const sessionRef = useRef(session);
  const runToken = useRef(0);
  const abortRef = useRef(null);

  const update = (patch) => setSession(previous => {
    const next = { ...previous, ...(typeof patch === 'function' ? patch(previous) : patch) };
    sessionRef.current = next;
    return next;
  });

  useEffect(() => {
    sessionRef.current = session;
    if (storage && (session.stage !== 'input' || session.jobAd)) saveSession(storage, userId, session);
  }, [session, userId]);

  useEffect(() => {
    try { storage?.setItem(PREFS_KEY, JSON.stringify(preferences)); } catch { /* ignore */ }
  }, [preferences]);

  const busy = Boolean(running);
  const s = session;
  const previewProfile = buildMasterProfile(masterProfile || {}, cvData);

  const goTo = (stage) => {
    setNotes('');
    setError(null);
    update({ stage });
  };

  // Run one workflow step; stale results (after cancel or restart) are ignored.
  const run = async (kind, step) => {
    if (running) return;
    const token = ++runToken.current;
    const controller = new AbortController();
    abortRef.current = controller;
    const isCurrent = () => runToken.current === token;
    setRunning({ kind });
    setError(null);
    setRestored(false);
    try {
      if (!supabase) throw new StageFailure(labels.unavailable, false);
      const { data: { session: auth } } = await supabase.auth.getSession();
      if (!auth) throw new StageFailure(labels.signedOut, false);
      await step({ signal: controller.signal, isCurrent, setPhase: phase => isCurrent() && setRunning(phase) });
      if (isCurrent()) setNotes('');
    } catch (caught) {
      if (!isCurrent() || controller.signal.aborted) return;
      setError({
        message: caught.message,
        meta: caught.meta,
        retry: caught.retryable === false ? null : () => run(kind, step),
      });
    } finally {
      if (isCurrent()) {
        setRunning(null);
        abortRef.current = null;
      }
    }
  };

  const cancel = () => {
    runToken.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(null);
  };

  const restart = () => {
    cancel();
    if (storage) clearSession(storage, userId);
    setNotes('');
    setError(null);
    setRestored(false);
    update(newSession());
  };

  const recordMeta = (key, meta) => update(previous => ({ metas: { ...previous.metas, [key]: meta } }));

  // ---- Stage actions -------------------------------------------------------------------------

  const analyse = (instructions = '') => run('analyze', async ({ signal, isCurrent }) => {
    const current = sessionRef.current;
    const profile = buildMasterProfile(masterProfile || {}, cvData);
    const ids = (current.sourceCVIds || []).slice(0, MAX_REFERENCE_CVS);
    if (ids.length) {
      const { data: rows, error: loadError } = await supabase.from('cvs').select('id, title, position_name, cv_data').in('id', ids);
      if (loadError) throw new StageFailure(labels.sourceLoadFailed, true);
      profile.referenceCVs = buildReferenceCVs(ids.map(id => rows.find(row => row.id === id)).filter(Boolean));
    }
    const { data, meta } = await callStage('analyze', { jobAd: current.jobAd, instructions }, current.sessionId, signal, labels.outdatedFunction);
    if (!isCurrent()) return;
    recordMeta('analyze', meta);
    update({ profile, analysis: data, plan: null, cv: null, review: null, finalCV: null, answers: {}, stage: 'analysis' });
  });

  const answersList = (current) => (current.plan?.employers || []).flatMap(employer => employer.questions
    .filter(question => current.answers[question.questionId]?.text?.trim())
    .map(question => ({ employerId: employer.employerId, questionId: question.questionId, question: question.question, answer: current.answers[question.questionId].text.trim() })));

  const architect = ({ instructions = '', findings = [] } = {}) => run('architect', async ({ signal, isCurrent }) => {
    const current = sessionRef.current;
    const answers = answersList(current);
    const revising = current.plan && (instructions || answers.length || findings.length);
    const { data, meta } = await callStage('architect', {
      analysis: current.analysis,
      profile: current.profile,
      mode: current.mode,
      preferences,
      instructions,
      answers,
      findings,
      previousPlan: revising ? current.plan : undefined,
    }, current.sessionId, signal, labels.outdatedFunction);
    if (!isCurrent()) return;
    recordMeta('architect', meta);
    update({ plan: data, cv: null, review: null, finalCV: null, stage: 'architecture' });
  });

  const writePayload = (current) => ({
    plan: current.plan,
    profile: current.profile,
    analysis: current.analysis,
    candidate: candidateFacts(current.profile),
    mode: current.mode,
    preferences,
  });

  const write = ({ instructions = '', findings = [], revise = false } = {}) => run('write', async ({ signal, isCurrent }) => {
    const current = sessionRef.current;
    const { data, meta } = await callStage('write', {
      ...writePayload(current),
      instructions,
      findings,
      previousCV: revise ? current.cv : undefined,
    }, current.sessionId, signal, labels.outdatedFunction);
    if (!isCurrent()) return;
    recordMeta('write', meta);
    update({ cv: data, review: null, finalCV: null, autoRevisions: 0, stage: 'writing' });
  });

  const rewrite = (target, action) => run('rewrite', async ({ signal, isCurrent }) => {
    const current = sessionRef.current;
    const { data, meta } = await callStage('rewrite', {
      ...writePayload(current), cv: current.cv, target, action: notes.trim() ? 'custom' : action, instructions: notes.trim(),
    }, current.sessionId, signal, labels.outdatedFunction);
    if (!isCurrent()) return;
    recordMeta('rewrite', meta);
    update(previous => ({ cv: mergeRewrite(previous.cv, target, data), review: null, finalCV: null }));
  });

  // Review, then let the writer revise automatically (at most MAX_AUTO_REVISIONS times).
  const review = () => run('review', async ({ signal, isCurrent, setPhase }) => {
    let current = sessionRef.current;
    let autoRevisions = current.autoRevisions;
    for (;;) {
      setPhase({ kind: 'review' });
      const { data, meta } = await callStage('review', {
        jobAd: current.jobAd, analysis: current.analysis, profile: current.profile, plan: current.plan,
        cv: current.cv, mode: current.mode, preferences,
      }, current.sessionId, signal, labels.outdatedFunction);
      if (!isCurrent()) return;
      recordMeta('review', meta);
      update({ review: data, accepted: [...defaultAcceptedEdits(data)], autoRevisions, stage: 'review' });
      if (nextAfterReview(data, autoRevisions) !== 'auto_revise') return;

      autoRevisions++;
      setPhase({ kind: 'revise', n: autoRevisions });
      const written = await callStage('write', {
        ...writePayload(current), previousCV: current.cv, findings: revisionFindings(data),
      }, current.sessionId, signal, labels.outdatedFunction);
      if (!isCurrent()) return;
      recordMeta('write', written.meta);
      update({ cv: written.data, autoRevisions });
      current = sessionRef.current;
    }
  });

  const toFinal = () => {
    const accepted = new Set(s.accepted);
    const { cv } = applyEdits(s.cv, s.review.edits, accepted);
    update({ finalCV: cv, stage: 'final' });
  };

  const libraryItems = library || savedCVs;
  const ranking = s.stage === 'input' ? rankSavedCVs(s.jobAd, libraryItems) : [];
  const scoreOf = (id) => ranking.find(item => item.id === id)?.score || 0;
  const suggestedIds = s.stage === 'input' ? suggestSavedCVs(s.jobAd, libraryItems) : [];
  const toggleSource = (id) => update(previous => {
    const ids = previous.sourceCVIds || [];
    return { sourceManual: true, sourceCVIds: ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id] };
  });

  // Saved CVs with their technical skills and job ads, for the picker and the suggestions.
  const loadLibrary = async () => {
    if (!supabase || !userId) return;
    const { data, error: loadError } = await supabase.from('cvs')
      .select('id, title, position_name, job_description, updated_at, created_at, technical:cv_data->skills->>technical, headline:cv_data->>title')
      .eq('user_id', userId).order('updated_at', { ascending: false });
    if (!loadError && data) setLibrary(data);
  };

  const suggestionKey = suggestedIds.join(',');
  useEffect(() => {
    if (s.stage !== 'input' || s.sourceManual) return undefined;
    const timer = setTimeout(() => {
      const ids = suggestionKey ? suggestionKey.split(',') : [];
      if (ids.join(',') !== (sessionRef.current.sourceCVIds || []).join(',')) update({ sourceCVIds: ids });
    }, 400);
    return () => clearTimeout(timer);
  }, [suggestionKey, s.stage, s.sourceManual]);

  const apply = (saveToLibrary = false) => {
    const saveMeta = saveToLibrary ? { positionName: s.analysis?.targetRole || '', jobUrl: '', jobDescription: s.jobAd } : null;
    onApply(toEditorFields(s.finalCV, s.mode), saveMeta);
    if (storage) clearSession(storage, userId);
    update(newSession());
    dialog.current.close();
  };

  const saveAnswers = async () => {
    const facts = confirmedFactsFromAnswers(s.plan, s.answers);
    if (!facts.length || !onSaveConfirmed) return;
    const message = await onSaveConfirmed(facts);
    setSavedNotice(message || labels.saved);
  };

  // ---- Rendering -----------------------------------------------------------------------------

  const available = {
    analysis: Boolean(s.analysis), architecture: Boolean(s.plan), writing: Boolean(s.cv), review: Boolean(s.review), final: Boolean(s.finalCV),
  };
  const currentIndex = STAGES.indexOf(s.stage);
  const workingText = running && (running.kind === 'revise'
    ? labels.working.revise(running.n, MAX_AUTO_REVISIONS)
    : labels.working[running.kind]);
  const canStart = s.jobAd.trim() && (s.mode === 'sandbox' || previewProfile.employers.length > 0);
  const answersToSave = s.mode === 'real' && confirmedFactsFromAnswers(s.plan, s.answers).length > 0;
  const notesBox = (label = labels.notes) => <NotesBox id={notesId} label={label} value={notes} onChange={setNotes} disabled={busy} />;

  return (
    <>
      <button type="button" className={triggerClassName || primary} onClick={() => { loadLibrary(); dialog.current.showModal(); }}>{icon}{labels.open}</button>
      <dialog
        ref={dialog}
        aria-labelledby={headingId}
        onCancel={event => { if (busy) event.preventDefault(); }}
        className="m-auto max-h-[94vh] w-[calc(100%-2rem)] max-w-4xl overflow-hidden rounded-2xl bg-white p-0 text-gray-800 shadow-2xl backdrop:bg-black/50"
      >
        <div className="flex max-h-[94vh] flex-col">
          <header className="border-b border-gray-200 bg-gradient-to-r from-violet-50 via-blue-50 to-emerald-50 px-5 pb-3 pt-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id={headingId} className="flex flex-wrap items-center gap-2 text-xl font-semibold">
                  {labels.title}
                  {s.mode === 'sandbox' && <span className="rounded-full bg-fuchsia-600 px-2 py-0.5 text-xs font-bold text-white">{labels.modeSandbox}</span>}
                </h2>
                <p className="mt-1 text-sm text-gray-600">{labels.intro}</p>
              </div>
              <button type="button" aria-label={labels.close} disabled={busy} onClick={() => dialog.current.close()}
                className="rounded-full p-1.5 text-gray-500 hover:bg-white disabled:opacity-40">✕</button>
            </div>
            <ol className="mt-3 flex flex-wrap gap-1">
              {STAGES.map((stage, index) => {
                const isCurrent = stage === s.stage;
                const enabled = available[stage] && !busy && !isCurrent;
                return (
                  <li key={stage} className="flex-1">
                    <button
                      type="button"
                      disabled={!enabled}
                      aria-current={isCurrent ? 'step' : undefined}
                      onClick={() => goTo(stage)}
                      className={`w-full rounded-lg px-2 py-1.5 text-left text-xs transition ${isCurrent ? 'bg-white font-semibold shadow ring-2 ring-blue-500'
                        : available[stage] ? 'bg-white/70 hover:bg-white' : 'text-gray-400'}`}
                    >
                      <span className={`mr-1 inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${available[stage] && index < currentIndex ? 'bg-blue-600 text-white' : isCurrent ? 'bg-blue-100 text-blue-700' : 'bg-gray-100'}`}>
                        {available[stage] && index < currentIndex ? '✓' : index + 1}
                      </span>
                      {labels.stages[stage]}
                    </button>
                  </li>
                );
              })}
            </ol>
          </header>

          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
            {restored && <p className="rounded-lg bg-blue-50 p-2 text-blue-900">{labels.restored}</p>}

            {s.stage === 'input' && (
              <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (canStart) analyse(); }}>
                <p className="text-gray-600">{labels.profileSummary(previewProfile.employers.length)}</p>
                <label className="block text-sm font-medium">
                  {labels.jobAd}
                  <textarea value={s.jobAd} onChange={event => update({ jobAd: event.target.value })} rows={10} maxLength={20000} disabled={busy}
                    className="mt-1 block w-full rounded-lg border border-gray-300 p-2 text-sm" />
                </label>
                <fieldset className="rounded-lg border border-gray-200 p-3" disabled={busy}>
                  <legend className="px-1 text-sm font-medium">{labels.sourceCVs}</legend>
                  <p className="mb-2 text-xs text-gray-600">{labels.sourceCVsHint(MAX_REFERENCE_CVS)}</p>
                  {suggestedIds.length > 0 && (
                    <p className="mb-2 flex flex-wrap items-center gap-2 text-xs text-sky-800">
                      {!s.sourceManual ? labels.sourceAuto : (
                        <button type="button" className="font-medium underline" onClick={() => update({ sourceManual: false, sourceCVIds: suggestedIds })}>{labels.sourceReset}</button>
                      )}
                    </p>
                  )}
                  {libraryItems.length === 0 ? (
                    <p className="text-xs text-gray-500">{labels.sourceCVsEmpty}</p>
                  ) : (
                    <ul className="max-h-72 space-y-1 overflow-y-auto">
                      {[...libraryItems].sort((a, b) => scoreOf(b.id) - scoreOf(a.id)).map(item => {
                        const selected = (s.sourceCVIds || []).includes(item.id);
                        const full = !selected && (s.sourceCVIds || []).length >= MAX_REFERENCE_CVS;
                        return (
                          <li key={item.id}>
                            <label className={`flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 ${selected ? 'bg-blue-50' : 'hover:bg-gray-50'} ${full ? 'cursor-not-allowed opacity-50' : ''}`}>
                              <input type="checkbox" className="mt-1 accent-blue-600" checked={selected} disabled={full} onChange={() => toggleSource(item.id)} />
                              <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-center gap-2">
                                  <span className="truncate font-medium">{item.position_name || item.title || labels.untitledCV}</span>
                                  {suggestedIds.includes(item.id) && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">★ {labels.suggested}</span>}
                                  {scoreOf(item.id) > 0 && <span className="text-[11px] text-gray-500">{labels.match(scoreOf(item.id))}</span>}
                                </span>
                                {item.technical && <span className="mt-0.5 block truncate text-xs text-gray-500" title={item.technical}>{item.technical}</span>}
                              </span>
                              <span className="shrink-0 text-xs text-gray-500">{new Date(item.updated_at || item.created_at).toLocaleDateString()}</span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </fieldset>
                <div className="rounded-lg border border-gray-200">
                  <button type="button" className="flex w-full items-center justify-between px-3 py-2 text-left font-medium" aria-expanded={showPreferences}
                    onClick={() => setShowPreferences(open => !open)}>
                    {labels.preferences}
                    <span aria-hidden="true">{showPreferences ? '▴' : '▾'}</span>
                  </button>
                  {showPreferences && <div className="border-t border-gray-200 p-3"><PreferencesForm prefs={preferences} onChange={setPreferences} labels={labels} /></div>}
                </div>
                <div className="flex justify-end">
                  <button type="submit" disabled={!canStart || busy} className={primary}>{labels.start} →</button>
                </div>
              </form>
            )}

            {s.stage === 'analysis' && s.analysis && (
              <>
                <Card tone={STAGE_TONE.analysis} title={labels.agents.analyst}>
                  <AnalysisView analysis={s.analysis} labels={labels} />
                  <MetaLine meta={s.metas.analyze} labels={labels} />
                </Card>
                {notesBox()}
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" className={secondary} disabled={busy || !notes.trim()} onClick={() => analyse(notes.trim())}>{labels.rerun}</button>
                  <button type="button" className={primary} disabled={busy} onClick={() => architect()}>{labels.continueToPlan} →</button>
                </div>
              </>
            )}

            {s.stage === 'architecture' && s.plan && (
              <>
                <Card tone={STAGE_TONE.architecture} title={labels.agents.architect}>
                  {s.plan.message && <p className="mb-3 rounded-lg bg-white/70 p-2 italic">{s.plan.message}</p>}
                  <PlanView
                    plan={s.plan}
                    labels={labels}
                    mode={s.mode}
                    answers={s.answers}
                    disabled={busy}
                    onAnswer={(questionId, value) => update(previous => ({ answers: { ...previous.answers, [questionId]: value } }))}
                    onPlanChange={plan => update({ plan, cv: null, review: null, finalCV: null })}
                    referenceCVs={s.profile?.referenceCVs || []}
                  />
                  <MetaLine meta={s.metas.architect} labels={labels} />
                </Card>
                {notesBox()}
                {savedNotice && <p role="status" className="text-emerald-700">{savedNotice}</p>}
                <div className="flex flex-wrap justify-end gap-2">
                  {answersToSave && <button type="button" className={secondary} disabled={busy} onClick={saveAnswers}>{labels.saveAnswers}</button>}
                  <button type="button" className={secondary} disabled={busy || (!notes.trim() && !answersList(s).length)}
                    onClick={() => architect({ instructions: notes.trim() })}>{labels.reviseWithAnswers}</button>
                  <button type="button" className={primary} disabled={busy} onClick={() => write()}>{labels.approvePlan} →</button>
                </div>
              </>
            )}

            {s.stage === 'writing' && s.cv && (
              <>
                <Card tone={STAGE_TONE.writing} title={labels.agents.writer}>
                  {s.cv.message && <p className="mb-3 rounded-lg bg-white p-2 italic">{s.cv.message}</p>}
                  <CVView cv={s.cv} labels={labels} onRewrite={rewrite} disabled={busy} simulation={s.mode === 'sandbox'} />
                  <MetaLine meta={s.metas.rewrite || s.metas.write} labels={labels} />
                </Card>
                {notesBox()}
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" className={secondary} disabled={busy || !notes.trim()} onClick={() => write({ instructions: notes.trim(), revise: true })}>{labels.rewriteAll}</button>
                  <button type="button" className={primary} disabled={busy} onClick={review}>{labels.runReview} →</button>
                </div>
              </>
            )}

            {s.stage === 'review' && s.review && (
              <>
                <Card tone={STAGE_TONE.review} title={labels.agents.reviewer}>
                  {s.review.message && <p className="mb-3 rounded-lg bg-white/70 p-2 italic">{s.review.message}</p>}
                  <ReviewView
                    review={s.review}
                    labels={labels}
                    autoRevisions={s.autoRevisions}
                    requirements={s.analysis?.requirements}
                    disabled={busy}
                    accepted={new Set(s.accepted)}
                    onToggle={editId => update(previous => ({
                      accepted: previous.accepted.includes(editId) ? previous.accepted.filter(id => id !== editId) : [...previous.accepted, editId],
                    }))}
                  />
                  <MetaLine meta={s.metas.review} labels={labels} />
                </Card>
                {notesBox()}
                <div className="flex flex-wrap justify-end gap-2">
                  {architectFindings(s.review).length > 0 && (
                    <button type="button" className={secondary} disabled={busy}
                      onClick={() => architect({ instructions: notes.trim(), findings: architectFindings(s.review) })}>{labels.sendToArchitect}</button>
                  )}
                  <button type="button" className={secondary} disabled={busy}
                    onClick={() => write({ instructions: notes.trim(), findings: revisionFindings(s.review), revise: true })}>{labels.sendToWriter}</button>
                  <button type="button" className={s.review.verdict === 'APPROVED' ? primary : secondary} disabled={busy} onClick={toFinal}>
                    {s.review.verdict === 'APPROVED' ? labels.toFinal : labels.toFinalAnyway} →
                  </button>
                </div>
              </>
            )}

            {s.stage === 'final' && s.finalCV && (
              <>
                <Card tone={STAGE_TONE.final} title={labels.stages.final}>
                  <CVView cv={s.finalCV} labels={labels} simulation={s.mode === 'sandbox'} />
                </Card>
                <p className="text-gray-600">{labels.applyNotice}</p>
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" className={secondary} onClick={() => goTo('review')}>← {labels.back}</button>
                  <button type="button" className={secondary} onClick={() => apply(false)}>✓ {labels.apply}</button>
                  {userId && <button type="button" className={`${button} bg-emerald-600 text-white shadow-sm hover:bg-emerald-700`} onClick={() => apply(true)}>💾 {labels.applyAndSave}</button>}
                </div>
              </>
            )}

            {busy && (
              <section aria-live="polite" className="rounded-xl border border-blue-200 bg-blue-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="flex items-center gap-2 font-medium text-blue-800">
                    <span className="h-2.5 w-2.5 rounded-full bg-blue-600 motion-safe:animate-ping" />
                    {workingText}
                  </p>
                  <button type="button" className={secondary} onClick={cancel}>{labels.cancel}</button>
                </div>
                <div className="mt-4 space-y-2 motion-safe:animate-pulse">
                  {[90, 70, 82, 55].map(width => <div key={width} className="h-3 rounded bg-white" style={{ width: `${width}%` }} />)}
                </div>
              </section>
            )}

            {error && (
              <div role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span><span className="font-semibold">{labels.failed}:</span> {error.message}</span>
                  {error.retry && <button type="button" className={secondary} onClick={error.retry}>{labels.retry}</button>}
                </div>
                {error.meta && <MetaLine meta={error.meta} labels={labels} />}
              </div>
            )}
          </div>

          {(s.stage !== 'input' || error) && (
            <footer className="flex justify-between border-t border-gray-200 px-5 py-3">
              <button type="button" className={secondary} disabled={busy} onClick={restart}>{labels.restart}</button>
              <button type="button" className={secondary} disabled={busy} onClick={() => dialog.current.close()}>{labels.close}</button>
            </footer>
          )}
        </div>
      </dialog>
    </>
  );
}
