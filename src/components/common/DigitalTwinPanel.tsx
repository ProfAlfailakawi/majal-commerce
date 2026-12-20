import React, { useMemo, useState } from 'react';
import {
  Boxes,
  GitCompareArrows,
  History,
  LockKeyhole,
  PackageCheck,
  ScrollText,
  Store,
  Wallet,
  ShieldCheck,
  Activity,
  ChevronDown,
  ChevronUp,
  ArrowUp,
  ArrowDown,
  Minus
} from 'lucide-react';
import { store } from '../../lib/store';
import { CreatorProduct } from '../../types/majal';
import { hasPermission } from '../../lib/permissions';
import { StatusPill } from './StatusPill';
import { statusLabel } from '../../lib/statusLabels';
import { tr } from '../../i18n';

/** Direction of change between the two shown values. Icon + hidden text; no new numbers. */
const Delta: React.FC<{ now?: number; before?: number; goodWhen: 'up' | 'down' }> = ({ now, before, goodWhen }) => {
  if (typeof now !== 'number' || typeof before !== 'number') return null;
  const dir = now > before ? 'up' : now < before ? 'down' : 'same';
  const cls = dir === 'same' ? 'text-slate-400' : dir === goodWhen ? 'text-emerald-300' : 'text-amber-300';
  const Icon = dir === 'up' ? ArrowUp : dir === 'down' ? ArrowDown : Minus;
  const text = dir === 'up' ? tr('أعلى من السابقة') : dir === 'down' ? tr('أقل من السابقة') : tr('دون تغيير عن السابقة');
  return <span className={`inline-flex items-center ms-1 align-middle ${cls}`} title={text}><Icon className="w-3.5 h-3.5" aria-hidden="true" /><span className="sr-only">{text}</span></span>;
};

interface DigitalTwinPanelProps {
  product: CreatorProduct;
  hostBusinessId?: string;
  collaborationId?: string;
}

export const DigitalTwinPanel: React.FC<DigitalTwinPanelProps> = ({ product, hostBusinessId, collaborationId }) => {
  const [expanded, setExpanded] = useState(true);
  const [compareMode, setCompareMode] = useState(false);

  const twin = useMemo(() => {
    const collaboration = store.collaborations.find(c =>
      c.productId === product.id &&
      (!collaborationId || c.id === collaborationId) &&
      (!hostBusinessId || c.hostBusinessId === hostBusinessId)
    );
    const launch = store.launches.find(l =>
      l.productId === product.id &&
      (!hostBusinessId || l.hostBusinessId === hostBusinessId) &&
      (!collaboration || l.collaborationId === collaboration.id)
    );
    const contract = collaboration?.contract;
    const recipeVersions = store.recipeVersions.filter(v => v.productId === product.id);
    const grants = store.recipeGrants.filter(g => g.productId === product.id && (!hostBusinessId || g.hostBusinessId === hostBusinessId));
    const orders = store.orders.filter(o =>
      o.productId === product.id &&
      o.status === 'COMPLETED' &&
      (!hostBusinessId || o.hostBusinessId === hostBusinessId) &&
      (!launch || o.launchId === launch.id)
    );
    const reviews = store.reviews.filter(r => r.productId === product.id && (!launch || r.launchId === launch.id));
    const revenue = orders.reduce((s, o) => s + o.grossAmountKwd, 0);
    const creatorRoyalty = orders.reduce((s, o) => s + o.creatorRoyaltyKwd, 0);
    const keepVotes = reviews.length ? Math.round((reviews.filter(r => r.keepItVote).length / reviews.length) * 100) : 0;
    return { collaboration, launch, contract, recipeVersions, grants, orders, reviews, revenue, creatorRoyalty, keepVotes };
  }, [product.id, hostBusinessId, collaborationId]);

  const approvedGrant = hostBusinessId
    ? twin.grants.find(grant =>
        grant.hostBusinessId === hostBusinessId &&
        grant.status === 'APPROVED' &&
        (!grant.expiresAt || new Date(grant.expiresAt).getTime() > Date.now())
      )
    : undefined;
  const isCreatorOwner = store.activeUser.role === 'CREATOR' && store.activeUser.creatorId === product.creatorId;
  const canSeeRecipeDerived = isCreatorOwner || Boolean(hostBusinessId && approvedGrant && approvedGrant.disclosureLevel >= 2);

  const sortedRecipes = canSeeRecipeDerived
    ? [...twin.recipeVersions].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    : [];
  const currentRecipe = sortedRecipes.find(r => r.versionNumber === product.currentRecipeVersion) || sortedRecipes[0];
  const previousRecipe = sortedRecipes.find(r => r.id !== currentRecipe?.id);
  const recipeUnitCost = (recipe: typeof currentRecipe) => recipe && recipe.yield > 0 ? recipe.ingredients.reduce((sum, item) => sum + item.estimatedCostKwd, 0) / recipe.yield : undefined;
  const currentRecipeUnitCost = recipeUnitCost(currentRecipe);
  const previousRecipeUnitCost = recipeUnitCost(previousRecipe);
  const canSeeFinancials = isCreatorOwner || Boolean(
    hostBusinessId &&
    store.activeUser.hostBusinessId === hostBusinessId &&
    hasPermission(store.activeUser, 'VIEW_HOST_FINANCE')
  );

  return (
    <section className="glass-panel rounded-3xl border border-white/10 overflow-hidden">
      <button
        onClick={() => setExpanded(v => !v)}
        className="w-full flex items-center justify-between p-5 md:p-6 text-start hover:bg-white/[0.03] transition-colors"
      >
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gold-500/10 border border-gold-300/20 flex items-center justify-center text-gold-300">
            <Boxes className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-black text-lg text-slate-100">{tr('التوأم الرقمي للمنتج')}</h3>
              <StatusPill status="LIVE" prefix={tr('السجل')} />
            </div>
            <p className="text-xs text-slate-400 mt-1">{tr('كل حياة المنتج في سجل واحد: الوصفة، العقد، الإطلاق، المبيعات، الأذونات والتاريخ.')}</p>
          </div>
        </div>
        {expanded ? <ChevronUp className="w-5 h-5 text-slate-400" /> : <ChevronDown className="w-5 h-5 text-slate-400" />}
      </button>

      {expanded && (
        <div className="p-5 md:p-6 pt-0 space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: tr('نسخة الوصفة'), value: product.currentRecipeVersion, icon: <History className="w-4 h-4" /> },
              { label: tr('حالة العقد'), value: twin.contract?.status ? statusLabel(twin.contract.status) : tr('لا يوجد'), icon: <ScrollText className="w-4 h-4" /> },
              { label: tr('المبيعات المسجلة'), value: canSeeFinancials ? tr('{0} د.ك', twin.revenue.toFixed(3)) : tr('محجوب حسب الدور'), icon: <Store className="w-4 h-4" /> },
              { label: tr('مستحقات المبدع'), value: canSeeFinancials ? tr('{0} د.ك', twin.creatorRoyalty.toFixed(3)) : tr('محجوب حسب الدور'), icon: <Wallet className="w-4 h-4" /> }
            ].map((item, idx) => (
              <div key={idx} className="rounded-2xl p-4 bg-white/5 border border-white/10">
                <div className="flex items-center gap-2 text-gold-300">{item.icon}<span className="text-xs text-slate-400">{item.label}</span></div>
                <div className="mt-2 font-black text-slate-100 text-sm font-mono">{item.value}</div>
              </div>
            ))}
          </div>

          <div className="grid lg:grid-cols-[1.15fr_.85fr] gap-4">
            <div className="rounded-2xl p-4 bg-white/5 border border-white/10 space-y-4 lg:self-start">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 font-bold text-slate-100">
                  <GitCompareArrows className="w-5 h-5 text-sky-300" />
                  <span>{tr('مقارنة بين إصدارين')}</span>
                </div>
                <button
                  onClick={() => setCompareMode(v => !v)}
                  className={`shrink-0 whitespace-nowrap px-3 py-2 rounded-xl text-xs font-bold ${compareMode ? 'bg-sky-400 text-slate-950' : 'bg-white/5 text-slate-300 border border-white/10'}`}
                >
                  {compareMode ? tr('إغلاق المقارنة') : tr('قارن نسختين')}
                </button>
              </div>

              {!canSeeRecipeDerived ? (
                <div className="rounded-xl p-4 bg-fuchsia-500/5 border border-fuchsia-400/15 text-xs text-slate-300 leading-6 flex gap-2">
                  <LockKeyhole className="w-4 h-4 text-fuchsia-300 shrink-0 mt-1" />{tr('تفاصيل التكلفة والعائد وسجل تغييرات الوصفة محجوبة حتى يمنح المبدع إذن اطلاع صالحًا لهذه المنشأة (الدرجة 2 على الأقل).')}
                </div>
              ) : compareMode ? (
                <div className="grid sm:grid-cols-2 md:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl p-4 bg-slate-950/60 border border-white/10">
                    <div className="font-black text-sky-300">{tr('الحالية —')} {currentRecipe?.versionNumber || product.currentRecipeVersion}</div>
                    <div className="mt-3 space-y-2 text-slate-400">
                      <div>{tr('تكلفة المكونات/حصة من هذه النسخة:')} <strong className="text-slate-100">{currentRecipeUnitCost !== undefined ? tr('{0} د.ك', currentRecipeUnitCost.toFixed(3)) : tr('غير مسجل')}</strong><Delta now={currentRecipeUnitCost} before={previousRecipeUnitCost} goodWhen="down" /></div>
                      <div>{tr('حجم الدفعة:')} <strong className="text-slate-100">{currentRecipe?.batchSize || tr('غير مسجل')}</strong></div>
                      <div>{tr('العائد المعياري:')} <strong className="text-slate-100">{currentRecipe?.yield ?? tr('غير مسجل')} {tr('حصة')}</strong><Delta now={currentRecipe?.yield} before={previousRecipe?.yield} goodWhen="up" /></div>
                      <div>{tr('ملاحظة النسخة:')} <strong className="text-slate-100">{currentRecipe?.changeLogNote || tr('لا توجد ملاحظة')}</strong></div>
                    </div>
                  </div>
                  <div className="rounded-xl p-4 bg-slate-950/60 border border-white/10">
                    <div className="font-black text-slate-300">{tr('السابقة —')} {previousRecipe?.versionNumber || 'V0.9'}</div>
                    <div className="mt-3 space-y-2 text-slate-400">
                      <div>{tr('تكلفة المكونات/حصة:')} <strong className="text-slate-100">{previousRecipeUnitCost !== undefined ? tr('{0} د.ك', previousRecipeUnitCost.toFixed(3)) : tr('غير مسجل')}</strong></div>
                      <div>{tr('حجم الدفعة:')} <strong className="text-slate-100">{previousRecipe?.batchSize || tr('غير مسجل')}</strong></div>
                      <div>{tr('العائد المعياري:')} <strong className="text-slate-100">{previousRecipe?.yield ?? tr('غير مسجل')} {tr('حصة')}</strong></div>
                      <div>{tr('ملاحظة النسخة:')} <strong className="text-slate-100">{previousRecipe?.changeLogNote || tr('لا توجد نسخة سابقة قابلة للمقارنة')}</strong></div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-slate-400 leading-6">{tr('فعّل المقارنة لترى كيف تطورت تكلفة المنتج، نسخة الوصفة، وقت التحضير والسعر التجاري من إصدار سابق إلى الإصدار الحالي.')}
                </div>
              )}
            </div>

            <div className="rounded-2xl p-4 bg-white/5 border border-white/10 space-y-3 text-xs">
              <div className="font-bold text-slate-100 flex items-center gap-2"><Activity className="w-4 h-4 text-emerald-300" /> {tr('صحة التوأم الرقمي')}</div>
              {[
                [<LockKeyhole className="w-4 h-4 text-fuchsia-300" />, tr('أذونات الوصفة'), tr('{0} إذن', twin.grants.length)],
                [<PackageCheck className="w-4 h-4 text-sky-300" />, tr('الإطلاق'), twin.launch?.status ? statusLabel(twin.launch.status) : tr('غير مباشر')],
                [<ShieldCheck className="w-4 h-4 text-emerald-300" />, tr('بوابة الإطلاق'), twin.launch?.gateChecklist.allRequirementsPassed ? tr('مكتمل') : tr('يحتاج مراجعة')],
                [<Store className="w-4 h-4 text-gold-300" />, tr('خلّوه — يبقى في المنيو'), `${twin.keepVotes}%`]
              ].map(([icon, label, value], idx) => (
                <div key={idx} className="flex items-center justify-between p-3 rounded-xl bg-slate-950/50 border border-white/10">
                  <div className="flex items-center gap-2">{icon as React.ReactNode}<span className="text-slate-400">{label as string}</span></div>
                  <strong className="text-slate-100">{value as string}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
