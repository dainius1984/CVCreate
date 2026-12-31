import React, { useEffect, useRef, useState } from 'react';
import { LanguageProvider, useLanguage } from './contexts/LanguageContext.jsx';
import { useCVData } from './hooks/useCVData.jsx';
import { CVPdfExporter } from './utils/pdfExporter.jsx';
import CVBuilderLayout from './components/CVBuilderLayout.jsx';
import PreviewContainer from './components/PreviewContainer.jsx';
import { isSupabaseConfigured, supabase } from './lib/supabaseClient.js';
import AuthScreen from './components/AuthScreen.jsx';
import SaveCVModal from './components/SaveCVModal.jsx';
import RightCloudDrawer from './components/RightCloudDrawer.jsx';
import CVDefaultsSettings from './components/CVDefaultsSettings.jsx';
import { addConfirmedFacts } from './components/tailor/tailorLogic.js';

const cvListColumns = 'id, title, language, position_name, job_url, job_description, updated_at, created_at';

// Main App component
const AppContent = () => {
  const cvRef = useRef(null);
  const activeUserId = useRef(null);
  const { language, setLanguage } = useLanguage();
  const [selectedElement, setSelectedElement] = useState(null);
  const [appearance, setAppearance] = useState({ fontScale: 1, sectionSpacing: 16 });
  const [authUser, setAuthUser] = useState(null);
  const [cvDefaults, setCVDefaults] = useState(null);
  const [defaultsError, setDefaultsError] = useState('');
  const [defaultsRetry, setDefaultsRetry] = useState(0);
  const [authLoading, setAuthLoading] = useState(false);
  const [cloudAction, setCloudAction] = useState(null);
  const cloudLoading = cloudAction !== null;
  const [deletingCVId, setDeletingCVId] = useState(null);
  const [changedCV, setChangedCV] = useState(null);
  const [cloudError, setCloudError] = useState('');
  const [savedCVs, setSavedCVs] = useState([]);
  const [pendingTailoredSave, setPendingTailoredSave] = useState(null);
  const [selectedCloudCVId, setSelectedCloudCVId] = useState(null);
  const [guestMode, setGuestMode] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveMode, setSaveMode] = useState('new');
  const [saveInitialValues, setSaveInitialValues] = useState({
    positionName: '',
    jobUrl: '',
    jobDescription: '',
  });
  const {
    cvData,
    startCV,
    handleDataChange,
    handleAddResponsibility,
    handleRemoveResponsibility,
    handleAddExperience,
    handleRemoveExperience,
    handleMoveExperience,
    handleAddEducation,
    handleRemoveEducation,
    handleMoveEducation,
    handleRemoveEducationSection,
    handleAddCustomSkill,
    handleRemoveCustomSkill,
    handleRemoveSkillSection,
    handleMoveSkillSection,
    importCVData,
    importPastedCV,
    applyTailoredCV,
  } = useCVData();

  const sectionOrder = cvData.sectionOrder || ['summary', 'education', 'experience', 'skills'];
  const setSectionOrder = (nextOrder) => handleDataChange('sectionOrder', nextOrder);

  const handlePdfExport = () => CVPdfExporter.exportToPdf(cvRef.current, cvData, language);

  const userId = authUser?.id;

  useEffect(() => {
    if (!supabase || !userId) return;

    let active = true;
    const fetchDefaults = async () => {
      const { data, error } = await supabase.from('cv_defaults')
        .select('settings').eq('user_id', userId).maybeSingle();
      if (!active || activeUserId.current !== userId) return;
      if (error) {
        setDefaultsError(error.message);
        return;
      }
      const settings = data?.settings ?? {};
      setCVDefaults(settings);
      if (settings.language === 'pl' || settings.language === 'en') setLanguage(settings.language);
      if (data) startCV(settings, true);
    };
    fetchDefaults();
    return () => { active = false; };
  }, [userId, startCV, defaultsRetry, setLanguage]);

  const saveDefaults = async (settings) => {
    const { error } = await supabase.from('cv_defaults')
      .upsert({ user_id: userId, settings }, { onConflict: 'user_id' });
    if (error) return error.message;
    if (activeUserId.current === userId) {
      setCVDefaults(settings);
      if (settings.language === 'pl' || settings.language === 'en') setLanguage(settings.language);
      startCV(settings, true);
    }
    return '';
  };

  // Store facts the user confirmed in the tailoring workflow in the master profile, without
  // resetting the CV that is open in the editor.
  const saveConfirmedFacts = async (facts) => {
    if (!supabase || !userId || !cvDefaults) return language === 'pl' ? 'Zaloguj się, aby zapisać profil.' : 'Sign in to save your profile.';
    const settings = addConfirmedFacts(cvDefaults, facts);
    const { error } = await supabase.from('cv_defaults')
      .upsert({ user_id: userId, settings }, { onConflict: 'user_id' });
    if (error) return error.message;
    if (activeUserId.current === userId) setCVDefaults(settings);
    return '';
  };

  const onStartNewCV = () => {
    if (!window.confirm(language === 'pl'
      ? 'Rozpocząć nowe CV? Niezapisane zmiany w edytorze zostaną utracone.'
      : 'Start a new CV? Unsaved changes in the editor will be lost.')) return;
    startCV(cvDefaults);
    setSelectedCloudCVId(null);
    setSelectedElement(null);
  };

  useEffect(() => {
    if (!supabase || !userId) return;

    let active = true;
    setCloudAction('list');
    const loadSavedCVs = async () => {
      const { data, error } = await supabase
        .from('cvs')
        .select(cvListColumns)
        .eq('user_id', userId)
        .order('updated_at', { ascending: false });

      if (!active) return;
      setCloudAction(null);
      if (error) {
        setCloudError(error.message);
        return;
      }
      setSavedCVs(data || []);
    };
    loadSavedCVs();

    return () => { active = false; };
  }, [userId]);

  useEffect(() => {
    if (!supabase) return;

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user ?? null;
      const nextUserId = user?.id ?? null;
      if (activeUserId.current !== nextUserId) {
        if (activeUserId.current) startCV();
        activeUserId.current = nextUserId;
        setCVDefaults(null);
        setDefaultsError('');
        setSavedCVs([]);
        setSelectedCloudCVId(null);
        setChangedCV(null);
        setDeletingCVId(null);
        setCloudAction(null);
        setCloudError('');
        setSaveModalOpen(false);
      }
      setAuthUser(user);
      if (user) {
        setGuestMode(false);
      }
    });

    return () => listener.subscription.unsubscribe();
  }, [startCV]);

  const showSavedCV = (item) => {
    setSavedCVs((items) => [item, ...items.filter(({ id }) => id !== item.id)]);
    setChangedCV(item);
    setSelectedCloudCVId(item.id);
  };

  const onEmailLogin = async (prefilledEmail = '') => {
    if (!supabase) return;
    const email = prefilledEmail || window.prompt('Enter your email to receive login link:') || '';
    if (!email) return;
    setAuthLoading(true);
    setCloudError('');
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: {
        emailRedirectTo: window.location.origin,
      },
    });
    setAuthLoading(false);
    if (error) {
      setCloudError(error.message);
      return;
    }
    window.alert('Magic link sent. Check your email.');
  };

  const onGoogleLogin = async () => {
    if (!supabase) return;
    setAuthLoading(true);
    setCloudError('');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
      },
    });
    setAuthLoading(false);
    if (error) {
      setCloudError(error.message);
    }
  };

  const onLogout = async () => {
    if (!supabase) return;
    setAuthLoading(true);
    setCloudError('');
    const { error } = await supabase.auth.signOut();
    setAuthLoading(false);
    if (error) setCloudError(error.message);
  };

  const getSelectedCVMeta = () => {
    const selected = savedCVs.find((item) => item.id === selectedCloudCVId);
    return {
      positionName: selected?.position_name || selected?.title || '',
      jobUrl: selected?.job_url || '',
      jobDescription: selected?.job_description || '',
    };
  };

  const openSaveModal = (mode) => {
    if (cloudLoading) return;
    setCloudError('');
    const basePosition = cvData.title?.trim() || cvData.name?.trim() || '';
    if (mode === 'update') {
      setSaveInitialValues(getSelectedCVMeta());
    } else {
      setSaveInitialValues({
        positionName: basePosition,
        jobUrl: '',
        jobDescription: '',
      });
    }
    setSaveMode(mode);
    setSaveModalOpen(true);
  };

  const onSaveCurrentCV = () => {
    if (!selectedCloudCVId) {
      setCloudError('Open a CV from cloud list first, or use "Save as new CV".');
      return;
    }
    openSaveModal('update');
  };

  const saveCurrentCVWithMeta = async ({ positionName, jobUrl, jobDescription }) => {
    if (!supabase || !authUser || cloudLoading) return;
    setCloudAction('save');
    setCloudError('');

    const resolvedPosition = positionName || cvData.title?.trim() || cvData.name?.trim() || 'My CV';
    const payload = {
      title: resolvedPosition,
      position_name: resolvedPosition,
      job_url: jobUrl || null,
      job_description: jobDescription || null,
      language,
      cv_data: cvData,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('cvs')
      .update(payload)
      .eq('id', selectedCloudCVId)
      .eq('user_id', authUser.id)
      .select(cvListColumns)
      .single();
    if (activeUserId.current !== authUser.id) return;
    setCloudAction(null);
    if (error) {
      setCloudError(error.message);
      return;
    }
    setSaveModalOpen(false);
    showSavedCV(data);
  };

  const onSaveAsNewCloudCV = () => {
    openSaveModal('new');
  };

  const saveAsNewCloudCVWithMeta = async ({ positionName, jobUrl, jobDescription }) => {
    if (!supabase || !authUser || cloudLoading) return;
    setCloudAction('save');
    setCloudError('');
    const resolvedPosition = positionName || cvData.title?.trim() || cvData.name?.trim() || 'My CV';
    const payload = {
      user_id: authUser.id,
      title: resolvedPosition,
      position_name: resolvedPosition,
      job_url: jobUrl || null,
      job_description: jobDescription || null,
      language,
      cv_data: cvData,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase.from('cvs').insert(payload).select(cvListColumns).single();
    if (activeUserId.current !== authUser.id) return;
    setCloudAction(null);
    if (error) {
      setCloudError(error.message);
      return;
    }
    setSaveModalOpen(false);
    showSavedCV(data);
  };

  // "Apply and save" from the tailoring dialog: save once the editor holds the applied CV.
  useEffect(() => {
    if (!pendingTailoredSave) return;
    setPendingTailoredSave(null);
    saveAsNewCloudCVWithMeta(pendingTailoredSave);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingTailoredSave, cvData]);

  const onLoadCloudCV = async (cvId) => {
    if (!supabase || !authUser || cloudLoading) return;
    setCloudAction('open');
    setCloudError('');
    const { data, error } = await supabase
      .from('cvs')
      .select('id, cv_data')
      .eq('id', cvId)
      .eq('user_id', authUser.id)
      .single();
    if (activeUserId.current !== authUser.id) return;
    setCloudAction(null);
    if (error) {
      setCloudError(error.message);
      return;
    }
    if (data?.cv_data) {
      setSelectedCloudCVId(cvId);
      importCVData(data.cv_data);
    }
  };

  const onDeleteCloudCV = async (cvId) => {
    if (!supabase || !authUser || cloudLoading) return;
    setCloudAction('delete');
    setCloudError('');
    setDeletingCVId(cvId);
    // Let the card finish collapsing if the server responds first.
    const transition = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? Promise.resolve()
      : new Promise((resolve) => window.setTimeout(resolve, 220));
    const { error } = await supabase
      .from('cvs')
      .delete()
      .eq('id', cvId)
      .eq('user_id', authUser.id);

    if (activeUserId.current !== authUser.id) return;
    if (error) {
      setCloudError(error.message);
    } else {
      await transition;
      if (activeUserId.current !== authUser.id) return;
      setSavedCVs((items) => items.filter(({ id }) => id !== cvId));
      setSelectedCloudCVId((selectedId) => selectedId === cvId ? null : selectedId);
    }
    setDeletingCVId(null);
    setCloudAction(null);
  };

  const onDuplicateCloudCV = async (cvId) => {
    if (!supabase || !authUser || cloudLoading) return;
    setCloudAction('duplicate');
    setCloudError('');
    const { data, error } = await supabase
      .from('cvs')
      .select('title, position_name, job_url, job_description, language, cv_data')
      .eq('id', cvId)
      .eq('user_id', authUser.id)
      .single();
    if (activeUserId.current !== authUser.id) return;
    if (error) {
      setCloudAction(null);
      setCloudError(error.message);
      return;
    }
    const insertPayload = {
      user_id: authUser.id,
      title: `${data.position_name || data.title || 'My CV'} (Copy)`,
      position_name: `${data.position_name || data.title || 'My CV'} (Copy)`,
      job_url: data.job_url || null,
      job_description: data.job_description || null,
      language: data.language || language,
      cv_data: data.cv_data || cvData,
      updated_at: new Date().toISOString(),
    };
    const { data: inserted, error: insertError } = await supabase
      .from('cvs')
      .insert(insertPayload)
      .select(cvListColumns)
      .single();
    if (activeUserId.current !== authUser.id) return;
    setCloudAction(null);
    if (insertError) {
      setCloudError(insertError.message);
      return;
    }
    showSavedCV(inserted);
  };

  if (!authUser && !guestMode) {
    return (
      <AuthScreen
        authLoading={authLoading}
        cloudError={cloudError}
        onEmailLogin={onEmailLogin}
        onGoogleLogin={onGoogleLogin}
        onContinueWithoutAccount={() => setGuestMode(true)}
        supabaseConfigured={isSupabaseConfigured}
      />
    );
  }

  const handleModalSubmit = async (meta) => {
    if (saveMode === 'update') {
      await saveCurrentCVWithMeta(meta);
      return;
    }
    await saveAsNewCloudCVWithMeta(meta);
  };


  return (
    <div className="flex flex-col lg:flex-row h-screen p-4 bg-gray-100 font-sans">
      <SaveCVModal
        open={saveModalOpen}
        mode={saveMode}
        initialValues={saveInitialValues}
        loading={cloudAction === 'save'}
        error={cloudError}
        onClose={() => setSaveModalOpen(false)}
        onSubmit={handleModalSubmit}
      />
      <CVBuilderLayout
        savedCVs={savedCVs}
        cvData={cvData}
        selectedElement={selectedElement}
        onSelectElement={setSelectedElement}
        sectionOrder={sectionOrder}
        setSectionOrder={setSectionOrder}
        appearance={appearance}
        setAppearance={setAppearance}
        handleDataChange={handleDataChange}
        handleAddExperience={handleAddExperience}
        handleRemoveExperience={handleRemoveExperience}
        handleMoveExperience={handleMoveExperience}
        handleAddEducation={handleAddEducation}
        handleRemoveEducation={handleRemoveEducation}
        handleMoveEducation={handleMoveEducation}
        handleRemoveEducationSection={handleRemoveEducationSection}
        handleAddCustomSkill={handleAddCustomSkill}
        handleRemoveCustomSkill={handleRemoveCustomSkill}
        handleRemoveSkillSection={handleRemoveSkillSection}
        handleMoveSkillSection={handleMoveSkillSection}
        handlePdfExport={handlePdfExport}
        importCVData={importCVData}
        importPastedCV={importPastedCV}
        applyTailoredCV={(fields, saveMeta) => { setSelectedElement(null); applyTailoredCV(fields); if (saveMeta) setPendingTailoredSave(saveMeta); }}
        masterProfile={cvDefaults}
        userId={userId}
        onSaveConfirmedFacts={saveConfirmedFacts}
        onStartNewCV={onStartNewCV}
        newCVDisabled={cloudLoading || Boolean(userId && !cvDefaults && !defaultsError)}
      />
      <PreviewContainer
        cvData={cvData}
        cvRef={cvRef}
        onSelectElement={setSelectedElement}
        selectedElement={selectedElement}
        sectionOrder={sectionOrder}
        appearance={appearance}
      />
      <RightCloudDrawer
        authUser={authUser}
        accountSettings={userId && (
          <CVDefaultsSettings
            key={userId}
            settings={cvDefaults}
            loadError={defaultsError}
            onRetry={() => {
              setDefaultsError('');
              setDefaultsRetry(value => value + 1);
            }}
            onSave={saveDefaults}
          />
        )}
        authLoading={authLoading}
        cloudLoading={cloudLoading}
        cloudAction={cloudAction}
        deletingCVId={deletingCVId}
        changedCV={changedCV}
        cloudError={cloudError}
        savedCVs={savedCVs}
        selectedCloudCVId={selectedCloudCVId}
        onEmailLogin={onEmailLogin}
        onGoogleLogin={onGoogleLogin}
        onLogout={onLogout}
        onSaveCurrentCV={onSaveCurrentCV}
        onSaveAsNewCloudCV={onSaveAsNewCloudCV}
        onLoadCloudCV={onLoadCloudCV}
        onDeleteCloudCV={onDeleteCloudCV}
        onDuplicateCloudCV={onDuplicateCloudCV}
        supabaseConfigured={isSupabaseConfigured}
      />
    </div>
  );
};

const App = () => {
  return (
    <LanguageProvider>
      <AppContent />
    </LanguageProvider>
  );
};

export default App;
