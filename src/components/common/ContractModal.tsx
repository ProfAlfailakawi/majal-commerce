import React, { useState } from 'react';
import { X, FileText, CheckCircle2, ShieldCheck, PenTool, PenLine, Lock } from 'lucide-react';
import { DnaStatusHeader, DnaStepper, DnaStep, DnaStepState } from '../dna/DnaKit';
import { Contract } from '../../types/majal';
import { store } from '../../lib/store';
import { useDialogBehavior } from '../../hooks/useDialogBehavior';
import { IS_DEMO_MODE } from '../../lib/runtime';
import { paciClient } from '../../lib/paciClient';
import { statusLabel } from '../../lib/statusLabels';
import { MajalLoader } from '../brand/MajalLoader';
import { canSeeContractSignatureDetails } from '../../lib/permissions';
import { PdfButton } from './PdfButton';
import { downloadContractPdf, downloadDemoPdf } from '../../lib/pdfExport';
import { tr } from '../../i18n';

/** Two-letter signature stamp from a legal name (first letter of the first two words). */
const initials = (name: string) =>
  name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(word => word.charAt(0)).join(' ');

interface ContractModalProps {
  isOpen: boolean;
  onClose: () => void;
  contract: Contract;
}

export const ContractModal: React.FC<ContractModalProps> = ({
  isOpen,
  onClose,
  contract
}) => {
  const dialogRef = useDialogBehavior<HTMLDivElement>(isOpen, onClose);
  const [signatureName, setSignatureName] = useState(store.activeUser.name);
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [isSigning, setIsSigning] = useState(false);
  const [civilId, setCivilId] = useState('');
  const [paciRequestId, setPaciRequestId] = useState<string | null>(null);
  const [paciStatus, setPaciStatus] = useState<string | null>(null);
  const [paciDeepLink, setPaciDeepLink] = useState<string | null>(null);
  const [signError, setSignError] = useState<string | null>(null);

  if (!isOpen) return null;

  const collaboration = store.collaborations.find(c => c.id === contract.collaborationId);
  const canSignAsCreator = store.activeUser.role === 'CREATOR' && store.activeUser.creatorId === collaboration?.creatorId;
  const canSignAsHost = store.activeUser.role === 'HOST_OWNER' && store.activeUser.hostBusinessId === collaboration?.hostBusinessId;
  const canCurrentUserSign = canSignAsCreator || canSignAsHost;

  const handleSign = async () => {
    if (!agreedTerms || !canCurrentUserSign || !signatureName.trim()) return;
    setIsSigning(true);
    setSignError(null);
    try {
      if (IS_DEMO_MODE) {
        await Promise.resolve(store.signContract(contract.id, signatureName));
        onClose();
        return;
      }
      if (!/^\d{12}$/.test(civilId)) {
        setSignError(tr('أدخل الرقم المدني المكوّن من 12 رقمًا لبدء طلب هويتي.'));
        return;
      }
      if (!paciRequestId) {
        const request = await paciClient.requestAuth(civilId, 'CONTRACT_SIGNATURE');
        setPaciRequestId(request.requestId);
        setPaciStatus(request.status);
        setPaciDeepLink(request.deepLink || null);
        return;
      }
      const status = await paciClient.verifyStatus(paciRequestId);
      setPaciStatus(status.status);
      if (!status.verified) {
        setSignError(tr('طلب هويتي لم يُعتمد بعد (الحالة: {0}).', statusLabel(status.status)));
        return;
      }
      const signed = await Promise.resolve(store.signContractWithPaci(contract.id, paciRequestId));
      if (!signed) {
        setSignError(store.guardNotice?.message || tr('تعذّر تثبيت التوقيع على الخادم.'));
        return;
      }
      onClose();
    } catch (error) {
      setSignError(error instanceof Error ? error.message : tr('تعذّر إكمال التوقيع.'));
    } finally {
      setIsSigning(false);
    }
  };

  const hasUserSigned = canSignAsCreator ? !!contract.creatorSignedAt : canSignAsHost ? !!contract.hostSignedAt : false;
  const showSignForm = canCurrentUserSign && !hasUserSigned && contract.status !== 'FULLY_SIGNED';
  const signLabel = isSigning ? tr('جارٍ التحقق…') : IS_DEMO_MODE ? tr('محاكاة الموافقة على المسودة') : paciRequestId ? tr('تحقق من هويتي وثبّت التوقيع') : tr('ابدأ طلب التوقيع عبر هويتي');

  const fullySigned = contract.status === 'FULLY_SIGNED';
  // Who has signed: server signature records first (production), then the local timestamps
  // (demo). FULLY_SIGNED means both sides signed, even if an older payload omits the rows.
  const creatorRecord = contract.signatures?.find(sig => sig.signerSide === 'CREATOR');
  const hostRecord = contract.signatures?.find(sig => sig.signerSide === 'HOST');
  const creatorSignedAt = creatorRecord?.signedAt || contract.creatorSignedAt;
  const hostSignedAt = hostRecord?.signedAt || contract.hostSignedAt;
  const creatorSigned = fullySigned || !!creatorRecord || !!contract.creatorSignedAt;
  const hostSigned = fullySigned || !!hostRecord || !!contract.hostSignedAt;
  // The audit reference is signature evidence: host side only for SIGN_CONTRACT (HOST_OWNER).
  const showAuditRefs = canSeeContractSignatureDetails(store.activeUser);
  const creatorAuditRef = !showAuditRefs ? undefined : creatorRecord ? creatorRecord.signatureEvidenceSha256 : contract.creatorSignedAt ? contract.creatorSignerIp : undefined;
  const hostAuditRef = !showAuditRefs ? undefined : hostRecord ? hostRecord.signatureEvidenceSha256 : contract.hostSignedAt ? contract.hostSignerIp : undefined;
  const signedTitle = (name: string, at?: string) => (at ? `${name} — ${new Date(at).toLocaleString('ar-KW-u-nu-latn')}` : name);

  const paciBadge = paciStatus ? statusLabel(paciStatus) : undefined;
  const pathDone = [true, creatorSigned, hostSigned, fullySigned];
  const firstOpen = pathDone.indexOf(false);
  const stepState = (i: number): DnaStepState => (pathDone[i] ? 'done' : i === firstOpen ? 'current' : 'pending');
  const signingSteps: DnaStep[] = [
    { key: 'draft', label: tr('مسودة'), state: stepState(0), icon: <FileText /> },
    {
      key: 'creator',
      label: tr('المبدع'),
      state: stepState(1),
      stamp: creatorSigned ? initials(contract.creatorLegalName) : undefined,
      badge: canSignAsCreator ? paciBadge : undefined,
      title: creatorSigned ? signedTitle(contract.creatorLegalName, creatorSignedAt) : tr('في انتظار التوقيع')
    },
    {
      key: 'host',
      label: tr('المنشأة'),
      state: stepState(2),
      stamp: hostSigned ? initials(contract.hostCommercialName) : undefined,
      badge: canSignAsHost ? paciBadge : undefined,
      title: hostSigned ? signedTitle(contract.hostCommercialName, hostSignedAt) : tr('في انتظار التوقيع')
    },
    { key: 'signed', label: tr('موقّع'), state: stepState(3), icon: <ShieldCheck /> }
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="contract-modal-title" className="bg-slate-900 border border-slate-800 rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl text-slate-100 flex flex-col max-h-[92dvh]">
        
        {/* Header: status tile + status + the sign action, then the signing path. */}
        <div className="p-5 border-b border-slate-700/70 bg-slate-900">
          <DnaStatusHeader
            as="div"
            icon={<FileText />}
            tone={contract.status === 'FULLY_SIGNED' ? 'accent' : 'neutral'}
            divider="dashed"
            title={statusLabel(contract.status)}
            subtitle={
              <>
                <span id="contract-modal-title">{tr('مسودة شراكة تجريبية — غير ملزمة')}</span>
                {' · '}
                {contract.status === 'FULLY_SIGNED' ? tr('اكتملت المحاكاة') : tr('محاكاة موافقات')}
                {' · '}{tr('نسخة العقد التشغيلية رقم:')} <span className="font-mono font-bold">{contract.versionNumber}</span>
              </>
            }
            actions={
              <>
                {showSignForm && (
                  <button
                    type="button"
                    onClick={handleSign}
                    disabled={!agreedTerms || isSigning}
                    aria-busy={isSigning}
                    aria-label={signLabel}
                    title={signLabel}
                    className="dna-btnp disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {isSigning ? <MajalLoader size={16} label={tr('جارٍ التحقق من التوقيع…')} /> : <PenLine />}
                    <span>{tr('توقيع')}</span>
                  </button>
                )}
                <button type="button" onClick={onClose} aria-label={tr('إغلاق مسودة العقد')} className="dna-ibtn">
                  <X />
                </button>
              </>
            }
          >
            <DnaStepper
              size="md"
              ariaLabel={tr('مسار توقيع العقد')}
              playKey={`contract:${contract.id}`}
              stepMs={450}
              steps={signingSteps}
            />
          </DnaStatusHeader>
        </div>

        {/* Contract Legal Body */}
        <div className="p-6 overflow-y-auto space-y-6 text-xs leading-relaxed text-slate-300">
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 leading-6 flex gap-2"><Lock className="w-4 h-4 shrink-0 mt-1" />{tr('هذه شاشة عرض للعقد فقط. لا تصبح التواقيع ملزمة حتى ربط هوية موثقة، تجميد نسخة المستند، واعتماد المسار القانوني.')}</div>
          
          {/* Parties block */}
          <div className="p-4 bg-slate-950 rounded-xl border border-slate-800 space-y-2">
            <h4 className="font-bold text-gold-300 text-sm">{tr('أطراف الاتفاقية التجارية:')}</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-slate-400 block">{tr('الطرف الأول (المبدع وصاحب الحق):')}</span>
                <span className="font-bold text-slate-100 block">{contract.creatorLegalName}</span>
              </div>
              <div>
                <span className="text-slate-400 block">{tr('الطرف الثاني (المنشأة الحاضنة المرخّصة):')}</span>
                <span className="font-bold text-slate-100 block">{contract.hostCommercialName}</span>
              </div>
            </div>
          </div>

          {/* Terms summary box */}
          <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-3">
            <h4 className="font-bold text-slate-200 text-sm">{tr('شروط الشراكة التجارية والمالية:')}</h4>
            
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                <span className="text-slate-400 text-xs block">{tr('سعر البيع المعتمد')}</span>
                <span className="font-bold text-gold-300 text-sm">{contract.terms.sellingPriceKwd.toFixed(3)} {tr('د.ك')}</span>
              </div>
              <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                <span className="text-slate-400 text-xs block">{tr('نسبة حقوق المبدع')}</span>
                <span className="font-bold text-gold-300 text-sm">{contract.terms.creatorRoyaltyRatePercent}{tr('% من المبيعات')}</span>
              </div>
              <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                <span className="text-slate-400 text-xs block">{tr('عمولة تشغيل المنصة')}</span>
                <span className="font-bold text-slate-300 text-sm">{contract.terms.platformFeePercent}%</span>
              </div>
              <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                <span className="text-slate-400 text-xs block">{tr('مدة العقد الحصري')}</span>
                <span className="font-bold text-slate-200 text-sm">{contract.terms.termMonths} {tr('شهراً')}</span>
              </div>
              <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                <span className="text-slate-400 text-xs block">{tr('نطاق الحصرية')}</span>
                <span className="font-bold text-slate-200 text-sm">{contract.terms.exclusivityType === 'EXCLUSIVE' ? tr('حصري لدولة الكويت') : tr('غير حصري')}</span>
              </div>
              <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                <span className="text-slate-400 text-xs block">{tr('الحد الأدنى للإنتاج')}</span>
                <span className="font-bold text-slate-200 text-sm">{contract.terms.minimumCommitmentUnits} {tr('قطعة')}</span>
              </div>
            </div>
          </div>

          {/* Legal Clauses */}
          <div className="space-y-3 p-4 bg-slate-950/60 rounded-xl border border-slate-800 text-xs text-slate-400 space-y-2">
            <p><strong>{tr('بند السرية والملكية الفكرية:')}</strong> {tr('تظل جميع الحقوق السرية الخاصة بالوصفة والخلطة مملوكة حصرياً للطرف الأول. يلتزم الطرف الثاني بعدم تسريب الوصفة أو استخدامها بعد انتهاء مدة العقد.')}</p>
            <p><strong>{tr('بند الجودة والرقابة:')}</strong> {tr('يلتزم الطرف الثاني بالنسخة التشغيلية المتفق عليها وبالمتطلبات النظامية التي تنطبق على نشاطه وقت التنفيذ؛ يجب اعتماد الصياغة النهائية من المستشار القانوني قبل الاستخدام التجاري.')}</p>
            <p><strong>{tr('بند المستحقات:')}</strong> {tr('تحتسب مجال الاستحقاقات وفق شروط العرض المسجلة، بينما يظل تنفيذ الدفع وتأكيده خطوة منفصلة عبر قناة الدفع أو التسوية المعتمدة خارجيًا.')}</p>
          </div>

          {/* Signatures status block */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 gap-4 pt-2">
            
            {/* Creator signature box */}
            <div className={`p-4 rounded-xl border ${creatorSigned ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-slate-950 border-slate-800 text-slate-400'}`}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-bold text-xs">{tr('توقيع الطرف الأول (المبدع)')}</span>
                {creatorSigned && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
              </div>
              {creatorSigned ? (
                <div className="text-xs">
                  <p className="font-bold text-slate-100">{contract.creatorLegalName}</p>
                  {creatorSignedAt && <p className="text-slate-400 text-xs">{tr('تاريخ التوقيع:')} {new Date(creatorSignedAt).toLocaleString('ar-KW-u-nu-latn')}</p>}
                  {creatorAuditRef && <p className="text-slate-400 text-xs font-mono break-all">Session Audit Ref: {creatorAuditRef}</p>}
                </div>
              ) : (
                <span className="text-amber-400 font-semibold text-xs">{tr('في انتظار التوقيع...')}</span>
              )}
            </div>

            {/* Host signature box */}
            <div className={`p-4 rounded-xl border ${hostSigned ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-slate-950 border-slate-800 text-slate-400'}`}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-bold text-xs">{tr('توقيع الطرف الثاني (المنشأة)')}</span>
                {hostSigned && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
              </div>
              {hostSigned ? (
                <div className="text-xs">
                  <p className="font-bold text-slate-100">{contract.hostCommercialName}</p>
                  {hostSignedAt && <p className="text-slate-400 text-xs">{tr('تاريخ التوقيع:')} {new Date(hostSignedAt).toLocaleString('ar-KW-u-nu-latn')}</p>}
                  {hostAuditRef && <p className="text-slate-400 text-xs font-mono break-all">Session Audit Ref: {hostAuditRef}</p>}
                </div>
              ) : (
                <span className="text-amber-400 font-semibold text-xs">{tr('في انتظار التوقيع...')}</span>
              )}
            </div>

          </div>

          {/* Signature box is shown only to an authorized contractual party. */}
          {showSignForm && (
            <div className="p-4 bg-gold-500/5 border border-gold-500/25 rounded-xl space-y-3">
              <h5 className="font-bold text-gold-300 flex items-center gap-2">
                <PenTool className="w-4 h-4 text-gold-300" />
                <span>{IS_DEMO_MODE ? tr('محاكاة موافقتك المحلية بصفتك ({0})', store.activeUser.name) : tr('تسجيل موافقتك بصفتك ({0})', store.activeUser.name)}</span>
              </h5>

              <p role="note" className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200 font-bold leading-6">
                <Lock className="w-4 h-4 shrink-0 mt-1" aria-hidden="true" />
                <span>{tr('توقيعك هنا تسجيل موافقة داخل مجال، وليس توقيعًا ملزمًا قانونيًا بعد.')}</span>
              </p>

              <div>
                <label className="block text-slate-300 mb-1">{tr('الاسم القانوني الكامل للتوقيع:')}</label>
                <input
                  type="text"
                  value={signatureName}
                  onChange={(e) => setSignatureName(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-slate-100 font-bold focus:outline-none focus:border-gold-500 focus-visible:ring-2 focus-visible:ring-gold-300"
                />
              </div>

              {!IS_DEMO_MODE && (
                <div className="rounded-xl border border-slate-700 bg-slate-950/40 p-3 space-y-2">
                  <label className="block text-xs font-bold text-slate-200">{tr('الرقم المدني لطلب هويتي')}</label>
                  <input
                    inputMode="numeric"
                    autoComplete="off"
                    value={civilId}
                    onChange={e => setCivilId(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    placeholder={tr('12 رقمًا')}
                    aria-label={tr('الرقم المدني لطلب هويتي')}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-slate-100 font-mono"
                  />
                  {paciRequestId && <p className="text-xs text-slate-400">{tr('طلب PACI:')} <span className="font-mono text-gold-300">{paciRequestId}</span> — {paciStatus || 'PENDING'}</p>}
                  {paciDeepLink && <a href={paciDeepLink} rel="noreferrer" className="inline-flex text-xs font-bold text-gold-300 underline">{tr('فتح الطلب في تطبيق هويتي')}</a>}
                  {signError && <p role="alert" className="text-xs text-rose-300">{signError}</p>}
                </div>
              )}

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="agree_terms"
                  checked={agreedTerms}
                  onChange={(e) => setAgreedTerms(e.target.checked)}
                  className="rounded bg-slate-800 border-slate-700 text-gold-500 focus:ring-gold-500"
                />
                <label htmlFor="agree_terms" className="text-slate-300 cursor-pointer">{tr('أقر بقراءة وتدقيق كافة بنود العقد وشروط الحقوق والتسويات وأوافق على تسجيل هذه الموافقة. في الإنتاج لا يثبت التوقيع إلا بعد تحقق PACI الموثق على نسخة العقد الحالية.')}
                </label>
              </div>

              <p className="flex items-center gap-2 text-xs text-slate-400">
                <PenLine className="w-4 h-4 text-gold-300 shrink-0" aria-hidden="true" />
                <span>{signLabel} {tr('— زر «توقيع» أعلى العقد.')}</span>
              </p>
            </div>
          )}

          {!canCurrentUserSign && contract.status !== 'FULLY_SIGNED' && (
            <div className="p-4 rounded-xl bg-slate-950/40 border border-slate-700/60 text-xs text-slate-400 leading-6">{tr('وضع مشاهدة فقط: التوقيع متاح للمبدع صاحب التعاون أو مالك المنشأة المرتبطة بالعقد فقط.')}
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-800/80 border-t border-slate-700 flex flex-wrap items-start justify-end gap-3">
          <PdfButton onDownload={() => IS_DEMO_MODE ? downloadDemoPdf('contract', {
            id: contract.id, versionNumber: contract.versionNumber, status: contract.status, createdAt: contract.createdAt,
            creatorName: contract.creatorLegalName, hostName: contract.hostCommercialName,
            terms: {
              sellingPriceFils: Math.round(contract.terms.sellingPriceKwd * 1000), creatorRoyaltyBasisPoints: Math.round(contract.terms.creatorRoyaltyRatePercent * 100),
              platformFeeBasisPoints: Math.round(contract.terms.platformFeePercent * 100), termMonths: contract.terms.termMonths,
              exclusivityType: contract.terms.exclusivityType, minimumCommitmentUnits: contract.terms.minimumCommitmentUnits
            },
            creatorSignedAt: creatorSignedAt, hostSignedAt: hostSignedAt
          }) : downloadContractPdf(contract.id)} />
          <button
            onClick={onClose}
            className="px-5 py-2 bg-slate-700 hover:bg-slate-600 text-slate-100 font-bold rounded-xl transition-colors"
          >{tr('إغلاق العقد')}
          </button>
        </div>

      </div>
    </div>
  );
};
