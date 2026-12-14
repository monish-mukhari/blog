export function draftKey(id?: string) {
  const token = localStorage.getItem('token');
  try {
    const payload = JSON.parse(atob(token!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (typeof payload.id === 'string' && payload.exp > Date.now() / 1000)
      return 'inkwell:draft:' + payload.id + ':' + (id || 'new');
  } catch {
    return null;
  }
  return null;
}
export function signOutLocally(confirmed = false) {
  const prefix = draftKey()?.slice(0, -3);
  const keys = prefix ? Object.keys(localStorage).filter((key) => key.startsWith(prefix)) : [];
  if (
    !confirmed &&
    keys.length &&
    !confirm('Signing out will remove unsynced drafts on this device. Continue?')
  )
    return false;
  keys.forEach((key) => localStorage.removeItem(key));
  localStorage.removeItem('token');
  return true;
}
