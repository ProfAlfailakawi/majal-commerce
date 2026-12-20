import React, { useState } from 'react';
import { FileDown } from 'lucide-react';
import { MajalLoader } from '../brand/MajalLoader';
import { tr } from '../../i18n';

/** One «تنزيل PDF» action: busy while the server lays the file out, and a plain Arabic line when it cannot. */
export const PdfButton: React.FC<{ label?: string; onDownload: () => Promise<void>; className?: string }> = ({ label = tr('تنزيل PDF'), onDownload, className }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try { await onDownload(); } catch (err) { setError(err instanceof Error ? err.message : tr('تعذّر إنشاء الملف.')); } finally { setBusy(false); }
  };
  return (
    <span className="inline-flex flex-col items-stretch gap-1">
      <button type="button" onClick={() => void run()} disabled={busy} aria-busy={busy}
        className={className ?? 'min-h-11 px-4 rounded-xl bg-white/5 border border-white/10 text-slate-100 text-xs font-black inline-flex items-center justify-center gap-2 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300'}>
        {busy ? <MajalLoader size={16} label={tr('جارٍ إنشاء الملف…')} /> : <FileDown className="w-4 h-4" aria-hidden="true" />}
        <span>{label}</span>
      </button>
      {error && <span role="alert" className="text-xs font-bold text-rose-300">{error}</span>}
    </span>
  );
};
