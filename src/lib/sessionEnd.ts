// When the session is due to end by itself. Kept across reloads so the iOS app can tell that ending from a sign-out
// (native/nativeData.ts): a sign-out removes it first.
const sessionEndKey = 'majal_session_ends';

export function setSessionEnd(expiresAt: string | null) {
  try {
    if (expiresAt) localStorage.setItem(sessionEndKey, expiresAt);
    else localStorage.removeItem(sessionEndKey);
  } catch { /* storage unavailable: nothing is ever read as «ran out» */ }
}

/** True only for a session that reached its own end and was not signed out. Unknown is false. */
export function sessionRanOut(now = Date.now()) {
  try {
    return now >= Date.parse(localStorage.getItem(sessionEndKey) ?? '');
  } catch {
    return false;
  }
}
