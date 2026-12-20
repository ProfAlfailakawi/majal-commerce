import {
  User,
  CreatorProfile,
  HostBusiness,
  CreatorProduct,
  RecipeVersion,
  RecipeAccessGrant,
  ProductMatch,
  Challenge,
  TastingSession,
  LabBatch,
  Collaboration,
  OfferTerms,
  Contract,
  Launch,
  Order,
  Accrual,
  SettlementBatch,
  Review,
  ComplianceRequirement,
  DisputeCase,
  AuditLog,
  DealDecision,
  PlatformPolicy,
  SurfaceType,
  Language
} from '../types/majal';

import {
  INITIAL_USERS,
  INITIAL_CREATORS,
  INITIAL_HOSTS,
  INITIAL_PRODUCTS,
  INITIAL_RECIPE_VERSIONS,
  INITIAL_RECIPE_GRANTS,
  INITIAL_MATCHES,
  INITIAL_CHALLENGES,
  INITIAL_TASTINGS,
  INITIAL_LAB_BATCHES,
  INITIAL_OFFERS,
  INITIAL_CONTRACTS,
  INITIAL_LAUNCHES,
  INITIAL_COLLABORATIONS,
  INITIAL_ORDERS,
  INITIAL_ACCRUALS,
  INITIAL_SETTLEMENTS,
  INITIAL_REVIEWS,
  INITIAL_COMPLIANCE,
  INITIAL_DISPUTES,
  INITIAL_AUDIT_LOGS
} from '../data/seedData';

import { canAccessSurface, hasPermission } from './permissions';
import { openCheckout, pollUntil } from './nativeShell';
import { DEMO_STORAGE_KEY, IS_DEMO_MODE } from './runtime';
import { buildDemoUniverse } from '../data/demoUniverse';
import { domainClient, moderationClient, workspaceClient, DomainApiError } from './domainClient';
import { tr } from '../i18n';

const ANONYMOUS_USER: User = {
  id: 'anonymous',
  name: tr('زائر'),
  email: '',
  phone: '',
  role: 'CONSUMER',
  status: 'ACTIVE'
};

const demoData = <T,>(items: readonly T[]): T[] => IS_DEMO_MODE ? [...items] : [];

/* In demo the collections come from the amplified universe rather than the bare
 * seed: a marketplace with one creator and two orders has no marketplace in it.
 * Outside demo this is never called, so the live build's behaviour is unchanged. */
type DemoUniverseShape = ReturnType<typeof buildDemoUniverse>;
const demoUniverse = <K extends keyof DemoUniverseShape>(key: K): DemoUniverseShape[K] =>
  (IS_DEMO_MODE ? buildDemoUniverse()[key] : []) as DemoUniverseShape[K];

export class Store {
  private static instance: Store;

  public activeSurface: SurfaceType = 'PUBLIC';
  public activeUser: User = IS_DEMO_MODE
    ? (INITIAL_USERS.find(user => user.role === 'CONSUMER') ?? INITIAL_USERS[0])
    : { ...ANONYMOUS_USER };
  public language: Language = 'ar';
  public guardNotice: { message: string; occurredAt: string } | null = null;

  public users: User[] = demoUniverse('users');
  public creators: CreatorProfile[] = demoUniverse('creators');
  public hosts: HostBusiness[] = demoUniverse('hosts');
  public products: CreatorProduct[] = demoUniverse('products');
  public recipeVersions: RecipeVersion[] = demoUniverse('recipeVersions');
  public recipeGrants: RecipeAccessGrant[] = demoUniverse('recipeGrants');
  public matches: ProductMatch[] = demoUniverse('matches');
  public challenges: Challenge[] = demoUniverse('challenges');
  public tastings: TastingSession[] = demoUniverse('tastings');
  public labBatches: LabBatch[] = demoUniverse('labBatches');
  public offers: OfferTerms[] = demoUniverse('offers');
  public contracts: Contract[] = demoUniverse('contracts');
  public launches: Launch[] = demoUniverse('launches');
  public collaborations: Collaboration[] = demoUniverse('collaborations');
  public orders: Order[] = demoUniverse('orders');
  public accruals: Accrual[] = demoUniverse('accruals');
  public settlements: SettlementBatch[] = demoUniverse('settlements');
  public reviews: Review[] = demoUniverse('reviews');
  public compliance: ComplianceRequirement[] = demoUniverse('compliance');
  public disputes: DisputeCase[] = demoUniverse('disputes');
  public auditLogs: AuditLog[] = demoUniverse('auditLogs');
  public dealDecisions: DealDecision[] = demoUniverse('dealDecisions');
  public policy: PlatformPolicy = {
    platformFeePercent: 5,
    recipeGrantDays: 90,
    maxOrderUnits: 20,
    complianceWarningDays: 30,
    strongMatchThreshold: 85,
    settlementCycleDays: 30,
    paymentHoldMinutes: 15,
    platformFeeCapPercent: 30,
    updatedAt: new Date().toISOString(),
    updatedBy: 'system-default'
  };

  private listeners: (() => void)[] = [];
  /** Incremented whenever the authenticated identity changes.  A late response from a
   * previous account is discarded instead of hydrating the next account with stale data. */
  private authGeneration = 0;

  private constructor() {
    this.purgeLegacyBrowserState();
    this.loadFromLocalStorage();
    this.refreshTemporalStates();
  }

  private clearLiveDomainData() {
    if (IS_DEMO_MODE) return;
    this.creators = [];
    this.hosts = [];
    this.products = [];
    this.recipeVersions = [];
    this.recipeGrants = [];
    this.matches = [];
    this.challenges = [];
    this.tastings = [];
    this.labBatches = [];
    this.offers = [];
    this.contracts = [];
    this.launches = [];
    this.collaborations = [];
    this.orders = [];
    this.accruals = [];
    this.settlements = [];
    this.reviews = [];
    this.compliance = [];
    this.disputes = [];
    this.auditLogs = [];
    this.dealDecisions = [];
  }

  public static getInstance(): Store {
    if (!Store.instance) {
      Store.instance = new Store();
    }
    return Store.instance;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  private notify() {
    this.refreshTemporalStates();
    this.saveToLocalStorage();
    this.listeners.forEach(l => l());
  }

  private refreshTemporalStates() {
    const now = Date.now();
    const soon = this.policy.complianceWarningDays * 86400000;
    this.recipeGrants.forEach(grant => {
      if (grant.status === 'APPROVED' && grant.expiresAt && new Date(grant.expiresAt).getTime() <= now) {
        grant.status = 'EXPIRED';
      }
    });
    this.compliance.forEach(doc => {
      const expiry = new Date(doc.expiryDate).getTime();
      if (expiry <= now) doc.status = 'EXPIRED';
      else if (expiry - now <= soon && doc.status !== 'REJECTED') doc.status = 'EXPIRING_SOON';
      else if (doc.status !== 'REJECTED') doc.status = 'VALID';
    });
    this.hosts.forEach(host => {
      const docs = this.compliance.filter(doc => doc.hostBusinessId === host.id);
      if (docs.some(doc => doc.status === 'EXPIRED')) host.verificationStatus = 'EXPIRED_DOCS';
      else if (host.verificationStatus === 'EXPIRED_DOCS' && docs.length && docs.every(doc => ['VALID', 'EXPIRING_SOON'].includes(doc.status))) host.verificationStatus = 'VERIFIED';
    });
  }

  private saveToLocalStorage() {
    if (!IS_DEMO_MODE || typeof window === 'undefined') return;
    try {
      const state = {
        schemaVersion: 6,
        activeUserId: this.activeUser.id,
        activeSurface: this.activeSurface,
        language: this.language
      };
      sessionStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage errors
    }
  }

  private loadFromLocalStorage() {
    if (!IS_DEMO_MODE || typeof window === 'undefined') return;
    try {
      const raw = sessionStorage.getItem(DEMO_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.schemaVersion !== 6) return;
        // Only non-sensitive UI context is restored. Roles remain code-owned and
        // recipes, PII, contracts, orders, ledgers, grants and audit events never
        // enter browser storage.
        if (parsed.language === 'ar' || parsed.language === 'en') this.language = parsed.language;
        const restoredUser = this.users.find(user => user.id === parsed.activeUserId && user.status !== 'SUSPENDED');
        if (restoredUser) this.activeUser = restoredUser;
        if (parsed.activeSurface && canAccessSurface(this.activeUser, parsed.activeSurface)) {
          this.activeSurface = parsed.activeSurface;
        }
      }
    } catch {
      // Ignore load errors
    }
  }

  private purgeLegacyBrowserState() {
    if (typeof window === 'undefined') return;
    ['majal_platform_state_v4', 'majal_platform_state_v5_live'].forEach(key => localStorage.removeItem(key));
  }

  public resetToLiveProduction() {
    if (!IS_DEMO_MODE) return false;
    this.users = [...INITIAL_USERS];
    this.creators = [...INITIAL_CREATORS];
    this.hosts = [...INITIAL_HOSTS];
    this.products = [];
    this.recipeVersions = [];
    this.recipeGrants = [];
    this.matches = [];
    this.challenges = [];
    this.tastings = [];
    this.labBatches = [];
    this.offers = [];
    this.contracts = [];
    this.launches = [];
    this.collaborations = [];
    this.orders = [];
    this.accruals = [];
    this.settlements = [];
    this.reviews = [];
    this.compliance = [];
    this.disputes = [];
    this.auditLogs = [...INITIAL_AUDIT_LOGS];
    this.dealDecisions = [];
    this.activeUser = INITIAL_USERS.find(user => user.role === 'CONSUMER') ?? INITIAL_USERS[0];
    this.activeSurface = 'PUBLIC';
    sessionStorage.removeItem(DEMO_STORAGE_KEY);
    this.saveToLocalStorage();
    this.notify();
    return true;
  }

  public setSurface(surface: SurfaceType) {
    this.activeSurface = surface;
    this.notify();
  }

  public setUser(user: User) {
    // Role switching is a demo-only affordance.  A live identity is established only by
    // the server session and must never be synthesized from browser state.
    if (!IS_DEMO_MODE) return false;
    const trustedUser = this.users.find(candidate => candidate.id === user.id);
    if (!trustedUser || trustedUser.status === 'SUSPENDED' || trustedUser.status === 'INVITED') return false;

    this.activeUser = { ...trustedUser };
    if (trustedUser.role === 'SUPER_ADMIN') this.activeSurface = 'SUPER_ADMIN';
    else if (trustedUser.role === 'ADMIN') this.activeSurface = 'ADMIN';
    else if (trustedUser.role === 'CREATOR') this.activeSurface = 'CREATOR';
    else if (trustedUser.role.startsWith('HOST_')) this.activeSurface = 'HOST';
    else this.activeSurface = 'CONSUMER';

    this.notify();
    return true;
  }

  public setAuthenticatedUser(user: User) {
    if (IS_DEMO_MODE) return this.setUser(user);
    if (user.status === 'SUSPENDED' || user.status === 'INVITED') return false;

    // Clear the previous tenant/read-model BEFORE exposing the new identity.  This prevents
    // even a single React render from showing account A's products/profile under account B.
    this.authGeneration += 1;
    this.clearLiveDomainData();
    const updatedUser = { ...user };
    this.users = [updatedUser];
    this.activeUser = updatedUser;

    if (updatedUser.role === 'SUPER_ADMIN') this.activeSurface = 'SUPER_ADMIN';
    else if (updatedUser.role === 'ADMIN') this.activeSurface = 'ADMIN';
    else if (updatedUser.role === 'CREATOR') this.activeSurface = 'CREATOR';
    else if (updatedUser.role.startsWith('HOST_')) this.activeSurface = 'HOST';
    else if (updatedUser.accountType === 'SUPPLIER') this.activeSurface = 'SUPPLIER';
    else this.activeSurface = 'CONSUMER';

    this.notify();
    return true;
  }

  public clearAuthenticatedUser() {
    if (IS_DEMO_MODE) {
      this.activeUser = INITIAL_USERS.find(user => user.role === 'CONSUMER') ?? INITIAL_USERS[0];
      this.activeSurface = 'PUBLIC';
      this.notify();
      return true;
    }

    this.authGeneration += 1;
    this.clearLiveDomainData();
    this.users = [];
    this.activeUser = { ...ANONYMOUS_USER };
    this.activeSurface = 'PUBLIC';
    this.notify();
    return true;
  }

  public async hydrateFromServer(): Promise<boolean> {
    if (IS_DEMO_MODE) return false;
    const generation = this.authGeneration;
    const userId = this.activeUser.id;
    if (!userId || userId === ANONYMOUS_USER.id) return false;
    try {
      const snap = await domainClient.snapshot();
      if (!snap) return false;
      // Lab batches, deal-room entries and challenges are server-owned now; a failure here must not block the snapshot.
      const workspace = await workspaceClient.records().catch(() => undefined);
      // A request started by the previous account is not allowed to mutate the current
      // account's browser model, even if the network response arrives later.
      if (generation !== this.authGeneration || userId !== this.activeUser.id) return false;

      // 1. Hydrate products
      if (Array.isArray(snap.products)) {
        const serverProducts: CreatorProduct[] = snap.products.map((p: any) => ({
          id: String(p.id),
          creatorId: String(p.creatorId || p.creator_id),
          internalName: String(p.internalName || p.internal_name || p.publicName || p.public_name || ''),
          publicName: String(p.publicName || p.public_name || ''),
          category: String(p.category || tr('حلويات')),
          shortDescription: String(p.shortDescription || p.short_description || ''),
          story: String(p.story || ''),
          status: (p.status || 'ACTIVE') as any,
          mediaUrls: Array.isArray(p.media) ? p.media : (Array.isArray(p.mediaUrls) ? p.mediaUrls : ['/dishes/placeholder.svg']),
          generalIngredients: Array.isArray(p.generalIngredients) ? p.generalIngredients : [],
          allergens: Array.isArray(p.allergens) ? p.allergens : [],
          dietaryTags: Array.isArray(p.dietaryTags) ? p.dietaryTags : [],
          servingSize: String(p.servingSize || p.serving_size || tr('قطعة واحدة')),
          shelfLife: String(p.shelfLife || p.shelf_life || tr('يومان مبرد')),
          estimatedPrepTimeMinutes: Number(p.estimatedPrepTimeMinutes || p.prep_time_minutes || 30),
          estimatedUnitCostKwd: (p.estimatedUnitCostFils ?? p.estimated_unit_cost_fils ?? 0) / 1000,
          targetSellingPriceKwd: (p.targetPriceFils ?? p.target_price_fils ?? 0) / 1000,
          expectedEquipment: Array.isArray(p.expectedEquipment) ? p.expectedEquipment : [],
          isSecretRecipe: Boolean(p.isSecretRecipe ?? p.is_secret_recipe ?? true),
          acceptsExclusivity: Boolean(p.acceptsExclusivity ?? p.accepts_exclusivity ?? false),
          desiredPartnershipType: (p.desiredPartnershipType || p.desired_partnership_type || 'PERCENTAGE_ROYALTY') as any,
          createdAt: String(p.createdAt || p.created_at || new Date().toISOString()),
          currentRecipeVersion: 'V1.0',
          approvalStatus: (p.approvalStatus === 'PENDING' || p.approvalStatus === 'REJECTED' ? p.approvalStatus : 'APPROVED') as CreatorProduct['approvalStatus'],
          approvalReason: p.approvalReason ? String(p.approvalReason) : undefined
        }));

        this.products = serverProducts;
      } else {
        this.products = [];
      }

      // 2. Hydrate collaborations and nested models
      if (Array.isArray(snap.collaborations)) {
        const serverCollabs: Collaboration[] = [];
        const allOffers: OfferTerms[] = [];
        const allContracts: Contract[] = [];
        const allLaunches: Launch[] = [];
        const allRecipeVersions: RecipeVersion[] = [];
        const allRecipeGrants: RecipeAccessGrant[] = [];

        for (const c of snap.collaborations as any[]) {
          const collabOffers: OfferTerms[] = (c.offers || []).map((o: any) => {
            const offer: OfferTerms = {
              id: String(o.id),
              version: Number(o.versionNumber || o.version_number || 1),
              collaborationId: String(c.id),
              senderRole: (o.senderRole === 'CREATOR' || o.sender_role === 'CREATOR' || o.proposedByRole === 'CREATOR' || o.proposed_by_role === 'CREATOR') ? 'CREATOR' : 'HOST',
              sellingPriceKwd: (o.sellingPriceFils ?? o.selling_price_fils ?? 0) / 1000,
              creatorRoyaltyModel: 'PERCENTAGE',
              creatorRoyaltyRatePercent: (o.creatorRoyaltyBasisPoints ?? o.creator_royalty_basis_points ?? 1500) / 100,
              fixedAmountPerUnitKwd: 0,
              platformFeePercent: (o.platformFeeBasisPoints ?? o.platform_fee_basis_points ?? 500) / 100,
              termMonths: Number(o.termMonths || o.term_months || 12),
              exclusivityType: (o.exclusivityScope || o.exclusivity_scope || 'NON_EXCLUSIVE') === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'NON_EXCLUSIVE',
              territory: tr('الكويت'),
              channels: ['DINE_IN', 'DELIVERY'],
              minimumCommitmentUnits: Number(o.productionBatchSize || o.production_batch_size || 50),
              notes: String(o.notes || ''),
              status: (o.status || 'PENDING') as any,
              createdAt: String(o.createdAt || o.created_at || new Date().toISOString())
            };
            return offer;
          });

          allOffers.push(...collabOffers);
          const currentOffer = collabOffers.length > 0 ? collabOffers[collabOffers.length - 1] : undefined;

          let contract: Contract | undefined = undefined;
          if (c.contract) {
            const ct = c.contract;
            const matchedOffer = collabOffers.find(o => o.id === (ct.offerId || ct.offer_id)) || currentOffer || {
              id: 'off_fallback',
              version: 1,
              collaborationId: String(c.id),
              senderRole: 'CREATOR',
              sellingPriceKwd: 1.5,
              creatorRoyaltyModel: 'PERCENTAGE',
              creatorRoyaltyRatePercent: 15,
              fixedAmountPerUnitKwd: 0,
              platformFeePercent: 5,
              termMonths: 12,
              exclusivityType: 'NON_EXCLUSIVE',
              territory: tr('الكويت'),
              channels: ['DINE_IN'],
              minimumCommitmentUnits: 50,
              notes: '',
              status: 'ACCEPTED',
              createdAt: new Date().toISOString()
            };

            contract = {
              id: String(ct.id),
              collaborationId: String(c.id),
              versionNumber: String(ct.versionNumber || ct.version_number || '1'),
              terms: matchedOffer,
              creatorLegalName: String(ct.creatorLegalName || ct.creator_legal_name || tr('المبدع المتعاقد')),
              hostCommercialName: String(ct.hostCommercialName || ct.host_commercial_name || tr('المنشأة المضيفة')),
              contractPdfUrl: '/presentation/majal-deck.pdf',
              creatorSignedAt: ct.creatorSignedAt || ct.creator_signed_at,
              creatorSignerIp: '127.0.0.1',
              hostSignedAt: ct.hostSignedAt || ct.host_signed_at,
              hostSignerIp: '127.0.0.1',
              // Read-through of the snapshot's signature rows so the contract view can show
              // who has signed; nothing else reads them.
              signatures: Array.isArray(ct.signatures)
                ? ct.signatures
                    .filter((sig: any) => ['CREATOR', 'HOST'].includes(String(sig.signerSide || sig.signer_side)))
                    .map((sig: any) => ({
                      signerSide: String(sig.signerSide || sig.signer_side) as 'CREATOR' | 'HOST',
                      signedAt: String(sig.signedAt || sig.signed_at || ''),
                      signatureEvidenceSha256: sig.signatureEvidenceSha256 || sig.signature_evidence_sha256 || undefined
                    }))
                : undefined,
              status: (ct.status || 'FULLY_SIGNED') as any,
              createdAt: String(ct.createdAt || ct.created_at || new Date().toISOString())
            };
            allContracts.push(contract);
          }

          let activeLaunch: Launch | undefined = undefined;
          if (c.launch) {
            const l = c.launch;
            activeLaunch = {
              id: String(l.id),
              collaborationId: String(c.id),
              productId: String(c.productId || c.product_id),
              creatorId: String(c.creatorId || c.creator_id),
              hostBusinessId: String(c.organizationId || c.organization_id),
              launchType: 'LIMITED_DROP',
              title: tr('إطلاق التعاون'),
              sellingPriceKwd: currentOffer?.sellingPriceKwd || 0,
              unitsSold: Number(l.unitsSold ?? l.actualDailyUnitsSold ?? l.actual_daily_units_sold ?? 0),
              grossSalesKwd: Number(l.grossSalesFils ?? 0) / 1000,
              quantityCapUnits: l.quantityCap ?? l.quantity_cap ?? undefined,
              branches: Array.isArray(l.branches) ? l.branches.map(String) : [],
              startDate: String(l.startsAt || l.starts_at || l.launchDate || l.launch_date || l.createdAt || l.created_at || new Date().toISOString()),
              status: (l.status || 'SCHEDULED') as any,
              gateChecklist: {
                hostVerified: Boolean((l.gate || l.gates)?.hostVerified ?? false),
                requiredDocsValid: Boolean((l.gate || l.gates)?.requiredDocsValid ?? false),
                contractSigned: Boolean((l.gate || l.gates)?.contractSigned ?? false),
                productionRecipeApproved: Boolean((l.gate || l.gates)?.productionRecipeApproved ?? false),
                productNamePriceApproved: Boolean((l.gate || l.gates)?.productNamePriceApproved ?? false),
                allergensCompleted: Boolean((l.gate || l.gates)?.allergensCompleted ?? false),
                packagingDataCompleted: Boolean((l.gate || l.gates)?.packagingDataCompleted ?? false),
                productionLocationSelected: Boolean((l.gate || l.gates)?.productionLocationSelected ?? false),
                branchAvailabilitySelected: Boolean((l.gate || l.gates)?.branchAvailabilitySelected ?? false),
                settlementConfigApproved: Boolean((l.gate || l.gates)?.settlementConfigApproved ?? false),
                photosReady: Boolean((l.gate || l.gates)?.photosReady ?? false),
                allRequirementsPassed: Boolean((l.gate || l.gates)?.allRequirementsPassed ?? (l.status === 'LIVE' || l.status === 'PERMANENT'))
              },
              createdAt: String(l.createdAt || l.created_at || new Date().toISOString())
            };
            allLaunches.push(activeLaunch);
          }

          if (Array.isArray(c.recipeVersions)) {
            for (const rv of c.recipeVersions) {
              allRecipeVersions.push({
                id: String(rv.id),
                productId: String(rv.productId || rv.product_id || c.productId || c.product_id),
                versionNumber: `V${rv.versionNumber || rv.version_number || 1}.0`,
                createdById: String(c.creatorId || c.creator_id),
                createdAt: String(rv.createdAt || rv.created_at || new Date().toISOString()),
                yield: 10,
                batchSize: tr('5 كجم'),
                ingredients: [],
                preparationSteps: [rv.instructionsSecret || ''],
                criticalSecrets: rv.instructionsSecret || '',
                equipmentNeeded: [],
                qualityCheckpoints: [],
                allergenNotes: '',
                changeLogNote: rv.changelog || tr('النسخة المعتمدة')
              });
            }
          }

          if (Array.isArray(c.recipeAccessGrants)) {
            for (const rg of c.recipeAccessGrants) {
              allRecipeGrants.push({
                id: String(rg.id),
                productId: String(rg.productId || rg.product_id || c.productId || c.product_id),
                creatorId: String(rg.creatorId || rg.creator_id || c.creatorId || c.creator_id),
                hostBusinessId: String(rg.organizationId || rg.organization_id || c.organizationId || c.organization_id),
                disclosureLevel: Number(rg.disclosureLevel ?? rg.disclosure_level ?? 1) as any,
                status: (rg.status || 'REQUESTED') as any,
                requestedByUserId: String(rg.requestedByUserId || rg.requested_by_user_id || ''),
                requestedAt: String(rg.createdAt || rg.created_at || new Date().toISOString()),
                grantedByUserId: rg.grantedByUserId || rg.granted_by_user_id,
                grantedAt: rg.updatedAt || rg.updated_at,
                expiresAt: rg.expiresAt || rg.expires_at,
                purpose: String(rg.purpose || '')
              });
            }
          }

          serverCollabs.push({
            id: String(c.id),
            productId: String(c.productId || c.product_id),
            creatorId: String(c.creatorId || c.creator_id),
            hostBusinessId: String(c.organizationId || c.organization_id),
            stage: c.stage,
            currentOffer,
            offerHistory: collabOffers,
            contract,
            activeLaunch,
            createdAt: String(c.createdAt || c.created_at || new Date().toISOString()),
            updatedAt: String(c.updatedAt || c.updated_at || new Date().toISOString())
          });
        }

        this.collaborations = serverCollabs;
        if (workspace) {
          this.labBatches = workspace.labBatches as LabBatch[];
          this.dealDecisions = workspace.dealDecisions as DealDecision[];
          this.challenges = workspace.challenges as Challenge[];
        }
        this.offers = allOffers;
        this.contracts = allContracts;
        this.launches = allLaunches;
        this.recipeVersions = allRecipeVersions;
        this.recipeGrants = allRecipeGrants;
      } else {
        this.collaborations = [];
        this.offers = [];
        this.contracts = [];
        this.launches = [];
        this.recipeVersions = [];
        this.recipeGrants = [];
      }

      // Public market launches are deliberately hydrated outside private collaborations so a
      // brand-new consumer account sees the live marketplace without receiving negotiation data.
      if (Array.isArray(snap.marketLaunches)) {
        const marketLaunches: Launch[] = snap.marketLaunches.map((l: any) => ({
          id: String(l.id),
          collaborationId: String(l.collaborationId || l.collaboration_id || ''),
          productId: String(l.productId || l.product_id || ''),
          creatorId: String(l.creatorId || l.creator_id || ''),
          hostBusinessId: String(l.organizationId || l.organization_id || l.hostBusinessId || ''),
          launchType: (l.launchType || l.launch_type || (l.status === 'PERMANENT' ? 'PERMANENT_MENU' : 'LIMITED_DROP')) as any,
          title: String(l.title || tr('إطلاق مجال')),
          sellingPriceKwd: Number(l.sellingPriceFils ?? l.selling_price_fils ?? 0) / 1000,
          quantityCapUnits: l.quantityCap ?? l.quantity_cap ?? undefined,
          unitsSold: Number(l.unitsSold ?? l.units_sold ?? 0),
          branches: Array.isArray(l.branches) ? l.branches.map(String) : [],
          startDate: String(l.startsAt || l.starts_at || l.createdAt || l.created_at || new Date().toISOString()),
          endDate: l.endsAt || l.ends_at || undefined,
          status: (l.status || 'SCHEDULED') as any,
          gateChecklist: {
            hostVerified: true,
            requiredDocsValid: true,
            contractSigned: true,
            productionRecipeApproved: true,
            productNamePriceApproved: true,
            allergensCompleted: true,
            packagingDataCompleted: true,
            productionLocationSelected: true,
            branchAvailabilitySelected: true,
            settlementConfigApproved: true,
            photosReady: true,
            allRequirementsPassed: true
          },
          createdAt: String(l.createdAt || l.created_at || new Date().toISOString())
        }));
        const privateById = new Map(this.launches.map(item => [item.id, item]));
        for (const item of marketLaunches) if (!privateById.has(item.id)) privateById.set(item.id, item);
        this.launches = [...privateById.values()];
      }

      // Finance: batches (admin: all, creator: own) and, for admins, one aggregated row per
      // creator that has ELIGIBLE accruals so the settlement cycle can actually be run.
      this.settlements = Array.isArray(snap.settlements) ? snap.settlements.map((b: any): SettlementBatch => ({
        id: String(b.id),
        creatorId: String(b.creatorId),
        creatorName: String(b.creatorName || tr('المبدع')),
        totalAmountKwd: Number(b.totalFils || 0) / 1000,
        periodStart: String(b.createdAt),
        periodEnd: String(b.updatedAt || b.createdAt),
        status: b.status === 'PAID' ? 'PAID' : b.status === 'APPROVED' || b.status === 'PROCESSING' ? 'APPROVED' : 'CALCULATED',
        approvedAt: String(b.createdAt),
        createdAt: String(b.createdAt)
      })) : [];
      this.accruals = Array.isArray(snap.eligibleAccruals) ? snap.eligibleAccruals.map((a: any): Accrual => ({
        id: `agg_${a.creatorId}`,
        creatorId: String(a.creatorId),
        collaborationId: '',
        orderId: '',
        grossSaleKwd: 0,
        royaltyRatePercent: 0,
        accruedAmountKwd: Number(a.totalFils || 0) / 1000,
        settlementStatus: 'SETTLEMENT_ELIGIBLE',
        createdAt: String(a.firstAt || new Date().toISOString())
      })) : [];

      // 3. Hydrate creators/profiles if available
      if (Array.isArray(snap.creators)) {
        const serverCreators: CreatorProfile[] = snap.creators.map((cr: any) => ({
          id: String(cr.id),
          userId: String(cr.userId || cr.user_id || ''),
          displayName: String(cr.displayName || cr.display_name),
          legalName: cr.legalName || cr.legal_name,
          creatorType: cr.creatorType || cr.creator_type || 'CREATOR',
          specialty: String(cr.specialty || ''),
          bio: String(cr.bio || ''),
          region: String(cr.region || tr('الكويت')),
          completionScore: Number(cr.completionScore ?? cr.completion_score ?? 0),
          badges: Array.isArray(cr.badges) ? cr.badges : [],
          unitsSold: Number(cr.unitsSold ?? cr.units_sold ?? 0),
          repeatPurchaseRate: Number(cr.repeatPurchaseRate ?? cr.repeat_purchase_rate ?? 0),
          story: String(cr.story || ''),
          isAvailableForMatching: Boolean(cr.isAvailableForMatching ?? cr.matching_enabled ?? true),
          hasSecretRecipe: true,
          avatarUrl: String(cr.avatarUrl || cr.avatar_url || ''),
          createdAt: String(cr.createdAt || cr.created_at || new Date().toISOString())
        }));
        this.creators = serverCreators;
      } else {
        this.creators = [];
      }

      // 4. Hydrate organizations/hosts if available
      if (Array.isArray(snap.organizations)) {
        const serverHosts: HostBusiness[] = snap.organizations.map((org: any) => ({
          id: String(org.id),
          commercialName: String(org.commercialName || org.commercial_name),
          businessType: org.businessType || org.business_type || 'CENTRAL_KITCHEN',
          commercialRegistrationNo: String(org.commercialRegistrationNo || org.commercial_registration_no || ''),
          verificationStatus: org.verificationStatus || org.verification_status || 'UNVERIFIED',
          branches: Array.isArray(org.branches) ? org.branches : [],
          capabilities: {
            equipment: [], cuisines: [], dietary: [], packaging: [], storage: [],
            batchCapacityMin: 0, batchCapacityMax: 0, serviceModels: [], priceBand: '', leadTimeDays: 0,
            ...(org.capabilities || {})
          },
          brandPositioning: String(org.brandPositioning || org.brand_positioning || ''),
          targetAudience: String(org.targetAudience || org.target_audience || ''),
          contacts: Array.isArray(org.contacts) ? org.contacts : [],
          logoUrl: String(org.logoUrl || org.logo_url || ''),
          createdAt: String(org.createdAt || org.created_at || new Date().toISOString())
        }));
        this.hosts = serverHosts;
      } else {
        this.hosts = [];
      }

      this.notify();
      return true;
    } catch {
      return false;
    }
  }

  public setLanguage(lang: Language) {
    this.language = lang;
    this.notify();
  }

  public addAuditLog(action: AuditLog['action'], entityType: string, entityId: string, details: string) {
    const log: AuditLog = {
      id: `aud_${Date.now()}_${Math.floor(Math.random()*1000)}`,
      timestamp: new Date().toISOString(),
      actorUserId: this.activeUser.id,
      actorName: this.activeUser.name,
      actorRole: this.activeUser.role,
      action,
      entityType,
      entityId,
      details,
      ipAddress: '127.0.0.1'
    };
    this.auditLogs.unshift(log);
    this.notify();
  }

  /**
   * يحمّل سجل التدقيق الخادمي (domain_audit_events) لشاشة التدقيق — للأدمن والسوبر أدمن فقط.
   * في الوضع التجريبي لا يفعل شيئًا: السجل المحلي هو المصدر. في الإنتاج يحلّ محل السجل المحلي
   * لأنه المصدر الموثوق، وأي حدث محلي لم يصل الخادم ليس دليلًا تدقيقيًا.
   */
  public async loadServerAuditLogs(): Promise<boolean> {
    if (IS_DEMO_MODE) return true;
    if (this.activeUser.role !== 'ADMIN' && this.activeUser.role !== 'SUPER_ADMIN') return false;
    const generation = this.authGeneration;
    const userId = this.activeUser.id;
    const loaded = await this.serverMutation(async () => {
      const collected: AuditLog[] = [];
      let before: number | undefined;
      // سقف صفحات دفاعي: 5 × 100 حدث هي الأحدث؛ ما قبلها يُراجع من قاعدة البيانات مباشرة.
      for (let page = 0; page < 5; page += 1) {
        const result = await moderationClient.auditEvents(before);
        for (const row of result.events) {
          collected.push({
            id: `dae_${row.id}`,
            timestamp: row.createdAt,
            actorUserId: row.actorUserId ?? '',
            actorName: row.actorRole,
            actorRole: row.actorRole as AuditLog['actorRole'],
            action: row.action as AuditLog['action'],
            entityType: row.entityType,
            entityId: row.entityId,
            details: [row.entityId, row.actorUserId ? tr('بواسطة {0} ({1})', row.actorUserId, row.actorRole) : row.actorRole, row.organizationId ? tr('المنشأة {0}', row.organizationId) : '']
              .filter(Boolean).join(' · '),
            ipAddress: tr('غير مسجّل')
          });
        }
        if (!result.nextBefore) break;
        before = result.nextBefore;
      }
      return collected;
    });
    if (!loaded) return false;
    if (generation !== this.authGeneration || userId !== this.activeUser.id) return false;
    this.auditLogs = loaded;
    this.notify();
    return true;
  }

  /**
   * يحمّل الحسابات القابلة للإدارة من الخادم (السوبر أدمن فقط، مرقّمة). في الوضع التجريبي لا
   * يفعل شيئًا: القائمة المحلية هي المصدر. لا يُستبدل المستخدم الفعّال ولا تُمرَّر أي حقول سرية.
   */
  public async loadManageableUsers(): Promise<boolean> {
    if (IS_DEMO_MODE) return true;
    if (this.activeUser.role !== 'SUPER_ADMIN') return false;
    const generation = this.authGeneration;
    const userId = this.activeUser.id;
    const loaded = await this.serverMutation(async () => {
      const collected: User[] = [];
      let after: string | undefined;
      // سقف صفحات دفاعي: 20 × 50 حسابًا؛ ما بعده يحتاج بحثًا مخصصًا لا قائمة كاملة.
      for (let page = 0; page < 20; page += 1) {
        const result = await moderationClient.listUsers(after);
        for (const row of result.users) {
          collected.push({ id: row.id, name: row.name, email: row.email, phone: '', role: row.role as User['role'], status: row.status as User['status'] });
        }
        if (!result.nextAfter) break;
        after = result.nextAfter;
      }
      return collected;
    });
    if (!loaded) return false;
    // لا تُطبَّق نتيجة طلب بدأه حساب سابق على الحساب الحالي.
    if (generation !== this.authGeneration || userId !== this.activeUser.id) return false;
    this.users = [this.activeUser, ...loaded.filter(u => u.id !== userId)];
    this.notify();
    return true;
  }

  /** Server-side name/email search; found accounts are merged into the loaded list so they can be managed. */
  public async searchUsers(query: string): Promise<void> {
    if (IS_DEMO_MODE) return;
    const found = await this.serverMutation(() => moderationClient.listUsers(undefined, query.trim()));
    if (!found) return;
    const known = new Set(this.users.map(u => u.id));
    const extra = found.users.filter(row => !known.has(row.id)).map(row => ({ id: row.id, name: row.name, email: row.email, phone: '', role: row.role as User['role'], status: row.status as User['status'] }));
    if (extra.length) { this.users = [...this.users, ...extra]; this.notify(); }
  }

  public changeUserRole(userId: string, role: User['role'], reason = tr('تغيير دور إداري من لوحة السوبر أدمن.')) {
    // الدور صلاحية لا حالة عرض. المسار الإنتاجي خادمي: يتحقق من الصلاحية، يكتب السبب في
    // سجل التدقيق، ويبطل جلسات الحساب فوراً حتى لا يسري الدور القديم حتى انتهاء الجلسة.
    if (!IS_DEMO_MODE) {
      return this.serverMutation(async () => {
        const result = await moderationClient.changeUserRole(userId, role, reason);
        const target = this.users.find(u => u.id === userId);
        if (target && result.changed) target.role = result.user.role as User['role'];
        this.notify();
        return result;
      });
    }
    const target = this.users.find(u => u.id === userId);
    if (!target) return false;
    const oldRole = target.role;
    target.role = role;
    this.addAuditLog('ROLE_CHANGED', 'USER', target.id, tr('تغيير الدور من {0} إلى {1}', oldRole, role));
    this.notify();
    return true;
  }

  public setUserStatus(userId: string, status: 'ACTIVE' | 'SUSPENDED' | 'INVITED', reason = tr('تغيير حالة حساب من لوحة الإدارة.')) {
    // إيقاف حساب إجراء أمني: الخادم هو من يعلّقه ويطرد جلساته القائمة.
    if (!IS_DEMO_MODE) {
      return this.serverMutation(async () => {
        const result = await moderationClient.setUserStatus(userId, status, reason);
        const target = this.users.find(u => u.id === userId);
        if (target && result.changed) target.status = result.user.status as User['status'];
        this.notify();
        return result;
      });
    }
    const target = this.users.find(u => u.id === userId);
    if (!target) return false;
    target.status = status;
    this.addAuditLog('USER_STATUS_CHANGED', 'USER', target.id, tr('تغيير حالة الحساب إلى {0}', status));
    this.notify();
    return true;
  }

  /** Admin decision on a product awaiting approval. Resolves true when the server accepted it. */
  public async decideProduct(productId: string, decision: 'APPROVE' | 'REJECT', reason = ''): Promise<boolean> {
    if (IS_DEMO_MODE) {
      const product = this.products.find(p => p.id === productId);
      if (!product) return false;
      product.approvalStatus = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      product.approvalReason = reason || undefined;
      if (decision === 'APPROVE') product.status = 'AVAILABLE_FOR_MATCHING';
      this.notify();
      return true;
    }
    const result = await this.serverMutation(() => moderationClient.decideProduct(productId, decision, reason));
    if (!result) return false;
    await this.hydrateFromServer();
    this.notify();
    return true;
  }

  /** Creator edits a pending/rejected product and sends it back for review. */
  public async resubmitProduct(productId: string, changes: { publicName: string; category: string; shortDescription: string; story?: string; estimatedUnitCostKwd: number; targetSellingPriceKwd: number }): Promise<boolean> {
    if (IS_DEMO_MODE) {
      const product = this.products.find(p => p.id === productId);
      if (!product) return false;
      Object.assign(product, { publicName: changes.publicName, category: changes.category, shortDescription: changes.shortDescription, story: changes.story ?? product.story, estimatedUnitCostKwd: changes.estimatedUnitCostKwd, targetSellingPriceKwd: changes.targetSellingPriceKwd, approvalStatus: 'PENDING', approvalReason: undefined });
      this.notify();
      return true;
    }
    const result = await this.serverMutation(() => domainClient.updateProduct(productId, {
      publicName: changes.publicName, category: changes.category, shortDescription: changes.shortDescription, story: changes.story,
      estimatedUnitCostFils: Math.round(changes.estimatedUnitCostKwd * 1000), targetPriceFils: Math.round(changes.targetSellingPriceKwd * 1000)
    }));
    if (!result) return false;
    await this.hydrateFromServer();
    this.notify();
    return true;
  }

  public pauseProduct(productId: string, reason: string) {
    // إيقاف منتج حيّ يجب أن يوقف البيع فعلاً: الخادم يوقف إطلاقاته الحيّة معه.
    if (!IS_DEMO_MODE) {
      const trimmed = reason.trim();
      if (trimmed.length < 3) return this.fail(tr('سبب الإيقاف مطلوب ويجب أن يكون واضحًا.'));
      return this.serverMutation(async () => {
        const result = await moderationClient.pauseProduct(productId, trimmed);
        const product = this.products.find(p => p.id === productId);
        if (product) product.status = 'PAUSED';
        this.launches.filter(l => l.productId === productId && l.status === 'LIVE').forEach(l => { l.status = 'PAUSED'; });
        this.notify();
        return result;
      });
    }
    const cleanReason = reason.trim();
    if (cleanReason.length < 2) return this.fail(tr('سبب الإيقاف مطلوب ويجب أن يكون واضحًا.'));
    const product = this.products.find(p => p.id === productId);
    if (!product) return this.fail(tr('المنتج غير موجود.'));
    product.status = 'PAUSED';
    this.launches.filter(l => l.productId === productId && l.status === 'LIVE').forEach(l => { l.status = 'PAUSED'; });
    this.addAuditLog('PRODUCT_PAUSED', 'PRODUCT', productId, cleanReason);
    this.notify();
    return true;
  }

  public resumeProduct(productId: string, reason = tr('إعادة تشغيل بعد مراجعة إدارية.')) {
    // الخادم لا يعيد الإطلاق إلى LIVE تلقائياً: بوابة الإطلاق قد تكون سقطت أثناء الإيقاف.
    if (!IS_DEMO_MODE) {
      return this.serverMutation(async () => {
        const result = await moderationClient.resumeProduct(productId, reason);
        const product = this.products.find(p => p.id === productId);
        if (product) product.status = 'AVAILABLE_FOR_MATCHING';
        this.notify();
        return result;
      });
    }
    const product = this.products.find(p => p.id === productId);
    if (!product) return this.fail(tr('المنتج غير موجود.'));
    const launch = this.launches.find(l => l.productId === productId && l.status === 'PAUSED');
    if (!launch) {
      product.status = 'AVAILABLE_FOR_MATCHING';
      this.addAuditLog('PRODUCT_RESUMED', 'PRODUCT', productId, tr('إعادة المنتج إلى المطابقة بعد المراجعة؛ لا يوجد إطلاق موقوف مرتبط به.'));
      this.notify();
      return true;
    }
    const col = this.collaborations.find(c => c.id === launch.collaborationId);
    if (!col) return this.fail(tr('التعاون المرتبط بالإطلاق غير موجود.'));
    launch.gateChecklist = this.getLaunchGate(col.id)!;
    if (!launch.gateChecklist.allRequirementsPassed) {
      launch.status = 'SCHEDULED';
      col.stage = 'PRE_LAUNCH';
      product.status = 'LAUNCH_GATE';
      this.addAuditLog('PRODUCT_RESUMED', 'PRODUCT', productId, tr('انتهى الإيقاف الإداري لكن Launch Gate تحتاج إعادة استكمال قبل العودة LIVE.'));
      this.notify();
      return true;
    }
    launch.status = 'LIVE';
    col.stage = 'LIVE';
    product.status = launch.launchType === 'PERMANENT_MENU' ? 'LIVE_PERMANENT' : launch.launchType === 'LIMITED_DROP' ? 'LIVE_DROP' : 'LIVE_TRIAL';
    this.addAuditLog('PRODUCT_RESUMED', 'PRODUCT', productId, tr('إعادة المنتج إلى LIVE بعد إعادة فحص Launch Gate.'));
    this.notify();
    return true;
  }

  private isCreatorFor(creatorId: string) {
    if (['ADMIN', 'SUPER_ADMIN'].includes(this.activeUser.role)) return true;
    if (this.activeUser.role !== 'CREATOR') return false;
    return Boolean(creatorId && this.activeUser.creatorId && this.activeUser.creatorId === creatorId);
  }

  private isHostMemberFor(hostBusinessId: string) {
    if (['ADMIN', 'SUPER_ADMIN'].includes(this.activeUser.role)) return true;
    if (!this.activeUser.role.startsWith('HOST_')) return false;
    return Boolean(hostBusinessId && this.activeUser.hostBusinessId && this.activeUser.hostBusinessId === hostBusinessId);
  }

  private canManageHostCommercials(hostBusinessId: string) {
    if (['ADMIN', 'SUPER_ADMIN'].includes(this.activeUser.role)) return true;
    return this.isHostMemberFor(hostBusinessId) && ['HOST_OWNER', 'HOST_OPERATIONS'].includes(this.activeUser.role);
  }

  private fail(reason: string) {
    console.warn(`[MAJAL DOMAIN GUARD] ${reason}`);
    this.guardNotice = { message: reason, occurredAt: new Date().toISOString() };
    this.listeners.forEach(listener => listener());
    return undefined;
  }

  public dismissGuardNotice() {
    if (!this.guardNotice) return;
    this.guardNotice = null;
    this.listeners.forEach(listener => listener());
  }

  /** Reads the current guard message (set by `fail`/`serverMutation` on the last failure). */
  public get lastGuardMessage(): string | null {
    return this.guardNotice?.message ?? null;
  }

  private async serverMutation<T>(operation: () => Promise<T>): Promise<T | undefined> {
    try {
      const result = await operation();
      this.guardNotice = null;
      return result;
    } catch (error) {
      const message = error instanceof DomainApiError ? error.message : tr('تعذّر إكمال العملية الإنتاجية على الخادم.');
      this.guardNotice = { message, occurredAt: new Date().toISOString() };
      this.listeners.forEach(listener => listener());
      return undefined;
    }
  }

  public async submitNewProduct(productData: Omit<CreatorProduct, 'id' | 'createdAt' | 'status' | 'currentRecipeVersion'>, initialRecipe: Omit<RecipeVersion, 'id' | 'productId' | 'versionNumber' | 'createdAt' | 'createdById'>) {
    if (this.activeUser.role !== 'CREATOR' || !this.activeUser.creatorId) {
      return this.fail(tr('حساب المبدع غير مربوط بملف مبدع صالح. أعد تسجيل الدخول ثم حاول مرة أخرى.'));
    }
    if (productData.creatorId && productData.creatorId !== this.activeUser.creatorId) {
      return this.fail(tr('لا يمكن تسجيل منتج باسم مبدع آخر.'));
    }
    if (productData.publicName.trim().length < 2) return this.fail(tr('اسم المنتج يجب أن يتكون من حرفين على الأقل.'));
    if (productData.shortDescription.trim().length < 5) return this.fail(tr('يرجى كتابة وصف أطول للمنتج.'));

    const creatorId = this.activeUser.creatorId;
    const createdAt = new Date().toISOString();

    if (!IS_DEMO_MODE) {
      const result = await this.serverMutation(() => domainClient.createProduct({
        publicName: productData.publicName,
        internalName: productData.internalName,
        category: productData.category,
        shortDescription: productData.shortDescription,
        story: productData.story,
        mediaUrls: productData.mediaUrls,
        generalIngredients: productData.generalIngredients,
        allergens: productData.allergens,
        dietaryTags: productData.dietaryTags,
        servingSize: productData.servingSize,
        shelfLife: productData.shelfLife,
        estimatedPrepTimeMinutes: productData.estimatedPrepTimeMinutes,
        estimatedUnitCostFils: Math.round(productData.estimatedUnitCostKwd * 1000),
        targetPriceFils: Math.round(productData.targetSellingPriceKwd * 1000),
        expectedEquipment: productData.expectedEquipment,
        isSecretRecipe: productData.isSecretRecipe,
        acceptsExclusivity: productData.acceptsExclusivity,
        desiredPartnershipType: productData.desiredPartnershipType,
        recipe: initialRecipe
      }));
      if (!result) return undefined;

      const newProduct: CreatorProduct = {
        ...productData,
        creatorId,
        id: result.id,
        status: result.status as CreatorProduct['status'],
        currentRecipeVersion: 'V1.0',
        approvalStatus: 'PENDING',
        createdAt
      };
      const newRecipe: RecipeVersion = {
        ...initialRecipe,
        id: result.recipeVersionId,
        productId: result.id,
        versionNumber: 'V1.0',
        createdById: this.activeUser.id,
        createdAt
      };
      this.products = [newProduct, ...this.products.filter(item => item.id !== newProduct.id)];
      this.recipeVersions = [newRecipe, ...this.recipeVersions.filter(item => item.id !== newRecipe.id)];
      this.notify();
      return newProduct;
    }

    const productId = `prod_${Date.now()}`;
    const newProduct: CreatorProduct = {
      ...productData,
      creatorId,
      id: productId,
      status: 'SCREENING',
      currentRecipeVersion: 'V1.0',
      createdAt
    };

    const newRecipe: RecipeVersion = {
      ...initialRecipe,
      id: `rec_${Date.now()}`,
      productId,
      versionNumber: 'V1.0',
      createdById: this.activeUser.id,
      createdAt
    };

    this.products.unshift(newProduct);
    this.recipeVersions.unshift(newRecipe);
    this.hosts.forEach(host => {
      const matchScore = this.calculateMatchScore(newProduct, host);
      this.matches.push({
        id: `mat_${Date.now()}_${host.id}`,
        productId,
        hostBusinessId: host.id,
        matchScore,
        status: 'DISCOVERED',
        createdAt
      });
    });
    this.addAuditLog('LOGIN_SENSITIVE', 'PRODUCT', productId, tr('تم تقديم منتج جديد للمراجعة: {0}', newProduct.publicName));
    this.notify();
    return newProduct;
  }

  public calculateMatchScore(product: CreatorProduct, host: HostBusiness) {
    let equipmentFit = 80;
    if (product.expectedEquipment.some(eq => host.capabilities.equipment.some(heq => heq.includes(eq)))) {
      equipmentFit = 95;
    }

    const cogs = product.estimatedUnitCostKwd || 2.5;
    const target = product.targetSellingPriceKwd || 8.0;
    const margin = (target - cogs) / target;
    const marginFit = Math.min(98, Math.max(60, Math.round(margin * 130)));

    // Demo only: the engine's brand/capacity/price inputs are constants, which made every
    // host score identically on the radar. Spread them deterministically per host/product
    // pair so the walkthrough shows a believable ranking. Production scoring is unchanged.
    const spread = (salt: string, range: number) => {
      if (!IS_DEMO_MODE) return 0;
      let h = 2166136261;
      const key = `${host.id}|${product.id}|${salt}`;
      for (let i = 0; i < key.length; i += 1) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
      return ((h >>> 0) % (range * 2 + 1)) - range;
    };
    const brandFit = 88 + spread('brand', 7);
    const capacityFit = 90 + spread('capacity', 8);
    const priceFit = 85 + spread('price', 9);

    const overallScore = Math.round(
      equipmentFit * 0.25 + marginFit * 0.25 + brandFit * 0.20 + capacityFit * 0.15 + priceFit * 0.15
    );

    return {
      overallScore,
      equipmentFit,
      marginFit,
      brandFit,
      capacityFit,
      priceFit,
      explanationAr: tr('مطابقة بنسبة {0}% مع {1} بناءً على التوافق التشغيلي، المعدات، والهوامش الربحية المتوقعة.', overallScore, host.commercialName),
      explanationEn: `${overallScore}% Match with ${host.commercialName} based on equipment alignment and profit margins.`
    };
  }

  public requestRecipeAccess(productId: string, hostBusinessId: string, disclosureLevel: 0 | 1 | 2 | 3, purpose: string) {
    if (!this.isHostMemberFor(hostBusinessId)) return this.fail(tr('طلب الوصول يجب أن يصدر من عضو في المنشأة نفسها.'));
    if (disclosureLevel === 3 && !['HOST_OWNER', 'HOST_CHEF'].includes(this.activeUser.role)) return this.fail(tr('الوصول الكامل يمكن طلبه فقط من مالك المنشأة أو الشيف المخول.'));
    if (disclosureLevel < 1 || disclosureLevel > 3) return this.fail(tr('مستوى الإفصاح غير صالح.'));
    if (!IS_DEMO_MODE) return this.serverMutation(async () => {
      const response = await domainClient.requestRecipeAccess({ productId, disclosureLevel, purpose });
      await this.hydrateFromServer();
      return this.recipeGrants.find(g => g.id === response.id) || {
        id: response.id, productId, creatorId: this.products.find(p => p.id === productId)?.creatorId || '', hostBusinessId,
        disclosureLevel: (response.disclosureLevel ?? disclosureLevel) as any, status: response.status as any,
        requestedByUserId: this.activeUser.id, requestedAt: new Date().toISOString(), purpose
      };
    });
    const product = this.products.find(p => p.id === productId);
    if (!product) return this.fail(tr('المنتج غير موجود.'));
    const existing = this.recipeGrants.find(g =>
      g.productId === productId &&
      g.hostBusinessId === hostBusinessId &&
      (g.status === 'REQUESTED' || g.status === 'APPROVED')
    );
    if (existing) return existing;

    const request: RecipeAccessGrant = {
      id: `rag_${Date.now()}`,
      productId,
      creatorId: product.creatorId,
      hostBusinessId,
      disclosureLevel,
      status: 'REQUESTED',
      requestedByUserId: this.activeUser.id,
      requestedAt: new Date().toISOString(),
      purpose
    };

    this.recipeGrants.unshift(request);
    this.addAuditLog('ACCESS_REQUESTED', 'RECIPE_ACCESS_REQUEST', request.id, tr('طلب وصول مستوى {0} للوصفة من المنشأة {1}', disclosureLevel, hostBusinessId));
    this.notify();
    return request;
  }

  public approveRecipeAccess(grantId: string, disclosureLevel?: 0 | 1 | 2 | 3) {
    if (!IS_DEMO_MODE) return this.serverMutation(async () => {
      const result = await domainClient.approveRecipeAccess(grantId, { disclosureLevel, days: this.policy.recipeGrantDays });
      const grant = this.recipeGrants.find(g => g.id === grantId); if (grant) { grant.status = 'APPROVED'; grant.disclosureLevel = result.disclosureLevel; grant.expiresAt = result.expiresAt; this.notify(); }
      return grant || result;
    });
    const grant = this.recipeGrants.find(g => g.id === grantId);
    if (!grant) return;

    const isOwnerCreator = this.activeUser.role === 'CREATOR' && this.activeUser.creatorId === grant.creatorId;
    if (!isOwnerCreator) return this.fail(tr('منح الوصول للوصفة حق حصري للمبدع صاحب المنتج.'));

    if (typeof disclosureLevel === 'number') grant.disclosureLevel = disclosureLevel;
    grant.status = 'APPROVED';
    grant.grantedByUserId = this.activeUser.id;
    grant.grantedAt = new Date().toISOString();
    grant.expiresAt = new Date(Date.now() + this.policy.recipeGrantDays * 86400000).toISOString();

    this.addAuditLog('ACCESS_GRANTED', 'RECIPE_ACCESS_GRANT', grant.id, tr('اعتماد مستوى وصول {0} لمنشأة {1}', grant.disclosureLevel, grant.hostBusinessId));
    this.notify();
    return grant;
  }

  public revokeRecipeAccess(grantId: string) {
    if (!IS_DEMO_MODE) return this.serverMutation(async () => {
      const result = await domainClient.revokeRecipeAccess(grantId); const grant = this.recipeGrants.find(g => g.id === grantId); if (grant) { grant.status = 'REVOKED'; grant.revokedAt = new Date().toISOString(); this.notify(); } return grant || result;
    });
    const grant = this.recipeGrants.find(g => g.id === grantId);
    if (!grant) return;

    const isOwnerCreator = this.activeUser.creatorId === grant.creatorId;
    const isEmergencyOverride = this.activeUser.role === 'SUPER_ADMIN';
    if (!isOwnerCreator && !isEmergencyOverride) return;

    grant.status = 'REVOKED';
    grant.revokedAt = new Date().toISOString();
    this.addAuditLog('ACCESS_REVOKED', 'RECIPE_ACCESS_GRANT', grant.id, tr('تم سحب إذن الوصول للوصفة'));
    this.notify();
  }

  public publishChallenge(data: Omit<Challenge, 'id' | 'hostBusinessId' | 'status' | 'createdAt'>) {
    if (!IS_DEMO_MODE) {
      if (!this.activeUser.hostBusinessId || !hasPermission(this.activeUser, 'MANAGE_CHALLENGES')) return this.fail(tr('لا تملك صلاحية نشر تحدٍ لهذه المنشأة.'));
      if (data.targetPriceKwd <= 0 || data.costCeilingKwd < 0 || data.costCeilingKwd >= data.targetPriceKwd) return this.fail(tr('سعر البيع وسقف التكلفة غير متوازنين.'));
      return this.serverMutation(async () => {
        const created = await workspaceClient.publishChallenge(data) as Challenge;
        this.challenges.unshift(created);
        this.notify();
        return created;
      });
    }
    const hostBusinessId = this.activeUser.hostBusinessId;
    if (!hostBusinessId || !this.isHostMemberFor(hostBusinessId) || !hasPermission(this.activeUser, 'MANAGE_CHALLENGES')) return this.fail(tr('لا تملك صلاحية نشر تحدٍ لهذه المنشأة.'));
    if (!data.title.trim() || data.title.trim().length < 4) return this.fail(tr('عنوان التحدي مطلوب ويجب أن يكون واضحًا.'));
    if (!data.brief.trim() || data.brief.trim().length < 10) return this.fail(tr('موجز التحدي يحتاج وصفًا أوضح.'));
    if (data.targetPriceKwd <= 0 || data.costCeilingKwd < 0 || data.costCeilingKwd >= data.targetPriceKwd) return this.fail(tr('سعر البيع وسقف التكلفة غير متوازنين.'));
    if (new Date(data.deadline).getTime() <= Date.now()) return this.fail(tr('الموعد النهائي يجب أن يكون في المستقبل.'));
    const challenge: Challenge = {
      ...data,
      id: `ch_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      hostBusinessId,
      status: 'OPEN',
      createdAt: new Date().toISOString()
    };
    this.challenges.unshift(challenge);
    this.addAuditLog('CHALLENGE_PUBLISHED', 'CHALLENGE', challenge.id, tr('نشر تحدٍ جديد: {0}', challenge.title));
    this.notify();
    return challenge;
  }

  public addLabBatch(collaborationId: string, data: Omit<LabBatch, 'id' | 'collaborationId' | 'createdAt'>) {
    if (!IS_DEMO_MODE) {
      return this.serverMutation(async () => {
        const created = await workspaceClient.addLabBatch({ ...data, collaborationId }) as LabBatch;
        this.labBatches.unshift(created);
        const col = this.collaborations.find(c => c.id === collaborationId);
        if (col) { col.stage = 'LAB_ACTIVE'; col.updatedAt = created.createdAt; }
        this.notify();
        return created;
      });
    }
    const col = this.collaborations.find(c => c.id === collaborationId);
    if (!col) return this.fail(tr('التعاون غير موجود.'));
    if (!hasPermission(this.activeUser, 'MANAGE_LAB') || !this.isHostMemberFor(col.hostBusinessId)) return this.fail(tr('لا تملك صلاحية تسجيل دفعة مختبر لهذا التعاون.'));
    if (data.yieldQuantity <= 0 || data.measuredCostKwd < 0 || data.prepTimeMinutes <= 0 || data.wastePercentage < 0 || data.wastePercentage > 100) return this.fail(tr('قيم الدفعة التجريبية غير صالحة.'));
    const batch: LabBatch = {
      ...data,
      id: `btch_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      collaborationId,
      createdAt: new Date().toISOString()
    };
    this.labBatches.unshift(batch);
    col.stage = 'LAB_ACTIVE';
    col.updatedAt = new Date().toISOString();
    this.addAuditLog('LAB_BATCH_RECORDED', 'LAB_BATCH', batch.id, tr('تسجيل دفعة مختبر {0} بقرار {1}', batch.recipeVersion, batch.decision));
    this.notify();
    return batch;
  }

  public addDealDecision(collaborationId: string, text: string, category: DealDecision['category'] = 'DECISION') {
    if (!IS_DEMO_MODE) {
      const clean = text.trim();
      if (clean.length < 3 || clean.length > 1000) return this.fail(tr('نص القرار يجب أن يكون بين 3 و1000 حرف.'));
      return this.serverMutation(async () => {
        const created = await workspaceClient.addDealDecision({ collaborationId, text: clean, category }) as DealDecision;
        this.dealDecisions.unshift(created);
        this.notify();
        return created;
      });
    }
    const col = this.collaborations.find(c => c.id === collaborationId);
    if (!col) return this.fail(tr('التعاون غير موجود.'));
    const allowed = this.isCreatorFor(col.creatorId) || this.isHostMemberFor(col.hostBusinessId) || ['ADMIN', 'SUPER_ADMIN'].includes(this.activeUser.role);
    if (!allowed) return this.fail(tr('لا تملك صلاحية الكتابة في غرفة هذه الصفقة.'));
    const clean = text.trim();
    if (clean.length < 3 || clean.length > 1000) return this.fail(tr('نص القرار يجب أن يكون بين 3 و1000 حرف.'));
    const decision: DealDecision = {
      id: `dec_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      collaborationId,
      authorUserId: this.activeUser.id,
      authorName: this.activeUser.name,
      authorRole: this.activeUser.role,
      text: clean,
      category,
      createdAt: new Date().toISOString()
    };
    this.dealDecisions.unshift(decision);
    this.addAuditLog('DEAL_DECISION_ADDED', 'DEAL_DECISION', decision.id, tr('إضافة {0} إلى غرفة الصفقة {1}', category, collaborationId));
    this.notify();
    return decision;
  }

  public sendOffer(collaborationId: string, senderRole: 'HOST' | 'CREATOR', offerData: Omit<OfferTerms, 'id' | 'version' | 'collaborationId' | 'senderRole' | 'status' | 'createdAt'>) {
    if (!IS_DEMO_MODE) return this.serverMutation(async () => {
      const result = await domainClient.createOffer(collaborationId, { sellingPriceFils: Math.round(offerData.sellingPriceKwd * 1000), creatorRoyaltyBasisPoints: Math.round(offerData.creatorRoyaltyRatePercent * 100), platformFeeBasisPoints: Math.round(offerData.platformFeePercent * 100), notes: offerData.notes });
      const offer: OfferTerms = { ...offerData, id: result.id, version: result.version, collaborationId, senderRole, status: 'PENDING', createdAt: new Date().toISOString() }; this.offers.unshift(offer); const col = this.collaborations.find(c => c.id === collaborationId); if (col) { col.offerHistory.push(offer); col.currentOffer = offer; col.stage = 'OFFER_SENT'; } this.notify(); return offer;
    });
    const col = this.collaborations.find(c => c.id === collaborationId);
    if (!col) return this.fail(tr('التعاون غير موجود.'));
    const creatorAllowed = senderRole === 'CREATOR' && this.isCreatorFor(col.creatorId);
    const hostAllowed = senderRole === 'HOST' && this.canManageHostCommercials(col.hostBusinessId);
    if (!creatorAllowed && !hostAllowed) return this.fail(tr('لا تملك صلاحية إرسال عرض لهذا التعاون.'));
    const negotiableStages = ['TASTING_COMPLETED', 'LAB_ACTIVE', 'OFFER_SENT', 'COUNTERED'];
    if (!negotiableStages.includes(col.stage)) return this.fail(tr('مرحلة التعاون الحالية لا تسمح بفتح تفاوض تجاري جديد.'));
    if (offerData.sellingPriceKwd <= 0 || offerData.creatorRoyaltyRatePercent < 0 || offerData.creatorRoyaltyRatePercent > 100) return this.fail(tr('بيانات العرض التجاري غير صالحة.'));
    if (offerData.platformFeePercent < 0 || offerData.platformFeePercent > 100) return this.fail(tr('عمولة المنصة غير صالحة.'));
    if (offerData.creatorRoyaltyRatePercent + offerData.platformFeePercent >= 100) return this.fail(tr('مجموع النسب يترك صافيًا غير صالح للمنشأة.'));

    const nextVersion = col.offerHistory.length + 1;
    const newOffer: OfferTerms = {
      ...offerData,
      id: `off_${Date.now()}`,
      version: nextVersion,
      collaborationId,
      senderRole,
      status: 'PENDING',
      createdAt: new Date().toISOString()
    };

    // Mark previous offer countered/superseded
    col.offerHistory.forEach(o => {
      if (o.status === 'PENDING') o.status = 'COUNTERED';
    });

    this.offers.unshift(newOffer);
    col.offerHistory.push(newOffer);
    col.currentOffer = newOffer;
    col.stage = 'OFFER_SENT';

    this.addAuditLog('OFFER_CHANGED', 'OFFER', newOffer.id, tr('تقديم عرض تجاري V{0} بنسبة royalties {1}%', nextVersion, newOffer.creatorRoyaltyRatePercent));
    this.notify();
    return newOffer;
  }

  public acceptOffer(collaborationId: string, offerId: string) {
    if (!IS_DEMO_MODE) return this.serverMutation(async () => { const result = await domainClient.acceptOffer(collaborationId, offerId); const offer = this.offers.find(o => o.id === offerId); if (offer) offer.status = 'ACCEPTED'; const col = this.collaborations.find(c => c.id === collaborationId); if (col) col.stage = 'COMMERCIAL_AGREED'; this.notify(); return result; });
    const col = this.collaborations.find(c => c.id === collaborationId);
    const offer = this.offers.find(o => o.id === offerId);
    if (!col || !offer || offer.collaborationId !== collaborationId) return this.fail(tr('العرض أو التعاون غير صالح.'));
    if (offer.status !== 'PENDING') return this.fail(tr('هذا العرض لم يعد قابلًا للقبول.'));
    const creatorCanAccept = offer.senderRole === 'HOST' && this.isCreatorFor(col.creatorId);
    const hostCanAccept = offer.senderRole === 'CREATOR' && this.canManageHostCommercials(col.hostBusinessId);
    if (!creatorCanAccept && !hostCanAccept) return this.fail(tr('لا يمكن للطرف الذي أرسل العرض أن يقبله نيابة عن الطرف الآخر.'));

    offer.status = 'ACCEPTED';
    col.stage = 'COMMERCIAL_AGREED';

    // Generate contract draft
    const creator = this.creators.find(cr => cr.id === col.creatorId);
    const host = this.hosts.find(h => h.id === col.hostBusinessId);

    const contract: Contract = {
      id: `ctr_${Date.now()}`,
      collaborationId,
      versionNumber: 'V1.0-FINAL',
      terms: offer,
      creatorLegalName: creator?.legalName || creator?.displayName || tr('المبدع'),
      hostCommercialName: host?.commercialName || tr('المنشأة المرخّصة'),
      status: 'PENDING_CREATOR_SIGNATURE',
      createdAt: new Date().toISOString()
    };

    this.contracts.unshift(contract);
    col.contract = contract;

    this.addAuditLog('OFFER_CHANGED', 'OFFER', offerId, tr('تم قبول العرض التجاري وتوليد مسودة العقد الرقمي'));
    this.notify();
  }

  public signContract(contractId: string, signatureName?: string) {
    if (!IS_DEMO_MODE) return this.fail(tr('ابدأ تحقق PACI لغرض CONTRACT_SIGNATURE ثم استخدم signContractWithPaci(contractId, paciRequestId).'));
    const contract = this.contracts.find(c => c.id === contractId);
    if (!contract) return this.fail(tr('العقد غير موجود.'));
    if (contract.status === 'FULLY_SIGNED' || contract.status === 'EXPIRED') return this.fail(tr('العقد غير قابل للتوقيع في حالته الحالية.'));

    const col = this.collaborations.find(c => c.id === contract.collaborationId);
    if (!col) return this.fail(tr('التعاون المرتبط بالعقد غير موجود.'));
    const isCreatorSigner = this.isCreatorFor(col.creatorId);
    const isHostSigner = this.activeUser.role === 'HOST_OWNER' && this.activeUser.hostBusinessId === col.hostBusinessId;
    if (!isCreatorSigner && !isHostSigner) return this.fail(tr('التوقيع محصور بالمبدع صاحب التعاون أو مالك المنشأة.'));

    if (isCreatorSigner) {
      contract.creatorSignedAt = new Date().toISOString();
      contract.creatorSignerIp = 'local-demo:creator';
      if (contract.hostSignedAt) {
        contract.status = 'FULLY_SIGNED';
        if (col) col.stage = 'SIGNED';
      } else {
        contract.status = 'PENDING_HOST_SIGNATURE';
      }
    } else {
      contract.hostSignedAt = new Date().toISOString();
      contract.hostSignerIp = 'local-demo:host';
      if (contract.creatorSignedAt) {
        contract.status = 'FULLY_SIGNED';
        if (col) col.stage = 'SIGNED';
      } else {
        contract.status = 'PENDING_CREATOR_SIGNATURE';
      }
    }

    const signerLabel = signatureName?.trim() ? tr(' — الاسم القانوني: {0}', signatureName.trim()) : '';
    this.addAuditLog('CONTRACT_SIGNED', 'CONTRACT', contractId, tr('محاكاة توقيع محلية غير ملزمة — حالة العقد: {0}{1}', contract.status, signerLabel));
    this.notify();
    return contract;
  }

  public signContractWithPaci(contractId: string, paciRequestId: string) {
    if (IS_DEMO_MODE) return this.signContract(contractId);
    return this.serverMutation(async () => {
      const result = await domainClient.signContract(contractId, paciRequestId);
      const contract = this.contracts.find(c => c.id === contractId); if (contract && result.status === 'FULLY_SIGNED') contract.status = 'FULLY_SIGNED'; this.notify(); return contract || result;
    });
  }

  public getLaunchGate(collaborationId: string) {
    const col = this.collaborations.find(c => c.id === collaborationId);
    if (!col) return undefined;
    const host = this.hosts.find(h => h.id === col.hostBusinessId);
    const product = this.products.find(p => p.id === col.productId);
    const launch = col.activeLaunch || this.launches.find(l => l.collaborationId === collaborationId);
    const existing = launch?.gateChecklist;
    const docs = this.compliance.filter(c => c.hostBusinessId === col.hostBusinessId);
    const now = Date.now();
    const requiredDocsValid = docs.length > 0 && docs.every(d => d.status === 'VALID' && new Date(d.expiryDate).getTime() > now);
    const gate = {
      hostVerified: host?.verificationStatus === 'VERIFIED',
      requiredDocsValid,
      contractSigned: col.contract?.status === 'FULLY_SIGNED',
      productionRecipeApproved: existing?.productionRecipeApproved ?? false,
      productNamePriceApproved: existing?.productNamePriceApproved ?? false,
      allergensCompleted: !!product && product.allergens.length > 0,
      packagingDataCompleted: existing?.packagingDataCompleted ?? false,
      productionLocationSelected: existing?.productionLocationSelected ?? false,
      branchAvailabilitySelected: !!launch && launch.branches.length > 0,
      settlementConfigApproved: existing?.settlementConfigApproved ?? false,
      photosReady: !!product && product.mediaUrls.length > 0,
      allRequirementsPassed: false
    };
    gate.allRequirementsPassed = Object.entries(gate).filter(([key]) => key !== 'allRequirementsPassed').every(([, value]) => value === true);
    return gate;
  }

  public prepareLaunch(collaborationId: string) {
    if (!IS_DEMO_MODE) return this.serverMutation(() => domainClient.prepareLaunch(collaborationId));
    const col = this.collaborations.find(c => c.id === collaborationId);
    if (!col) return this.fail(tr('التعاون غير موجود.'));
    if (!this.canManageHostCommercials(col.hostBusinessId)) return this.fail(tr('إعداد الإطلاق محصور بمالك المنشأة أو التشغيل.'));
    if (col.contract?.status !== 'FULLY_SIGNED') return this.fail(tr('لا يمكن إعداد إطلاق قبل اكتمال توقيع العقد.'));
    const existing = col.activeLaunch || this.launches.find(l => l.collaborationId === collaborationId);
    if (existing) return existing;
    const product = this.products.find(p => p.id === col.productId);
    const offer = col.currentOffer;
    if (!product || !offer) return this.fail(tr('بيانات المنتج أو العرض التجاري غير مكتملة.'));
    const host = this.hosts.find(h => h.id === col.hostBusinessId);
    const defaultBranch = host?.branches.find(b => b.isActive)?.id;
    const launch: Launch = {
      id: `lnch_${Date.now()}`,
      collaborationId: col.id,
      productId: col.productId,
      creatorId: col.creatorId,
      hostBusinessId: col.hostBusinessId,
      launchType: 'TRIAL_PERIOD',
      title: tr('إطلاق تجريبي — {0}', product.publicName),
      sellingPriceKwd: offer.sellingPriceKwd,
      quantityCapUnits: 500,
      unitsSold: 0,
      branches: defaultBranch ? [defaultBranch] : [],
      startDate: new Date().toISOString(),
      status: 'SCHEDULED',
      gateChecklist: {
        hostVerified: false,
        requiredDocsValid: false,
        contractSigned: false,
        productionRecipeApproved: false,
        productNamePriceApproved: false,
        allergensCompleted: false,
        packagingDataCompleted: false,
        productionLocationSelected: false,
        branchAvailabilitySelected: false,
        settlementConfigApproved: false,
        photosReady: false,
        allRequirementsPassed: false
      },
      createdAt: new Date().toISOString()
    };
    this.launches.unshift(launch);
    col.activeLaunch = launch;
    this.addAuditLog('LAUNCH_PREPARED', 'LAUNCH', launch.id, tr('إنشاء سجل إطلاق للتعاون {0}', collaborationId));
    col.stage = 'PRE_LAUNCH';
    launch.gateChecklist = this.getLaunchGate(collaborationId)!;
    this.notify();
    return launch;
  }

  public setLaunchGateItem(collaborationId: string, key: keyof Launch['gateChecklist'], value: boolean) {
    if (!IS_DEMO_MODE) return this.serverMutation(() => domainClient.setLaunchGate(collaborationId, key, value));
    const col = this.collaborations.find(c => c.id === collaborationId);
    if (!col) return this.fail(tr('التعاون غير موجود.'));
    if (!this.canManageHostCommercials(col.hostBusinessId)) return this.fail(tr('لا تملك صلاحية تعديل جاهزية الإطلاق.'));
    const manualKeys: (keyof Launch['gateChecklist'])[] = [
      'productionRecipeApproved', 'productNamePriceApproved', 'packagingDataCompleted',
      'productionLocationSelected', 'settlementConfigApproved'
    ];
    if (!manualKeys.includes(key)) return this.fail(tr('هذا الشرط مشتق آليًا ولا يمكن تعديله يدويًا.'));
    const launch = col.activeLaunch || this.prepareLaunch(collaborationId);
    if (!launch) return undefined;
    launch.gateChecklist[key] = value;
    launch.gateChecklist = this.getLaunchGate(collaborationId)!;
    this.addAuditLog('LAUNCH_GATE_UPDATED', 'LAUNCH', launch.id, tr('تحديث متطلب الإطلاق {0} إلى {1}', key, value ? tr('مكتمل') : tr('غير مكتمل')));
    this.notify();
    return launch.gateChecklist;
  }

  /** `opensAt` (ISO, 2 minutes to 60 days ahead) schedules the opening; omitted, the launch opens now. */
  public activateLaunch(collaborationId: string, opensAt?: string) {
    if (!IS_DEMO_MODE) return this.serverMutation(() => domainClient.activateLaunch(collaborationId, opensAt));
    const col = this.collaborations.find(c => c.id === collaborationId);
    if (!col) return this.fail(tr('التعاون غير موجود.'));
    if (!this.canManageHostCommercials(col.hostBusinessId)) return this.fail(tr('الإطلاق محصور بمالك المنشأة أو التشغيل.'));
    const launch = col.activeLaunch || this.prepareLaunch(collaborationId);
    if (!launch) return undefined;
    launch.gateChecklist = this.getLaunchGate(collaborationId)!;
    if (!launch.gateChecklist.allRequirementsPassed) return this.fail(tr('بوابة الإطلاق غير مكتملة.'));
    const scheduledAt = opensAt ? Date.parse(opensAt) : NaN;
    if (opensAt && (!Number.isFinite(scheduledAt) || scheduledAt - Date.now() < 2 * 60_000 || scheduledAt - Date.now() > 60 * 86_400_000)) return this.fail(tr('وقت الفتح يجب أن يكون بعد دقيقتين على الأقل وخلال 60 يومًا.'));
    launch.status = 'LIVE';
    launch.startDate = opensAt ? new Date(scheduledAt).toISOString() : new Date().toISOString();
    col.stage = 'LIVE';
    col.updatedAt = new Date().toISOString();
    const product = this.products.find(p => p.id === col.productId);
    if (product) product.status = launch.launchType === 'LIMITED_DROP' ? 'LIVE_DROP' : 'LIVE_TRIAL';
    this.addAuditLog('LAUNCH_ACTIVATED', 'LAUNCH', launch.id, tr('اجتياز Launch Gate وتحويل الإطلاق إلى LIVE'));
    this.notify();
    return launch;
  }

  public placeOrder(launchId: string, unitsCount: number, customerName: string, customerPhone: string, acquisitionSource: Order['acquisitionSource'] = 'MAJAL', branchId?: string) {
    /*
     * الطلب الإنتاجي يُنشأ على الخادم: السعر يُشتق من العرض المعتمد، وسقف الكمية يُتحقق
     * منه داخل معاملة، والنتيجة رابط دفع لدى المزوّد. هوية المشتري تأتي من الجلسة، فلا
     * حاجة لاسم أو هاتف يرسلهما العميل — وهما كانا قابلين للانتحال أصلاً.
     */
    if (!IS_DEMO_MODE) {
      void customerName; void acquisitionSource;
      return this.serverMutation(async () => {
        const result = await domainClient.placeOrder(launchId, unitsCount, { contactPhone: customerPhone, branchId });
        // الدفع يتم لدى المزوّد؛ حالة الطلب تتحدث عبر webhook لا من هنا.
        if (result.checkoutUrl) {
          // داخل التطبيق يُفتح الدفع في نافذة التطبيق نفسه، وعند الإغلاق نحدّث الطلبات حتى تظهر النتيجة.
          void openCheckout(result.checkoutUrl, () => { void pollUntil(async () => { await this.hydrateFromServer(); return false; }, 4); });
        }
        return result;
      });
    }
    const launch = this.launches.find(l => l.id === launchId);
    if (!launch) return this.fail(tr('الإطلاق غير موجود.'));
    if (launch.status !== 'LIVE' && launch.status !== 'PERMANENT') return this.fail(tr('هذا الإطلاق غير متاح للطلب حاليًا.'));
    if (Date.parse(launch.startDate) > Date.now()) return this.fail(tr('لم يبدأ هذا الإطلاق بعد.'));
    if (!Number.isInteger(unitsCount) || unitsCount < 1 || unitsCount > this.policy.maxOrderUnits) return this.fail(tr('كمية الطلب يجب أن تكون بين 1 و{0} وحدة.', this.policy.maxOrderUnits));
    if (launch.quantityCapUnits && launch.unitsSold + unitsCount > launch.quantityCapUnits) return this.fail(tr('الكمية المطلوبة تتجاوز المتاح في هذا الإصدار.'));
    if (!customerName.trim()) return this.fail(tr('اسم العميل مطلوب.'));
    const phoneDigits = customerPhone.replace(/\D/g, '');
    if (phoneDigits.length < 8 || phoneDigits.length > 12) return this.fail(tr('رقم الهاتف غير صالح.'));

    const col = this.collaborations.find(c => c.id === launch.collaborationId);
    const royaltyPercent = col?.currentOffer?.creatorRoyaltyRatePercent || 13;
    const platformFeePercent = col?.currentOffer?.platformFeePercent ?? this.policy.platformFeePercent;

    const grossAmountKwd = Math.round(launch.sellingPriceKwd * unitsCount * 1000) / 1000;
    const creatorRoyaltyKwd = Math.round((grossAmountKwd * (royaltyPercent / 100)) * 1000) / 1000;
    const platformFeeKwd = Math.round((grossAmountKwd * (platformFeePercent / 100)) * 1000) / 1000;
    const hostNetKwd = Math.round((grossAmountKwd - creatorRoyaltyKwd - platformFeeKwd) * 1000) / 1000;

    const order: Order = {
      id: `ord_${Date.now()}`,
      launchId,
      productId: launch.productId,
      creatorId: launch.creatorId,
      hostBusinessId: launch.hostBusinessId,
      branchId: branchId && launch.branches.includes(branchId) ? branchId : undefined,
      acquisitionSource,
      customerName,
      customerPhone,
      grossAmountKwd,
      unitsCount,
      creatorRoyaltyKwd,
      platformFeeKwd,
      hostNetKwd,
      status: 'PENDING_PAYMENT',
      createdAt: new Date().toISOString()
    };
    this.orders.unshift(order);
    this.addAuditLog('ORDER_PLACED', 'ORDER', order.id, tr('حجز تجريبي معلق للدفع: {0} وحدة — {1}', unitsCount, launch.title));

    this.notify();
    return order;
  }

  /**
   * Demo only: stands in for the payment gateway's confirmation. In production an order
   * becomes COMPLETED solely through the provider webhook; nothing here touches the network.
   */
  public simulateDemoPayment(orderId: string) {
    if (!IS_DEMO_MODE) return this.fail(tr('تأكيد الدفع التجريبي متاح في وضع العرض فقط.'));
    const order = this.orders.find(o => o.id === orderId);
    if (!order) return this.fail(tr('الطلب غير موجود.'));
    if (order.status !== 'PENDING_PAYMENT') return order;
    const launch = this.launches.find(l => l.id === order.launchId);
    order.status = 'COMPLETED';
    if (launch) launch.unitsSold += order.unitsCount;
    const col = launch ? this.collaborations.find(c => c.id === launch.collaborationId) : undefined;
    this.accruals.unshift({
      id: `acc_${order.id}`,
      creatorId: order.creatorId,
      collaborationId: launch?.collaborationId || col?.id || '',
      orderId: order.id,
      grossSaleKwd: order.grossAmountKwd,
      royaltyRatePercent: col?.currentOffer?.creatorRoyaltyRatePercent || 13,
      accruedAmountKwd: order.creatorRoyaltyKwd,
      settlementStatus: 'ACCRUED',
      createdAt: new Date().toISOString()
    });
    this.addAuditLog('ORDER_PAID_SIMULATED', 'ORDER', order.id, tr('تأكيد دفع تجريبي (محاكاة بوابة الدفع) في وضع العرض'));
    this.notify();
    return order;
  }

  /** Demo only: the buyer abandons an order that is still waiting for payment. */
  public cancelDemoOrder(orderId: string) {
    if (!IS_DEMO_MODE) return this.fail(tr('إلغاء الطلب التجريبي متاح في وضع العرض فقط.'));
    const order = this.orders.find(o => o.id === orderId);
    if (!order) return this.fail(tr('الطلب غير موجود.'));
    if (order.status !== 'PENDING_PAYMENT') return this.fail(tr('لا يمكن إلغاء طلب مدفوع؛ استخدم الاسترجاع.'));
    this.orders = this.orders.filter(o => o.id !== orderId);
    this.addAuditLog('ORDER_CANCELLED_SIMULATED', 'ORDER', orderId, tr('إلغاء طلب غير مدفوع وتحرير الكمية المحجوزة (وضع العرض)'));
    this.notify();
    return true;
  }

  /** Demo only: refund a paid order. Reverses units sold and the creator accrual unless it already settled. */
  public refundDemoOrder(orderId: string) {
    if (!IS_DEMO_MODE) return this.fail(tr('الاسترجاع التجريبي متاح في وضع العرض فقط.'));
    const order = this.orders.find(o => o.id === orderId);
    if (!order) return this.fail(tr('الطلب غير موجود.'));
    if (order.status !== 'COMPLETED') return this.fail(tr('الاسترجاع متاح للطلبات المدفوعة فقط.'));
    const accrual = this.accruals.find(a => a.orderId === orderId);
    if (accrual && ['SETTLEMENT_LOCKED', 'PAID'].includes(accrual.settlementStatus)) return this.fail(tr('المستحق ضمن تسوية معتمدة؛ يُعالج الاسترجاع عبر الأدمن.'));
    order.status = 'REFUNDED';
    const launch = this.launches.find(l => l.id === order.launchId);
    if (launch) launch.unitsSold = Math.max(0, launch.unitsSold - order.unitsCount);
    this.accruals = this.accruals.filter(a => a.orderId !== orderId);
    this.addAuditLog('ORDER_REFUNDED_SIMULATED', 'ORDER', orderId, tr('استرجاع {0} د.ك وإلغاء مستحق المبدع (وضع العرض)', order.grossAmountKwd.toFixed(3)));
    this.notify();
    return order;
  }

  public submitReview(launchId: string, tasteRating: number, valueRating: number, portionRating: number, comment: string, keepItVote: boolean, customerName: string, orderId?: string) {
    /*
     * «موثّق الشراء» صار خاصية بنيوية: التقييم يُرسل على معرّف طلب مدفوع يملكه صاحب
     * الجلسة، والخادم يرفض أي شيء عدا ذلك. اسم العميل الحر لم يعد دليلاً على شيء.
     */
    if (!IS_DEMO_MODE) {
      void customerName;
      if (!orderId) return this.fail(tr('التقييم متاح من صفحة طلب مدفوع يخصّك.'));
      return this.serverMutation(async () => {
        const result = await domainClient.submitReview(orderId, { tasteRating, valueRating, portionRating, comment, keepItVote });
        this.notify();
        return result;
      });
    }
    const launch = this.launches.find(l => l.id === launchId);
    if (!launch) return this.fail(tr('الإطلاق غير موجود.'));
    const ratings = [tasteRating, valueRating, portionRating];
    if (ratings.some(r => r < 1 || r > 5)) return this.fail(tr('التقييم يجب أن يكون بين 1 و5.'));
    if (!customerName.trim()) return this.fail(tr('اسم العميل مطلوب.'));
    const normalizedCustomer = customerName.trim().toLowerCase();
    if (this.reviews.some(r => r.launchId === launchId && r.customerName.trim().toLowerCase() === normalizedCustomer)) return this.fail(tr('تم تسجيل تقييم لهذا العميل على هذا الإطلاق مسبقًا.'));
    // Verified purchase must eventually come from the authenticated owner of a
    // completed server order; a matching display name is never evidence.
    const verifiedPurchase = false;

    const review: Review = {
      id: `rev_${Date.now()}`,
      launchId,
      productId: launch.productId,
      creatorId: launch.creatorId,
      customerName,
      tasteRating,
      valueRating,
      portionRating,
      wouldBuyAgain: tasteRating >= 4,
      comment,
      keepItVote,
      isVerifiedPurchase: verifiedPurchase,
      createdAt: new Date().toISOString()
    };

    this.reviews.unshift(review);
    this.addAuditLog('REVIEW_SUBMITTED', 'REVIEW', review.id, tr('تسجيل تقييم للإطلاق {0}', launchId));
    this.notify();
    return review;
  }

  public approveSettlementBatch(creatorId: string) {
    if (!IS_DEMO_MODE) {
      return this.serverMutation(async () => {
        const result = await domainClient.approveSettlement(creatorId);
        // Refresh so the new batch appears and the creator's accruals stop counting as eligible.
        await this.hydrateFromServer();
        this.notify();
        return result;
      });
    }
    if (!hasPermission(this.activeUser, 'RUN_SETTLEMENTS')) return this.fail(tr('لا تملك صلاحية تشغيل التسويات.'));
    const eligibleAccruals = this.accruals.filter(a => a.creatorId === creatorId && a.settlementStatus === 'SETTLEMENT_ELIGIBLE');
    if (eligibleAccruals.length === 0) return;

    const totalKwd = eligibleAccruals.reduce((sum, a) => sum + a.accruedAmountKwd, 0);
    const creator = this.creators.find(c => c.id === creatorId);

    const batch: SettlementBatch = {
      id: `stl_${Date.now()}`,
      creatorId,
      creatorName: creator?.displayName || tr('المبدع'),
      totalAmountKwd: Math.round(totalKwd * 1000) / 1000,
      periodStart: new Date(Date.now() - this.policy.settlementCycleDays * 86400000).toISOString(),
      periodEnd: new Date().toISOString(),
      status: 'APPROVED',
      approvedAt: new Date().toISOString(),
      approvedByAdmin: this.activeUser.id,
      createdAt: new Date().toISOString()
    };

    eligibleAccruals.forEach(a => {
      a.settlementStatus = 'SETTLEMENT_LOCKED';
      a.settlementBatchId = batch.id;
    });

    this.settlements.unshift(batch);
    this.addAuditLog('SETTLEMENT_APPROVED', 'SETTLEMENT_BATCH', batch.id, tr('اعتماد دفعة مستحقات بقيمة {0} د.ك — بانتظار تأكيد الدفع الخارجي', batch.totalAmountKwd));
    this.notify();
    return batch;
  }

  public updatePlatformPolicy(patch: Partial<Pick<PlatformPolicy, 'platformFeePercent' | 'recipeGrantDays' | 'maxOrderUnits' | 'complianceWarningDays' | 'strongMatchThreshold' | 'settlementCycleDays' | 'paymentHoldMinutes' | 'platformFeeCapPercent'>>) {
    if (!IS_DEMO_MODE) return this.fail(tr('سياسة المنصة الإنتاجية لا تتغير إلا عبر API السوبر أدمن مع سجل التدقيق.'));
    if (!hasPermission(this.activeUser, 'CHANGE_PLATFORM_POLICY')) return this.fail(tr('تغيير سياسات المنصة محصور بالسوبر أدمن.'));
    const next = { ...this.policy, ...patch };
    if (next.platformFeePercent < 0 || next.platformFeePercent > 30) return this.fail(tr('عمولة المنصة يجب أن تكون بين 0% و30%.'));
    if (next.recipeGrantDays < 1 || next.recipeGrantDays > 365) return this.fail(tr('مدة إذن الوصفة يجب أن تكون بين يوم و365 يومًا.'));
    if (next.maxOrderUnits < 1 || next.maxOrderUnits > 100) return this.fail(tr('الحد الأعلى للطلب يجب أن يكون بين 1 و100.'));
    if (next.complianceWarningDays < 1 || next.complianceWarningDays > 120) return this.fail(tr('نافذة تحذير الامتثال يجب أن تكون بين يوم و120 يومًا.'));
    if (next.strongMatchThreshold < 50 || next.strongMatchThreshold > 100) return this.fail(tr('عتبة المطابقة القوية يجب أن تكون بين 50 و100.'));
    if (next.settlementCycleDays < 1 || next.settlementCycleDays > 90) return this.fail(tr('دورة التسوية يجب أن تكون بين يوم و90 يومًا.'));
    if (next.paymentHoldMinutes < 5 || next.paymentHoldMinutes > 60) return this.fail(tr('مدة حجز الدفع يجب أن تكون بين 5 و60 دقيقة.'));
    if (next.platformFeeCapPercent < 1 || next.platformFeeCapPercent > 30) return this.fail(tr('سقف عمولة المنصة يجب أن يكون بين 1% و30%.'));
    this.policy = { ...next, updatedAt: new Date().toISOString(), updatedBy: this.activeUser.id };
    this.addAuditLog('PLATFORM_POLICY_CHANGED', 'PLATFORM_POLICY', 'global', tr('تحديث سياسة المنصة بواسطة {0}', this.activeUser.name));
    this.notify();
    return this.policy;
  }

  public markSettlementPaid(batchId: string) {
    void batchId;
    return this.fail(tr('تأكيد التسوية مقفول حتى يصل مرجع دفع موثّق من مزود الدفع إلى الخادم.'));
  }
}

export const store = Store.getInstance();
