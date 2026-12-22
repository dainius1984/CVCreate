import { useId, useRef, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext.jsx';
import { isCVDefaultActive } from '../utils/cvDefaults.js';

const emptyEducation = { degree: '', university: '', cityState: '', year: '' };
const emptyExperience = { jobTitle: '', company: '', cityState: '', dates: '' };
const trimEntries = (entries, empty) => (entries || []).map(entry => Object.fromEntries(
  Object.keys(empty).map(key => [key, entry[key]?.trim() || '']),
)).filter(entry => Object.values(entry).some(Boolean));
const input = 'mt-1 block w-full rounded-md border border-gray-300 px-3 py-2';
const button = 'rounded-md px-3 py-2 text-sm font-medium disabled:opacity-50';
const secondary = `${button} bg-gray-100 text-gray-800 hover:bg-gray-200`;
const primary = `${button} bg-blue-600 text-white hover:bg-blue-700`;

async function preparePhoto(file) {
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 640 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.85);
  } finally {
    image.close();
  }
}

export default function CVDefaultsSettings({ settings, loadError, onRetry, onSave }) {
  const { language, t } = useLanguage();
  const pl = language === 'pl';
  const title = pl ? 'Ustawienia CV' : 'CV settings';
  const dialog = useRef(null);
  const titleId = useId();
  const [edits, setEdits] = useState(null);
  const [saving, setSaving] = useState(false);
  const [readingPhoto, setReadingPhoto] = useState(false);
  const [error, setError] = useState('');
  const busy = saving || readingPhoto;
  const draft = edits ?? settings ?? {};
  const education = draft.education || [];
  const experience = draft.experience || [];

  const open = () => {
    setEdits(null);
    setError('');
    dialog.current.showModal();
  };
  const change = (key, value) => setEdits(previous => ({ ...(previous ?? settings), [key]: value }));
  const toggle = key => change('enabled', { ...draft.enabled, [key]: !isCVDefaultActive(draft, key) });
  const renderSwitch = (key, label) => (
    <label className="flex items-center gap-2 text-sm text-gray-700">
      <input type="checkbox" role="switch" aria-label={pl ? `Używaj w nowych CV: ${label}` : `Use in new CVs: ${label}`}
        checked={isCVDefaultActive(draft, key)} onChange={() => toggle(key)} className="accent-blue-600" />
      {isCVDefaultActive(draft, key) ? (pl ? 'Aktywne' : 'Active') : (pl ? 'Nieaktywne' : 'Inactive')}
    </label>
  );
  const renderList = (field, entries, empty, heading, addLabel, placeholders = {}) => (
    <section className="rounded-lg border border-gray-200 p-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-medium">{heading}</h3>
        {renderSwitch(field, heading)}
      </div>
      {entries.map((entry, index) => (
        <div key={index} className="mt-3 rounded-md bg-gray-50 p-3">
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.keys(empty).map(key => (
              <label key={key} className="text-sm">
                {t(key)}
                <input type="text" maxLength={254} className={input} value={entry[key] || ''}
                  placeholder={placeholders[key]}
                  onChange={event => change(field, entries.map((item, itemIndex) =>
                    itemIndex === index ? { ...item, [key]: event.target.value } : item,
                  ))} />
              </label>
            ))}
          </div>
          <button type="button" className="mt-2 text-sm text-red-700"
            onClick={() => change(field, entries.filter((_, itemIndex) => index !== itemIndex))}>
            {pl ? 'Usuń wpis' : 'Remove entry'}
          </button>
        </div>
      ))}
      <button type="button" className={`${secondary} mt-3`}
        onClick={() => change(field, [...entries, { ...empty }])}>
        {addLabel}
      </button>
    </section>
  );
  const readPhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setReadingPhoto(true);
    setError('');
    try {
      change('photoUrl', await preparePhoto(file));
    } catch {
      setError(pl ? 'Nie udało się wczytać zdjęcia. Wybierz plik JPG, PNG lub WebP.' : 'Could not read the photo. Choose a JPG, PNG or WebP file.');
    } finally {
      setReadingPhoto(false);
    }
  };
  const submit = async (event) => {
    event.preventDefault();
    if (!settings || busy) return;
    setSaving(true);
    setError('');
    try {
      const message = await onSave({
        ...draft,
        name: draft.name?.trim() || '',
        email: draft.email?.trim() || '',
        phone: draft.phone?.trim() || '',
        languages: draft.languages?.trim() || '',
        education: trimEntries(education, emptyEducation),
        experience: trimEntries(experience, emptyExperience),
      });
      if (message) setError(message);
      else dialog.current?.close();
    } catch {
      setError(pl ? 'Nie udało się zapisać ustawień. Spróbuj ponownie.' : 'Could not save your settings. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button type="button" className={primary} onClick={open}>{title}</button>
      <dialog ref={dialog} aria-labelledby={titleId}
        onCancel={event => { if (busy) event.preventDefault(); }}
        className="m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 text-gray-800 shadow-xl backdrop:bg-black/50">
        <h2 id={titleId} className="text-xl font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-gray-600">
          {pl ? 'Zapisane dane uzupełnią nowe CV. Wyłącz pola, które chcesz pominąć.' : 'Saved details fill new CVs. Turn off any fields you want to skip.'}
        </p>
        {!settings && !loadError && (
          <p role="status" className="mt-4 text-sm text-gray-600">
            {pl ? 'Wczytywanie ustawień…' : 'Loading settings…'}
          </p>
        )}
        {loadError && (
          <div className="mt-4">
            <p role="alert" className="text-sm text-red-600">{loadError}</p>
            <button type="button" className={secondary} onClick={onRetry}>
              {pl ? 'Spróbuj ponownie' : 'Try again'}
            </button>
          </div>
        )}
        <form onSubmit={submit}>
          {settings && (
            <fieldset disabled={busy} className="mt-4 space-y-4">
              <label className="block text-sm font-medium">
                {pl ? 'Domyślny język aplikacji' : 'Default app language'}
                <select className={input} value={draft.language === 'pl' ? 'pl' : 'en'}
                  onChange={event => change('language', event.target.value)}>
                  <option value="en">English</option>
                  <option value="pl">Polski</option>
                </select>
              </label>
              {[
                ['name', pl ? 'Imię i nazwisko' : 'Full name', 'text'],
                ['phone', pl ? 'Telefon' : 'Phone', 'tel'],
                ['email', 'E-mail', 'email'],
              ].map(([key, label, type]) => (
                <div key={key} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
                  <label className="text-sm font-medium">
                    {label}
                    <input type={type} maxLength={254} className={input} value={draft[key] || ''}
                      onChange={event => change(key, event.target.value)} />
                  </label>
                  <div className="pb-2">{renderSwitch(key, label)}</div>
                </div>
              ))}
              <section className="rounded-lg border border-gray-200 p-3">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-medium">{t('photo')}</h3>
                  {renderSwitch('photoUrl', t('photo'))}
                </div>
                {draft.photoUrl && (
                  <div className="mt-2 flex items-center gap-3">
                    <img src={draft.photoUrl} alt={t('photo')} className="h-16 w-16 rounded-full object-cover" />
                    <button type="button" className={secondary} onClick={() => change('photoUrl', '')}>
                      {pl ? 'Usuń zdjęcie' : 'Remove photo'}
                    </button>
                  </div>
                )}
                <label className="mt-2 block text-sm">
                  {pl ? 'Wybierz zdjęcie' : 'Choose photo'}
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="mt-1 block max-w-full" onChange={readPhoto} />
                </label>
              </section>
              {renderList('experience', experience, emptyExperience, t('experience'), t('addExperience'), {
                dates: pl ? 'np. Czerwiec 2022 - obecnie' : 'e.g. June 2022 - Present',
              })}
              {renderList('education', education, emptyEducation, t('education'), t('addEducation'))}
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
                <label className="text-sm font-medium">
                  {t('languages')}
                  <input type="text" maxLength={254} className={input} value={draft.languages || ''}
                    placeholder={pl ? 'np. Angielski (ojczysty), Niemiecki (B1)' : 'e.g. English (native), German (B1)'}
                    onChange={event => change('languages', event.target.value)} />
                </label>
                <div className="pb-2">{renderSwitch('languages', t('languages'))}</div>
              </div>
            </fieldset>
          )}
          {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={secondary} disabled={busy} onClick={() => dialog.current.close()}>
              {pl ? 'Anuluj' : 'Cancel'}
            </button>
            {settings && <button type="submit" className={primary} disabled={busy}>
              {saving ? (pl ? 'Zapisywanie…' : 'Saving…') : (pl ? 'Zapisz ustawienia' : 'Save settings')}
            </button>}
          </div>
        </form>
      </dialog>
    </>
  );
}
