import React, { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext.jsx';
import CVForm from '../assets/CVForm.jsx';
import SaveAsPdfButton from '../assets/SaveAsPdfButton.jsx';
import ExportJsonButton from '../assets/ExportJsonButton.jsx';
import ImportJsonButton from '../assets/ImportJsonButton.jsx';
import PasteCVImport from './PasteCVImport.jsx';
import JobTailorCV from './JobTailorCV.jsx';

// Small inline icons for the action bar (24x24 outline paths).
const ICONS = {
  sparkle: 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z',
  download: 'M12 4v11m0 0l-4-4m4 4l4-4M5 20h14',
  plus: 'M12 5v14M5 12h14',
  folder: 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z',
  clipboard: 'M9 4h6v3H9zM7 5H5v15h14V5h-2M9 12h6M9 16h4',
  upload: 'M12 16V5m0 0l-4 4m4-4l4 4M5 20h14',
  save: 'M12 5v10m0 0l-4-4m4 4l4-4M4 19h16',
};
const Icon = ({ name, className = 'h-5 w-5' }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}>
    <path d={ICONS[name]} />
  </svg>
);
const bigAction = 'flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3.5 text-base font-bold text-white shadow-md transition disabled:cursor-wait disabled:opacity-80';
const tileAction = 'flex h-full w-full flex-col items-center justify-center gap-1 rounded-xl border border-gray-200 bg-white px-2 py-3 text-sm font-semibold text-gray-800 shadow-sm transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-800 disabled:cursor-not-allowed disabled:opacity-50';
const openCVLibrary = () => window.dispatchEvent(new Event('cv:open-library'));

const CVBuilderLayout = ({ 
  cvData, 
  selectedElement,
  sectionOrder,
  setSectionOrder,
  appearance,
  setAppearance,
  handleDataChange, 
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
  handlePdfExport, 
  importCVData,
  importPastedCV,
  applyTailoredCV,
  masterProfile,
  savedCVs = [],
  userId,
  onSaveConfirmedFacts,
  onStartNewCV,
  newCVDisabled,
}) => {
  const { language, setLanguage, t } = useLanguage();
  const formPanelRef = useRef(null);
  const [draggedSection, setDraggedSection] = useState(null);
  const [dropTargetSection, setDropTargetSection] = useState(null);
  const [dropTargetPlacement, setDropTargetPlacement] = useState(null);

  useEffect(() => {
    if (!selectedElement?.section) return;
    const section = formPanelRef.current?.querySelector(`[data-editor-section="${selectedElement.section}"]`);
    const item = section && [...section.querySelectorAll('[data-editor-item]')]
      .find(element => element.dataset.editorItem === selectedElement.id);
    (item || section)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [selectedElement?.id, selectedElement?.section]);

  const moveSection = (section, direction) => {
    const currentIndex = sectionOrder.indexOf(section);
    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= sectionOrder.length) return;
    const next = [...sectionOrder];
    [next[currentIndex], next[targetIndex]] = [next[targetIndex], next[currentIndex]];
    setSectionOrder(next);
  };
  const handleSectionDragStart = (event, section) => {
    if (event.target.closest('button')) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', section);
    setDraggedSection(section);
    setDropTargetSection(null);
    setDropTargetPlacement(null);
  };
  const handleSectionDragOver = (event, section) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (section !== draggedSection) {
      const bounds = event.currentTarget.getBoundingClientRect();
      const placement = event.clientX < bounds.left + bounds.width / 2 ? 'before' : 'after';
      setDropTargetSection(section);
      setDropTargetPlacement(placement);
    }
  };
  const handleSectionDrop = (event, targetSection) => {
    event.preventDefault();
    const sourceSection = event.dataTransfer.getData('text/plain') || draggedSection;
    if (!sourceSection || sourceSection === targetSection) return;
    const next = sectionOrder.filter(section => section !== sourceSection);
    const targetIndex = next.indexOf(targetSection);
    const bounds = event.currentTarget.getBoundingClientRect();
    const insertAfter = event.clientX >= bounds.left + bounds.width / 2;
    const insertionIndex = targetIndex < 0 ? next.length : targetIndex + Number(insertAfter);
    next.splice(insertionIndex, 0, sourceSection);
    setSectionOrder(next);
    setDraggedSection(null);
    setDropTargetSection(null);
    setDropTargetPlacement(null);
  };
  const handleSectionDragEnd = () => {
    setDraggedSection(null);
    setDropTargetSection(null);
    setDropTargetPlacement(null);
  };
  const sectionNames = language === 'pl'
    ? { summary: 'O mnie', education: 'Edukacja', experience: 'Doświadczenie', skills: 'Umiejętności' }
    : { summary: 'Summary', education: 'Education', experience: 'Experience', skills: 'Skills' };
  
  return (
    <div className="w-full lg:w-1/2 p-4 lg:p-8 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-xl p-6 lg:p-8 mb-4">
        <div className="flex justify-between items-center mb-4">
          <h1 className="text-3xl font-bold text-gray-800">{t('cvBuilder')}</h1>
          <div className="flex gap-2">
            <button
              onClick={() => setLanguage('pl')}
              className={`px-3 py-1 rounded text-sm font-medium ${
                language === 'pl' 
                  ? 'bg-blue-600 text-white' 
                  : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
              }`}
            >
              PL
            </button>
            <button
              onClick={() => setLanguage('en')}
              className={`px-3 py-1 rounded text-sm font-medium ${
                language === 'en' 
                  ? 'bg-blue-600 text-white' 
                  : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
              }`}
            >
              EN
            </button>
          </div>
        </div>
        <p className="text-gray-600 mb-4">{t('fillForm')}</p>
        <div
          role="toolbar"
          aria-label={language === 'pl' ? 'Akcje CV' : 'CV actions'}
          className="sticky top-0 z-20 -mx-6 mb-6 border-y border-gray-200 bg-white/95 px-6 py-3 backdrop-blur lg:-mx-8 lg:px-8"
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <JobTailorCV
              key={userId || 'anon'}
              language={language}
              cvData={cvData}
              onApply={applyTailoredCV}
              masterProfile={masterProfile}
              savedCVs={savedCVs}
              userId={userId}
              onSaveConfirmed={onSaveConfirmedFacts}
              icon={<Icon name="sparkle" />}
              triggerClassName={`${bigAction} bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-700 hover:to-blue-700`}
            />
            <SaveAsPdfButton onClick={handlePdfExport} icon={<Icon name="download" />} className={`${bigAction} bg-emerald-600 hover:bg-emerald-700`} />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
            <button type="button" onClick={onStartNewCV} disabled={newCVDisabled} className={tileAction}>
              <Icon name="plus" />
              {language === 'pl' ? 'Nowe CV' : 'New CV'}
            </button>
            <button type="button" onClick={openCVLibrary} className={tileAction}>
              <Icon name="folder" />
              {language === 'pl' ? 'Moje CV' : 'My CVs'}
            </button>
            <PasteCVImport language={language} onImport={importPastedCV} icon={<Icon name="clipboard" />} triggerClassName={tileAction} />
            <ImportJsonButton onImport={importCVData} icon={<Icon name="upload" />} className={tileAction} />
            <ExportJsonButton data={cvData} fileName={`${cvData.name.replace(/\s/g, '_') || 'cv'}_data.json`} icon={<Icon name="save" />} className={tileAction} />
          </div>
        </div>

        <section className="mb-6 grid gap-4 border-b border-gray-200 pb-5" aria-label={language === 'pl' ? 'Wygląd i kolejność' : 'Appearance and order'}>
          <div className="grid grid-cols-2 gap-4">
            <label className="text-sm font-medium text-gray-700">
              {language === 'pl' ? 'Rozmiar tekstu' : 'Text size'}
              <input type="range" min="0.9" max="1.15" step="0.05" value={appearance.fontScale} onChange={event => setAppearance(prev => ({ ...prev, fontScale: Number(event.target.value) }))} className="mt-2 block w-full accent-blue-600" aria-label={language === 'pl' ? 'Rozmiar tekstu' : 'Text size'} />
            </label>
            <label className="text-sm font-medium text-gray-700">
              {language === 'pl' ? 'Odstęp sekcji' : 'Section spacing'}
              <input type="range" min="8" max="32" step="2" value={appearance.sectionSpacing} onChange={event => setAppearance(prev => ({ ...prev, sectionSpacing: Number(event.target.value) }))} className="mt-2 block w-full accent-blue-600" aria-label={language === 'pl' ? 'Odstęp sekcji' : 'Section spacing'} />
            </label>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium text-gray-700">{language === 'pl' ? 'Kolejność sekcji' : 'Section order'}</p>
            <div className="flex flex-wrap gap-2">
              {sectionOrder.map((section, index) => (
                <div
                  key={section}
                  draggable
                  onDragStart={event => handleSectionDragStart(event, section)}
                  onDragOver={event => handleSectionDragOver(event, section)}
                  onDrop={event => handleSectionDrop(event, section)}
                  onDragEnd={handleSectionDragEnd}
                  aria-grabbed={draggedSection === section}
                  className={`inline-flex items-center gap-1 rounded border border-gray-200 px-2 py-1 text-sm cursor-grab select-none transition ${draggedSection === section ? 'section-order-dragging' : ''} ${dropTargetSection === section ? `section-order-drop-target section-order-drop-${dropTargetPlacement}` : ''}`}
                >
                  <span>{sectionNames[section]}</span>
                  <button type="button" onClick={() => moveSection(section, 'up')} disabled={index === 0} aria-label={`${sectionNames[section]} ${language === 'pl' ? 'w górę' : 'up'}`} className="px-1 text-gray-600 disabled:opacity-30">↑</button>
                  <button type="button" onClick={() => moveSection(section, 'down')} disabled={index === sectionOrder.length - 1} aria-label={`${sectionNames[section]} ${language === 'pl' ? 'w dół' : 'down'}`} className="px-1 text-gray-600 disabled:opacity-30">↓</button>
                </div>
              ))}
            </div>
          </div>
        </section>

        <div ref={formPanelRef}>
        <CVForm
          cvData={cvData}
          selectedElement={selectedElement}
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
        />
        </div>
        
        <div className="flex gap-3 flex-wrap">
          <SaveAsPdfButton onClick={handlePdfExport} icon={<Icon name="download" />} />
        </div>
      </div>
    </div>
  );
};

export default CVBuilderLayout;
