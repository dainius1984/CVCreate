import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../contexts/LanguageContext.jsx';

const SaveAsPdfButton = ({ onClick, className = 'mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 py-3 font-bold text-white shadow-md transition-colors hover:bg-emerald-700 disabled:cursor-wait disabled:bg-emerald-700', icon = null }) => {
  const { t, language } = useLanguage();
  const [status, setStatus] = useState(null);
  const [download, setDownload] = useState(null);
  const downloadLink = useRef(null);
  const attemptedDownload = useRef(null);
  const generating = status === 'generating';
  const pl = language === 'pl';
  const messages = pl
    ? {
        generating: 'Generowanie PDF…',
        ready: 'PDF jest gotowy.',
        download: 'Pobierz PDF',
        error: 'Nie udało się wygenerować PDF. Spróbuj ponownie.',
      }
    : {
        generating: 'Generating PDF…',
        ready: 'Your PDF is ready.',
        download: 'Download PDF',
        error: 'Could not generate the PDF. Please try again.',
      };

  useEffect(() => {
    if (!download || attemptedDownload.current === download.url) return;
    attemptedDownload.current = download.url;
    downloadLink.current?.click();
  }, [download]);

  useEffect(() => () => {
    if (download) URL.revokeObjectURL(download.url);
  }, [download]);

  const dismiss = () => {
    setDownload(null);
    setStatus(null);
  };

  const exportPdf = async () => {
    if (generating) return;
    setDownload(null);
    setStatus('generating');
    // Let the browser paint the feedback before starting the capture.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    try {
      const { blob, fileName } = await onClick();
      if (!blob?.size) throw new Error('Empty PDF');
      setDownload({ url: URL.createObjectURL(blob), fileName });
      setStatus('ready');
    } catch (error) {
      console.error('PDF export failed:', error);
      setStatus('error');
    }
  };

  const spinner = (
    <span aria-hidden="true"
      className="h-4 w-4 shrink-0 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin" />
  );

  return (
    <>
      <button
        type="button"
        onClick={exportPdf}
        disabled={generating}
        aria-busy={generating}
        className={className}
      >
        {generating ? spinner : icon}
        {generating ? messages.generating : t('saveAsPdf')}
      </button>
      {createPortal(
        <div className="fixed inset-x-4 bottom-4 z-[60] sm:left-auto sm:max-w-sm">
          <div role="status" aria-atomic="true">
            {status && (
              <div className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-800 shadow-lg">
                {generating && <span className="text-emerald-700">{spinner}</span>}
                <div>
                  <p className={status === 'error' ? 'text-red-700' : 'font-medium'}>
                    {messages[status]}
                  </p>
                  {download && (
                    <a ref={downloadLink} href={download.url} download={download.fileName}
                      className="mt-1 inline-block font-semibold text-emerald-700 underline underline-offset-2">
                      {messages.download}
                    </a>
                  )}
                </div>
                {!generating && (
                  <button type="button" onClick={dismiss}
                    aria-label={pl ? 'Zamknij komunikat' : 'Dismiss message'}
                    className="ml-auto rounded px-2 py-1 text-lg leading-none text-gray-600 hover:bg-gray-100">
                    ×
                  </button>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export default SaveAsPdfButton;
