/*
 * «حسابٌ واحد»: الدخول بحساب Apple أو Google المربوط، وإدارة الربط من «أمان الحساب».
 *
 * لا يُنشئ هذا حساباً أبداً: الحساب يُنشأ بالبريد وكلمة المرور كما هو اليوم، ثم يربط صاحبه حساب
 * Apple أو Google من «أمان الحساب»، فيدخل به بعدها بلمسة. هويةٌ غير مربوطة تُرفض بـ«غير مربوط».
 * الخادم: server/identity-links.ts. الأزرار تختفي ما لم يُضبط المزوّد في الخادم، وفي تطبيقَي
 * Android وMac ونسخ iPhone الأقدم من iOS 17.4.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Link2, Unlink } from 'lucide-react';
import type { AuthSession } from '../../lib/authClient';
import {
  IDENTITY_PROVIDERS,
  PROVIDER_NAME,
  identityMessage,
  type IdentityOutcome,
  type IdentityProvider
} from '../../lib/linkedSignIn';
import {
  confirmIdentityLink,
  currentIdentityEnv,
  fetchIdentityLinks,
  fetchIdentityProviders,
  identitySurface,
  outcomeOf,
  parseIdentityReturn,
  redeemIdentityTicket,
  startIdentityFlow,
  stripIdentityReturn,
  takeStoredTicket,
  unlinkIdentity,
  addLinkedProvider,
  linkingRefused,
  localStore,
  readLinkedProviders,
  removeLinkedProvider,
  signinButtonProviders,
  writeLinkedProviders,
  type IdentityReturn,
  type IdentitySurface
} from '../../lib/linkedSignInClient';
import { MajalLoader } from '../brand/MajalLoader';
import { tr } from '../../i18n';

/** علامتا Apple وGoogle كما تشترطهما إرشادات كلٍّ منهما (ألوان Google رموز `--idp-google-*` في src/index.css). */
function AppleMark() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M16.37 12.75c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.78-3.32-1.8-1.41-.14-2.76.83-3.48.83-.72 0-1.82-.81-3-.79-1.54.02-2.96.9-3.76 2.28-1.6 2.78-.41 6.9 1.15 9.16.77 1.1 1.68 2.34 2.87 2.3 1.15-.05 1.59-.74 2.98-.74 1.39 0 1.78.74 3 .72 1.24-.02 2.02-1.12 2.78-2.23.87-1.28 1.23-2.52 1.25-2.58-.03-.01-2.4-.92-2.43-3.69zM14.1 5.98c.63-.77 1.06-1.83.94-2.89-.91.04-2.02.61-2.67 1.37-.58.67-1.1 1.76-.96 2.8 1.02.08 2.06-.52 2.69-1.28z" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path style={{ fill: 'var(--idp-google-red)' }} d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path style={{ fill: 'var(--idp-google-blue)' }} d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path style={{ fill: 'var(--idp-google-yellow)' }} d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path style={{ fill: 'var(--idp-google-green)' }} d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

const MARK: Record<IdentityProvider, () => React.ReactElement> = { apple: AppleMark, google: GoogleMark };
type Switches = Record<IdentityProvider, boolean>;
const OFF: Switches = { apple: false, google: false };

const providerButton = 'min-h-11 px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-slate-100 text-xs font-bold flex items-center justify-center gap-2 hover:bg-white/10 disabled:opacity-50 cursor-pointer transition focus-visible:ring-2 focus-visible:ring-gold-300 outline-none';

function useSurface(): IdentitySurface {
  const [surface] = useState<IdentitySurface>(() => identitySurface(currentIdentityEnv()));
  return surface;
}

/** يقرأ معاملات العودة مرة واحدة عند أول رسم ويمحوها من العنوان، لنوعٍ واحد (دخول أو ربط). */
function useReturnOnce(kind: 'signin' | 'link'): IdentityReturn | null {
  const ref = useRef<IdentityReturn | null | undefined>(undefined);
  if (ref.current === undefined) {
    const back = typeof window === 'undefined' ? null : parseIdentityReturn(window.location.search);
    ref.current = back && back.kind === kind ? back : null;
    if (ref.current) stripIdentityReturn(window.location, window.history);
  }
  return ref.current;
}

function sessionStore(): Storage | null {
  try { return window.sessionStorage; } catch { return null; }
}

/* ── أزرار نافذة الدخول ─────────────────────────────────────────────────────────────── */
export const LinkedSignInButtons: React.FC<{
  onSignedIn: (session: AuthSession) => void | Promise<void>;
  disabled?: boolean;
}> = ({ onSignedIn, disabled }) => {
  const surface = useSurface();
  const back = useReturnOnce('signin');
  const [switches, setSwitches] = useState<Switches>(OFF);
  // Owner decision: a provider's button shows only if this device already has an account linked to it.
  const [linkedHere, setLinkedHere] = useState<IdentityProvider[]>(() => readLinkedProviders(localStore()));
  const [busy, setBusy] = useState<IdentityProvider | 'return' | null>(back?.outcome === 'continue' ? 'return' : null);
  const [error, setError] = useState('');
  const [pendingMfa, setPendingMfa] = useState<{ ticket: string; verifier?: string; provider: IdentityProvider } | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  useEffect(() => {
    if (surface === 'none') return;
    let alive = true;
    void fetchIdentityProviders().then(result => {
      if (alive && result.ok) setSwitches({ apple: result.data?.apple === true, google: result.data?.google === true });
    });
    return () => { alive = false; };
  }, [surface]);

  const redeem = async (ticket: string, provider: IdentityProvider, verifier?: string, code?: string) => {
    const redeemed = await redeemIdentityTicket(ticket, verifier, code);
    if (redeemed.ok) {
      setPendingMfa(null);
      setLinkedHere(addLinkedProvider(localStore(), provider));
      await onSignedIn(redeemed.data as AuthSession);
      return;
    }
    const outcome = outcomeOf(redeemed);
    if (outcome === 'mfa-required') {
      setPendingMfa({ ticket, verifier, provider });
      setError(identityMessage('mfa-required', provider));
      return;
    }
    setPendingMfa(null);
    // The link is gone (unlinked elsewhere, password reset): stop offering this provider here.
    if (outcome === 'not-linked') setLinkedHere(removeLinkedProvider(localStore(), provider));
    setError(identityMessage(outcome, provider));
  };

  // Back from Apple/Google in this tab: redeem the one-time ticket the return page stored.
  const handled = useRef(false);
  useEffect(() => {
    if (!back || handled.current) return;
    handled.current = true;
    if (back.outcome !== 'continue') {
      if (back.outcome !== 'cancelled') setError(identityMessage(back.outcome, back.provider));
      return;
    }
    const stored = takeStoredTicket(sessionStore());
    if (!stored || stored.kind !== 'signin') { setBusy(null); setError(identityMessage('expired', back.provider)); return; }
    void redeem(stored.ticket, stored.provider).finally(() => setBusy(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = async (provider: IdentityProvider) => {
    if (busy) return;
    setError('');
    setBusy(provider);
    try {
      const result = await startIdentityFlow('signin', provider, { surface });
      if (result.kind === 'navigating') return;
      if (result.kind === 'outcome') {
        if (result.outcome !== 'cancelled') setError(identityMessage(result.outcome, provider));
        return;
      }
      await redeem(result.ticket, provider, result.verifier);
    } finally {
      setBusy(current => (current === provider ? null : current));
    }
  };

  const submitMfa = async () => {
    if (!pendingMfa || mfaCode.length !== 6) return;
    setBusy('return');
    setError('');
    try { await redeem(pendingMfa.ticket, pendingMfa.provider, pendingMfa.verifier, mfaCode); } finally { setBusy(null); setMfaCode(''); }
  };

  const visible = signinButtonProviders(switches, linkedHere);
  const showButtons = surface !== 'none' && visible.length > 0 && !pendingMfa;
  if (!showButtons && !error && !pendingMfa && busy !== 'return') return null;

  return (
    <div className="space-y-2.5" role="group" aria-label={tr('الدخول بحساب مربوط')}>
      {busy === 'return' && !pendingMfa && <div role="status" className="flex items-center justify-center gap-2 text-xs text-slate-300"><MajalLoader size={16} label={identityMessage('continue')} /><span>{identityMessage('continue')}</span></div>}
      {showButtons && <>
        <div className="flex items-center gap-3 text-xs text-slate-400" aria-hidden="true"><span className="h-px flex-1 bg-white/10" /><span>{tr('أو')}</span><span className="h-px flex-1 bg-white/10" /></div>
        <div className="grid grid-cols-2 gap-2">
          {visible.map(provider => {
            const Mark = MARK[provider];
            return (
              <button key={provider} type="button" className={providerButton} disabled={disabled || Boolean(busy)} aria-busy={busy === provider} onClick={() => void start(provider)}>
                <Mark /><span>{tr('الدخول عبر')} {PROVIDER_NAME[provider]}</span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-slate-400 leading-5 linked-signin-hint">{tr('لمن ربط حسابه من «أمان الحساب» بعد الدخول بكلمة المرور.')}</p>
      </>}
      {pendingMfa && <div className="space-y-2">
        <label className="block space-y-1.5">
          <span className="text-xs font-bold text-slate-200">{tr('رمز المصادقة الثنائية')}</span>
          <input inputMode="numeric" pattern="[0-9]{6}" value={mfaCode} onChange={event => setMfaCode(event.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="one-time-code" maxLength={6} dir="ltr" className="w-full rounded-xl bg-slate-950/55 border border-white/10 px-4 py-3 text-xl tracking-[0.4em] text-center text-slate-100 outline-none focus:border-gold-300/50 focus-visible:ring-2 focus-visible:ring-gold-300" />
        </label>
        <button type="button" onClick={() => void submitMfa()} disabled={mfaCode.length !== 6 || busy === 'return'} aria-busy={busy === 'return'} className="w-full px-4 py-2.5 rounded-xl bg-gold-500 text-slate-950 font-black text-sm disabled:opacity-50 cursor-pointer">{tr('تحقق وادخل')}</button>
      </div>}
      {error && <div role="alert" className="rounded-xl bg-rose-500/10 border border-rose-400/20 px-4 py-2.5 text-xs text-rose-200 leading-5">{error}</div>}
    </div>
  );
};

/* ── قسم «حسابات Apple وGoogle المربوطة» في أمان الحساب ─────────────────────────────── */
interface LinkRow { provider: IdentityProvider; label: string; linkedAt: string; lastUsedAt: string | null }

export const LinkedAccountsSection: React.FC = () => {
  const surface = useSurface();
  const back = useReturnOnce('link');
  const [loaded, setLoaded] = useState(false);
  const [available, setAvailable] = useState(false);
  const [refused, setRefused] = useState(false);
  const [switches, setSwitches] = useState<Switches>(OFF);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [linking, setLinking] = useState<IdentityProvider | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);

  const reload = async () => {
    const result = await fetchIdentityLinks();
    if (result.ok) {
      if (linkingRefused(result.data)) {
        // Admin roles: hide everything, and leave this device's flag alone (it may belong to another account).
        setRefused(true);
        setLinks([]);
        setLoaded(true);
        return;
      }
      setRefused(false);
      setAvailable(result.data?.available === true);
      setSwitches({ apple: result.data?.providers?.apple === true, google: result.data?.providers?.google === true });
      const rows: LinkRow[] = Array.isArray(result.data?.links) ? result.data.links : [];
      setLinks(rows);
      // The signed-in user's own list is the truth for this device's flag (empty list clears it).
      writeLinkedProviders(localStore(), rows.map(row => row.provider));
    }
    setLoaded(true);
  };

  const confirm = async (ticket: string, provider: IdentityProvider, verifier?: string) => {
    const result = await confirmIdentityLink(ticket, verifier);
    const outcome: IdentityOutcome = result.ok ? (result.data?.outcome === 'already-linked' ? 'already-linked' : 'linked') : outcomeOf(result);
    if (result.ok) addLinkedProvider(localStore(), provider);
    setNotice({ text: identityMessage(outcome, provider), ok: result.ok });
  };

  const handled = useRef(false);
  useEffect(() => {
    let alive = true;
    const run = async () => {
      if (back && !handled.current) {
        handled.current = true;
        if (back.outcome === 'continue') {
          const stored = takeStoredTicket(sessionStore());
          if (stored && stored.kind === 'link') { setBusy(true); await confirm(stored.ticket, stored.provider); setBusy(false); }
          else setNotice({ text: identityMessage('expired', back.provider), ok: false });
        } else if (back.outcome !== 'cancelled') {
          setNotice({ text: identityMessage(back.outcome, back.provider), ok: false });
        }
      }
      if (alive) await reload();
    };
    void run();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startLink = async (provider: IdentityProvider) => {
    if (!password) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await startIdentityFlow('link', provider, { surface, password });
      if (result.kind === 'navigating') return;
      setPassword('');
      if (result.kind === 'outcome') {
        if (result.outcome !== 'cancelled') setNotice({ text: identityMessage(result.outcome, provider), ok: false });
        return;
      }
      await confirm(result.ticket, provider, result.verifier);
      setLinking(null);
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const unlink = async (provider: IdentityProvider) => {
    setBusy(true);
    setNotice(null);
    const result = await unlinkIdentity(provider);
    if (result.ok) removeLinkedProvider(localStore(), provider);
    setNotice({ text: result.ok ? identityMessage('unlinked', provider) : (result.data?.error || identityMessage('failed', provider)), ok: result.ok });
    await reload();
    setBusy(false);
  };

  const linkedSet = new Set(links.map(row => row.provider));
  const linkable = IDENTITY_PROVIDERS.filter(provider => switches[provider] && !linkedSet.has(provider));
  const canLink = surface !== 'none' && available;
  // Nothing to show: providers off and nothing linked (and no message to deliver).
  if (loaded && !links.length && !(canLink && linkable.length) && !notice) return null;
  if (!loaded && !notice) return null;
  if (refused) return null;

  return (
    <section className="border-t border-white/10 pt-5 space-y-3" aria-labelledby="linked-accounts-title">
      <div>
        <h3 id="linked-accounts-title" className="text-sm font-black text-slate-100">{tr('الدخول عبر Apple أو Google')}</h3>
        <p className="text-xs text-slate-400 leading-6 mt-1">{tr('اربط حساب Apple أو Google بحسابك هذا لتدخل به بلمسة. لا يُنشئ الربط حساباً جديداً، ويُلغى تلقائياً عند تغيير كلمة المرور.')}</p>
      </div>

      {links.map(row => {
        const Mark = MARK[row.provider];
        return (
          <div key={row.provider} className="flex items-center justify-between gap-3 rounded-2xl p-3 bg-white/[0.03] border border-white/10">
            <div className="flex items-center gap-2 min-w-0 text-slate-100"><Mark /><div className="min-w-0"><div className="text-xs font-bold">{tr('حساب')} {PROVIDER_NAME[row.provider]}</div><div className="text-xs text-slate-400 truncate" dir="ltr">{row.label}</div></div></div>
            <button type="button" onClick={() => void unlink(row.provider)} disabled={busy} className="px-3 py-2 rounded-xl border border-white/10 text-slate-200 text-xs font-bold flex items-center gap-1.5 hover:bg-white/5 disabled:opacity-50 cursor-pointer"><Unlink className="w-3.5 h-3.5" aria-hidden="true" />{tr('إلغاء الربط')}</button>
          </div>
        );
      })}

      {canLink && linkable.length > 0 && (linking ? <div className="rounded-2xl p-4 bg-white/[0.03] border border-white/10 space-y-3">
        <label className="block space-y-2">
          <span className="text-xs font-bold text-slate-200">{tr('أكّد كلمة المرور لربط حساب')} {PROVIDER_NAME[linking]}</span>
          <input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} maxLength={128} dir="ltr" className="w-full rounded-xl bg-slate-950/60 border border-white/10 p-3 text-slate-100 outline-none focus:border-gold-300/50 focus-visible:ring-2 focus-visible:ring-gold-300" />
        </label>
        <div className="flex gap-2">
          <button type="button" onClick={() => { setLinking(null); setPassword(''); }} disabled={busy} className="flex-1 px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-slate-200 font-black text-xs">{tr('إلغاء')}</button>
          <button type="button" onClick={() => void startLink(linking)} disabled={busy || !password} aria-busy={busy} className="flex-1 px-4 py-2.5 rounded-xl bg-gold-500 text-slate-950 font-black text-xs disabled:opacity-50">{busy ? tr('جارٍ الفتح…') : tr('متابعة الربط')}</button>
        </div>
      </div> : <div className="grid grid-cols-2 gap-2">
        {linkable.map(provider => {
          const Mark = MARK[provider];
          return <button key={provider} type="button" onClick={() => { setLinking(provider); setNotice(null); }} disabled={busy} className={providerButton}><Mark /><Link2 className="w-3.5 h-3.5" aria-hidden="true" /><span>{tr('ربط')} {PROVIDER_NAME[provider]}</span></button>;
        })}
      </div>)}

      {notice && <div role={notice.ok ? 'status' : 'alert'} className={`rounded-xl px-4 py-2.5 text-xs leading-6 ${notice.ok ? 'bg-emerald-500/10 border border-emerald-400/20 text-emerald-200' : 'bg-rose-500/10 border border-rose-400/20 text-rose-200'}`}>{notice.text}</div>}
    </section>
  );
};
