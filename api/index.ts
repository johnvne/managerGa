import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import express, { type NextFunction, type Request, type Response } from 'express';

type MemberAccessRole = 'admin' | 'user';
type MemberShift = 'Hành chính' | 'Ca sáng' | 'Ca chiều' | 'Trực luân phiên';
type MemberStatus = 'Đang làm việc' | 'Đang công tác' | 'Nghỉ phép';

export interface StoredMember {
  id: string;
  employeeCode: string;
  name: string;
  role: string;
  accessRole: MemberAccessRole;
  unit: string;
  email: string;
  phone: string;
  shift: MemberShift;
  status: MemberStatus;
  avatar?: string;
  username?: string;
  passwordSalt?: string;
  passwordHash?: string;
  dbPasswordValue?: string;
  accountActive: boolean;
}

interface AuthStoreData {
  adminClaimed: boolean;
  members: StoredMember[];
}

export interface PublicMember {
  id: string;
  employeeCode: string;
  name: string;
  role: string;
  accessRole: MemberAccessRole;
  unit: string;
  email: string;
  phone: string;
  shift: MemberShift;
  status: MemberStatus;
  avatar?: string;
  username?: string;
  hasAccount: boolean;
  accountActive: boolean;
}

interface SessionPayload {
  sub: string;
  role: MemberAccessRole;
  jti: string;
  exp: number;
}

const VALID_SHIFTS: readonly MemberShift[] = [
  'Hành chính',
  'Ca sáng',
  'Ca chiều',
  'Trực luân phiên',
];
const VALID_STATUSES: readonly MemberStatus[] = [
  'Đang làm việc',
  'Đang công tác',
  'Nghỉ phép',
];

const DEFAULT_MEMBERS: StoredMember[] = [
  {
    id: 'mem-1',
    employeeCode: 'ADMIN-01',
    name: 'Quản trị viên',
    role: 'Quản trị hệ thống',
    accessRole: 'admin',
    unit: 'Ban điều hành',
    email: 'admin@quanlyphong.vn',
    phone: '',
    shift: 'Hành chính',
    status: 'Đang làm việc',
    username: 'admin',
    accountActive: true,
  },
];

const IS_SERVERLESS_READONLY = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME
);
const LOCAL_DATA_DIR = path.resolve(process.cwd(), '.data');
const LOCAL_STORE_PATH = path.resolve(LOCAL_DATA_DIR, 'auth-store.json');
const TMP_DATA_DIR = path.resolve(os.tmpdir(), 'qlp-data');
const TMP_STORE_PATH = path.resolve(TMP_DATA_DIR, 'auth-store.json');

function getServerSupabaseKey(): string {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();
}

function resolveSessionSecret(): string {
  const explicit = (process.env.SESSION_SECRET ?? '').trim();
  if (explicit) return explicit;
  const serviceKey = getServerSupabaseKey();
  const envAdminPwd = (process.env.ADMIN_PASSWORD ?? '').trim();
  if (serviceKey || envAdminPwd) {
    return crypto
      .createHash('sha256')
      .update(`qlp-session-v1:${serviceKey}:${envAdminPwd}`)
      .digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
}

const SESSION_SECRET = resolveSessionSecret();
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;
const SESSION_COOKIE_NAME = 'qlp_session';
const revokedTokenIds = new Set<string>();

let supabaseAdminClient: SupabaseClient | null | undefined;
function getSupabaseUrl(): string {
  return (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  ).trim();
}

function getSupabasePublicKey(): string {
  return (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
}

function getSupabaseAdmin(): SupabaseClient | null {
  if (supabaseAdminClient !== undefined) return supabaseAdminClient;
  const url = getSupabaseUrl();
  const serviceKey = getServerSupabaseKey();
  if (url.startsWith('http') && serviceKey) {
    supabaseAdminClient = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } else {
    supabaseAdminClient = null;
  }
  return supabaseAdminClient;
}

let supabaseTeamClient: SupabaseClient | null | undefined;
function getSupabaseTeamClient(): SupabaseClient | null {
  const admin = getSupabaseAdmin();
  if (admin) return admin;
  if (supabaseTeamClient !== undefined) return supabaseTeamClient;
  const url = getSupabaseUrl();
  const pubKey = getSupabasePublicKey();
  if (url.startsWith('http') && pubKey) {
    supabaseTeamClient = createClient(url, pubKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } else {
    supabaseTeamClient = null;
  }
  return supabaseTeamClient;
}

function getEnvAdminPassword(): string {
  return (process.env.ADMIN_PASSWORD ?? '').trim();
}

function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password: string, salt: string, expectedHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function formatScryptHash(salt?: string, hash?: string): string | null {
  if (!salt || !hash) return null;
  return `scrypt:${salt}:${hash}`;
}

function parseScryptHash(raw?: string | null): { salt: string; hash: string } | null {
  if (!raw || !raw.startsWith('scrypt:')) return null;
  const parts = raw.split(':');
  if (parts.length !== 3 || !parts[1] || !parts[2]) return null;
  return { salt: parts[1], hash: parts[2] };
}

function isBcryptHash(raw?: string | null): boolean {
  if (!raw) return false;
  return raw.startsWith('$2a$') || raw.startsWith('$2b$') || raw.startsWith('$2y$');
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

function isValidUsername(username: string): boolean {
  return /^[a-z0-9._-]{3,32}$/.test(username);
}

function normalizeStore(parsed: Partial<AuthStoreData> | null | undefined): AuthStoreData {
  if (!parsed || !Array.isArray(parsed.members) || parsed.members.length === 0) {
    return {
      adminClaimed: Boolean(parsed?.adminClaimed),
      members: DEFAULT_MEMBERS.map((m) => ({ ...m })),
    };
  }
  return {
    adminClaimed: Boolean(parsed.adminClaimed),
    members: parsed.members.map((m) => ({
      ...m,
      accessRole: m.accessRole === 'admin' ? 'admin' : 'user',
      accountActive: m.accountActive !== false,
    })),
  };
}

function readStoreFromFile(): AuthStoreData {
  const candidates = IS_SERVERLESS_READONLY
    ? [TMP_STORE_PATH, LOCAL_STORE_PATH]
    : [LOCAL_STORE_PATH, TMP_STORE_PATH];

  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        return normalizeStore(JSON.parse(raw) as Partial<AuthStoreData>);
      }
    } catch {
      // Ignore unreadable candidate and try next fallback
    }
  }

  const initial: AuthStoreData = {
    adminClaimed: false,
    members: DEFAULT_MEMBERS.map((m) => ({ ...m })),
  };
  writeStoreToFile(initial);
  return initial;
}

function sanitizeStoreForPersistence(data: AuthStoreData): AuthStoreData {
  return {
    adminClaimed: data.adminClaimed,
    members: data.members.map(({ dbPasswordValue: _transient, ...rest }) => rest),
  };
}

function writeStoreToFile(data: AuthStoreData): void {
  const safeData = sanitizeStoreForPersistence(data);
  const targets = IS_SERVERLESS_READONLY
    ? [{ dir: TMP_DATA_DIR, file: TMP_STORE_PATH }]
    : [
        { dir: LOCAL_DATA_DIR, file: LOCAL_STORE_PATH },
        { dir: TMP_DATA_DIR, file: TMP_STORE_PATH },
      ];

  for (const target of targets) {
    try {
      if (!fs.existsSync(target.dir)) {
        fs.mkdirSync(target.dir, { recursive: true, mode: 0o700 });
      }
      fs.writeFileSync(target.file, JSON.stringify(safeData, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
      return;
    } catch {
      // Read-only filesystem (e.g. Vercel /var/task): try next writable path
    }
  }
}

let store: AuthStoreData = readStoreFromFile();
let lastRemoteSyncAt = 0;
const REMOTE_SYNC_TTL_MS = 5_000;

interface SupabaseTeamRow {
  id: string;
  employee_code: string;
  name: string;
  role?: string | null;
  access_role?: string | null;
  unit?: string | null;
  email?: string | null;
  phone?: string | null;
  shift?: string | null;
  status?: string | null;
  avatar?: string | null;
  username?: string | null;
  password_hash?: string | null;
  password?: string | null;
  account_active?: boolean | null;
}

async function upsertMemberToSupabaseTeam(
  m: StoredMember
): Promise<{ ok: boolean; savedAuth: boolean }> {
  const client = getSupabaseTeamClient();
  if (!client) return { ok: false, savedAuth: false };

  const basePayload = {
    id: m.id,
    employee_code: m.employeeCode,
    name: m.name,
    role: m.role,
    access_role: m.accessRole,
    unit: m.unit,
    email: m.email,
    phone: m.phone,
    shift: m.shift,
    status: m.status,
    avatar: m.avatar ?? null,
  };

  const formattedHash = formatScryptHash(m.passwordSalt, m.passwordHash);
  const fullPayload: Record<string, unknown> = {
    ...basePayload,
    username: m.username ?? null,
    account_active: m.accountActive,
  };
  if (formattedHash) {
    fullPayload.password_hash = formattedHash;
  }

  try {
    const { error } = await client.from('team_members').upsert(fullPayload);
    if (!error) return { ok: true, savedAuth: true };

    // Fallback for databases where username/password_hash columns haven't been added yet
    const msg = (error.message || '').toLowerCase();
    const isMissingColumn =
      error.code === 'PGRST204' ||
      error.code === '42703' ||
      msg.includes('column') ||
      msg.includes('schema cache');
    if (isMissingColumn) {
      const retry = await client.from('team_members').upsert(basePayload);
      return { ok: !retry.error, savedAuth: false };
    }
    return { ok: false, savedAuth: false };
  } catch {
    return { ok: false, savedAuth: false };
  }
}

async function updateMemberAuthInSupabaseTeam(
  m: StoredMember
): Promise<{ savedAuth: boolean }> {
  const client = getSupabaseTeamClient();
  if (!client) return { savedAuth: false };

  const formattedHash = formatScryptHash(m.passwordSalt, m.passwordHash);
  const updatePayload: Record<string, unknown> = {
    username: m.username ?? null,
    account_active: m.accountActive,
  };
  if (formattedHash) {
    updatePayload.password_hash = formattedHash;
  }

  try {
    const { error } = await client
      .from('team_members')
      .update(updatePayload)
      .eq('id', m.id);
    if (!error) return { savedAuth: true };
    return { savedAuth: false };
  } catch {
    return { savedAuth: false };
  }
}

async function deleteMemberFromSupabaseTeam(id: string): Promise<void> {
  const client = getSupabaseTeamClient();
  if (!client) return;
  try {
    await client.from('team_members').delete().eq('id', id);
  } catch {
    // Non-blocking fallback
  }
}

async function ensureStoreLoaded(force = false): Promise<AuthStoreData> {
  const adminDb = getSupabaseAdmin();
  const teamDb = getSupabaseTeamClient();
  if (!adminDb && !teamDb) return store;

  const now = Date.now();
  if (!force && now - lastRemoteSyncAt < REMOTE_SYNC_TTL_MS) {
    return store;
  }

  // Load app_auth_store and real public.team_members in parallel for faster cold starts
  const [authRes, teamRes] = await Promise.all([
    adminDb
      ? Promise.resolve(
          adminDb
            .from('app_auth_store')
            .select('payload')
            .eq('id', 'primary')
            .maybeSingle()
        ).catch(() => ({ data: null, error: new Error('auth_store_unavailable') }))
      : Promise.resolve({ data: null, error: null }),
    teamDb
      ? Promise.resolve(teamDb.from('team_members').select('*')).catch(() => ({
          data: null,
          error: new Error('team_members_unavailable'),
        }))
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (!authRes.error && authRes.data?.payload) {
    store = normalizeStore(authRes.data.payload as Partial<AuthStoreData>);
  }

  if (!teamRes.error && Array.isArray(teamRes.data)) {
    const dbRows = teamRes.data as SupabaseTeamRow[];
    if (dbRows.length > 0) {
      const prevById = new Map(store.members.map((m) => [m.id, m]));
      const prevByCode = new Map(
        store.members.map((m) => [m.employeeCode.toLowerCase(), m])
      );
      const prevByUsername = new Map(
        store.members
          .filter((m) => Boolean(m.username))
          .map((m) => [m.username!.toLowerCase(), m])
      );

      store.members = dbRows.map((r) => {
        const codeKey = (r.employee_code || '').toLowerCase();
        const existing =
          prevById.get(r.id) ??
          prevByCode.get(codeKey) ??
          prevByUsername.get(codeKey);
        const shiftVal = VALID_SHIFTS.includes(r.shift as MemberShift)
          ? (r.shift as MemberShift)
          : 'Hành chính';
        const statusVal = VALID_STATUSES.includes(r.status as MemberStatus)
          ? (r.status as MemberStatus)
          : 'Đang làm việc';

        const dbUsername =
          typeof r.username === 'string' && r.username.trim()
            ? r.username.trim().toLowerCase()
            : undefined;
        const rawDbPassword =
          (typeof r.password_hash === 'string' && r.password_hash.trim()
            ? r.password_hash.trim()
            : undefined) ??
          (typeof r.password === 'string' && r.password.trim()
            ? r.password.trim()
            : undefined);

        let passwordSalt = existing?.passwordSalt;
        let passwordHash = existing?.passwordHash;
        let dbPasswordValue = existing?.dbPasswordValue;

        if (rawDbPassword) {
          const parsedScrypt = parseScryptHash(rawDbPassword);
          if (parsedScrypt) {
            passwordSalt = parsedScrypt.salt;
            passwordHash = parsedScrypt.hash;
            dbPasswordValue = undefined;
          } else {
            passwordSalt = undefined;
            passwordHash = undefined;
            dbPasswordValue = rawDbPassword;
          }
        }

        const hasAccountCreds = Boolean(passwordHash || dbPasswordValue);
        const resolvedUsername =
          dbUsername ??
          existing?.username ??
          (hasAccountCreds ? codeKey : undefined);

        const resolvedActive =
          typeof r.account_active === 'boolean'
            ? r.account_active
            : existing
              ? existing.accountActive !== false
              : true;

        return {
          id: r.id,
          employeeCode: r.employee_code,
          name: r.name,
          role: r.role ?? '',
          accessRole: r.access_role === 'admin' ? 'admin' : 'user',
          unit: r.unit ?? '',
          email: r.email ?? '',
          phone: r.phone ?? '',
          shift: shiftVal,
          status: statusVal,
          avatar: r.avatar ?? undefined,
          username: resolvedUsername,
          passwordSalt,
          passwordHash,
          dbPasswordValue,
          accountActive: resolvedActive,
        };
      });
    }
  }

  writeStoreToFile(store);
  lastRemoteSyncAt = now;
  return store;
}

async function persistStore(
  nextStore: AuthStoreData
): Promise<{ persistedToDb: boolean; error?: string }> {
  store = nextStore;
  const safeStore = sanitizeStoreForPersistence(nextStore);
  writeStoreToFile(safeStore);

  const adminDb = getSupabaseAdmin();
  if (!adminDb) {
    return {
      persistedToDb: false,
      error: 'Máy chủ chưa có khóa quản trị Supabase để lưu bảng tài khoản.',
    };
  }
  try {
    const { error } = await adminDb.from('app_auth_store').upsert({
      id: 'primary',
      payload: safeStore,
      updated_at: new Date().toISOString(),
    });
    if (!error) {
      lastRemoteSyncAt = Date.now();
      return { persistedToDb: true };
    }
    return {
      persistedToDb: false,
      error: 'Không thể lưu tài khoản vào bảng app_auth_store trên Supabase.',
    };
  } catch {
    return {
      persistedToDb: false,
      error: 'Không thể kết nối bảng app_auth_store trên Supabase.',
    };
  }
}

function getPrimaryAdminId(currentStore: AuthStoreData): string | undefined {
  return (
    currentStore.members.find((m) => m.accessRole === 'admin')?.id ??
    currentStore.members[0]?.id
  );
}

function toPublicMember(
  m: StoredMember,
  viewer?: { id: string; accessRole: MemberAccessRole }
): PublicMember {
  const primaryAdminId = getPrimaryAdminId(store);
  const hasEnvAdmin =
    getEnvAdminPassword().length > 0 &&
    (m.id === 'mem-1' || m.id === primaryAdminId);
  const canSeeAccountMeta =
    !viewer || viewer.accessRole === 'admin' || viewer.id === m.id;
  return {
    id: m.id,
    employeeCode: m.employeeCode,
    name: m.name,
    role: m.role,
    accessRole: m.accessRole,
    unit: m.unit,
    email: m.email,
    phone: m.phone,
    shift: m.shift,
    status: m.status,
    avatar: m.avatar,
    username: canSeeAccountMeta ? m.username || (hasEnvAdmin ? 'admin' : undefined) : undefined,
    hasAccount: canSeeAccountMeta
      ? Boolean((m.username && (m.passwordHash || m.dbPasswordValue)) || m.passwordHash || m.dbPasswordValue || hasEnvAdmin)
      : false,
    accountActive: m.accountActive,
  };
}

function signToken(member: StoredMember): string {
  const payload: SessionPayload = {
    sub: member.id,
    role: member.accessRole,
    jti: crypto.randomBytes(16).toString('hex'),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  if (!timingSafeStringEqual(sig, expectedSig)) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (!payload.sub || !payload.jti || typeof payload.exp !== 'number') return null;
    if (Date.now() > payload.exp) return null;
    if (revokedTokenIds.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseSessionCookie(req: Request): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === SESSION_COOKIE_NAME) {
      const value = part.slice(idx + 1).trim();
      return value ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

function setSessionCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${SESSION_TTL_SECONDS}`
  );
}

function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
}

function hasValidCsrfGuard(req: Request): boolean {
  const xrw = req.headers['x-requested-with'];
  if (typeof xrw === 'string' && xrw.toLowerCase() === 'xmlhttprequest') {
    return true;
  }
  const origin = req.headers.origin;
  const expectedHost = (
    (req.headers['x-forwarded-host'] as string | undefined) ||
    req.headers.host ||
    ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (typeof origin === 'string' && expectedHost) {
    try {
      const parsed = new URL(origin);
      return parsed.host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }
  return false;
}

function extractRequestToken(req: Request): { token: string | null; viaCookie: boolean } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) return { token: bearer, viaCookie: false };
  }
  const cookieToken = parseSessionCookie(req);
  if (cookieToken) return { token: cookieToken, viaCookie: true };
  return { token: null, viaCookie: false };
}

function buildAuthStatusPayload(currentStore: AuthStoreData) {
  const primaryAdmin =
    currentStore.members.find((m) => m.accessRole === 'admin') ?? currentStore.members[0];
  return {
    needsAdminSetup: false,
    envAdminConfigured: getEnvAdminPassword().length > 0,
    defaultAdminUsername: primaryAdmin?.username || 'admin',
    defaultAdminName: primaryAdmin?.name || 'Quản trị viên',
  };
}

interface AuthedRequest extends Request {
  authMember?: StoredMember;
  authTokenJti?: string;
}

function asyncHandler(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const currentStore = await ensureStoreLoaded();
    const { token, viaCookie } = extractRequestToken(req);
    if (!token) {
      res.status(401).json({ error: 'Vui lòng đăng nhập để tiếp tục.' });
      return;
    }
    const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
    if (viaCookie && isMutating && !hasValidCsrfGuard(req)) {
      res.status(403).json({ error: 'Yêu cầu không hợp lệ.' });
      return;
    }
    const payload = verifyToken(token);
    if (!payload) {
      if (viaCookie) clearSessionCookie(res);
      res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' });
      return;
    }
    const member = currentStore.members.find((m) => m.id === payload.sub);
    if (!member || !member.accountActive) {
      if (viaCookie) clearSessionCookie(res);
      res.status(401).json({ error: 'Tài khoản không tồn tại hoặc đã bị khóa.' });
      return;
    }
    req.authMember = member;
    req.authTokenJti = payload.jti;
    next();
  } catch (err) {
    next(err);
  }
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  void requireAuth(req, res, () => {
    if (req.authMember?.accessRole !== 'admin') {
      res.status(403).json({
        error: 'Chỉ Quản trị viên (Admin) mới có quyền thực hiện thao tác này.',
      });
      return;
    }
    next();
  });
}

function sanitizeAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const val = raw.trim();
  if (val.startsWith('/') || val.startsWith('https://') || val.startsWith('http://')) {
    return val;
  }
  return undefined;
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // --- Auth Endpoints ---
  app.get(
    '/api/auth/status',
    asyncHandler(async (_req, res) => {
      const currentStore = await ensureStoreLoaded();
      res.json(buildAuthStatusPayload(currentStore));
    })
  );

  // Single-round-trip bootstrap endpoint: restores HttpOnly session across page refreshes
  app.get(
    '/api/auth/session',
    asyncHandler(async (req, res) => {
      const currentStore = await ensureStoreLoaded();
      const status = buildAuthStatusPayload(currentStore);
      const { token, viaCookie } = extractRequestToken(req);

      if (token) {
        const payload = verifyToken(token);
        if (payload) {
          const member = currentStore.members.find((m) => m.id === payload.sub);
          if (member && member.accountActive) {
            setSessionCookie(res, token);
            res.json({
              authenticated: true,
              token,
              user: toPublicMember(member, member),
              members: currentStore.members.map((m) => toPublicMember(m, member)),
              status,
            });
            return;
          }
        }
        if (viaCookie) {
          clearSessionCookie(res);
        }
      }

      res.json({
        authenticated: false,
        status,
      });
    })
  );

  app.post(
    '/api/auth/login',
    asyncHandler(async (req, res) => {
      const identifier = normalizeUsername(req.body?.username);
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!identifier || !password) {
        res.status(400).json({ error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' });
        return;
      }

      const envAdminPwd = getEnvAdminPassword();
      const verifyMemberCredentials = async (member: StoredMember): Promise<boolean> => {
        if (member.passwordSalt && member.passwordHash) {
          return verifyPassword(password, member.passwordSalt, member.passwordHash);
        }
        if (member.dbPasswordValue) {
          if (isBcryptHash(member.dbPasswordValue)) {
            const teamDb = getSupabaseTeamClient();
            if (!teamDb) return false;
            try {
              const { data, error } = await teamDb.rpc('verify_member_password', {
                p_member_id: member.id,
                p_password: password,
              });
              return !error && data === true;
            } catch {
              return false;
            }
          }
          // Plain initial password entered directly in Supabase Table Editor:
          // verify in constant time, then immediately upgrade to a salted scrypt hash in DB.
          if (timingSafeStringEqual(password, member.dbPasswordValue)) {
            const upgraded = hashPassword(password);
            member.passwordSalt = upgraded.salt;
            member.passwordHash = upgraded.hash;
            member.dbPasswordValue = undefined;
            if (!member.username) {
              member.username = member.employeeCode.toLowerCase();
            }
            await updateMemberAuthInSupabaseTeam(member);
            await persistStore(store);
            return true;
          }
        }
        return false;
      };

      const attemptLogin = async (currentStore: AuthStoreData) => {
        const primaryAdminId = getPrimaryAdminId(currentStore);
        let member = currentStore.members.find(
          (m) =>
            (m.username && m.username.toLowerCase() === identifier) ||
            m.employeeCode.toLowerCase() === identifier
        );

        if (!member && envAdminPwd.length > 0 && identifier === 'admin') {
          member =
            currentStore.members.find((m) => m.id === primaryAdminId) ??
            currentStore.members.find((m) => m.accessRole === 'admin') ??
            currentStore.members[0];
        }

        const isPrimaryEnvAdmin =
          Boolean(member) &&
          envAdminPwd.length > 0 &&
          (member!.id === 'mem-1' || member!.id === primaryAdminId);

        if (!member) {
          return { ok: false as const, status: 401, error: 'Tên đăng nhập hoặc mật khẩu không đúng.' };
        }

        if (!member.accountActive) {
          return {
            ok: false as const,
            status: 403,
            error: 'Tài khoản này đang bị tạm khóa. Vui lòng liên hệ Admin.',
          };
        }

        let valid = false;
        if (isPrimaryEnvAdmin && timingSafeStringEqual(password, envAdminPwd)) {
          valid = true;
        } else {
          valid = await verifyMemberCredentials(member);
        }

        if (!valid) {
          return { ok: false as const, status: 401, error: 'Tên đăng nhập hoặc mật khẩu không đúng.' };
        }

        return { ok: true as const, member, currentStore };
      };

      const initialStore = await ensureStoreLoaded();
      let result = await attemptLogin(initialStore);

      // On login miss, force-refresh from Supabase once in case credentials were just updated
      if (!result.ok && result.status === 401 && getSupabaseTeamClient()) {
        const freshStore = await ensureStoreLoaded(true);
        result = await attemptLogin(freshStore);
      }

      if (!result.ok) {
        const activeStore = store;
        const anyHasPassword = activeStore.members.some((m) =>
          Boolean(m.passwordHash || m.dbPasswordValue)
        );
        if (result.status === 401 && !anyHasPassword && !envAdminPwd) {
          res.status(503).json({
            error:
              'Chưa có mật khẩu tài khoản nào trong cơ sở dữ liệu. Vui lòng thêm cột username và password_hash vào bảng team_members trên Supabase.',
          });
          return;
        }
        res.status(result.status).json({ error: result.error });
        return;
      }

      const { member, currentStore } = result;
      const token = signToken(member);
      setSessionCookie(res, token);
      res.json({
        token,
        user: toPublicMember(member, member),
        members: currentStore.members.map((m) => toPublicMember(m, member)),
      });
    })
  );

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const viewer = req.authMember!;
    res.json({
      user: toPublicMember(viewer, viewer),
      members: store.members.map((m) => toPublicMember(m, viewer)),
    });
  });

  app.post('/api/auth/logout', (req: AuthedRequest, res) => {
    const { token, viaCookie } = extractRequestToken(req);
    if (viaCookie && !hasValidCsrfGuard(req)) {
      res.status(403).json({ error: 'Yêu cầu không hợp lệ.' });
      return;
    }
    if (token) {
      const payload = verifyToken(token);
      if (payload?.jti) {
        revokedTokenIds.add(payload.jti);
      }
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.post(
    '/api/auth/change-password',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const currentPassword =
        typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword =
        typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

      if (newPassword.length < 6 || newPassword.length > 128) {
        res.status(400).json({ error: 'Mật khẩu mới phải từ 6 ký tự trở lên.' });
        return;
      }

      const freshStore = await ensureStoreLoaded(true);
      const member = freshStore.members.find((m) => m.id === req.authMember!.id);
      if (!member) {
        res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
        return;
      }

      const envAdminPwd = getEnvAdminPassword();
      const primaryAdminId = getPrimaryAdminId(freshStore);
      const isPrimaryEnvAdmin =
        envAdminPwd.length > 0 &&
        (member.id === 'mem-1' || member.id === primaryAdminId);

      let matchesStored = false;
      if (member.passwordSalt && member.passwordHash) {
        matchesStored = verifyPassword(currentPassword, member.passwordSalt, member.passwordHash);
      } else if (member.dbPasswordValue) {
        if (isBcryptHash(member.dbPasswordValue)) {
          const teamDb = getSupabaseTeamClient();
          if (teamDb) {
            const { data, error } = await teamDb.rpc('verify_member_password', {
              p_member_id: member.id,
              p_password: currentPassword,
            });
            matchesStored = !error && data === true;
          }
        } else {
          matchesStored = timingSafeStringEqual(currentPassword, member.dbPasswordValue);
        }
      }
      const matchesEnvAdmin =
        isPrimaryEnvAdmin && timingSafeStringEqual(currentPassword, envAdminPwd);

      if (!matchesStored && !matchesEnvAdmin) {
        res.status(401).json({ error: 'Mật khẩu hiện tại không chính xác.' });
        return;
      }

      const { salt, hash } = hashPassword(newPassword);
      if (!member.username) {
        member.username = member.employeeCode.toLowerCase();
      }
      member.passwordSalt = salt;
      member.passwordHash = hash;
      member.dbPasswordValue = undefined;
      const [savedStore, savedTeam] = await Promise.all([
        persistStore(freshStore),
        updateMemberAuthInSupabaseTeam(member),
      ]);
      if (IS_SERVERLESS_READONLY && !savedStore.persistedToDb && !savedTeam.savedAuth) {
        res.status(503).json({
          error:
            savedStore.error ||
            'Không thể lưu mật khẩu mới lên cơ sở dữ liệu. Vui lòng kiểm tra cấu hình Supabase.',
        });
        return;
      }
      res.json({ ok: true });
    })
  );

  // --- Member & Employee Account Management Endpoints ---
  app.get('/api/members', requireAuth, (req: AuthedRequest, res) => {
    const viewer = req.authMember!;
    res.json({ members: store.members.map((m) => toPublicMember(m, viewer)) });
  });

  app.post(
    '/api/members',
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
    const viewer = req.authMember!;
    const employeeCode =
      typeof req.body?.employeeCode === 'string'
        ? req.body.employeeCode.trim().slice(0, 32)
        : '';
    const name =
      typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
    const role =
      typeof req.body?.role === 'string' && req.body.role.trim()
        ? req.body.role.trim().slice(0, 80)
        : 'Nhân viên phòng';
    const accessRole: MemberAccessRole =
      req.body?.accessRole === 'admin' ? 'admin' : 'user';
    const unit =
      typeof req.body?.unit === 'string' && req.body.unit.trim()
        ? req.body.unit.trim().slice(0, 80)
        : 'Tổ Kỹ thuật & Bảo trì';
    const email =
      typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 120) : '';
    const phone =
      typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 32) : '';
    const shift: MemberShift = VALID_SHIFTS.includes(req.body?.shift)
      ? req.body.shift
      : 'Hành chính';
    const status: MemberStatus = VALID_STATUSES.includes(req.body?.status)
      ? req.body.status
      : 'Đang làm việc';
    const username = normalizeUsername(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!employeeCode || !name) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ Mã nhân viên và Họ tên.' });
      return;
    }

    if (
      store.members.some(
        (m) => m.employeeCode.toLowerCase() === employeeCode.toLowerCase()
      )
    ) {
      res.status(409).json({ error: `Mã nhân viên "${employeeCode}" đã tồn tại.` });
      return;
    }

    let passwordSalt: string | undefined;
    let passwordHash: string | undefined;
    let assignedUsername: string | undefined;

    if (username || password) {
      if (!isValidUsername(username)) {
        res.status(400).json({
          error: 'Tên đăng nhập dài 3–32 ký tự (chữ thường, số, ., _, -).',
        });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({ error: 'Mật khẩu tài khoản phải từ 6 ký tự trở lên.' });
        return;
      }
      if (store.members.some((m) => m.username?.toLowerCase() === username)) {
        res
          .status(409)
          .json({ error: `Tên đăng nhập "${username}" đã được sử dụng.` });
        return;
      }
      const hashed = hashPassword(password);
      passwordSalt = hashed.salt;
      passwordHash = hashed.hash;
      assignedUsername = username;
    }

    const newMember: StoredMember = {
      id: `mem-${crypto.randomBytes(4).toString('hex')}`,
      employeeCode,
      name,
      role,
      accessRole,
      unit,
      email,
      phone,
      shift,
      status,
      avatar: sanitizeAvatarUrl(req.body?.avatar),
      username: assignedUsername,
      passwordSalt,
      passwordHash,
      accountActive: true,
    };

    await ensureStoreLoaded(true);
    if (
      store.members.some(
        (m) => m.employeeCode.toLowerCase() === employeeCode.toLowerCase()
      )
    ) {
      res.status(409).json({ error: `Mã nhân viên "${employeeCode}" đã tồn tại.` });
      return;
    }

    if (
      assignedUsername &&
      store.members.some((m) => m.username?.toLowerCase() === assignedUsername)
    ) {
      res
        .status(409)
        .json({ error: `Tên đăng nhập "${assignedUsername}" đã được sử dụng.` });
      return;
    }

    store.members.unshift(newMember);
    const [savedStore, savedTeam] = await Promise.all([
      persistStore(store),
      upsertMemberToSupabaseTeam(newMember),
    ]);
    if (
      IS_SERVERLESS_READONLY &&
      assignedUsername &&
      !savedStore.persistedToDb &&
      !savedTeam.savedAuth
    ) {
      store.members = store.members.filter((m) => m.id !== newMember.id);
      res.status(503).json({
        error:
          savedStore.error ||
          'Không thể lưu mật khẩu tài khoản lên cơ sở dữ liệu Supabase.',
      });
      return;
    }

    res.status(201).json({
      member: toPublicMember(newMember, viewer),
      members: store.members.map((m) => toPublicMember(m, viewer)),
    });
    })
  );

  app.put(
    '/api/members/:id',
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
    const viewer = req.authMember!;
    const id = req.params.id;
    await ensureStoreLoaded(true);
    const target = store.members.find((m) => m.id === id);
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy nhân viên.' });
      return;
    }

    const employeeCode =
      typeof req.body?.employeeCode === 'string'
        ? req.body.employeeCode.trim().slice(0, 32)
        : target.employeeCode;
    const name =
      typeof req.body?.name === 'string'
        ? req.body.name.trim().slice(0, 80)
        : target.name;
    const nextRole: MemberAccessRole =
      req.body?.accessRole === 'admin' ? 'admin' : 'user';

    if (!employeeCode || !name) {
      res.status(400).json({ error: 'Mã nhân viên và Họ tên không được để trống.' });
      return;
    }

    if (
      store.members.some(
        (m) => m.id !== id && m.employeeCode.toLowerCase() === employeeCode.toLowerCase()
      )
    ) {
      res.status(409).json({ error: `Mã nhân viên "${employeeCode}" đã tồn tại.` });
      return;
    }

    if (target.accessRole === 'admin' && nextRole !== 'admin') {
      const otherAdmins = store.members.filter(
        (m) => m.id !== id && m.accessRole === 'admin' && m.accountActive
      );
      if (otherAdmins.length === 0) {
        res
          .status(400)
          .json({ error: 'Không thể hạ quyền Quản trị viên duy nhất của hệ thống.' });
        return;
      }
    }

    target.employeeCode = employeeCode;
    target.name = name;
    target.role =
      typeof req.body?.role === 'string' && req.body.role.trim()
        ? req.body.role.trim().slice(0, 80)
        : target.role;
    target.accessRole = nextRole;
    target.unit =
      typeof req.body?.unit === 'string' && req.body.unit.trim()
        ? req.body.unit.trim().slice(0, 80)
        : target.unit;
    target.email =
      typeof req.body?.email === 'string'
        ? req.body.email.trim().slice(0, 120)
        : target.email;
    target.phone =
      typeof req.body?.phone === 'string'
        ? req.body.phone.trim().slice(0, 32)
        : target.phone;
    if (VALID_SHIFTS.includes(req.body?.shift)) target.shift = req.body.shift;
    if (VALID_STATUSES.includes(req.body?.status)) target.status = req.body.status;

    await persistStore(store);
    await upsertMemberToSupabaseTeam(target);

    res.json({
      member: toPublicMember(target, viewer),
      members: store.members.map((m) => toPublicMember(m, viewer)),
    });
    })
  );

  app.post(
    '/api/members/:id/account',
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
    const viewer = req.authMember!;
    const id = req.params.id;
    await ensureStoreLoaded(true);
    const target = store.members.find((m) => m.id === id);
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy nhân viên.' });
      return;
    }

    const username = normalizeUsername(req.body?.username ?? target.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const hasActiveFlag = typeof req.body?.accountActive === 'boolean';

    if (username && !isValidUsername(username)) {
      res.status(400).json({
        error: 'Tên đăng nhập dài 3–32 ký tự (chữ thường, số, ., _, -).',
      });
      return;
    }

    if (
      username &&
      store.members.some((m) => m.id !== id && m.username?.toLowerCase() === username)
    ) {
      res.status(409).json({
        error: `Tên đăng nhập "${username}" đã được nhân viên khác sử dụng.`,
      });
      return;
    }

    if (hasActiveFlag && req.body.accountActive === false) {
      if (target.id === req.authMember?.id) {
        res.status(400).json({ error: 'Không thể tự khóa tài khoản đang đăng nhập.' });
        return;
      }
      if (target.accessRole === 'admin') {
        const otherActiveAdmins = store.members.filter(
          (m) => m.id !== id && m.accessRole === 'admin' && m.accountActive
        );
        if (otherActiveAdmins.length === 0) {
          res.status(400).json({ error: 'Không thể khóa Quản trị viên duy nhất.' });
          return;
        }
      }
    }

    if (password) {
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({ error: 'Mật khẩu phải từ 6 ký tự trở lên.' });
        return;
      }
      if (!username) {
        res
          .status(400)
          .json({ error: 'Vui lòng nhập tên đăng nhập khi cấp mật khẩu.' });
        return;
      }
      const hashed = hashPassword(password);
      target.username = username;
      target.passwordSalt = hashed.salt;
      target.passwordHash = hashed.hash;
      target.dbPasswordValue = undefined;
      target.accountActive = true;
    } else if (username) {
      target.username = username;
    }

    if (hasActiveFlag) {
      target.accountActive = req.body.accountActive;
    }

    const [savedStore, savedTeam] = await Promise.all([
      persistStore(store),
      updateMemberAuthInSupabaseTeam(target),
    ]);
    if (IS_SERVERLESS_READONLY && !savedStore.persistedToDb && !savedTeam.savedAuth) {
      res.status(503).json({
        error:
          savedStore.error ||
          'Không thể lưu mật khẩu tài khoản lên cơ sở dữ liệu Supabase.',
      });
      return;
    }

    res.json({
      member: toPublicMember(target, viewer),
      members: store.members.map((m) => toPublicMember(m, viewer)),
    });
    })
  );

  app.delete(
    '/api/members/:id',
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
    const viewer = req.authMember!;
    const id = req.params.id;
    await ensureStoreLoaded(true);
    const target = store.members.find((m) => m.id === id);
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy nhân viên.' });
      return;
    }
    if (target.id === req.authMember?.id) {
      res.status(400).json({ error: 'Không thể xóa tài khoản đang đăng nhập.' });
      return;
    }
    if (target.accessRole === 'admin') {
      const otherAdmins = store.members.filter(
        (m) => m.id !== id && m.accessRole === 'admin' && m.accountActive
      );
      if (otherAdmins.length === 0) {
        res
          .status(400)
          .json({ error: 'Phải giữ lại ít nhất 1 Quản trị viên (Admin).' });
        return;
      }
    }

    store.members = store.members.filter((m) => m.id !== id);
    await persistStore(store);
    await deleteMemberFromSupabaseTeam(id);

    res.json({
      deletedId: id,
      members: store.members.map((m) => toPublicMember(m, viewer)),
    });
    })
  );

  // Always return JSON for unmatched /api/* routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Không tìm thấy API được yêu cầu.' });
  });

  // Always return JSON on unexpected API errors
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api')) {
      next(err);
      return;
    }
    res.status(500).json({ error: 'Lỗi máy chủ xác thực. Vui lòng thử lại.' });
  });

  return app;
}

const vercelApp = createApiApp();
export default vercelApp;
