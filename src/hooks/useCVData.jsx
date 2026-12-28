import { useCallback, useState } from 'react';
import { isCVDefaultActive } from '../utils/cvDefaults.js';

const DEFAULT_SECTION_ORDER = ['summary', 'education', 'experience', 'skills'];

const initialCVData = {
  name: 'Your Name',
  title: '',
  photoUrl: 'https://placehold.co/150x150/e2e8f0/64748b?text=Your+Photo',
  phone: '[Phone Number]',
  email: '[Email Address]',
  summary: 'A highly motivated and results-driven professional with a passion for [Your Industry]. Adept at [Key Skill 1] and [Key Skill 2], with a proven track record of [Specific Achievement]. Seeking to leverage my expertise to contribute to the success of a dynamic team.',
  sectionOrder: DEFAULT_SECTION_ORDER,
  experience: [],
  education: [
    {
      degree: '[Degree Name]',
      university: '[University Name]',
      cityState: '[City, State]',
      year: '[Graduation Year]',
    },
  ],
  skills: {
    title: '', // Custom title for the skills section
    order: ['technical', 'soft', 'languages'], // Order of sections
    technical: '',
    soft: '',
    languages: '',
    custom: [],
  },
};

function createCV(defaults) {
  if (!defaults) return initialCVData;
  const next = { ...initialCVData, name: '', phone: '', email: '', photoUrl: '', education: [] };
  for (const key of ['name', 'phone', 'email', 'photoUrl']) {
    if (isCVDefaultActive(defaults, key) && defaults[key]) next[key] = defaults[key];
  }
  if (isCVDefaultActive(defaults, 'education') && defaults.education?.length) {
    next.education = defaults.education.map(entry => ({ ...entry }));
  }
  if (isCVDefaultActive(defaults, 'experience') && defaults.experience?.length) {
    next.experience = defaults.experience.map(({ jobTitle = '', company = '', cityState = '', dates = '' }) => ({
      jobTitle, company, cityState, dates, responsibilities: [],
    }));
  }
  if (isCVDefaultActive(defaults, 'languages') && defaults.languages) {
    next.skills = { ...initialCVData.skills, languages: defaults.languages };
  }
  return next;
}

export const useCVData = () => {
  const [cvData, setCvData] = useState(initialCVData);
  const startCV = useCallback((defaults, onlyPristine = false) => {
    setCvData(current => onlyPristine && current !== initialCVData ? current : createCV(defaults));
  }, []);

  const setAtPath = (source, pathStr, nextValue) => {
    const parts = pathStr.split('.');
    const rootClone = Array.isArray(source) ? [...source] : { ...source };
    let cursor = rootClone;
    for (let i = 0; i < parts.length - 1; i++) {
      const rawKey = parts[i];
      const key = Number.isNaN(Number(rawKey)) ? rawKey : Number(rawKey);
      const nextRaw = parts[i + 1];
      const nextIsIndex = !Number.isNaN(Number(nextRaw));

      const currentVal = cursor[key];
      let nextContainer;
      if (nextIsIndex) {
        nextContainer = Array.isArray(currentVal) ? [...currentVal] : [];
      } else {
        nextContainer = currentVal && typeof currentVal === 'object' && !Array.isArray(currentVal)
          ? { ...currentVal }
          : {};
      }
      cursor[key] = nextContainer;
      cursor = nextContainer;
    }
    const lastRaw = parts[parts.length - 1];
    const lastKey = Number.isNaN(Number(lastRaw)) ? lastRaw : Number(lastRaw);
    cursor[lastKey] = nextValue;
    return rootClone;
  };

  const handleDataChange = (path, value) => {
    setCvData(prev => setAtPath(prev, path, value));
  };

  const handleAddResponsibility = (expIndex) => {
    const newExperience = [...cvData.experience];
    newExperience[expIndex].responsibilities.push('');
    setCvData({ ...cvData, experience: newExperience });
  };

  const handleRemoveResponsibility = (expIndex, respIndex) => {
    const newExperience = [...cvData.experience];
    newExperience[expIndex].responsibilities.splice(respIndex, 1);
    setCvData({ ...cvData, experience: newExperience });
  };

  const handleAddExperience = () => {
    setCvData({
      ...cvData,
      experience: [
        ...cvData.experience,
        {
          jobTitle: '',
          company: '',
          cityState: '',
          dates: '',
          responsibilities: [''],
        },
      ],
    });
  };

  const handleRemoveExperience = (index) => {
    const newExperience = [...cvData.experience];
    newExperience.splice(index, 1);
    setCvData({
      ...cvData,
      experience: newExperience,
    });
  };

  const handleMoveExperience = (index, direction) => {
    setCvData(prev => {
      const experience = [...prev.experience];
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= experience.length) return prev;
      [experience[index], experience[targetIndex]] = [experience[targetIndex], experience[index]];
      return { ...prev, experience };
    });
  };

  const handleAddEducation = () => {
    setCvData(prev => ({
      ...prev,
      education: [
        ...prev.education,
        { degree: '', university: '', cityState: '', year: '' },
      ],
    }));
  };

  const handleRemoveEducation = (idx) => {
    setCvData(prev => {
      const next = { ...prev, education: [...prev.education] };
      next.education.splice(idx, 1);
      return next;
    });
  };

  const handleMoveEducation = (index, direction) => {
    setCvData(prev => {
      const education = [...prev.education];
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= education.length) return prev;
      [education[index], education[targetIndex]] = [education[targetIndex], education[index]];
      return { ...prev, education };
    });
  };

  const handleRemoveEducationSection = () => {
    setCvData(prev => ({
      ...prev,
      education: []
    }));
  };

  const handleAddCustomSkill = () => {
    setCvData(prev => {
      const customIndex = (prev.skills?.custom || []).length;
      const customId = `custom-${customIndex}`;
      return {
        ...prev,
        skills: {
          ...prev.skills,
          order: [...(prev.skills?.order || ['technical', 'soft', 'languages']), customId],
          custom: [
            ...(prev.skills?.custom || []),
            { title: '', content: '' }
          ],
        },
      };
    });
  };

  const handleRemoveCustomSkill = (idx) => {
    setCvData(prev => {
      const newSkills = { ...prev.skills };
      const customId = `custom-${idx}`;
      newSkills.custom = (newSkills.custom || []).filter((_, i) => i !== idx);
      newSkills.order = (newSkills.order || []).filter(id => id !== customId);
      // Reindex custom IDs
      newSkills.order = newSkills.order.map(id => {
        if (id.startsWith('custom-')) {
          const oldIdx = parseInt(id.split('-')[1]);
          if (oldIdx > idx) {
            return `custom-${oldIdx - 1}`;
          }
        }
        return id;
      });
      return { ...prev, skills: newSkills };
    });
  };

  const handleRemoveSkillSection = (sectionName) => {
    setCvData(prev => {
      const newSkills = { ...prev.skills };
      if (sectionName.startsWith('custom-')) {
        const idx = parseInt(sectionName.split('-')[1]);
        newSkills.custom = (newSkills.custom || []).filter((_, i) => i !== idx);
        newSkills.order = (newSkills.order || []).filter(id => id !== sectionName);
        // Reindex remaining custom sections
        newSkills.order = newSkills.order.map(id => {
          if (id.startsWith('custom-')) {
            const oldIdx = parseInt(id.split('-')[1]);
            if (oldIdx > idx) {
              return `custom-${oldIdx - 1}`;
            }
          }
          return id;
        });
      } else {
        newSkills[sectionName] = null; // Mark as removed
        newSkills.order = (newSkills.order || []).filter(id => id !== sectionName);
      }
      return { ...prev, skills: newSkills };
    });
  };

  const handleMoveSkillSection = (sectionId, direction) => {
    setCvData(prev => {
      const order = [...(prev.skills?.order || [])];
      const currentIndex = order.indexOf(sectionId);
      if (currentIndex === -1) return prev;
      
      const newIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
      if (newIndex < 0 || newIndex >= order.length) return prev;
      
      [order[currentIndex], order[newIndex]] = [order[newIndex], order[currentIndex]];
      
      return {
        ...prev,
        skills: {
          ...prev.skills,
          order,
        },
      };
    });
  };

  const importCVData = (data) => {
    const importedOrder = Array.isArray(data.sectionOrder)
      ? data.sectionOrder.filter(section => DEFAULT_SECTION_ORDER.includes(section))
      : [];
    const sectionOrder = [...new Set([...importedOrder, ...DEFAULT_SECTION_ORDER])];

    setCvData({
      name: data.name || 'Your Name',
      title: data.title || '',
      photoUrl: data.photoUrl || 'https://placehold.co/150x150/e2e8f0/64748b?text=Your+Photo',
      phone: data.phone || '[Phone Number]',
      email: data.email || '[Email Address]',
      summary: data.summary || '',
      sectionOrder,
      experience: Array.isArray(data.experience) ? data.experience : [],
      education: Array.isArray(data.education) ? data.education : [],
      simulation: Boolean(data.simulation),
      skills: data.skills || {
        title: '',
        order: ['technical', 'soft', 'languages'],
        technical: '',
        soft: '',
        languages: '',
        custom: [],
      },
    });
  };

  const importPastedCV = (fields, replace) => {
    const hasText = (value) => String(value ?? '').trim().length > 0;
    setCvData(prev => {
      if (replace) {
        return {
          ...initialCVData,
          summary: '',
          education: [],
          sectionOrder: prev.sectionOrder,
          ...fields,
          skills: { ...initialCVData.skills, ...fields.skills },
        };
      }

      const next = { ...prev, skills: { ...prev.skills } };
      for (const key of ['name', 'title', 'email', 'phone', 'summary']) {
        if (fields[key] && (!hasText(prev[key]) || prev[key] === initialCVData[key])) next[key] = fields[key];
      }
      for (const key of ['experience', 'education']) {
        const hasContent = prev[key]?.some(entry => Object.entries(entry).some(([field, value]) => {
          if (Array.isArray(value)) return value.some(hasText);
          return hasText(value) && value !== initialCVData[key][0]?.[field];
        }));
        if (fields[key] && !hasContent) next[key] = fields[key];
      }
      for (const key of ['technical', 'soft', 'languages']) {
        if (fields.skills?.[key] && !hasText(prev.skills?.[key])) {
          next.skills[key] = fields.skills[key];
          next.skills.order ??= initialCVData.skills.order;
          if (!next.skills.order.includes(key)) next.skills.order = [...next.skills.order, key];
        }
      }
      return next;
    });
  };

  // Apply a CV from the tailoring workflow. Replaces the headline, summary, experience and
  // the Technical Skills, Soft Skills and Languages fields; keeps contact details, education,
  // photo, the user's own custom skill sections and layout.
  const applyTailoredCV = (fields) => {
    setCvData(prev => {
      const next = { ...prev, simulation: Boolean(fields.simulation) };
      if (typeof fields.title === 'string') next.title = fields.title;
      if (typeof fields.summary === 'string') next.summary = fields.summary;
      if (Array.isArray(fields.experience)) next.experience = fields.experience;

      // Earlier versions stored AI skills as custom sections (ai: true); drop those and
      // renumber the user's own custom sections in the order list.
      const previousCustom = prev.skills?.custom || [];
      const keptIndexes = previousCustom.map((group, index) => (group.ai ? -1 : index)).filter(index => index >= 0);
      const renumber = new Map(keptIndexes.map((oldIndex, newIndex) => [`custom-${oldIndex}`, `custom-${newIndex}`]));
      const previousOrder = prev.skills?.order || initialCVData.skills.order;
      const order = previousOrder
        .filter(id => !id.startsWith('custom-') || renumber.has(id))
        .map(id => renumber.get(id) || id);
      for (const id of ['technical', 'soft', 'languages']) if (!order.includes(id)) order.push(id);

      next.skills = {
        ...initialCVData.skills,
        ...prev.skills,
        technical: typeof fields.technical === 'string' ? fields.technical : prev.skills?.technical || '',
        soft: typeof fields.soft === 'string' ? fields.soft : prev.skills?.soft || '',
        languages: typeof fields.languages === 'string' && fields.languages ? fields.languages : prev.skills?.languages || '',
        custom: keptIndexes.map(index => previousCustom[index]),
        order,
      };
      return next;
    });
  };

  return {
    cvData,
    startCV,
    applyTailoredCV,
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
  };
};
