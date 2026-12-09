const listMarker = /^(?:[•●▪◦‣∙·○■□⁃–—]|[-*−](?=\s)|\d+[.)](?=\s))/u;

export function formatResponsibility(value) {
  const text = String(value ?? '').trim();
  return !text || listMarker.test(text) ? text : `• ${text}`;
}
