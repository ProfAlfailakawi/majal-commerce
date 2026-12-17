import { toLatinDigits } from './latin-digits';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual
} from 'node:crypto';
import { NextFunction, Request, Response, Router } from 'express';
import { MajalDatabase, withTransaction } from './database';
import { emailChannelConfigured, sendResendEmail } from './delivery';
import { syncRoleClaim } from './firebase-mirror';
import { enforceIdentityEligibility, identityRolesAllowed, identityRolesOf, revokeIdentityLinks } from './identity-store';
import { dropSessionWidgetKeys, dropWidgetKeys } from './widget-keys';

export type AuthRole =
  | 'CREATOR'
  | 'HOST_OWNER'
  | 'HOST_OPERATIONS'
  | 'HOST_CHEF'
  | 'HOST_FINANCE'
  | 'HOST_MARKETING'
  | 'HOST_SUPPORT'
  | 'ADMIN'
  | 'SUPER_ADMIN'
  | 'CONSUMER';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: AuthRole;
  status: 'ACTIVE' | 'SUSPENDED' | 'INVITED';
  creatorId?: string;
  hostBusinessId?: string;
  accountType?: 'STANDARD' | 'SUPPLIER';
  supplierId?: string;
  lastLoginAt?: string;
  mfaEnabled: boolean;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: AuthRole;
  status: 'ACTIVE' | 'SUSPENDED' | 'INVITED';
  creator_id: string | null;
  host_business_id: string | null;
  account_type: 'STANDARD' | 'SUPPLIER';
  supplier_id: string | null;
  password_hash: string;
  password_salt: string;
  mfa_secret_encrypted: string | null;
  mfa_enabled: number;
  mfa_last_step?: number | string | null;
  failed_login_count: number;
  locked_until: string | null;
  last_login_at: string | null;
}

interface SessionRow extends UserRow {
  token_hash: string;
  csrf_hash: string;
  expires_at: string;
  last_seen_at: string;
}

export interface AuthContext {
  user: SessionUser;
  tokenHash: string;
  csrfHash: string;
  expiresAt: string;
}

export interface AuthenticatedRequest extends Request<Record<string, string>> {
  auth?: AuthContext;
}

export interface AuthConfig {
  production: boolean;
  sessionSecret: string;
  encryptionKey?: string;
  sessionHours: number;
  cookieName: string;
  csrfCookieName: string;
}

const SCRYPT_KEY_LENGTH = 64;
const PASSWORD_MAX_LENGTH = 128;
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DUMMY_SALT = Buffer.alloc(16, 7).toString('base64url');
const DUMMY_HASH = 'x'.repeat(86);

// SECURITY: password-reset tokens are bearer credentials. They are generated from the CSPRNG
// (never Math.random, which is predictable from a handful of observed outputs), carry 256 bits
// of entropy so they cannot be guessed or brute forced, and are stored only as a SHA-256 digest
// so a database read never yields a usable token.
const RESET_TOKEN_BYTES = 32;
const RESET_TOKEN_TTL_MINUTES = 15;
// base64url of 32 bytes is always 43 chars; bound the accepted input so an oversized body is
// rejected before any hashing work is done.
const RESET_TOKEN_MAX_LENGTH = 64;
export const LEGAL_CONSENT_VERSION = '2026-09-25';

const jsonError = (res: Response, status: number, message: string, code?: string) =>
  res.status(status).json({ error: message, ...(code ? { code } : {}) });

const cleanText = (value: unknown, min: number, max: number) => {
  if (typeof value !== 'string') return undefined;
  const clean = value.trim();
  return clean.length >= min && clean.length <= max ? clean : undefined;
};

export const normalizeEmail = (value: unknown) => {
  const email = cleanText(value, 5, 254)?.toLowerCase();
  return email && EMAIL_PATTERN.test(email) ? email : undefined;
};

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

const metadataHash = (value: string | undefined, secret: string) =>
  value ? createHmac('sha256', secret).update(value).digest('hex') : null;

function safeTextEqual(actual: string, expected: string) {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer);
}

function scryptPassword(password: string, salt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, Buffer.from(salt, 'base64url'), SCRYPT_KEY_LENGTH, { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(Buffer.from(key).toString('base64url'));
    });
  });
}

export const PASSWORD_MIN_LENGTH = 12;

export function validatePassword(password: unknown) {
  // SECURITY: a 12-char minimum guards privileged roles (incl. SUPER_ADMIN) against brute
  // force far better than the old 6-char floor.
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    return `كلمة المرور يجب أن تكون بين ${PASSWORD_MIN_LENGTH} و${PASSWORD_MAX_LENGTH} محرفًا.`;
  }
  return null;
}

export async function hashPassword(password: string, salt = randomBytes(16).toString('base64url')) {
  return { salt, hash: await scryptPassword(password, salt) };
}

export async function verifyPassword(password: string, salt: string, expectedHash: string) {
  const actualHash = await scryptPassword(password, salt);
  return safeTextEqual(actualHash, expectedHash);
}

function base32Encode(input: Buffer) {
  let bits = '';
  for (const byte of input) bits += byte.toString(2).padStart(8, '0');
  let output = '';
  for (let index = 0; index < bits.length; index += 5) {
    output += BASE32_ALPHABET[Number.parseInt(bits.slice(index, index + 5).padEnd(5, '0'), 2)];
  }
  return output;
}

function base32Decode(input: string) {
  const normalized = input.toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '');
  let bits = '';
  for (const character of normalized) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index < 0) throw new Error('Invalid base32 secret');
    bits += index.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let index = 0; index + 8 <= bits.length; index += 8) bytes.push(Number.parseInt(bits.slice(index, index + 8), 2));
  return Buffer.from(bytes);
}

export function generateTotpSecret() {
  return base32Encode(randomBytes(20));
}

export function generateTotp(secret: string, timestamp = Date.now()) {
  const counter = BigInt(Math.floor(timestamp / 30_000));
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(counter);
  const digest = createHmac('sha1', base32Decode(secret)).update(counterBuffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const code = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

/** Returns the 30-second time step the code belongs to (±1 step of drift), or null. */
export function matchTotpStep(secret: string, code: unknown, timestamp = Date.now()): number | null {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  for (const offset of [-30_000, 0, 30_000]) {
    if (safeTextEqual(generateTotp(secret, timestamp + offset), code)) return Math.floor((timestamp + offset) / 30_000);
  }
  return null;
}

export function verifyTotp(secret: string, code: unknown, timestamp = Date.now()) {
  return matchTotpStep(secret, code, timestamp) !== null;
}

function deriveEncryptionKey(rawKey: string) {
  return createHash('sha256').update(rawKey).digest();
}

function encryptSecret(secret: string, rawKey: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveEncryptionKey(rawKey), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map(value => value.toString('base64url')).join('.');
}

function decryptSecret(payload: string, rawKey: string) {
  const [ivValue, tagValue, encryptedValue] = payload.split('.');
  if (!ivValue || !tagValue || !encryptedValue) throw new Error('Invalid encrypted MFA secret');
  const decipher = createDecipheriv('aes-256-gcm', deriveEncryptionKey(rawKey), Buffer.from(ivValue, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encryptedValue, 'base64url')), decipher.final()]).toString('utf8');
}

function parseCookies(header: string | undefined) {
  const cookies = new Map<string, string>();
  for (const pair of header?.split(';') ?? []) {
    const separator = pair.indexOf('=');
    if (separator <= 0) continue;
    const key = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    if (key && value) cookies.set(key, decodeURIComponent(value));
  }
  return cookies;
}

function cookieOptions(config: AuthConfig, httpOnly: boolean, maxAgeSeconds: number) {
  return [
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    'SameSite=Strict',
    ...(httpOnly ? ['HttpOnly'] : []),
    ...(config.production ? ['Secure'] : [])
  ].join('; ');
}

// Firebase Hosting forwards only the `__session` cookie to Cloud Run, so production keeps a
// single HttpOnly session cookie. The CSRF token is derived from the session token (see
// csrfTokenFor) and handed to the page in the /login and /me responses instead of a second
// cookie; outside production the readable CSRF cookie is still issued.
function setSessionCookies(res: Response, config: AuthConfig, token: string, csrfToken: string, expiresAt: string) {
  const maxAgeSeconds = Math.max(0, (new Date(expiresAt).getTime() - Date.now()) / 1000);
  res.append('Set-Cookie', `${config.cookieName}=${encodeURIComponent(token)}; ${cookieOptions(config, true, maxAgeSeconds)}`);
  if (!config.production) {
    res.append('Set-Cookie', `${config.csrfCookieName}=${encodeURIComponent(csrfToken)}; ${cookieOptions(config, false, maxAgeSeconds)}`);
  }
}

export function clearSessionCookies(res: Response, config: AuthConfig) {
  res.append('Set-Cookie', `${config.cookieName}=; ${cookieOptions(config, true, 0)}`);
  res.append('Set-Cookie', `${config.csrfCookieName}=; ${cookieOptions(config, false, 0)}`);
  if (config.production) {
    // Retire the cookies issued before the move to `__session`.
    res.append('Set-Cookie', `__Host-majal_session=; ${cookieOptions(config, true, 0)}`);
  }
}

function csrfTokenFor(config: AuthConfig, sessionToken: string) {
  return createHmac('sha256', config.sessionSecret).update(`csrf:${sessionToken}`).digest('base64url');
}

function publicUser(row: UserRow): SessionUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    status: row.status,
    ...(row.creator_id ? { creatorId: row.creator_id } : {}),
    ...(row.host_business_id ? { hostBusinessId: row.host_business_id } : {}),
    ...(row.account_type && row.account_type !== 'STANDARD' ? { accountType: row.account_type } : {}),
    ...(row.supplier_id ? { supplierId: row.supplier_id } : {}),
    ...(row.last_login_at ? { lastLoginAt: row.last_login_at } : {}),
    mfaEnabled: row.mfa_enabled === 1
  };
}

async function logAuthEvent(
  db: MajalDatabase,
  config: AuthConfig,
  details: { userId?: string; email: string; eventType: string; requestId: string; ip?: string }
) {
  await db.prepare(`
    INSERT INTO auth_events(user_id, email_hash, event_type, ip_hash, request_id, created_at)
    VALUES(?, ?, ?, ?, ?, ?)
  `).run(
    details.userId ?? null,
    metadataHash(details.email, config.sessionSecret),
    details.eventType,
    metadataHash(details.ip, config.sessionSecret),
    details.requestId,
    new Date().toISOString()
  );
}

export function createAuthConfig(production: boolean): AuthConfig {
  const configuredSessionSecret = process.env.AUTH_SESSION_SECRET?.trim();
  const configuredEncryptionKey = process.env.AUTH_ENCRYPTION_KEY?.trim();
  if (production && (!configuredSessionSecret || configuredSessionSecret.length < 32)) {
    throw new Error('AUTH_SESSION_SECRET must contain at least 32 characters in production.');
  }
  if (production && (!configuredEncryptionKey || configuredEncryptionKey.length < 32)) {
    throw new Error('AUTH_ENCRYPTION_KEY must contain at least 32 characters in production.');
  }
  const sessionHours = Number(process.env.AUTH_SESSION_HOURS || 8);
  return {
    production,
    sessionSecret: configuredSessionSecret || randomBytes(32).toString('base64url'),
    encryptionKey: configuredEncryptionKey,
    sessionHours: Number.isFinite(sessionHours) && sessionHours >= 1 && sessionHours <= 72 ? sessionHours : 8,
    cookieName: production ? '__session' : 'majal_session',
    csrfCookieName: production ? '__Host-majal_csrf' : 'majal_csrf'
  };
}

export interface CreateUserInput {
  name: string;
  email: string;
  phone?: string;
  password: string;
  role?: AuthRole;
  status?: 'ACTIVE' | 'SUSPENDED' | 'INVITED';
  creatorId?: string;
  hostBusinessId?: string;
}

export async function createUser(db: MajalDatabase, input: CreateUserInput) {
  // Display names end up in admin lists, notifications and audit rows: strip control and
  // bidirectional-override characters (U+202E and friends can make "evil" read as another name)
  // and collapse whitespace before validating the length.
  const name = cleanText(
    typeof input.name === 'string' ? input.name.replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '').replace(/\s+/g, ' ') : input.name,
    2, 120
  );
  const email = normalizeEmail(input.email);
  // Phone is optional but, when given, must look like a phone number (Arabic-Indic digits and
  // separators accepted, stored as plain Latin digits): "abcdefgh" used to pass.
  let phone: string | undefined = '';
  if (input.phone) {
    const compact = typeof input.phone === 'string' ? toLatinDigits(input.phone).replace(/[\s\-().]/g, '') : '';
    phone = /^\+?\d{7,15}$/.test(compact) ? compact : undefined;
  }
  const passwordError = validatePassword(input.password);
  if (passwordError) throw new Error(passwordError);
  if (!name) throw new Error('الاسم يجب أن يتراوح بين حرفين و120 حرفًا.');
  if (!email) throw new Error('البريد الإلكتروني غير صالح.');
  if (phone === undefined) throw new Error('رقم الهاتف غير صالح. اكتب أرقامًا فقط، مثال: +96550000000.');

  const { hash, salt } = await hashPassword(input.password);
  const id = `usr_${randomUUID()}`;
  const now = new Date().toISOString();
  await db.prepare(`
    INSERT INTO users(
      id, name, email, phone, role, status, creator_id, host_business_id,
      password_hash, password_salt, created_at, updated_at
    ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    name,
    email,
    phone,
    input.role || 'CONSUMER',
    input.status || 'ACTIVE',
    input.creatorId ?? null,
    input.hostBusinessId ?? null,
    hash,
    salt,
    now,
    now
  );
  return await db.prepare('SELECT * FROM users WHERE id = ?').get<UserRow>(id) as UserRow;
}

const HOST_BUSINESS_TYPES = ['RESTAURANT', 'BAKERY', 'CENTRAL_KITCHEN', 'CAFE', 'FACTORY'] as const;
type HostBusinessType = typeof HOST_BUSINESS_TYPES[number];

interface PublicRegistrationProvisioning {
  commercialName?: string;
  businessType?: HostBusinessType;
  commercialRegistrationNo?: string;
  accountType?: 'STANDARD' | 'SUPPLIER';
  supplierCommercialName?: string;
  supplierCategory?: string;
  supplierCommercialRegistrationNo?: string;
  supplierDescription?: string;
  legalConsent?: { version: string; requestId: string };
}

/**
 * Creates the account and its role-owned domain identity in one transaction.
 *
 * The old registration path returned a CREATOR with no creator profile and deliberately
 * downgraded HOST_OWNER to CONSUMER.  The browser then tried to "help" by attaching the
 * first seeded creator/host it could find, which is exactly how a fresh account could open
 * with another person's data.  Provisioning now happens server-side, atomically, and every
 * tenant link is born from the new user's own row.
 */
export async function createPublicRegistration(
  db: MajalDatabase,
  input: CreateUserInput,
  provisioning: PublicRegistrationProvisioning = {}
) {
  return withTransaction(db, async tx => {
    const user = await createUser(tx, input);
    const createdAt = new Date().toISOString();

    if (user.role === 'CREATOR') {
      const creatorId = `cr_${randomUUID()}`;
      await tx.prepare(`
        INSERT INTO creator_profiles(
          id, user_id, display_name, specialty, completion_score, matching_enabled,
          legal_name, creator_type, bio, region, badges_json, units_sold,
          repeat_purchase_rate, story, avatar_url, created_at, updated_at
        ) VALUES(?, ?, ?, ?, 20, 1, ?, 'CREATOR', '', 'الكويت', '[]', 0, 0, '', '', ?, ?)
      `).run(
        creatorId,
        user.id,
        user.name,
        'ابتكار الوصفات والمنتجات',
        user.name,
        createdAt,
        createdAt
      );
      await tx.prepare('UPDATE users SET creator_id = ?, updated_at = ? WHERE id = ?')
        .run(creatorId, createdAt, user.id);
    }

    if (user.role === 'HOST_OWNER') {
      const commercialName = cleanText(provisioning.commercialName, 2, 160);
      if (!commercialName) throw new Error('اسم المنشأة التجاري مطلوب.');
      const businessType = provisioning.businessType && HOST_BUSINESS_TYPES.includes(provisioning.businessType)
        ? provisioning.businessType
        : 'RESTAURANT';
      const commercialRegistrationNo = provisioning.commercialRegistrationNo
        ? cleanText(provisioning.commercialRegistrationNo, 3, 80)
        : '';
      if (provisioning.commercialRegistrationNo && commercialRegistrationNo === undefined) {
        throw new Error('رقم السجل التجاري غير صالح.');
      }

      const organizationId = `org_${randomUUID()}`;
      const emptyCapabilities = JSON.stringify({
        equipment: [],
        cuisines: [],
        dietary: [],
        packaging: [],
        storage: [],
        batchCapacityMin: 0,
        batchCapacityMax: 0,
        serviceModels: [],
        priceBand: '',
        leadTimeDays: 0
      });
      await tx.prepare(`
        INSERT INTO organizations(
          id, commercial_name, organization_type, verification_status,
          business_type, commercial_registration_no, logo_url, brand_positioning,
          target_audience, branches_json, capabilities_json, contacts_json,
          created_at, updated_at
        ) VALUES(?, ?, 'HOST', 'UNVERIFIED', ?, ?, '', '', '', '[]', ?, '[]', ?, ?)
      `).run(
        organizationId,
        commercialName,
        businessType,
        commercialRegistrationNo || '',
        emptyCapabilities,
        createdAt,
        createdAt
      );
      await tx.prepare(`
        INSERT INTO organization_memberships(organization_id, user_id, role, status, created_at)
        VALUES(?, ?, 'HOST_OWNER', 'ACTIVE', ?)
      `).run(organizationId, user.id, createdAt);
      await enforceIdentityEligibility(tx, user.id);
      await tx.prepare('UPDATE users SET host_business_id = ?, updated_at = ? WHERE id = ?')
        .run(organizationId, createdAt, user.id);
    }

    if (provisioning.accountType === 'SUPPLIER') {
      if (user.role !== 'CONSUMER') throw new Error('حساب المورد يجب أن يبدأ كحساب تجاري مستقل.');
      const commercialName = cleanText(provisioning.supplierCommercialName, 2, 160);
      const category = cleanText(provisioning.supplierCategory, 2, 120);
      if (!commercialName || !category) throw new Error('اسم المورد وفئة التوريد مطلوبان.');
      const registrationNo = provisioning.supplierCommercialRegistrationNo
        ? cleanText(provisioning.supplierCommercialRegistrationNo, 3, 80)
        : '';
      if (provisioning.supplierCommercialRegistrationNo && registrationNo === undefined) {
        throw new Error('رقم السجل التجاري للمورد غير صالح.');
      }
      const description = provisioning.supplierDescription
        ? cleanText(provisioning.supplierDescription, 0, 1200) ?? ''
        : '';
      const supplierId = `sup_${randomUUID()}`;
      await tx.prepare(`
        INSERT INTO supplier_profiles(
          id,user_id,commercial_name,category,verification_status,commercial_registration_no,
          description,region,contact_phone,contact_email,created_at,updated_at
        ) VALUES(?,?,?,?,'UNVERIFIED',?,?,'الكويت',?,?,?,?)
      `).run(supplierId,user.id,commercialName,category,registrationNo || '',description,user.phone,user.email,createdAt,createdAt);
      await tx.prepare("UPDATE users SET account_type='SUPPLIER', supplier_id=?, updated_at=? WHERE id=?")
        .run(supplierId,createdAt,user.id);
    }

    if (provisioning.legalConsent) {
      const purposes = JSON.stringify(['ACCOUNT_REGISTRATION', 'PLATFORM_OPERATION']);
      for (const consentType of ['TERMS', 'PRIVACY']) {
        await tx.prepare(`
          INSERT INTO consent_events(id,user_id,consent_type,version,action,purposes_json,request_id,created_at)
          VALUES(?,?,?,?, 'GRANTED', ?, ?, ?)
        `).run(
          `con_${randomUUID()}`,
          user.id,
          consentType,
          provisioning.legalConsent.version,
          purposes,
          provisioning.legalConsent.requestId,
          createdAt
        );
      }
    }

    return await tx.prepare('SELECT * FROM users WHERE id = ?').get<UserRow>(user.id) as UserRow;
  });
}

async function createSession(db: MajalDatabase, config: AuthConfig, req: Request, user: UserRow) {
  const token = randomBytes(32).toString('base64url');
  const csrfToken = csrfTokenFor(config, token);
  const tokenHash = sha256(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.sessionHours * 60 * 60_000).toISOString();
  await db.prepare(`
    INSERT INTO sessions(token_hash, user_id, csrf_hash, expires_at, created_at, last_seen_at, ip_hash, user_agent_hash)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    tokenHash,
    user.id,
    sha256(csrfToken),
    expiresAt,
    now.toISOString(),
    now.toISOString(),
    metadataHash(req.ip, config.sessionSecret),
    metadataHash(req.header('user-agent'), config.sessionSecret)
  );
  return { token, csrfToken, expiresAt };
}

export function requireAuth(db: MajalDatabase, config: AuthConfig) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const cookies = parseCookies(req.header('cookie'));
    const token = cookies.get(config.cookieName);
    if (!token || token.length > 256) return jsonError(res, 401, 'يلزم تسجيل الدخول.', 'AUTH_REQUIRED');

    const row = await db.prepare(`
      SELECT sessions.token_hash, sessions.csrf_hash, sessions.expires_at, sessions.last_seen_at, users.*
      FROM sessions JOIN users ON users.id = sessions.user_id
      WHERE sessions.token_hash = ? LIMIT 1
    `).get(sha256(token)) as unknown as SessionRow | undefined;

    if (!row || new Date(row.expires_at).getTime() <= Date.now() || row.status !== 'ACTIVE') {
      if (row) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(row.token_hash);
      if (row && row.status !== 'ACTIVE') await dropWidgetKeys(db, row.id);
      clearSessionCookies(res, config);
      return jsonError(res, 401, 'انتهت الجلسة أو الحساب غير متاح.', 'SESSION_EXPIRED');
    }

    // Repair/validate the role-owned identity from authoritative relationships only.
    // Never attach a user to "the first" creator or organization in the database.
    if (row.role === 'CREATOR') {
      try {
        const linked = row.creator_id
          ? await db.prepare('SELECT id FROM creator_profiles WHERE id = ? AND user_id = ? LIMIT 1').get<{id: string}>(row.creator_id, row.id)
          : undefined;
        if (!linked) {
          const existingCr = await db.prepare('SELECT id FROM creator_profiles WHERE user_id = ? LIMIT 1').get<{id: string}>(row.id);
          let crId = existingCr?.id;
          if (!crId) {
            crId = `cr_${randomUUID()}`;
            const createdAt = new Date().toISOString();
            await db.prepare(`
              INSERT INTO creator_profiles(
                id, user_id, display_name, specialty, completion_score, matching_enabled,
                legal_name, creator_type, bio, region, badges_json, units_sold,
                repeat_purchase_rate, story, avatar_url, created_at, updated_at
              ) VALUES(?, ?, ?, ?, 20, 1, ?, 'CREATOR', '', 'الكويت', '[]', 0, 0, '', '', ?, ?)
            `).run(crId, row.id, row.name, 'ابتكار الوصفات والمنتجات', row.name, createdAt, createdAt);
          }
          await db.prepare('UPDATE users SET creator_id = ?, updated_at = ? WHERE id = ?')
            .run(crId, new Date().toISOString(), row.id);
          row.creator_id = crId;
        }
      } catch {
        // Leave the identity unbound on failure; downstream role endpoints fail closed.
        row.creator_id = null;
      }
    }

    if (row.role.startsWith('HOST_')) {
      try {
        const currentMembership = row.host_business_id
          ? await db.prepare(`
              SELECT organization_id, role FROM organization_memberships
              WHERE organization_id = ? AND user_id = ? AND status = 'ACTIVE' LIMIT 1
            `).get<{organization_id:string;role:AuthRole}>(row.host_business_id, row.id)
          : undefined;

        if (!currentMembership || currentMembership.role !== row.role) {
          const memberships = await db.prepare(`
            SELECT organization_id, role FROM organization_memberships
            WHERE user_id = ? AND status = 'ACTIVE' ORDER BY created_at ASC LIMIT 2
          `).all<{organization_id:string;role:AuthRole}>(row.id);
          // A missing link is auto-repaired only when membership is unambiguous.  If a user
          // belongs to multiple organizations, choosing one implicitly would be another form
          // of cross-tenant confusion; an explicit org switcher is required instead.
          if (memberships.length === 1) {
            row.host_business_id = memberships[0].organization_id;
            row.role = memberships[0].role;
            await db.prepare('UPDATE users SET host_business_id = ?, role = ?, updated_at = ? WHERE id = ?')
              .run(row.host_business_id, row.role, new Date().toISOString(), row.id);
            await enforceIdentityEligibility(db, row.id);
            void syncRoleClaim(row.id, row.role);
          } else {
            row.host_business_id = null;
          }
        }
      } catch {
        row.host_business_id = null;
      }
    }

    if (row.account_type === 'SUPPLIER') {
      try {
        const linked = row.supplier_id
          ? await db.prepare('SELECT id FROM supplier_profiles WHERE id = ? AND user_id = ? LIMIT 1').get<{ id: string }>(row.supplier_id, row.id)
          : undefined;
        if (!linked) {
          const owned = await db.prepare('SELECT id FROM supplier_profiles WHERE user_id = ? LIMIT 1').get<{ id: string }>(row.id);
          if (!owned) {
            row.supplier_id = null;
          } else {
            await db.prepare('UPDATE users SET supplier_id = ?, updated_at = ? WHERE id = ?').run(owned.id, new Date().toISOString(), row.id);
            row.supplier_id = owned.id;
          }
        }
      } catch {
        row.supplier_id = null;
      }
    }

    req.auth = { user: publicUser(row), tokenHash: row.token_hash, csrfHash: row.csrf_hash, expiresAt: row.expires_at };
    if (Date.now() - new Date(row.last_seen_at).getTime() > 15 * 60_000) {
      await db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(new Date().toISOString(), row.token_hash);
    }
    next();
  };
}

export function requireCsrf(config: AuthConfig) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.auth) return jsonError(res, 401, 'يلزم تسجيل الدخول.', 'AUTH_REQUIRED');
    // CSRF protects state-changing requests. Requiring the token on safe reads made every
    // authenticated GET mounted behind router.use(requireCsrf(...)) fail in production because
    // browsers intentionally attach the header only to mutations. Keep reads authenticated,
    // but do not reject them for lacking a CSRF token.
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) return next();
    // The header token must hash to the one stored for this session. The token is derived
    // from the HttpOnly session token, so a cross-site request cannot know it.
    const headerToken = req.header('x-csrf-token');
    if (!headerToken || !safeTextEqual(sha256(headerToken), req.auth.csrfHash)) {
      return jsonError(res, 403, 'رمز حماية الطلب غير صالح.', 'CSRF_REJECTED');
    }
    next();
  };
}

export function requireRoles(...roles: AuthRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.auth) return jsonError(res, 401, 'يلزم تسجيل الدخول.', 'AUTH_REQUIRED');
    if (!roles.includes(req.auth.user.role)) return jsonError(res, 403, 'لا تملك صلاحية تنفيذ هذه العملية.', 'FORBIDDEN');
    next();
  };
}

/**
 * Super-admin allowlist.
 *
 * This used to be two personal email addresses written into the source, which put the
 * operator's identity in a public repository and made the platform's highest privilege
 * a property of the code rather than of the deployment. It is configuration now:
 * SUPER_ADMIN_EMAILS is a comma-separated list supplied per environment.
 *
 * Empty by default, and that is deliberate — an unconfigured deployment grants nobody
 * super admin rather than granting it to whoever the source happened to name.
 */
export const SUPER_ADMIN_EMAILS = new Set(
  (process.env.SUPER_ADMIN_EMAILS ?? '')
    .split(',')
    .map(entry => entry.trim().toLowerCase())
    .filter(Boolean)
);

/**
 * Re-activates existing SUPER_ADMIN accounts named in SUPER_ADMIN_EMAILS.
 *
 * SECURITY: it never PROMOTES an account. Email ownership is not verified at registration,
 * so promoting whoever registered a listed address first would hand the most privileged role
 * to an attacker. Super admins are created only through `npm run auth:bootstrap`.
 */
export async function ensureSuperAdminUser(db: MajalDatabase) {
  for (const email of SUPER_ADMIN_EMAILS) {
    try {
      const existing = await db.prepare('SELECT * FROM users WHERE email = ? LIMIT 1').get<UserRow>(email);
      if (!existing || existing.role !== 'SUPER_ADMIN') continue;
      if (existing.status !== 'ACTIVE') {
        await db.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?')
          .run('ACTIVE', new Date().toISOString(), existing.id);
        await enforceIdentityEligibility(db, existing.id);
      }
    } catch {
      // Ignore conflict if another thread or migration initialized it
    }
  }
}

/* ── «حسابٌ واحد»: the hooks server/identity-links.ts uses ──────────────────────────────────
 * Linked Apple/Google sign-in never creates an account and never looks at an email: it starts
 * from a user id the identity was linked to, then goes through the same gates as /login
 * (status, lockout, MFA) and issues the same session. */

/** Roles that never link an outside identity: staff keep password + MFA only. */
export interface IdentityAccount {
  id: string;
  role: AuthRole;
  /** Every role on the account (users.role + memberships) is on IDENTITY_ALLOWED_ROLES. */
  linkable: boolean;
  active: boolean;
  locked: boolean;
  mfaEnabled: boolean;
}

export async function loadIdentityAccount(db: MajalDatabase, userId: string): Promise<IdentityAccount | undefined> {
  const user = await db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get<UserRow>(userId);
  if (!user) return undefined;
  const roles = await identityRolesOf(db, user.id);
  return {
    id: user.id,
    role: user.role,
    linkable: Boolean(roles && identityRolesAllowed(roles)),
    active: user.status === 'ACTIVE',
    locked: Boolean(user.locked_until && new Date(user.locked_until).getTime() > Date.now()),
    mfaEnabled: user.mfa_enabled === 1
  };
}

async function countFailedAttempt(db: MajalDatabase, config: AuthConfig, req: Request, user: UserRow, requestId: string) {
  const failures = user.failed_login_count + 1;
  const lockUntil = failures >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null;
  await db.prepare('UPDATE users SET failed_login_count = ?, locked_until = ?, updated_at = ? WHERE id = ?')
    .run(failures >= MAX_FAILED_LOGINS ? 0 : failures, lockUntil, new Date().toISOString(), user.id);
  await logAuthEvent(db, config, { userId: user.id, email: user.email, eventType: lockUntil ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED', requestId, ip: req.ip });
}

/**
 * Re-checks the signed-in user's password before a link starts. A wrong password counts toward
 * the same lockout as /login, so the link form cannot be used to guess it.
 */
export async function confirmAccountPassword(
  db: MajalDatabase, config: AuthConfig, req: Request, userId: string, password: unknown
): Promise<'ok' | 'wrong' | 'locked'> {
  const user = await db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get<UserRow>(userId);
  if (!user) return 'wrong';
  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) return 'locked';
  const candidate = typeof password === 'string' && password.length <= PASSWORD_MAX_LENGTH ? password : '';
  if (candidate && await verifyPassword(candidate, user.password_salt, user.password_hash)) return 'ok';
  await countFailedAttempt(db, config, req, user, randomUUID());
  return 'wrong';
}

export type LinkedSignInResult =
  | { ok: true; body: { user: SessionUser; csrfToken: string; expiresAt: string } }
  | { ok: false; outcome: 'not-linked' | 'inactive' | 'locked' | 'mfa-required' | 'mfa-wrong' };

/** Issues the normal Majal session for a user reached through a live identity link. */
export async function completeLinkedSignIn(
  db: MajalDatabase, config: AuthConfig, req: Request, res: Response, userId: string, mfaCode?: unknown
): Promise<LinkedSignInResult> {
  const requestId = randomUUID();
  const user = await db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get<UserRow>(userId);
  if (!user) return { ok: false, outcome: 'not-linked' };
  if (user.status !== 'ACTIVE') return { ok: false, outcome: 'inactive' };
  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) return { ok: false, outcome: 'locked' };
  if (user.mfa_enabled === 1) {
    if (!config.encryptionKey || !user.mfa_secret_encrypted) return { ok: false, outcome: 'mfa-wrong' };
    if (!mfaCode) return { ok: false, outcome: 'mfa-required' };
    const step = matchTotpStep(decryptSecret(user.mfa_secret_encrypted, config.encryptionKey), mfaCode);
    const claimed = step !== null && (await db.prepare(
      'UPDATE users SET mfa_last_step = ? WHERE id = ? AND (mfa_last_step IS NULL OR mfa_last_step < ?)'
    ).run(step, user.id, step)).changes === 1;
    if (!claimed) {
      await countFailedAttempt(db, config, req, user, requestId);
      return { ok: false, outcome: 'mfa-wrong' };
    }
  }
  const now = new Date().toISOString();
  await db.prepare('UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?')
    .run(now, now, user.id);
  user.last_login_at = now;
  const session = await createSession(db, config, req, user);
  setSessionCookies(res, config, session.token, session.csrfToken, session.expiresAt);
  await logAuthEvent(db, config, { userId: user.id, email: user.email, eventType: 'LOGIN_SUCCEEDED', requestId, ip: req.ip });
  return { ok: true, body: { user: publicUser(user), csrfToken: session.csrfToken, expiresAt: session.expiresAt } };
}

export function createAuthRouter(db: MajalDatabase, config: AuthConfig) {
  // Ensure Super Admin exists upon auth router creation
  void ensureSuperAdminUser(db);

  const router = Router();
  const authenticated = requireAuth(db, config);
  const csrfProtected = requireCsrf(config);

  router.post('/register', async (req, res) => {
    const requestId = randomUUID();
    const email = normalizeEmail(req.body?.email);
    try {
      if (!email) return jsonError(res, 400, 'البريد الإلكتروني غير صالح.');
      if (req.body?.termsAccepted !== true || req.body?.privacyAccepted !== true) {
        return jsonError(res, 400, 'يلزم قبول الشروط وسياسة الخصوصية لإنشاء الحساب.', 'LEGAL_CONSENT_REQUIRED');
      }
      
      // SECURITY: public registration never grants SUPER_ADMIN, even for allowlisted
      // addresses — nothing here proves the caller owns the email. Use auth:bootstrap.
      if (SUPER_ADMIN_EMAILS.has(email)) {
        return jsonError(res, 403, 'هذا الحساب يُنشأ من الإدارة فقط.', 'RESERVED_ACCOUNT');
      }
      let assignedRole: AuthRole = 'CONSUMER';
      {
        // HOST_OWNER is safe for public self-registration only because the same transaction
        // creates a brand-new UNVERIFIED organization owned by that user.  Registration can
        // never bind the caller to an existing tenant supplied by the client.
        const requestedRole = req.body?.role;
        const allowedPublicRoles: AuthRole[] = ['CREATOR', 'HOST_OWNER', 'CONSUMER'];
        assignedRole = allowedPublicRoles.includes(requestedRole) ? requestedRole : 'CONSUMER';
      }

      const rawBusinessType = cleanText(req.body?.organization?.businessType ?? req.body?.businessType, 4, 40);
      const businessType = rawBusinessType && HOST_BUSINESS_TYPES.includes(rawBusinessType as HostBusinessType)
        ? rawBusinessType as HostBusinessType
        : undefined;
      if (assignedRole === 'HOST_OWNER' && rawBusinessType && !businessType) {
        return jsonError(res, 400, 'نوع نشاط المنشأة غير صالح.', 'INVALID_BUSINESS_TYPE');
      }

      const requestedAccountType = req.body?.accountType === 'SUPPLIER' ? 'SUPPLIER' : 'STANDARD';
      // A supplier is a commercial identity owned by a normal account, not an RBAC escalation.
      // Ignore supplier provisioning for privileged/creator/host registrations.
      const accountType = assignedRole === 'CONSUMER' ? requestedAccountType : 'STANDARD';
      const user = await createPublicRegistration(db, {
          name: req.body?.name,
          email,
          phone: req.body?.phone,
          password: req.body?.password,
          role: assignedRole
        }, {
          commercialName: req.body?.organization?.commercialName ?? req.body?.commercialName,
          businessType,
          commercialRegistrationNo: req.body?.organization?.commercialRegistrationNo ?? req.body?.commercialRegistrationNo,
          accountType,
          supplierCommercialName: req.body?.supplier?.commercialName,
          supplierCategory: req.body?.supplier?.category,
          supplierCommercialRegistrationNo: req.body?.supplier?.commercialRegistrationNo,
          supplierDescription: req.body?.supplier?.description,
          legalConsent: { version: LEGAL_CONSENT_VERSION, requestId }
        });
      const session = await createSession(db, config, req, user);
      setSessionCookies(res, config, session.token, session.csrfToken, session.expiresAt);
      await logAuthEvent(db, config, { userId: user.id, email, eventType: 'REGISTERED', requestId, ip: req.ip });
      return res.status(201).json({ user: publicUser(user), csrfToken: session.csrfToken, expiresAt: session.expiresAt });
    } catch (error) {
      const errStr = String(error);
      const isUniqueViolation = 
        errStr.includes('UNIQUE constraint failed') ||
        errStr.includes('users_email_key') ||
        errStr.includes('duplicate key value') ||
        (typeof error === 'object' && error !== null && 'code' in error && (error as { code: string }).code === '23505');

      if (email && isUniqueViolation) {
        // SECURITY: a duplicate email must NEVER be treated as "recover + authenticate".
        // Previously this path re-hashed the supplied password, overwrote the existing
        // account's credentials and issued a session — a one-request account takeover of
        // any existing user. Registration only ever returns 409; credential recovery goes
        // exclusively through the reset-password flow with an out-of-band code.
        return jsonError(res, 409, 'هذا البريد الإلكتروني مسجّل مسبقاً. يرجى التبديل إلى تسجيل الدخول مباشرة.', 'ACCOUNT_EXISTS');
      }
      // Validation errors are thrown as plain Error with Arabic user-facing text; anything
      // else (driver/DB errors) must not leak its message to the client.
      const message = error instanceof Error && /[\u0600-\u06FF]/.test(error.message) ? error.message : 'تعذّر إنشاء الحساب.';
      return jsonError(res, 400, message);
    }
  });

  router.post('/reset-password-request', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    if (!email) return jsonError(res, 400, 'البريد الإلكتروني غير صالح.');
    
    // Enumeration-safe uniform response used for every outcome.
    const uniform = { message: 'إذا كان البريد مسجلاً، فسيصلك رمز التحقق على بريدك.' };
    try {
      const existingUser = await db.prepare('SELECT id FROM users WHERE email = ? LIMIT 1').get<{id: string}>(email);
      // SECURITY: only issue a reset token for an account that actually exists. Do NOT
      // special-case SUPER_ADMIN_EMAILS here — a reset must never create/provision a super
      // admin, and treating those emails differently would leak which emails are privileged.
      if (!existingUser) {
        return res.json(uniform);
      }

      // SECURITY: cryptographically secure reset token (256 bits) — a 6-digit Math.random code
      // was both predictable (Math.random is not a CSPRNG) and brute forceable (10^6 space).
      const code = randomBytes(RESET_TOKEN_BYTES).toString('base64url');
      const token_hash = sha256(code);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + RESET_TOKEN_TTL_MINUTES * 60_000).toISOString();

      await db.prepare(`
        INSERT INTO password_reset_tokens (email, token_hash, expires_at, created_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(email) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at, created_at = excluded.created_at
      `).run(email, token_hash, expiresAt, now.toISOString());

      // SECURITY: the reset code is a credential. It is NEVER returned in the HTTP response
      // and NEVER logged in production. It leaves the process only through the out-of-band
      // email channel below; non-production builds may print it so local testing can proceed.
      if (process.env.NODE_ENV !== 'production' && !emailChannelConfigured()) {
        console.log(`\n\n[DEV] Password Reset Code for ${email}: ${code}\n\n`);
      } else {
        // التسليم خارج القناة: لو فشل الإرسال نُبطل الرمز المخزَّن بدل ترك المستخدم
        // ينتظر بريداً لن يصل، مع الحفاظ على ردّ موحّد لا يكشف وجود الحساب.
        try {
          await sendResendEmail(
            email,
            'رمز استعادة كلمة المرور — MAJAL',
            `رمز استعادة كلمة المرور الخاص بك:\n\n${code}\n\nصالح لمدة ${RESET_TOKEN_TTL_MINUTES} دقيقة، ولمرة واحدة فقط.\nإذا لم تطلب استعادة كلمة المرور فتجاهل هذه الرسالة؛ لم يطرأ أي تغيير على حسابك.`,
            `majal-password-reset-${token_hash.slice(0, 32)}`
          );
        } catch (deliveryError) {
          await db.prepare('DELETE FROM password_reset_tokens WHERE email = ?').run(email);
          console.error(JSON.stringify({
            severity: 'ERROR',
            event: 'password_reset_delivery_failed',
            errorCode: deliveryError instanceof Error ? deliveryError.message.slice(0, 100) : 'DELIVERY_FAILED'
          }));
        }
      }

      return res.json(uniform);
    } catch (error) {
      // Keep the response uniform to avoid leaking whether the email exists.
      return res.json(uniform);
    }
  });

  router.post('/reset-password-verify', async (req, res) => {
    const requestId = randomUUID();
    const email = normalizeEmail(req.body?.email);
    const code = req.body?.code;
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : req.body?.password;
    
    try {
      if (!email || typeof code !== 'string' || !code || code.length > RESET_TOKEN_MAX_LENGTH) {
        return jsonError(res, 400, 'بيانات غير مكتملة.');
      }
      const passwordError = validatePassword(newPassword);
      if (passwordError) return jsonError(res, 400, passwordError);

      const providedHash = sha256(code);

      const tokenRecord = await db.prepare('SELECT * FROM password_reset_tokens WHERE email = ?').get<any>(email);

      // SECURITY: no dev bypass code. Every reset requires a valid, unexpired token that
      // matches the hash stored at request time — in all environments. The digest comparison
      // is constant time so response latency cannot be used to recover the stored hash.
      if (!tokenRecord || typeof tokenRecord.token_hash !== 'string' || !safeTextEqual(tokenRecord.token_hash, providedHash)) {
        return jsonError(res, 400, 'الرمز غير صحيح أو منتهي الصلاحية.');
      }
      if (new Date(tokenRecord.expires_at) < new Date()) {
        // Consume the expired token so it cannot be replayed after a clock adjustment.
        await db.prepare('DELETE FROM password_reset_tokens WHERE email = ?').run(email);
        return jsonError(res, 400, 'صلاحية الرمز منتهية.');
      }

      // SECURITY: a password reset must NEVER create an account (previously this
      // auto-provisioned a live SUPER_ADMIN for any allowlisted email). Accounts are
      // created only via the register flow / auth:bootstrap.
      const existingUser = await db.prepare('SELECT * FROM users WHERE email = ? LIMIT 1').get<UserRow>(email);
      if (!existingUser) {
        // Consume the dangling token and return an enumeration-safe error.
        await db.prepare('DELETE FROM password_reset_tokens WHERE email = ?').run(email);
        return jsonError(res, 400, 'الرمز غير صحيح أو منتهي الصلاحية.');
      }

      const { hash, salt } = await hashPassword(newPassword);
      const nowStr = new Date().toISOString();

      await db.transaction(async (tx) => {
        await tx.prepare(`
          UPDATE users SET password_hash = ?, password_salt = ?, failed_login_count = 0, locked_until = NULL, updated_at = ? WHERE id = ?
        `).run(hash, salt, nowStr, existingUser!.id);
        await tx.prepare('DELETE FROM password_reset_tokens WHERE email = ?').run(email);
        // SECURITY: revoke all existing sessions on credential change so a prior (possibly
        // attacker-held) session cannot survive a password reset.
        await tx.prepare('DELETE FROM sessions WHERE user_id = ?').run(existingUser!.id);
        await dropWidgetKeys(tx, existingUser!.id);
        // «حسابٌ واحد»: a password reset also drops every linked Apple/Google sign-in, so a
        // link planted by whoever held the old credentials does not outlive them.
        await revokeIdentityLinks(tx, existingUser!.id);
      });

      const refreshedUser = await db.prepare('SELECT * FROM users WHERE id = ?').get<UserRow>(existingUser.id) as UserRow;
      const session = await createSession(db, config, req, refreshedUser);
      setSessionCookies(res, config, session.token, session.csrfToken, session.expiresAt);
      await logAuthEvent(db, config, { userId: refreshedUser.id, email, eventType: 'LOGIN_SUCCEEDED', requestId, ip: req.ip });
      
      return res.json({ user: publicUser(refreshedUser), csrfToken: session.csrfToken, expiresAt: session.expiresAt });
    } catch (error) {
      return jsonError(res, 400, error instanceof Error ? error.message : 'تعذّر إعادة تعيين كلمة المرور.');
    }
  });

  router.post('/login', async (req, res) => {
    const requestId = randomUUID();
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' && req.body.password.length <= PASSWORD_MAX_LENGTH ? req.body.password : '';
    const user = email
      ? await db.prepare('SELECT * FROM users WHERE email = ? LIMIT 1').get<UserRow>(email)
      : undefined;

    const locked = Boolean(user?.locked_until && new Date(user.locked_until).getTime() > Date.now());
    const passwordValid = password
      ? await verifyPassword(password, user?.password_salt || DUMMY_SALT, user?.password_hash || DUMMY_HASH)
      : false;

    if (!user || !passwordValid || locked || user.status !== 'ACTIVE') {
      if (user && !locked) {
        const failures = user.failed_login_count + 1;
        const lockUntil = failures >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null;
        await db.prepare('UPDATE users SET failed_login_count = ?, locked_until = ?, updated_at = ? WHERE id = ?')
          .run(failures >= MAX_FAILED_LOGINS ? 0 : failures, lockUntil, new Date().toISOString(), user.id);
        await logAuthEvent(db, config, {
          userId: user.id,
          email: user.email,
          eventType: lockUntil ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
          requestId,
          ip: req.ip
        });
      } else if (email) {
        await logAuthEvent(db, config, { email, eventType: 'LOGIN_FAILED', requestId, ip: req.ip });
      }
      // Only a caller who just proved the password may learn WHY the door is shut, so this
      // cannot be used to enumerate accounts. Previously a legitimate user who tripped the
      // lockout (or whose account was suspended) saw "wrong credentials" forever and kept
      // retrying the right password, which only prolonged the situation.
      if (user && passwordValid && locked) {
        const minutes = Math.max(1, Math.ceil((new Date(user.locked_until as string).getTime() - Date.now()) / 60_000));
        return jsonError(res, 429, `الحساب مقفل مؤقتًا بسبب محاولات دخول خاطئة متكررة. حاول مجددًا بعد ${minutes} دقيقة أو استخدم «نسيت كلمة المرور».`, 'ACCOUNT_LOCKED');
      }
      if (user && passwordValid && user.status !== 'ACTIVE') {
        return jsonError(res, 401, 'هذا الحساب موقوف. تواصل مع دعم مجال لمعرفة السبب وإعادة التفعيل.', 'ACCOUNT_SUSPENDED');
      }
      return jsonError(res, 401, 'بيانات الدخول غير صحيحة أو الحساب غير متاح.', 'INVALID_CREDENTIALS');
    }

    if (user.mfa_enabled === 1) {
      if (!config.encryptionKey || !user.mfa_secret_encrypted) return jsonError(res, 503, 'إعداد MFA غير مكتمل على الخادم.', 'MFA_CONFIGURATION_ERROR');
      const secret = decryptSecret(user.mfa_secret_encrypted, config.encryptionKey);
      if (!req.body?.mfaCode) return jsonError(res, 401, 'رمز التحقق مطلوب.', 'MFA_REQUIRED');
      const step = matchTotpStep(secret, req.body.mfaCode);
      // A code is single-use: claiming its time step atomically rejects replays of an
      // observed code (shoulder-surfing, phishing relay) within its validity window.
      const claimed = step !== null && (await db.prepare(
        'UPDATE users SET mfa_last_step = ? WHERE id = ? AND (mfa_last_step IS NULL OR mfa_last_step < ?)'
      ).run(step, user.id, step)).changes === 1;
      if (!claimed) {
        // Wrong or reused MFA codes count toward the same lockout as wrong passwords.
        const failures = user.failed_login_count + 1;
        const lockUntil = failures >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null;
        await db.prepare('UPDATE users SET failed_login_count = ?, locked_until = ?, updated_at = ? WHERE id = ?')
          .run(failures >= MAX_FAILED_LOGINS ? 0 : failures, lockUntil, new Date().toISOString(), user.id);
        await logAuthEvent(db, config, { userId: user.id, email: user.email, eventType: lockUntil ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED', requestId, ip: req.ip });
        return jsonError(res, 401, 'رمز التحقق غير صحيح.', 'INVALID_MFA_CODE');
      }
    }

    const now = new Date().toISOString();
    await db.prepare('UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?')
      .run(now, now, user.id);
    user.last_login_at = now;
    const session = await createSession(db, config, req, user);
    setSessionCookies(res, config, session.token, session.csrfToken, session.expiresAt);
    await logAuthEvent(db, config, { userId: user.id, email: user.email, eventType: 'LOGIN_SUCCEEDED', requestId, ip: req.ip });
    return res.json({ user: publicUser(user), csrfToken: session.csrfToken, expiresAt: session.expiresAt });
  });

  router.get('/me', authenticated, async (req: AuthenticatedRequest, res) => {
    const sessionToken = parseCookies(req.header('cookie')).get(config.cookieName);
    const csrfToken = sessionToken ? csrfTokenFor(config, sessionToken) : undefined;
    if (!csrfToken || !req.auth || !safeTextEqual(sha256(csrfToken), req.auth.csrfHash)) {
      return jsonError(res, 401, 'تعذّر استعادة جلسة الحماية.', 'SESSION_INVALID');
    }
    return res.json({ user: req.auth.user, csrfToken, expiresAt: req.auth.expiresAt });
  });

  // Signing out of a session that has already run out is refused below, but it still ends that session's widget key.
  // The same proof as a live sign-out: the session cookie and the CSRF token derived from it.
  const dropRanOutWidgetKey = async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    const token = parseCookies(req.header('cookie')).get(config.cookieName);
    if (token && token.length <= 256 && safeTextEqual(req.header('x-csrf-token') ?? '', csrfTokenFor(config, token))) {
      await dropSessionWidgetKeys(db, sha256(token));
    }
    next();
  };

  router.post('/logout', dropRanOutWidgetKey, authenticated, csrfProtected, async (req: AuthenticatedRequest, res) => {
    if (req.auth) {
      await db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.auth.tokenHash);
      await dropSessionWidgetKeys(db, req.auth.tokenHash);
      await logAuthEvent(db, config, {
        userId: req.auth.user.id,
        email: req.auth.user.email,
        eventType: 'LOGOUT',
        requestId: randomUUID(),
        ip: req.ip
      });
    }
    clearSessionCookies(res, config);
    return res.status(204).end();
  });

  router.post('/mfa/enroll', authenticated, csrfProtected, async (req: AuthenticatedRequest, res) => {
    if (!req.auth) return jsonError(res, 401, 'يلزم تسجيل الدخول.');
    if (!config.encryptionKey) return jsonError(res, 503, 'AUTH_ENCRYPTION_KEY مطلوب قبل تفعيل MFA.', 'MFA_NOT_CONFIGURED');
    // Re-enrolment replaces the secret and switches MFA off until confirmed, so with MFA
    // already active it needs a current code from the existing authenticator; a session
    // alone (e.g. a stolen cookie) must not be able to strip or swap the second factor.
    // First-time enrolment is unchanged.
    const current = await db.prepare('SELECT * FROM users WHERE id = ?').get<UserRow>(req.auth.user.id);
    if (current?.mfa_enabled === 1) {
      if (!current.mfa_secret_encrypted) return jsonError(res, 503, 'إعداد MFA غير مكتمل على الخادم.', 'MFA_CONFIGURATION_ERROR');
      if (!req.body?.code) return jsonError(res, 403, 'المصادقة الثنائية مفعّلة. أدخل الرمز الحالي من تطبيق المصادقة لإعادة الإعداد.', 'MFA_CODE_REQUIRED');
      const step = matchTotpStep(decryptSecret(current.mfa_secret_encrypted, config.encryptionKey), req.body.code);
      // Single-use, like login: claiming the step atomically rejects a replayed code.
      const claimed = step !== null && (await db.prepare(
        'UPDATE users SET mfa_last_step = ? WHERE id = ? AND (mfa_last_step IS NULL OR mfa_last_step < ?)'
      ).run(step, current.id, step)).changes === 1;
      if (!claimed) return jsonError(res, 403, 'رمز التحقق غير صحيح.', 'INVALID_MFA_CODE');
    }
    const secret = generateTotpSecret();
    const encrypted = encryptSecret(secret, config.encryptionKey);
    await db.prepare('UPDATE users SET mfa_secret_encrypted = ?, mfa_enabled = 0, updated_at = ? WHERE id = ?')
      .run(encrypted, new Date().toISOString(), req.auth.user.id);
    const issuer = encodeURIComponent('MAJAL');
    const account = encodeURIComponent(req.auth.user.email);
    return res.json({ manualKey: secret, otpauthUri: `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}&digits=6&period=30` });
  });

  router.post('/mfa/confirm', authenticated, csrfProtected, async (req: AuthenticatedRequest, res) => {
    if (!req.auth) return jsonError(res, 401, 'يلزم تسجيل الدخول.');
    if (!config.encryptionKey) return jsonError(res, 503, 'AUTH_ENCRYPTION_KEY مطلوب قبل تفعيل MFA.', 'MFA_NOT_CONFIGURED');
    const row = await db.prepare('SELECT * FROM users WHERE id = ?').get<UserRow>(req.auth.user.id);
    if (!row?.mfa_secret_encrypted) return jsonError(res, 409, 'ابدأ إعداد MFA أولاً.', 'MFA_ENROLLMENT_REQUIRED');
    const secret = decryptSecret(row.mfa_secret_encrypted, config.encryptionKey);
    const step = matchTotpStep(secret, req.body?.code);
    if (step === null) return jsonError(res, 400, 'رمز التحقق غير صحيح.', 'INVALID_MFA_CODE');
    // The enrollment code is consumed too, so it cannot be replayed at the next login.
    await db.prepare('UPDATE users SET mfa_enabled = 1, mfa_last_step = ?, updated_at = ? WHERE id = ?').run(step, new Date().toISOString(), row.id);
    await logAuthEvent(db, config, { userId: row.id, email: row.email, eventType: 'MFA_ENABLED', requestId: randomUUID(), ip: req.ip });
    return res.json({ enabled: true });
  });

  return router;
}

export async function purgeExpiredSessions(db: MajalDatabase) {
  const result = await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
  return result.changes;
}
