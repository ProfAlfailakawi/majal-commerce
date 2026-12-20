import React, { useEffect, useState } from 'react';
import {
  Activity,
  BadgeCheck,
  ChevronDown,
  Building2,
  Crown,
  Database,
  FileKey2,
  KeyRound,
  Network,
  Scale,
  ScrollText,
  Server,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users
} from 'lucide-react';
import { store } from '../../lib/store';
import { getRolePermissions, roleLabel, permissionLabel } from '../../lib/permissions';
import { UserRole } from '../../types/majal';
import { roleChangeOptions } from '../../lib/assignableRoles';
import { TrustEngine } from './TrustEngine';
import { MarketplaceLiquidity } from './MarketplaceLiquidity';
import { PermissionMatrix } from './PermissionMatrix';
import { AdminAuditLogs } from './AdminAuditLogs';
import { MajalPulse } from './MajalPulse';
import { PlatformPolicyCenter } from './PlatformPolicyCenter';
import { PredictiveInterventionRadar } from './PredictiveInterventionRadar';
import { IS_DEMO_MODE } from '../../lib/runtime';
import { SurfaceTabs } from '../common/SurfaceTabs';
import { Avatar } from '../common/Avatar';
import { DnaFlash } from '../dna/DnaKit';
import { kwdFromFils, useAdminMetrics } from '../../lib/adminMetrics';
import { MetricsStatus } from './MetricsStatus';
import { tr } from '../../i18n';

/** Icon + two-word label + optional state. The long sentence stays available as a tooltip. */
const InfoChip: React.FC<{ icon: React.ReactNode; label: string; status?: string; hint?: string }> = ({ icon, label, status, hint }) => (
  <div title={hint} className="flex items-center gap-2.5 rounded-xl p-3 bg-white/5 border border-white/10 min-w-0">
    <span className="shrink-0" aria-hidden="true">{icon}</span>
    <span className="font-black text-sm text-slate-100 truncate">{label}</span>
    {status && <span className="ms-auto shrink-0 text-xs text-slate-400">{status}</span>}
    {hint && <span className="sr-only">{hint}</span>}
  </div>
);

export const SuperAdminDashboard: React.FC = () => {
  const [, setTick] = useState(0);
  const [userQuery, setUserQuery] = useState('');
  const [userLimit, setUserLimit] = useState(24);
  useEffect(() => store.subscribe(() => setTick(t => t + 1)), []);
  const [activeTab, setActiveTab] = useState<'COMMAND' | 'PERMISSIONS' | 'LIQUIDITY' | 'TRUST' | 'SYSTEM' | 'AUDIT'>('COMMAND');

  const { metrics: platform, error: metricsError, real: metricsReal } = useAdminMetrics();
  const dash = (value: string) => (platform ? value : '—');
  const metrics = {
    gmv: dash(kwdFromFils(platform?.sales.grossFils ?? 0)),
    platform: dash(kwdFromFils(platform?.sales.platformFeeFils ?? 0)),
    live: dash(String(platform?.launches.live ?? 0)),
    signed: dash(String(platform?.contracts.fullySigned ?? 0))
  };

  useEffect(() => { if (activeTab === 'PERMISSIONS' && !IS_DEMO_MODE) void store.loadManageableUsers(); }, [activeTab]);
  const roleRows: UserRole[] = ['SUPER_ADMIN','ADMIN','HOST_OWNER','HOST_OPERATIONS','HOST_CHEF','HOST_FINANCE','HOST_MARKETING','HOST_SUPPORT','CREATOR','CONSUMER'];

  const tabs = [
    ['COMMAND', tr('مركز القيادة')],
    ['PERMISSIONS', tr('الصلاحيات')],
    ['LIQUIDITY', tr('سيولة السوق')],
    ['TRUST', tr('الثقة والمخاطر')],
    ['SYSTEM', tr('النظام')],
    ['AUDIT', tr('سجل التدقيق')]
  ] as const;

  useEffect(() => {
    const term = userQuery.trim();
    if (term.length < 2) return;
    const timer = window.setTimeout(() => { void store.searchUsers(term); }, 350);
    return () => window.clearTimeout(timer);
  }, [userQuery]);
  const normalizedQuery = userQuery.trim().toLowerCase();
  const visibleUsers = store.users
    .filter(u => u.id !== store.activeUser.id)
    .filter(u => !normalizedQuery || u.name.toLowerCase().includes(normalizedQuery) || u.email.toLowerCase().includes(normalizedQuery));

  return (
    <div className="majal-spread max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8 text-slate-100">
      <section className="majal-leaf-aside majal-hero glass-panel rounded-[28px] p-4 md:p-5 border border-white/10 relative overflow-hidden">
        <div className="majal-glow -top-[19rem] -end-[17rem] w-[44rem] h-[44rem]" style={{ '--glow': 'rgba(232,121,249,0.10)' } as React.CSSProperties} />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-3xl">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-fuchsia-500/10 border border-fuchsia-400/20 text-fuchsia-200 text-xs font-black"><Crown className="w-4 h-4" /> {tr('سوبر أدمن مجال')}</div>
            <h1 className="text-xl md:text-2xl font-black">{tr('مركز قيادة «مجال»')}</h1>
            <p className="hidden md:block text-xs text-slate-400 leading-6">{tr('يدير السوق نفسه: الأدوار، السياسات، المخاطر، السيولة، سلامة الوصول والبيانات.')}</p>
          </div>

          <div className="grid grid-cols-2 gap-3 w-full lg:w-auto lg:min-w-[320px]">
            <div className="majal-stat rounded-2xl p-4 bg-white/5 border border-white/10"><div className="text-xs text-slate-400">{tr('إجمالي المبيعات (د.ك، طلبات مكتملة)')}</div><div className="majal-numeral mt-2 text-2xl font-black text-gold-300 font-mono">{metrics.gmv}</div></div>
            <div className="majal-stat rounded-2xl p-4 bg-white/5 border border-white/10"><div className="text-xs text-slate-400">{tr('رسوم مجال (د.ك)')}</div><div className="majal-numeral mt-2 text-2xl font-black text-emerald-300 font-mono">{metrics.platform}</div></div>
            <div className="majal-stat rounded-2xl p-4 bg-white/5 border border-white/10"><div className="text-xs text-slate-400">{tr('إطلاقات حيّة')}</div><div className="majal-numeral mt-2 text-2xl font-black text-sky-300 font-mono">{metrics.live}</div></div>
            <div className="majal-stat rounded-2xl p-4 bg-white/5 border border-white/10"><div className="text-xs text-slate-400">{tr('عقود موقعة')}</div><div className="majal-numeral mt-2 text-2xl font-black text-fuchsia-300 font-mono">{metrics.signed}</div></div>
          </div>
        </div>
      </section>
      <MetricsStatus metrics={platform} error={metricsError} real={metricsReal} />

      <SurfaceTabs
        tabs={[
          { id: 'COMMAND' as const, label: tr('مركز القيادة'), icon: <Crown className="w-4 h-4" /> },
          { id: 'PERMISSIONS' as const, label: tr('الصلاحيات'), icon: <Users className="w-4 h-4" /> },
          { id: 'LIQUIDITY' as const, label: tr('سيولة السوق'), icon: <Scale className="w-4 h-4" /> },
          { id: 'TRUST' as const, label: tr('الثقة والمخاطر'), icon: <ShieldAlert className="w-4 h-4" /> },
          { id: 'SYSTEM' as const, label: tr('النظام'), icon: <Settings2 className="w-4 h-4" /> },
          { id: 'AUDIT' as const, label: tr('سجل التدقيق'), icon: <ScrollText className="w-4 h-4" /> }
        ]}
        active={activeTab}
        onChange={setActiveTab}
        tone="fuchsia"
        label={tr('أقسام مركز القيادة')} nativeSurface="SUPER_ADMIN" nativeGroup={tr('مركز القيادة')}
      />

      {activeTab === 'COMMAND' && (
        <div className="space-y-6">
          <MajalPulse />
          <PredictiveInterventionRadar onNavigate={target => setActiveTab(target)} />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { icon: <Users className="w-5 h-5 text-sky-300" />, label: tr('الحسابات'), value: platform?.users?.total ?? store.users.length },
              { icon: <Sparkles className="w-5 h-5 text-emerald-300" />, label: tr('المبدعون'), value: store.creators.length },
              { icon: <Building2 className="w-5 h-5 text-gold-300" />, label: tr('المنشآت'), value: store.hosts.length },
              { icon: <Network className="w-5 h-5 text-fuchsia-300" />, label: tr('إشارات المطابقة'), value: store.matches.length }
            ].map((item, idx) => (
              <div key={idx} className="majal-rise glass-card rounded-2xl p-5 border border-white/10"><div>{item.icon}</div><div className="mt-4 text-xs text-slate-400">{item.label}</div><DnaFlash as="div" value={item.value} className="mt-1 text-3xl font-black font-mono">{item.value}</DnaFlash></div>
            ))}
          </div>

          <div className="grid lg:grid-cols-[1.1fr_.9fr] gap-6">
            <section className="glass-panel rounded-3xl p-6 border border-white/10 space-y-4">
              <div className="flex items-center gap-2"><Activity className="w-5 h-5 text-emerald-300" /><h2 className="text-lg font-black">{tr('النبض التنفيذي')}</h2></div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-3">
                <InfoChip icon={<Network className="w-4 h-4 text-sky-300" />} label={tr('حركة السوق')} status={tr('{0} مبدع / {1} منشأة', store.creators.length, store.hosts.length)} />
                <InfoChip icon={<KeyRound className="w-4 h-4 text-gold-300" />} label={tr('حماية الحقوق')} status={tr('{0} إذن وصفة', store.recipeGrants.length)} />
                <InfoChip icon={<Users className="w-4 h-4 text-fuchsia-300" />} label={tr('الفصل التشغيلي')} status={tr('{0} أدوار', roleRows.length)} />
                <InfoChip icon={<Sparkles className="w-4 h-4 text-emerald-300" />} label={tr('التوسع')} />
              </div>
            </section>

            <section className="glass-panel rounded-3xl p-6 border border-white/10 space-y-4">
              <div className="flex items-center gap-2"><ShieldCheck className="w-5 h-5 text-gold-300" /><h2 className="text-lg font-black">{tr('حواجز الحوكمة')}</h2></div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-3">
                {[
                  [tr('منع رفع الصلاحية'), tr('لا يمكن للأدمن منح نفسه صلاحية سوبر أدمن.')],
                  [tr('حماية الوصفة'), tr('الوصفة الكاملة لا تُعرض للسوبر أدمن افتراضيًا لمجرد امتلاكه الإدارة.')],
                  [tr('تدقيق السياسات'), tr('تغيير السياسات الحساسة يجب أن يسجل في سجل التدقيق.')],
                  [tr('تعطيل موثّق'), tr('تعطيل منتج أو منشأة يحتاج سببًا موثقًا وقابلًا للمراجعة.')],
                  [tr('فصل التسويات'), tr('التسويات المالية منفصلة عن حسابات التسويق والطبخ.')]
                ].map(([label, rule]) => <InfoChip key={label} icon={<BadgeCheck className="w-4 h-4 text-emerald-300" />} label={label} hint={rule} />)}
              </div>
            </section>
          </div>
        </div>
      )}

      {activeTab === 'PERMISSIONS' && (
        <section className="glass-panel rounded-3xl p-5 md:p-6 border border-white/10 space-y-5">
          <div className="flex items-center gap-3"><div className="w-12 h-12 rounded-2xl bg-fuchsia-500/10 border border-fuchsia-400/20 flex items-center justify-center text-fuchsia-300"><KeyRound className="w-6 h-6" /></div><div><h3 className="text-lg font-black">{tr('مصفوفة الصلاحيات')}</h3><p className="text-xs text-slate-400 mt-1">{tr('الصلاحيات العليا محسوبة حسب الدور والسياق، وليست قائمة واحدة مشتركة.')}</p></div></div>
          <PermissionMatrix roles={roleRows} />
          <details className="group rounded-2xl border border-white/10 bg-white/[0.03]">
            <summary className="cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden max-sm:min-h-11 px-4 py-3 text-xs font-black text-slate-300 flex items-center justify-between">{tr('تفاصيل')}<ChevronDown className="w-4 h-4 text-slate-500 group-open:rotate-180 transition-transform" aria-hidden="true" /></summary>
            <div className="p-3 pt-0">
          <div className="space-y-3">
            {roleRows.map(role => (
              <div key={role} className="rounded-2xl p-4 bg-white/5 border border-white/10">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="lg:w-40 shrink-0"><div className="font-black text-slate-100">{roleLabel(role)}</div></div>
                  <div className="flex flex-wrap gap-2 lg:justify-end">
                    {getRolePermissions(role).map(permission => <span key={permission} className="px-2.5 py-1 rounded-lg bg-slate-950/50 border border-white/10 text-xs text-slate-300" title={permission}>{permissionLabel(permission)}</span>)}
                  </div>
                </div>
              </div>
            ))}
          </div>
            </div>
          </details>

          <div className="pt-5 border-t border-white/10">
            <div className="flex items-center gap-2 mb-4"><Users className="w-5 h-5 text-sky-300" /><h4 className="font-black text-slate-100">{tr('إدارة الحسابات الفعلية')}</h4></div>
            <input
              type="search"
              value={userQuery}
              onChange={e => { setUserQuery(e.target.value); setUserLimit(24); }}
              placeholder={tr('ابحث بالاسم أو البريد…')}
              aria-label={tr('بحث في الحسابات')}
              className="glass-input w-full rounded-xl px-4 py-2.5 text-xs mb-3 outline-none"
            />
            <div className="grid sm:grid-cols-2 md:grid-cols-2 gap-3">
              {visibleUsers.slice(0, userLimit).map(user => (
                <div key={user.id} className="rounded-2xl p-4 bg-slate-950/40 border border-white/10 space-y-3">
                  <div className="flex items-center gap-3">
                    <Avatar name={user.name} src={user.avatar} size={40} shape="squircle" />
                    <div className="min-w-0"><div className="font-bold text-slate-100 break-words sm:truncate" title={user.name}>{user.name}</div><div className="text-xs text-slate-400">{user.email}</div></div>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:flex sm:flex-wrap">
                    <select
                      value={user.role}
                      aria-label={tr('دور الحساب: {0}', user.name)}
                      onChange={e => {
                        const next = e.target.value as UserRole;
                        if (next === user.role) return;
                        // Privileged mutation — confirm before applying. If declined, the
                        // controlled value reverts to user.role on the next render.
                        if (!window.confirm(tr('تغيير دور «{0}» إلى «{1}»؟ هذا يعدّل صلاحيات الوصول فورًا.', user.name, roleLabel(next)))) {
                          setTick(t => t + 1);
                          return;
                        }
                        store.changeUserRole(user.id, next);
                      }}
                      className="glass-input min-w-0 rounded-xl px-3 py-2 text-xs outline-none"
                    >
                      {roleChangeOptions(user.role).map(role => <option key={role} value={role} disabled={role === user.role && role === 'SUPER_ADMIN'}>{roleLabel(role)}</option>)}
                    </select>
                    <button
                      onClick={() => {
                        const suspending = user.status !== 'SUSPENDED';
                        if (!window.confirm(suspending
                          ? tr('تعليق حساب «{0}»؟ سيُمنع من تسجيل الدخول فورًا.', user.name)
                          : tr('إعادة تفعيل حساب «{0}»؟', user.name))) return;
                        store.setUserStatus(user.id, suspending ? 'SUSPENDED' : 'ACTIVE');
                      }}
                      className={`px-3 py-2 rounded-xl text-xs font-black border ${user.status === 'SUSPENDED' ? 'bg-emerald-500/10 text-emerald-300 border-emerald-400/20' : 'bg-rose-500/10 text-rose-300 border-rose-400/20'}`}
                    >
                      {user.status === 'SUSPENDED' ? tr('إعادة التفعيل') : tr('تعليق الحساب')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {visibleUsers.length === 0 && <p className="text-xs text-slate-400 py-4">{tr('لا توجد حسابات مطابقة للبحث.')}</p>}
            {visibleUsers.length > userLimit && (
              <button type="button" onClick={() => setUserLimit(v => v + 24)} className="mx-auto mt-4 flex min-h-11 items-center rounded-xl border border-white/10 bg-white/5 px-4 text-xs font-bold text-gold-300 hover:bg-white/10">{tr('عرض المزيد (')}{visibleUsers.length - userLimit} {tr('متبقٍ)')}
              </button>
            )}
          </div>
        </section>
      )}

      {activeTab === 'LIQUIDITY' && <MarketplaceLiquidity />}
      {activeTab === 'TRUST' && <TrustEngine />}

      {activeTab === 'SYSTEM' && (
        <div className="space-y-6">
          <PlatformPolicyCenter />
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <InfoChip icon={<Server className="w-4 h-4 text-emerald-300" />} label={tr('طبقة التطبيق')} hint={tr('واجهة معيارية تفصل تجارب الأطراف، مع حواجز حماية داخل طبقة الحالة وليس مجرد إخفاء أزرار.')} />
            <InfoChip icon={<Database className="w-4 h-4 text-sky-300" />} label={tr('مسار البيانات')} status={IS_DEMO_MODE ? tr('وضع تجريبي') : undefined} hint={tr('المصادقة والجلسات وصندوق القرارات وسجلات التكامل أصبحت خادمية ودائمة. عمليات المجال الحساسة تبقى مقفلة إنتاجيًا حتى نقلها بالكامل إلى واجهة برمجية وقاعدة بيانات وتخزين مشفّر.')} />
            <InfoChip icon={<FileKey2 className="w-4 h-4 text-fuchsia-300" />} label={tr('النطاقات الحساسة')} hint={tr('الوصفات والعقود والأذونات تعامل كبيانات حساسة؛ الوصول الكامل سياقي ومؤقت، وليس نتيجة رتبة إدارية فقط.')} />
            <InfoChip icon={<Settings2 className="w-4 h-4 text-gold-300" />} label={tr('طبقة السياسات')} hint={tr('القيم التشغيلية العليا أصبحت سياسة فعلية قابلة للتحكم من السوبر أدمن وتنعكس مباشرة على منطق المتجر.')} />
            <InfoChip icon={<ShieldCheck className="w-4 h-4 text-emerald-300" />} label={tr('طبقة الامتثال')} hint={tr('بوابة الإطلاق وحالة المستندات والنزاعات وأذونات الوصفة سجلات صريحة ومشتقة من بيانات حقيقية.')} />
            <InfoChip icon={<Activity className="w-4 h-4 text-rose-300" />} label={tr('الرصد والمراقبة')} hint={tr('العمليات الحرجة—الوصول، التوقيع، المختبر، الإطلاق، الطلب، التقييم، السياسة والتسوية—تُصدر أحداث تدقيق واضحة.')} />
          </div>
        </div>
      )}

      {activeTab === 'AUDIT' && <AdminAuditLogs />}
    </div>
  );
};
