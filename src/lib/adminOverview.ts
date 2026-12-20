import { useCallback, useEffect, useState } from 'react';
import { request } from './domainClient';
import { IS_DEMO_MODE } from './runtime';
import { store } from './store';
import { REFRESH_MS, useAutoRefresh } from './autoRefresh';

/** Super-admin views (pulse, liquidity, trust, policy). Real mode: the server's aggregates; demo: derived from its local store, same shape. */
export interface HostSignal { hostId: string; name: string; verificationStatus: string; grants: number; collaborations: number; disputes: number; docs: number }
export interface AdminOverview {
  pulse: { creatorsAvailable: number; verifiedHosts: number; labs: number; contractPipeline: number; liveProducts: number; attention: number; economicValueFils: number; creatorValueFils: number };
  liquidity: { supply: Record<string, number>; demand: Record<string, number>; matchableProducts: number; openChallenges: number; verifiedHosts: number };
  trust: { unresolvedDisputes: number; criticalDisputes: number; problematicDocs: number; activeGrants: number; hostSignals: HostSignal[] };
}

const MATCHABLE = ['APPROVED_FOR_MARKETPLACE', 'AVAILABLE_FOR_MATCHING', 'IN_DISCUSSION', 'TESTING', 'COMMERCIAL_NEGOTIATION', 'CONTRACTING', 'LAUNCH_GATE', 'READY_TO_LAUNCH', 'LIVE_DROP', 'LIVE_TRIAL', 'LIVE_PERMANENT'];
const fils = (kwd: number) => Math.round(kwd * 1000);

export function demoOverview(): AdminOverview {
  const unresolved = store.disputes.filter(d => !['RESOLVED', 'CLOSED'].includes(d.status));
  const problematic = store.compliance.filter(c => ['EXPIRED', 'REJECTED'].includes(c.status));
  const supply: Record<string, number> = {}, demand: Record<string, number> = {};
  store.products.filter(p => MATCHABLE.includes(p.status)).forEach(p => { supply[p.category] = (supply[p.category] || 0) + 1; });
  const open = store.challenges.filter(c => c.status === 'OPEN');
  open.forEach(c => { demand[c.category] = (demand[c.category] || 0) + 1; });
  const verifiedHosts = store.hosts.filter(h => h.verificationStatus === 'VERIFIED').length;
  return {
    pulse: {
      creatorsAvailable: store.creators.filter(c => c.isAvailableForMatching).length, verifiedHosts,
      labs: store.collaborations.filter(c => ['TASTING_COMPLETED', 'LAB_ACTIVE'].includes(c.stage)).length,
      contractPipeline: store.collaborations.filter(c => ['COMMERCIAL_AGREED', 'CONTRACT_DRAFTED', 'SIGNED', 'PRE_LAUNCH'].includes(c.stage)).length,
      liveProducts: store.launches.filter(l => l.status === 'LIVE' || l.status === 'PERMANENT').length,
      attention: store.disputes.filter(d => ['OPEN', 'UNDER_INVESTIGATION'].includes(d.status)).length + store.hosts.filter(h => ['NEEDS_ACTION', 'EXPIRED_DOCS', 'SUSPENDED'].includes(h.verificationStatus)).length,
      economicValueFils: fils(store.orders.filter(o => o.status === 'COMPLETED').reduce((s, o) => s + o.grossAmountKwd, 0)),
      creatorValueFils: fils(store.accruals.reduce((s, a) => s + a.accruedAmountKwd, 0))
    },
    liquidity: { supply, demand, matchableProducts: Object.values(supply).reduce((a, b) => a + b, 0), openChallenges: open.length, verifiedHosts },
    trust: {
      unresolvedDisputes: unresolved.length, criticalDisputes: unresolved.filter(d => d.priority === 'CRITICAL').length, problematicDocs: problematic.length,
      activeGrants: store.recipeGrants.filter(g => ['REQUESTED', 'APPROVED'].includes(g.status)).length,
      hostSignals: store.hosts.map(h => ({
        hostId: h.id, name: h.commercialName, verificationStatus: h.verificationStatus,
        grants: store.recipeGrants.filter(g => g.hostBusinessId === h.id && ['REQUESTED', 'APPROVED'].includes(g.status)).length,
        collaborations: store.collaborations.filter(c => c.hostBusinessId === h.id).length,
        disputes: unresolved.filter(d => d.hostBusinessId === h.id).length,
        docs: problematic.filter(d => d.hostBusinessId === h.id).length
      }))
    }
  };
}

export const fetchAdminOverview = () => request<{ overview: AdminOverview }>('/api/v1/admin/overview').then(r => r.overview);

/** Null until the first server answer in real mode (the panels render nothing rather than a misleading zero). */
export function useAdminOverview() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => (IS_DEMO_MODE ? store.subscribe(() => setTick(t => t + 1)) : undefined), []);
  const load = useCallback(() => {
    if (IS_DEMO_MODE) return;
    fetchAdminOverview().then(setData).catch(() => undefined);
  }, []);
  useEffect(load, [load]);
  useAutoRefresh(load, REFRESH_MS, !IS_DEMO_MODE);
  return IS_DEMO_MODE ? demoOverview() : data;
}

export interface ServerPolicy { platformFeePercent: number; recipeGrantDays: number; maxOrderUnits: number; complianceWarningDays: number; strongMatchThreshold: number; settlementCycleDays: number; paymentHoldMinutes: number; platformFeeCapPercent: number; updatedAt: string; updatedBy: string }
export const fetchPolicy = () => request<{ policy: ServerPolicy }>('/api/v1/admin/policy').then(r => r.policy);
export const savePolicy = (patch: Partial<ServerPolicy>) => request<{ policy: ServerPolicy }>('/api/v1/admin/policy', { method: 'PUT', body: JSON.stringify(patch) }).then(r => r.policy);
