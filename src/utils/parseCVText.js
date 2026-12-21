const headings = {
  summary: /^(summary|professional summary|profile|professional profile|about me|o mnie|profil zawodowy|podsumowanie(?: zawodowe)?)$/i,
  experience: /^(experience|work experience|professional experience|employment(?: history)?|career history|doświadczenie(?: zawodowe)?|historia zatrudnienia)$/i,
  education: /^(education|academic background|wykształcenie|edukacja)$/i,
  technical: /^(skills|technical skills|core skills|technologies|umiejętności(?: techniczne)?|technologie)$/i,
  soft: /^(soft skills|umiejętności miękkie|kompetencje miękkie)$/i,
  languages: /^(languages|języki(?: obce)?)$/i,
  other: /^(projects|certifications?|courses|interests|references|awards|volunteering|projekty|certyfikaty|kursy|zainteresowania|referencje|nagrody|wolontariat)$/i,
};

const bullet = /^(?:[•●▪◦‣*–—-]|\d+[.)])\s+/u;
const year = /\b(?:19|20)\d{2}\b/;
const jobWords = /\b(?:consultant|manager|engineer|analyst|developer|specialist|director|lead|architect|administrator|assistant|accountant|officer|coordinator|intern|designer|owner|head|konsultant\p{L}*|kierownik\p{L}*|specjalist\p{L}*|inżynier\p{L}*|analityk\p{L}*|programist\p{L}*|dyrektor\p{L}*|księgow\p{L}*|asystent\p{L}*|praktykant\p{L}*)\b/iu;
const month = String.raw`(?:(?:jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec|sty|lut|kwi|cze|lip|sie|wrz|paź|lis|gru)\p{L}*|may|maj)`;
const dateStart = String.raw`(?:${month}\.?\s+|\d{1,2}[./-])?(?:19|20)\d{2}`;
const dates = new RegExp(
  String.raw`\b${dateStart}\s*[-–—]\s*(?:${dateStart}|present|current|now|obecnie|nadal)`,
  'iu',
);
const emailPattern = /[\w.%+-]+@[\w.-]+\.[a-z]{2,}/i;
const phonePattern = /(?<![\w\d])(?:\+\d{1,3}[ .-]?)?(?:\(\d{2,4}\)|\d{2,4})(?:[ .-]?\d){6,11}(?!\d)/;

function parseEntries(lines, isExperience, unmatched) {
  const entries = [];
  let header = [];
  let responsibilities = [];
  let period = '';
  let dateFollowsHeader = false;

  const flush = () => {
    let [label, organization = '', location = '', ...extra] = header;
    if (isExperience && !jobWords.test(label) && jobWords.test(organization)) {
      [label, organization] = [organization, label];
    }
    if (label) {
      entries.push(isExperience
        ? { jobTitle: label, company: organization, cityState: location, dates: period, responsibilities }
        : { degree: label, university: organization, cityState: location, year: period });
      unmatched.push(...extra);
    } else {
      unmatched.push(...[period, ...responsibilities].filter(Boolean));
    }
    header = [];
    responsibilities = [];
    period = '';
    dateFollowsHeader = false;
  };

  for (const line of lines) {
    if (!line) {
      if (header.length && (period || responsibilities.length)) flush();
      continue;
    }
    if (isExperience && bullet.test(line)) {
      responsibilities.push(line.replace(bullet, ''));
      continue;
    }

    const date = line.match(dates) || (!isExperience && line.match(year));
    const label = date ? line.replace(date[0], '').replace(/^[\s|,;–—-]+|[\s|,;–—-]+$/g, '') : line;
    if (responsibilities.length || (header.length && period && (date || dateFollowsHeader))) flush();
    if (label) header.push(...label.split(/\s*\|\s*|\s+[@–—]\s+/).filter(Boolean));
    if (date) {
      period = date[0];
      dateFollowsHeader = header.length > 0;
    }
  }
  flush();
  return entries;
}

export function parseCVText(text) {
  const sections = { contact: [], summary: [], experience: [], education: [], technical: [], soft: [], languages: [], other: [] };
  let section = 'contact';

  for (const rawLine of text.split(/\r\n?|\n/)) {
    const line = rawLine.trim();
    const separator = line.indexOf(':');
    const heading = separator < 0 ? line : line.slice(0, separator).trim();
    const match = Object.keys(headings).find(key => headings[key].test(heading));
    if (match) {
      sections[section].push('');
      section = match;
      if (section === 'other') sections.other.push(line);
      else if (separator >= 0) sections[section].push(line.slice(separator + 1).trim());
    } else {
      sections[section].push(line);
    }
  }

  const fields = {};
  const unmatched = [];
  const identity = [];
  for (const line of sections.contact.filter(Boolean)) {
    const email = line.match(emailPattern)?.[0];
    if (email && !fields.email) fields.email = email;
    const withoutEmail = email ? line.replace(email, '') : line;
    const phone = withoutEmail.match(phonePattern)?.[0];
    if (phone && !fields.phone) fields.phone = phone;
    const label = (phone ? withoutEmail.replace(phone, '') : withoutEmail)
      .replace(/\b(?:e-?mail|phone|tel(?:efon)?)\s*:/giu, '').replace(/^[\s|,;]+|[\s|,;]+$/g, '');
    if (!label || /^(?:curriculum vitae|resume|résumé|cv)$/i.test(label)) continue;
    if (email || phone || /https?:|www\.|linkedin\.com|github\.com/i.test(label)) unmatched.push(label);
    else identity.push(label);
  }
  const [name, title, ...remainingContact] = identity;
  if (name && /^[\p{L}\p{M}'’.-]+(?:\s+[\p{L}\p{M}'’.-]+){1,5}$/u.test(name)) {
    fields.name = name;
    if (title && title.length <= 90) fields.title = title;
    else if (title) unmatched.push(title);
  } else {
    unmatched.push(...[name, title].filter(Boolean));
  }
  unmatched.push(...remainingContact);

  const summary = sections.summary.join('\n').trim();
  if (summary) fields.summary = summary;
  for (const key of ['experience', 'education']) {
    const entries = parseEntries(sections[key], key === 'experience', unmatched);
    if (entries.length) fields[key] = entries;
  }
  for (const key of ['technical', 'soft', 'languages']) {
    const value = sections[key].map(line => line.replace(bullet, '')).filter(Boolean).join(', ');
    if (value) fields.skills = { ...fields.skills, [key]: value };
  }
  unmatched.push(...sections.other.filter(Boolean));
  return { fields, unmatched };
}
