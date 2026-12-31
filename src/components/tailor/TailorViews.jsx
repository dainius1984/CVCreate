// Presentational pieces of the CV tailoring dialog.
import { blockSources } from './tailorLogic.js';

const fieldLabel = 'text-xs font-semibold uppercase tracking-wide text-gray-500';
const inputClass = 'mt-1 block w-full rounded-lg border border-gray-300 p-2 text-sm';

const EVIDENCE_STYLE = {
  confirmed: 'bg-emerald-100 text-emerald-800',
  interpretation: 'bg-sky-100 text-sky-800',
  assumption: 'bg-amber-100 text-amber-800',
  fictional: 'bg-fuchsia-100 text-fuchsia-800',
};

export const Pill = ({ className = 'bg-gray-100 text-gray-700', children }) => (
  <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${className}`}>{children}</span>
);

export const Field = ({ label, children }) => (
  <div>
    <p className={fieldLabel}>{label}</p>
    <div className="mt-0.5">{children}</div>
  </div>
);

const Chips = ({ items }) => items?.length > 0 && (
  <ul className="mt-1 flex flex-wrap gap-1.5">
    {items.map((item, index) => <li key={index} className="rounded-full bg-white px-2.5 py-0.5 text-xs ring-1 ring-gray-200">{item}</li>)}
  </ul>
);

const Bullets = ({ items, className = '' }) => items?.length > 0 && (
  <ul className={`list-disc space-y-0.5 pl-5 ${className}`}>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
);

export const MetaLine = ({ meta, labels }) => meta && (
  <div className="mt-3 text-[11px] text-gray-500">
    <p>{labels.meta(meta)}</p>
    {meta.validationNotes?.length > 0 && <p>{labels.validationNotes}: {meta.validationNotes.join(' ')}</p>}
  </div>
);

export const Card = ({ tone = 'gray', title, aside, children }) => {
  const tones = {
    violet: 'border-violet-200 bg-violet-50',
    blue: 'border-blue-200 bg-blue-50',
    emerald: 'border-emerald-200 bg-emerald-50',
    amber: 'border-amber-200 bg-amber-50',
    gray: 'border-gray-200 bg-gray-50',
  };
  return (
    <section className={`rounded-xl border p-4 text-sm text-gray-800 ${tones[tone]}`}>
      {(title || aside) && (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h3 className="font-semibold">{title}</h3>}
          {aside}
        </header>
      )}
      {children}
    </section>
  );
};

export const NotesBox = ({ id, label, value, onChange, disabled, rows = 2 }) => (
  <div>
    <label htmlFor={id} className="block text-sm font-medium">{label}</label>
    <textarea id={id} value={value} onChange={event => onChange(event.target.value)} rows={rows} disabled={disabled} className={inputClass} />
  </div>
);

// ------------------------------------------------------------------------------------------------
// Writing preferences
// ------------------------------------------------------------------------------------------------

export function PreferencesForm({ prefs, onChange, labels }) {
  const p = labels.prefs;
  const select = (key, options) => (
    <label className="text-xs font-medium text-gray-700">
      {p[key]}
      <select value={prefs[key]} onChange={event => onChange({ ...prefs, [key]: event.target.value })} className={inputClass}>
        {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="text-xs font-medium text-gray-700">
        {p.cvLanguage}
        <input list="cv-languages" value={prefs.cvLanguage} maxLength={40} onChange={event => onChange({ ...prefs, cvLanguage: event.target.value })} className={inputClass} />
        <datalist id="cv-languages">{['English', 'Polish', 'German', 'French', 'Spanish', 'Dutch'].map(name => <option key={name} value={name} />)}</datalist>
      </label>
      {select('englishVariant', [['british', p.british], ['american', p.american]])}
      {select('tone', Object.entries(p.tones))}
      {select('length', [['concise', p.concise], ['standard', p.standard], ['detailed', p.detailed]])}
      {select('technicalDetail', [['low', p.low], ['medium', p.medium], ['high', p.high]])}
      {select('businessEmphasis', [['low', p.low], ['balanced', p.balanced], ['high', p.high]])}
      {select('detailPerRole', [['light', p.light], ['standard', p.standard], ['rich', p.rich]])}
      {select('summaryLength', [['short', p.short], ['standard', p.standard], ['long', p.long]])}
      {select('keywordStrength', [['light', p.light], ['balanced', p.balanced], ['strong', p.strong]])}
      <label className="text-xs font-medium text-gray-700 sm:col-span-3">
        {p.qualityThreshold}: {prefs.qualityThreshold}
        <input type="range" min={50} max={95} step={5} value={prefs.qualityThreshold}
          onChange={event => onChange({ ...prefs, qualityThreshold: Number(event.target.value) })} className="mt-1 block w-full accent-blue-600" />
      </label>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
// Stage 1: job analysis
// ------------------------------------------------------------------------------------------------

export function AnalysisView({ analysis, labels }) {
  const byPriority = (priority) => analysis.requirements.filter(item => item.priority === priority);
  const requirementList = (items) => (
    <ul className="mt-1 space-y-1">
      {items.map(item => (
        <li key={item.id} className="flex gap-2">
          <span className="shrink-0 font-mono text-xs text-gray-400">{item.id}</span>
          <span>{item.description} <span className="text-xs text-gray-500">({item.category}{item.depth !== 'not_applicable' ? `, ${item.depth.replace('_', ' ')}` : ''})</span></span>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={labels.detectedRole}><p className="font-semibold">{analysis.targetRole}</p></Field>
        <Field label={labels.seniority}><p className="capitalize">{analysis.seniority}</p></Field>
        <Field label={labels.families}><p>{[analysis.roleFamilies.primary, ...analysis.roleFamilies.secondary].filter(Boolean).join(' · ')}</p></Field>
      </div>
      <Field label={labels.industry}><p>{[analysis.industry, analysis.businessContext].filter(Boolean).join('. ')}</p></Field>
      <Field label={labels.purpose}><p>{analysis.rolePurpose}</p></Field>
      {byPriority('mandatory').length > 0 && <Field label={labels.mandatory}>{requirementList(byPriority('mandatory'))}</Field>}
      {byPriority('preferred').length > 0 && <Field label={labels.preferred}>{requirementList(byPriority('preferred'))}</Field>}
      {byPriority('implicit').length > 0 && <Field label={labels.implicit}>{requirementList(byPriority('implicit'))}</Field>}
      {analysis.technologies.length > 0 && <Field label={labels.technologies}><Chips items={analysis.technologies.map(item => `${item.name} · ${item.depth.replace('_', ' ')}`)} /></Field>}
      {analysis.businessProcesses.length > 0 && <Field label={labels.processes}><Chips items={analysis.businessProcesses} /></Field>}
      {analysis.mandatoryEligibilityCriteria.length > 0 && <Field label={labels.eligibility}><Bullets items={analysis.mandatoryEligibilityCriteria} /></Field>}
      {analysis.atsKeywords.length > 0 && <Field label={labels.keywords}><Chips items={analysis.atsKeywords.map(item => item.term)} /></Field>}
      {analysis.suspiciousInstructions.length > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">
          <p className="font-semibold">{labels.suspicious}</p>
          <Bullets items={analysis.suspiciousInstructions} />
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
// Stage 2: career architecture (editable)
// ------------------------------------------------------------------------------------------------

export function PlanView({ plan, labels, mode, answers, onAnswer, onPlanChange, disabled, referenceCVs = [] }) {
  const updateBlock = (employerId, blockId, patch) => onPlanChange({
    ...plan,
    employers: plan.employers.map(employer => employer.employerId !== employerId ? employer : {
      ...employer,
      blocks: employer.blocks.map(block => block.blockId === blockId ? { ...block, ...patch } : block),
    }),
  });
  const removeBlock = (employerId, blockId) => onPlanChange({
    ...plan,
    employers: plan.employers.map(employer => employer.employerId !== employerId ? employer : {
      ...employer, blocks: employer.blocks.filter(block => block.blockId !== blockId),
    }),
  });
  const updateTitle = (employerId, actualJobTitle) => onPlanChange({
    ...plan,
    employers: plan.employers.map(employer => employer.employerId === employerId ? { ...employer, actualJobTitle, titleStatus: 'confirmed' } : employer),
  });

  return (
    <div className="space-y-3">
      <Field label={labels.narrative}><p>{plan.careerNarrative}</p></Field>
      {plan.employers.map(employer => (
        <article key={employer.employerId} className="rounded-lg bg-white p-3 ring-1 ring-gray-200">
          <header className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="min-w-0">
              <input
                aria-label={`${employer.company}: job title`}
                value={employer.actualJobTitle}
                disabled={disabled}
                onChange={event => updateTitle(employer.employerId, event.target.value)}
                className="w-full rounded border border-transparent bg-transparent px-1 font-semibold hover:border-gray-300 focus:border-blue-400"
              />
              <p className="px-1 text-xs text-gray-500">{[employer.company, employer.cityState, employer.dates].filter(Boolean).join(' · ')}</p>
            </div>
            <Pill className={employer.titleStatus === 'confirmed' ? 'bg-emerald-100 text-emerald-800' : employer.titleStatus === 'fictional' ? 'bg-fuchsia-100 text-fuchsia-800' : 'bg-amber-100 text-amber-800'}>
              {labels.titleStatus[employer.titleStatus]}
            </Pill>
          </header>
          <p className="mt-2 text-xs text-gray-600"><span className="font-semibold">{labels.stage}:</span> {employer.careerStage} · <span className="font-semibold">{labels.identity}:</span> {employer.identity}</p>
          {employer.industryContext && <p className="text-xs text-gray-600">{employer.industryContext}</p>}

          <div className="mt-2 space-y-2">
            {employer.blocks.map(block => (
              <div key={block.blockId} className="rounded-md border border-gray-200 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{block.projectType || labels.block} <span className="font-mono text-xs text-gray-400">{block.blockId}</span></p>
                  <div className="flex flex-wrap gap-1">
                    <Pill className={EVIDENCE_STYLE[block.evidenceStatus]}>{labels.evidence[block.evidenceStatus]}</Pill>
                    {referenceCVs.length > 0 && (blockSources(block, referenceCVs).length
                      ? blockSources(block, referenceCVs).map(name => <Pill key={name} className="bg-sky-100 text-sky-800">📄 {labels.sourceFrom(name)}</Pill>)
                      : <Pill className="bg-gray-100 text-gray-600">✎ {labels.sourceNew}</Pill>)}
                    <Pill>{labels.ownership}: {block.ownership}</Pill>
                    <Pill>{block.confidence}</Pill>
                  </div>
                </div>
                {block.projectContext && <p className="mt-1"><span className="font-semibold">{labels.context}:</span> {block.projectContext}</p>}
                {block.businessProblem && <p><span className="font-semibold">{labels.problem}:</span> {block.businessProblem}</p>}
                {block.technicalEnvironment.length > 0 && <p><span className="font-semibold">{labels.environment}:</span> {block.technicalEnvironment.join(', ')}</p>}
                {block.responsibilities.length > 0 && <div className="mt-1"><p className="font-semibold">{labels.responsibilities}</p><Bullets items={block.responsibilities} /></div>}
                <label className="mt-1 block font-semibold">
                  {labels.activities}
                  <textarea
                    value={block.activities.join('\n')}
                    disabled={disabled}
                    rows={Math.min(6, Math.max(2, block.activities.length))}
                    onChange={event => updateBlock(employer.employerId, block.blockId, { activities: event.target.value.split('\n') })}
                    onBlur={event => updateBlock(employer.employerId, block.blockId, { activities: event.target.value.split('\n').map(line => line.trim()).filter(Boolean) })}
                    className={`${inputClass} font-normal`}
                  />
                </label>
                {block.deliverables.length > 0 && <p className="mt-1"><span className="font-semibold">{labels.deliverables}:</span> {block.deliverables.join('; ')}</p>}
                {block.outcomes.length > 0 && <p><span className="font-semibold">{labels.outcomes}:</span> {block.outcomes.join('; ')}</p>}
                {block.requirementIds.length > 0 && <p className="text-xs text-gray-500">{labels.supports}: {block.requirementIds.join(', ')}</p>}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  {mode === 'real' && block.evidenceStatus !== 'confirmed' ? (
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" disabled={disabled} className="accent-emerald-600"
                        onChange={event => event.target.checked && updateBlock(employer.employerId, block.blockId, {
                          evidenceStatus: 'confirmed', confidence: 'high', sourceRefs: [...block.sourceRefs, 'user.confirmedInPlan'],
                        })} />
                      {labels.confirmBlock}
                    </label>
                  ) : <span />}
                  <button type="button" disabled={disabled} className="text-red-700 hover:underline" onClick={() => removeBlock(employer.employerId, block.blockId)}>{labels.removeBlock}</button>
                </div>
              </div>
            ))}
          </div>

          {employer.questions.length > 0 && (
            <div className="mt-3 rounded-md bg-amber-50 p-2.5">
              <p className="font-semibold text-amber-900">{labels.questions}</p>
              {employer.questions.map(question => (
                <div key={question.questionId} className="mt-2">
                  <p>{question.question} <span className="text-xs text-gray-500">({question.why})</span></p>
                  <input
                    aria-label={`${labels.answer}: ${question.question}`}
                    value={answers[question.questionId]?.text || ''}
                    disabled={disabled}
                    onChange={event => onAnswer(question.questionId, { ...answers[question.questionId], text: event.target.value })}
                    placeholder={labels.answer}
                    className={inputClass}
                  />
                  {mode === 'real' && (
                    <label className="mt-1 flex items-center gap-1.5 text-xs">
                      <input type="checkbox" disabled={disabled} checked={Boolean(answers[question.questionId]?.save)} className="accent-blue-600"
                        onChange={event => onAnswer(question.questionId, { ...answers[question.questionId], save: event.target.checked })} />
                      {labels.saveAnswer}
                    </label>
                  )}
                </div>
              ))}
            </div>
          )}
        </article>
      ))}
      {plan.gaps.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="font-semibold text-amber-900">{labels.gaps}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {plan.gaps.map(gap => (
              <li key={gap.requirementId}>
                <span className="font-mono text-xs text-gray-500">{gap.requirementId}</span> {gap.description}
                {gap.mandatory && <Pill className="ml-1 bg-red-100 text-red-800">{labels.mandatoryGap}</Pill>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
// Stage 3: CV (with targeted rewrite controls)
// ------------------------------------------------------------------------------------------------

function ImproveMenu({ labels, disabled, onPick, label }) {
  return (
    <select
      aria-label={`${labels.improve} ${label}`}
      value=""
      disabled={disabled}
      onChange={event => { if (event.target.value) onPick(event.target.value); }}
      className="rounded-md border border-gray-300 bg-white px-1.5 py-0.5 text-xs text-gray-700"
    >
      <option value="">{labels.improve}</option>
      {Object.entries(labels.actions).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>
  );
}

export function CVView({ cv, labels, onRewrite, disabled, simulation }) {
  const editable = Boolean(onRewrite);
  return (
    <div className="space-y-3">
      {simulation && <p className="rounded-md bg-fuchsia-100 px-3 py-1.5 text-center text-xs font-bold tracking-wide text-fuchsia-900">{labels.simulationBadge}</p>}
      <p className="text-base font-semibold">{cv.title}</p>
      <div>
        <div className="flex items-center justify-between gap-2">
          <p className={fieldLabel}>{labels.summary}</p>
          {editable && <ImproveMenu labels={labels} disabled={disabled} label={labels.summary} onPick={action => onRewrite({ kind: 'summary' }, action)} />}
        </div>
        <p className="mt-0.5">{cv.summary}</p>
      </div>
      <div>
        <p className={fieldLabel}>{labels.experience}</p>
        <ul className="mt-1 space-y-2">
          {cv.experience.map(entry => (
            <li key={entry.employerId} className="rounded-lg bg-white p-3 ring-1 ring-gray-200">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{[entry.jobTitle, entry.focus].filter(Boolean).join(', ')}</p>
                  <p className="text-xs text-gray-500">{[entry.company, entry.cityState, entry.dates].filter(Boolean).join(' · ')}</p>
                </div>
                {editable && <ImproveMenu labels={labels} disabled={disabled} label={entry.company} onPick={action => onRewrite({ kind: 'employer', employerId: entry.employerId }, action)} />}
              </div>
              <ul className="mt-1.5 space-y-1">
                {entry.bullets.map((bullet, index) => (
                  <li key={index} className="group flex items-start gap-2">
                    <span aria-hidden="true" className="mt-0.5 text-gray-400">•</span>
                    <span className="flex-1">{bullet.text}</span>
                    {editable && (
                      <span className="opacity-60 group-hover:opacity-100 group-focus-within:opacity-100">
                        <ImproveMenu labels={labels} disabled={disabled} label={`${entry.company} ${index + 1}`}
                          onPick={action => onRewrite({ kind: 'bullet', employerId: entry.employerId, bulletIndex: index, text: bullet.text }, action)} />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <div className="flex items-center justify-between gap-2">
          <p className={fieldLabel}>{labels.skills}</p>
          {editable && <ImproveMenu labels={labels} disabled={disabled} label={labels.skills} onPick={action => onRewrite({ kind: 'skills' }, action)} />}
        </div>
        <div className="mt-1 space-y-1.5">
          {[['technicalSkills', labels.technicalSkills], ['softSkills', labels.softSkills]].map(([key, label]) => (
            <div key={key}>
              <p className="text-xs font-semibold text-gray-700">{label} ({(cv[key] || []).length}/10)</p>
              <Chips items={cv[key] || []} />
            </div>
          ))}
        </div>
      </div>
      {cv.languages && <Field label={labels.languages}><p>{cv.languages}</p></Field>}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
// Stage 4: quality review
// ------------------------------------------------------------------------------------------------

const scoreColour = (value, threshold) => (value >= threshold ? 'bg-emerald-500' : value >= threshold - 15 ? 'bg-amber-500' : 'bg-red-500');

export function ReviewView({ review, labels, accepted, onToggle, autoRevisions, disabled, requirements = [] }) {
  const describe = (item) => {
    const requirement = requirements.find(entry => entry.id === String(item).trim());
    return requirement ? `${requirement.id}: ${requirement.description}` : item;
  };
  const verdictStyle = {
    APPROVED: 'bg-emerald-600 text-white',
    REVISION_REQUIRED: 'bg-amber-100 text-amber-900',
    FACT_CONFIRMATION_REQUIRED: 'bg-red-100 text-red-800',
  }[review.verdict];
  const listKeys = ['missingMandatory', 'unsupportedClaims', 'needsConfirmation', 'vacancySimilarity', 'confirmedRequirements', 'transferableCompetencies', 'suggestions'];
  const listTone = { missingMandatory: 'text-red-800', unsupportedClaims: 'text-red-800', needsConfirmation: 'text-amber-900', vacancySimilarity: 'text-amber-900' };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${verdictStyle}`}>{labels.verdicts[review.verdict]}</span>
        {autoRevisions > 0 && <Pill>{labels.autoRevisions(autoRevisions)}</Pill>}
      </div>
      <p>{review.verdictReason}</p>
      <p className="text-xs italic text-gray-500">{labels.disclaimer}</p>

      <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {Object.entries(labels.scores).map(([key, label]) => {
          const value = review.scores[key];
          const threshold = key === 'humanWriting' ? review.threshold : 70;
          return (
            <div key={key}>
              <div className="flex justify-between text-xs">
                <span className="font-medium">{label}</span>
                <span className="tabular-nums">{value}{key === 'humanWriting' ? ` (${labels.target(review.threshold)})` : ''}</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-gray-200" role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
                <div className={`h-2 rounded-full ${scoreColour(value, threshold)}`} style={{ width: `${value}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      {review.detectedOverlaps?.length > 0 && (
        <Field label={labels.overlaps}>
          <ul className="list-disc pl-5 text-amber-900">
            {review.detectedOverlaps.map((item, index) => <li key={index}><span className="text-xs text-gray-500">{item.location}:</span> “{item.excerpt}”</li>)}
          </ul>
        </Field>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {listKeys.map(key => review[key]?.length > 0 && (
          <Field key={key} label={labels.lists[key]}><Bullets items={review[key].map(describe)} className={listTone[key] || ''} /></Field>
        ))}
      </div>

      {review.findings.length > 0 && (
        <Field label={labels.findings}>
          <ul className="mt-1 space-y-1.5">
            {review.findings.map(finding => (
              <li key={finding.findingId} className="rounded-md bg-white p-2 ring-1 ring-gray-200">
                <Pill className={finding.severity === 'minor_style' ? 'bg-gray-100 text-gray-700' : finding.severity === 'major_writing' ? 'bg-amber-100 text-amber-900' : 'bg-red-100 text-red-800'}>
                  {labels.severity[finding.severity]}
                </Pill>{' '}
                <span className="text-xs text-gray-500">{finding.location}</span>
                <p>{finding.problem}</p>
                {finding.excerpt && <p className="text-xs italic text-gray-500">“{finding.excerpt}”</p>}
              </li>
            ))}
          </ul>
        </Field>
      )}

      {review.edits.length > 0 && (
        <Field label={labels.edits}>
          <ul className="mt-1 space-y-2">
            {review.edits.map(edit => (
              <li key={edit.editId} className="rounded-md bg-white p-2 ring-1 ring-gray-200">
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-1 accent-blue-600" disabled={disabled} checked={accepted.has(edit.editId)} onChange={() => onToggle(edit.editId)} />
                  <span className="flex-1">
                    <span className="text-xs text-gray-500">{edit.location} · {edit.reason}</span>
                    <span className="mt-1 block text-red-800 line-through decoration-red-300">{labels.original}: {edit.original}</span>
                    <span className="block text-emerald-800">{labels.revised}: {edit.revised}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </Field>
      )}
    </div>
  );
}
