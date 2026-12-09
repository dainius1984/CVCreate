export function isCVDefaultActive(settings, field) {
  // Older settings omit switches the user never changed.
  return settings?.enabled?.[field] !== false;
}
