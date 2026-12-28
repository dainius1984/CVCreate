import React, { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext.jsx';
import CloudCVPanel from './CloudCVPanel.jsx';

const RightCloudDrawer = ({
  authUser,
  accountSettings,
  authLoading,
  cloudLoading,
  cloudAction,
  deletingCVId,
  changedCV,
  cloudError,
  savedCVs,
  selectedCloudCVId,
  onEmailLogin,
  onGoogleLogin,
  onLogout,
  onSaveCurrentCV,
  onSaveAsNewCloudCV,
  onLoadCloudCV,
  onDeleteCloudCV,
  onDuplicateCloudCV,
  supabaseConfigured,
}) => {
  const [open, setOpen] = useState(false);
  const { language } = useLanguage();
  const pl = language === 'pl';

  // The "My CVs" button in the editor toolbar opens this drawer.
  useEffect(() => {
    const openDrawer = () => setOpen(true);
    window.addEventListener('cv:open-library', openDrawer);
    return () => window.removeEventListener('cv:open-library', openDrawer);
  }, []);

  const profileName = useMemo(() => {
    if (!authUser) return 'Guest';
    return (
      authUser.user_metadata?.full_name ||
      authUser.user_metadata?.name ||
      authUser.email ||
      'User'
    );
  }, [authUser]);

  return (
    <>
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed left-0 top-1/2 z-30 flex -translate-y-1/2 flex-col items-center gap-2 rounded-r-2xl bg-blue-600 px-3 py-5 text-base font-bold text-white shadow-xl ring-1 ring-blue-700 transition hover:bg-blue-700 hover:pl-4"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" /></svg>
          <span className="[writing-mode:vertical-rl] rotate-180 tracking-wide">{pl ? 'Moje CV' : 'My CVs'}</span>
        </button>
      ) : null}

      {open ? (
        <button
          type="button"
          aria-label="Close drawer overlay"
          onClick={() => setOpen(false)}
          className="fixed inset-0 bg-black/35 z-40"
        />
      ) : null}

      <aside
        inert={!open}
        className={`fixed top-0 left-0 h-full w-full sm:w-[560px] bg-white z-50 shadow-2xl border-r border-gray-200 transform transition-transform duration-300 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-full overflow-y-auto p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-2xl font-bold text-gray-800">{pl ? 'Moje CV' : 'My CVs'}</h2>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg bg-gray-100 px-4 py-2 font-medium text-gray-700 hover:bg-gray-200"
            >
              {pl ? 'Zamknij' : 'Close'}
            </button>
          </div>

          <div className="mb-4 p-3 rounded-xl border border-gray-200 bg-gray-50">
            <p className="text-sm text-gray-500">Account</p>
            <p className="text-base font-semibold text-gray-800">{profileName}</p>
            <p className="text-sm text-gray-600 break-all">{authUser?.email || 'Not signed in'}</p>
            {accountSettings && <div className="mt-3">{accountSettings}</div>}
          </div>

          <CloudCVPanel
            user={authUser}
            authLoading={authLoading}
            cloudLoading={cloudLoading}
            cloudAction={cloudAction}
            deletingCVId={deletingCVId}
            changedCV={changedCV}
            cloudError={cloudError}
            savedCVs={savedCVs}
            selectedCVId={selectedCloudCVId}
            onEmailLogin={onEmailLogin}
            onGoogleLogin={onGoogleLogin}
            onLogout={onLogout}
            onSaveCurrent={onSaveCurrentCV}
            onSaveAsNew={onSaveAsNewCloudCV}
            onLoadCV={onLoadCloudCV}
            onDeleteCV={onDeleteCloudCV}
            onDuplicateCV={onDuplicateCloudCV}
            disabled={!supabaseConfigured}
          />
        </div>
      </aside>
    </>
  );
};

export default RightCloudDrawer;

