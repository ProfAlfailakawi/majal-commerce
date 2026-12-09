import assert from 'node:assert/strict';
import test from 'node:test';
import { createUser } from './auth';
import { openMajalDatabase } from './database';
import { buildDomainSnapshot } from './domain';

/**
 * Server read-model completeness
 * ------------------------------
 * Proves buildDomainSnapshot() returns the full nested model each portal needs — a product
 * with its migration-16 profile fields, and a collaboration hydrated with offers, the latest
 * contract + signatures, the launch + derived gate, recipe-version metadata and access grants —
 * scoped to the caller, with money left in fils. No seed, all from the server.
 */
async function seed(db: Awaited<ReturnType<typeof openMajalDatabase>>) {
  const now = new Date().toISOString();
  const creatorUser = await createUser(db, { name: 'Creator', email: 'snap-creator@example.test', password: 'Majal-Creator-2026!', role: 'CREATOR' });
  const hostUser = await createUser(db, { name: 'Host', email: 'snap-host@example.test', password: 'Majal-Host-2026!', role: 'HOST_OWNER' });
  await db.prepare("INSERT INTO creator_profiles(id,user_id,display_name,specialty,completion_score,matching_enabled,created_at,updated_at) VALUES('cr_s',?,'مبدع الاختبار','حلويات',80,1,?,?)").run(creatorUser.id, now, now);
  await db.prepare("INSERT INTO organizations(id,commercial_name,organization_type,verification_status,created_at,updated_at) VALUES('org_s','مطبخ الاختبار','HOST','VERIFIED',?,?)").run(now, now);
  // Product carrying the full migration-16 profile.
  await db.prepare(`INSERT INTO products(id,creator_id,public_name,category,short_description,status,estimated_unit_cost_fils,target_price_fils,is_secret_recipe,created_at,updated_at,internal_name,story,media_json,general_ingredients_json,allergens_json,dietary_tags_json,serving_size,shelf_life,prep_time_minutes,expected_equipment_json,accepts_exclusivity,desired_partnership_type)
    VALUES('prod_s','cr_s','كنافة','DESSERT','وصف','TESTING',500,10000,1,?,?, 'كنافة داخلية','قصة', '["m1"]','["جبن","قطر"]','["حليب"]','["حلال"]','٦ قطع','٣ أيام',45,'["فرن"]',1,'PERCENTAGE_ROYALTY')`).run(now, now);
  await db.prepare("INSERT INTO recipe_versions(id,product_id,version_number,encrypted_payload,payload_sha256,created_by_user_id,created_at) VALUES('rcp_s','prod_s',1,'{}','sha',?,?)").run(creatorUser.id, now);
  await db.prepare("INSERT INTO collaborations(id,product_id,creator_id,organization_id,stage,created_at,updated_at) VALUES('col_s','prod_s','cr_s','org_s','SIGNED',?,?)").run(now, now);
  await db.prepare("INSERT INTO offer_versions(id,collaboration_id,version_number,sender_user_id,selling_price_fils,creator_royalty_basis_points,platform_fee_basis_points,status,terms_json,created_at) VALUES('off_s','col_s',1,?,10000,1500,500,'ACCEPTED',?,?)").run(hostUser.id, JSON.stringify({ notes: 'ملاحظة العرض' }), now);
  await db.prepare("INSERT INTO contract_versions(id,collaboration_id,version_number,document_sha256,object_storage_key,status,created_at) VALUES('ctr_s','col_s',1,'docsha','key','FULLY_SIGNED',?)").run(now);
  // Two signatures require two distinct PACI request rows (FK).
  await db.prepare("INSERT INTO paci_auth_requests(id,user_id,civil_id_hash,purpose,status,request_nonce_hash,expires_at,created_at,updated_at) VALUES('paci_c',?,'h','CONTRACT','VERIFIED','n1',?,?,?)").run(creatorUser.id, now, now, now);
  await db.prepare("INSERT INTO paci_auth_requests(id,user_id,civil_id_hash,purpose,status,request_nonce_hash,expires_at,created_at,updated_at) VALUES('paci_h',?,'h','CONTRACT','VERIFIED','n2',?,?,?)").run(hostUser.id, now, now, now);
  await db.prepare("INSERT INTO contract_signatures(id,contract_id,signer_user_id,signer_side,paci_request_id,document_sha256,signature_evidence_sha256,signed_at) VALUES('sig_c','ctr_s',?,'CREATOR','paci_c','docsha','ev',?)").run(creatorUser.id, now);
  await db.prepare("INSERT INTO contract_signatures(id,contract_id,signer_user_id,signer_side,paci_request_id,document_sha256,signature_evidence_sha256,signed_at) VALUES('sig_h','ctr_s',?,'HOST','paci_h','docsha','ev',?)").run(hostUser.id, now);
  await db.prepare("INSERT INTO launches(id,collaboration_id,product_id,organization_id,status,quantity_cap,starts_at,created_at,updated_at) VALUES('lch_s','col_s','prod_s','org_s','LIVE',100,?,?,?)").run(now, now, now);
  await db.prepare("INSERT INTO recipe_access_grants(id,product_id,creator_id,organization_id,disclosure_level,status,purpose,requested_by_user_id,created_at,updated_at) VALUES('grn_s','prod_s','cr_s','org_s',2,'APPROVED','اختبار مخبري',?,?,?)").run(hostUser.id, now, now);
  return { creatorUser, hostUser };
}

test('snapshot hydrates a creator collaboration with full nested detail', async () => {
  const db = await openMajalDatabase({ filename: ':memory:' });
  try {
    await seed(db);
    const snap = await buildDomainSnapshot(db, { role: 'CREATOR', creatorId: 'cr_s' });

    assert.equal(snap.products.length, 1);
    const product = snap.products[0] as Record<string, unknown>;
    assert.equal(product.internalName, 'كنافة داخلية');
    assert.deepEqual(product.generalIngredients, ['جبن', 'قطر']);
    assert.deepEqual(product.allergens, ['حليب']);
    assert.equal(product.estimatedPrepTimeMinutes, 45);
    assert.equal(product.acceptsExclusivity, true);
    assert.equal(product.targetPriceFils, 10000); // money stays in fils

    assert.equal(snap.collaborations.length, 1);
    const collab = snap.collaborations[0] as any;
    assert.equal(collab.offers.length, 1);
    assert.equal(collab.offers[0].sellingPriceFils, 10000);
    assert.equal(collab.offers[0].creatorRoyaltyBasisPoints, 1500);
    assert.equal(collab.offers[0].notes, 'ملاحظة العرض');
    assert.equal(collab.contract.status, 'FULLY_SIGNED');
    assert.equal(collab.contract.signatures.length, 2);
    assert.equal(collab.launch.status, 'LIVE');
    assert.equal(collab.launch.gate.contractSigned, true);
    assert.equal(collab.launch.gate.hostVerified, true);
    assert.equal(collab.recipeVersions.length, 1);
    assert.equal(collab.recipeAccessGrants.length, 1);
    assert.equal(collab.recipeAccessGrants[0].disclosureLevel, 2);
  } finally {
    await db.close();
  }
});

test('snapshot scopes to the caller: a foreign creator sees nothing', async () => {
  const db = await openMajalDatabase({ filename: ':memory:' });
  try {
    await seed(db);
    const snap = await buildDomainSnapshot(db, { role: 'CREATOR', creatorId: 'cr_other' });
    assert.equal(snap.products.length, 0);
    assert.equal(snap.collaborations.length, 0);
  } finally {
    await db.close();
  }
});

test('snapshot for the collaborating host includes the same collaboration', async () => {
  const db = await openMajalDatabase({ filename: ':memory:' });
  try {
    await seed(db);
    const snap = await buildDomainSnapshot(db, { role: 'HOST_OWNER', hostBusinessId: 'org_s' });
    assert.equal(snap.collaborations.length, 1);
    assert.equal((snap.collaborations[0] as any).offers.length, 1);
    assert.ok(snap.creators.length >= 1);
    assert.equal(snap.creators[0].displayName, 'مبدع الاختبار');
    assert.ok(snap.organizations.length >= 1);
    assert.equal(snap.organizations[0].commercialName, 'مطبخ الاختبار');
  } finally {
    await db.close();
  }
});

test('IDENTITY regression: snapshots never mix unrelated creator or tenant identities', async () => {
  const db = await openMajalDatabase({ filename: ':memory:' });
  try {
    const { creatorUser } = await seed(db);
    const now = new Date().toISOString();
    const otherCreatorUser = await createUser(db, { name: 'مبدع آخر', email: 'other-creator@example.test', password: 'Majal-Other-Creator-2026!', role: 'CREATOR' });
    await db.prepare("INSERT INTO creator_profiles(id,user_id,display_name,specialty,completion_score,matching_enabled,created_at,updated_at) VALUES('cr_other',?,'مبدع آخر','قهوة',50,1,?,?)").run(otherCreatorUser.id, now, now);
    await db.prepare("INSERT INTO organizations(id,commercial_name,organization_type,verification_status,created_at,updated_at) VALUES('org_other','منشأة أخرى','HOST','UNVERIFIED',?,?)").run(now, now);
    await db.prepare("INSERT INTO products(id,creator_id,public_name,category,short_description,status,estimated_unit_cost_fils,target_price_fils,is_secret_recipe,created_at,updated_at) VALUES('prod_other','cr_other','منتج خاص','COFFEE','خاص بالمبدع الآخر','DRAFT',100,1000,1,?,?)").run(now, now);

    const creatorSnap = await buildDomainSnapshot(db, { role: 'CREATOR', creatorId: 'cr_s' });
    assert.deepEqual(creatorSnap.creators.map((c: any) => c.id), ['cr_s']);
    assert.equal(creatorSnap.products.some((p: any) => p.id === 'prod_other'), false);
    assert.equal(creatorSnap.organizations.some((o: any) => o.id === 'org_other'), false, 'unverified unrelated tenants are not exposed to creators');
    assert.equal((creatorSnap.creators[0] as any).userId, creatorUser.id, 'owner sees only their own full creator profile');

    const hostSnap = await buildDomainSnapshot(db, { role: 'HOST_OWNER', hostBusinessId: 'org_s' });
    assert.deepEqual(hostSnap.organizations.map((o: any) => o.id), ['org_s']);
    assert.equal((hostSnap.creators[0] as any).userId, undefined, 'host discovery never receives the creator user id');
    assert.equal((hostSnap.creators[0] as any).legalName, undefined, 'host discovery never receives creator legal identity');
  } finally {
    await db.close();
  }
});

test('consumer snapshot contains live marketplace only and no private collaboration state', async () => {
  const db = await openMajalDatabase({ filename: ':memory:' });
  try {
    await seed(db);
    const now = new Date().toISOString();
    const privateCreator = await createUser(db, { name: 'Private', email: 'private@example.test', password: 'Majal-Private-2026!', role: 'CREATOR' });
    await db.prepare("INSERT INTO creator_profiles(id,user_id,display_name,specialty,completion_score,matching_enabled,created_at,updated_at) VALUES('cr_private',?,'Private','خاص',1,0,?,?)").run(privateCreator.id, now, now);
    await db.prepare("INSERT INTO products(id,creator_id,public_name,category,short_description,status,estimated_unit_cost_fils,target_price_fils,is_secret_recipe,created_at,updated_at) VALUES('prod_private','cr_private','مسودة سرية','DESSERT','ليست في السوق','DRAFT',900,2000,1,?,?)").run(now, now);
    // A historical production row used an object instead of an array. The public read model
    // must treat malformed/non-array JSON as empty rather than failing the whole session.
    await db.prepare("UPDATE organizations SET branches_json='{}' WHERE id='org_s'").run();

    const snap = await buildDomainSnapshot(db, { role: 'CONSUMER' });
    assert.deepEqual(snap.products.map((p: any) => p.id), ['prod_s']);
    assert.equal((snap.products[0] as any).estimatedUnitCostFils, undefined, 'consumer market projection must not expose internal unit cost');
    assert.equal((snap.products[0] as any).internalName, undefined, 'consumer market projection must not expose internal product name');
    assert.equal(snap.collaborations.length, 0);
    assert.equal(snap.marketLaunches.length, 1);
    assert.equal((snap.marketLaunches[0] as any).productId, 'prod_s');
    assert.deepEqual((snap.marketLaunches[0] as any).branches, []);
    assert.deepEqual(snap.creators.map((c: any) => c.id), ['cr_s']);
    assert.equal((snap.creators[0] as any).userId, undefined);
    assert.deepEqual(snap.organizations.map((o: any) => o.id), ['org_s']);
    assert.equal((snap.organizations[0] as any).commercialRegistrationNo, '');
    assert.deepEqual((snap.organizations[0] as any).contacts, []);
  } finally {
    await db.close();
  }
});

test('collaboration without a launch returns launch=null rather than a fabricated launch object', async () => {
  const db = await openMajalDatabase({ filename: ':memory:' });
  try {
    const now = new Date().toISOString();
    const creatorUser = await createUser(db, { name: 'Creator 2', email: 'creator2@example.test', password: 'Majal-Creator2-2026!', role: 'CREATOR' });
    await db.prepare("INSERT INTO creator_profiles(id,user_id,display_name,specialty,completion_score,matching_enabled,created_at,updated_at) VALUES('cr_nl',?,'Creator 2','حلويات',20,1,?,?)").run(creatorUser.id, now, now);
    await db.prepare("INSERT INTO organizations(id,commercial_name,organization_type,verification_status,created_at,updated_at) VALUES('org_nl','Host 2','HOST','UNVERIFIED',?,?)").run(now, now);
    await db.prepare("INSERT INTO products(id,creator_id,public_name,category,short_description,status,estimated_unit_cost_fils,target_price_fils,is_secret_recipe,created_at,updated_at) VALUES('prod_nl','cr_nl','منتج بلا إطلاق','DESSERT','اختبار','AVAILABLE_FOR_MATCHING',100,500,1,?,?)").run(now, now);
    await db.prepare("INSERT INTO collaborations(id,product_id,creator_id,organization_id,stage,created_at,updated_at) VALUES('col_nl','prod_nl','cr_nl','org_nl','ACCESS_REQUESTED',?,?)").run(now, now);
    const snap = await buildDomainSnapshot(db, { role: 'CREATOR', creatorId: 'cr_nl' });
    assert.equal((snap.collaborations[0] as any).launch, null);
  } finally {
    await db.close();
  }
});

test('launch gross sales reach only host roles with VIEW_HOST_FINANCE; units reach every host role', async () => {
  const db = await openMajalDatabase({ filename: ':memory:' });
  try {
    await seed(db);
    const now = new Date().toISOString();
    const buyer = await createUser(db, { name: 'Buyer', email: 'snap-buyer@example.test', password: 'Majal-Buyer-2026!', role: 'CONSUMER' });
    await db.prepare("INSERT INTO orders(id,launch_id,consumer_user_id,units,unit_price_fils,total_fils,status,created_at,updated_at) VALUES('ord_s1','lch_s',?,3,10000,30000,'PAID',?,?)").run(buyer.id, now, now);
    await db.prepare("INSERT INTO orders(id,launch_id,consumer_user_id,units,unit_price_fils,total_fils,status,created_at,updated_at) VALUES('ord_s2','lch_s',?,2,10000,20000,'FULFILLED',?,?)").run(buyer.id, now, now);

    const expectations: Record<string, boolean> = {
      HOST_OWNER: true,
      HOST_FINANCE: true,
      HOST_OPERATIONS: false,
      HOST_CHEF: false,
      HOST_MARKETING: false,
      HOST_SUPPORT: false
    };
    for (const [role, seesMoney] of Object.entries(expectations)) {
      const snap = await buildDomainSnapshot(db, { role, hostBusinessId: 'org_s' });
      const launch = (snap.collaborations[0] as any).launch;
      assert.equal(launch.unitsSold, 5, `${role} keeps units sold for the sell-through ring`);
      assert.equal(launch.quantityCap, 100, `${role} keeps the quantity cap`);
      if (seesMoney) assert.equal(launch.grossSalesFils, 50000, `${role} sees gross sales`);
      else assert.equal('grossSalesFils' in launch, false, `${role} must not receive gross sales`);
    }

    const creatorLaunch = ((await buildDomainSnapshot(db, { role: 'CREATOR', creatorId: 'cr_s' })).collaborations[0] as any).launch;
    assert.equal(creatorLaunch.grossSalesFils, 50000, 'creator view is unchanged');
  } finally {
    await db.close();
  }
});

test('offer deal terms reach only host roles with a screen for them; selling price reaches every host role', async () => {
  const db = await openMajalDatabase({ filename: ':memory:' });
  try {
    await seed(db);
    // LAB → DealRoom/ContractModal: OWNER, OPERATIONS, CHEF. FINANCE tab (royalty/fee split): OWNER, FINANCE.
    const expectations: Record<string, boolean> = {
      HOST_OWNER: true,
      HOST_OPERATIONS: true,
      HOST_CHEF: true,
      HOST_FINANCE: true,
      HOST_MARKETING: false,
      HOST_SUPPORT: false
    };
    for (const [role, seesTerms] of Object.entries(expectations)) {
      const snap = await buildDomainSnapshot(db, { role, hostBusinessId: 'org_s' });
      const offer = (snap.collaborations[0] as any).offers[0];
      assert.equal(offer.sellingPriceFils, 10000, `${role} keeps the public selling price`);
      assert.equal(offer.status, 'ACCEPTED', `${role} keeps the offer status`);
      assert.equal(offer.senderRole, 'HOST', `${role} keeps the offer sender side`);
      for (const key of ['creatorRoyaltyBasisPoints', 'platformFeeBasisPoints', 'terms', 'notes']) {
        assert.equal(key in offer, seesTerms, `${role} ${seesTerms ? 'needs' : 'must not receive'} ${key}`);
      }
      if (seesTerms) {
        assert.equal(offer.creatorRoyaltyBasisPoints, 1500);
        assert.equal(offer.platformFeeBasisPoints, 500);
        assert.equal(offer.notes, 'ملاحظة العرض');
      }
    }

    const creatorOffer = ((await buildDomainSnapshot(db, { role: 'CREATOR', creatorId: 'cr_s' })).collaborations[0] as any).offers[0];
    assert.equal(creatorOffer.creatorRoyaltyBasisPoints, 1500, 'creator view is unchanged');
    const adminOffer = ((await buildDomainSnapshot(db, { role: 'ADMIN' })).collaborations[0] as any).offers[0];
    assert.equal(adminOffer.platformFeeBasisPoints, 500, 'admin view is unchanged');
  } finally {
    await db.close();
  }
});

test('contract signature details reach only HOST_OWNER among host roles; side and time reach every host role', async () => {
  const db = await openMajalDatabase({ filename: ':memory:' });
  try {
    await seed(db);
    const details = ['id', 'signerUserId', 'paciRequestId', 'documentSha256', 'signatureEvidenceSha256'];
    const roles = ['HOST_OWNER', 'HOST_OPERATIONS', 'HOST_CHEF', 'HOST_FINANCE', 'HOST_MARKETING', 'HOST_SUPPORT'];
    for (const role of roles) {
      const snap = await buildDomainSnapshot(db, { role, hostBusinessId: 'org_s' });
      const contract = (snap.collaborations[0] as any).contract;
      assert.equal(contract.status, 'FULLY_SIGNED', `${role} keeps the contract status`);
      assert.equal(contract.signatures.length, 2, `${role} keeps one entry per signature`);
      const seesDetails = role === 'HOST_OWNER';
      for (const sig of contract.signatures) {
        assert.ok(['CREATOR', 'HOST'].includes(sig.signerSide), `${role} keeps the signer side`);
        assert.ok(sig.signedAt, `${role} keeps the signing time`);
        for (const key of details) {
          assert.equal(key in sig, seesDetails, `${role} ${seesDetails ? 'needs' : 'must not receive'} ${key}`);
        }
      }
      if (seesDetails) assert.equal(contract.signatures[0].signatureEvidenceSha256, 'ev');
    }

    const creatorSig = ((await buildDomainSnapshot(db, { role: 'CREATOR', creatorId: 'cr_s' })).collaborations[0] as any).contract.signatures.find((s: any) => s.signerSide === 'CREATOR');
    assert.equal(creatorSig.paciRequestId, 'paci_c', 'creator view is unchanged');
    const adminSig = ((await buildDomainSnapshot(db, { role: 'ADMIN' })).collaborations[0] as any).contract.signatures[0];
    assert.equal(adminSig.signatureEvidenceSha256, 'ev', 'admin view is unchanged');
  } finally {
    await db.close();
  }
});
