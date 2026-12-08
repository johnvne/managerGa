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
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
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

function writeStoreToFile(data: AuthStoreData): void {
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
      fs.writeFileSync(target.file, JSON.stringify(data, null, 2), {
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
}

async function upsertMemberToSupabaseTeam(m: StoredMember): Promise<void> {
  const client = getSupabaseTeamClient();
  if (!client) return;
  try {
    await client.from('team_members').upsert({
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
    });
  } catch {
    // Non-blocking fallback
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

  // 1. Load saved credentials & adminClaimed from server-only app_auth_store when configured
  if (adminDb) {
    try {
      const { data, error } = await adminDb
        .from('app_auth_store')
        .select('payload')
        .eq('id', 'primary')
        .maybeSingle();

      if (!error && data?.payload) {
        store = normalizeStore(data.payload as Partial<AuthStoreData>);
      }
    } catch {
      // Table optional; continue with current store
    }
  }

  // 2. Always synchronize member list strictly from real public.team_members in Supabase
  if (teamDb) {
    try {
      const { data: rows, error } = await teamDb
        .from('team_members')
        .select('*');

      if (!error && Array.isArray(rows)) {
        const dbRows = rows as SupabaseTeamRow[];
        if (dbRows.length > 0) {
          const prevById = new Map(store.members.map((m) => [m.id, m]));
          const prevByCode = new Map(
            store.members.map((m) => [m.employeeCode.toLowerCase(), m])
          );

          store.members = dbRows.map((r) => {
            const existing =
              prevById.get(r.id) ??
              prevByCode.get((r.employee_code || '').toLowerCase());
            const shiftVal = VALID_SHIFTS.includes(r.shift as MemberShift)
              ? (r.shift as MemberShift)
              : 'Hành chính';
            const statusVal = VALID_STATUSES.includes(r.status as MemberStatus)
              ? (r.status as MemberStatus)
              : 'Đang làm việc';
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
              username: existing?.username,
              passwordSalt: existing?.passwordSalt,
              passwordHash: existing?.passwordHash,
              accountActive: existing ? existing.accountActive !== false : true,
            };
          });
        }
      }
    } catch {
      // Keep current store if Supabase is temporarily unreachable
    }
  }

  writeStoreToFile(store);
  lastRemoteSyncAt = now;
  return store;
}

async function persistStore(nextStore: AuthStoreData): Promise<void> {
  store = nextStore;
  writeStoreToFile(nextStore);

  const adminDb = getSupabaseAdmin();
  if (!adminDb) return;
  try {
    const { error } = await adminDb.from('app_auth_store').upsert({
      id: 'primary',
      payload: nextStore,
      updated_at: new Date().toISOString(),
    });
    if (!error) {
      lastRemoteSyncAt = Date.now();
    }
  } catch {
    // Table optional; local/tmp store already saved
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
      ? Boolean((m.username && m.passwordHash) || hasEnvAdmin)
      : false,
    accountActive: m.accountActive,
  };
}

function needsAdminSetup(currentStore: AuthStoreData): boolean {
  if (getEnvAdminPassword().length > 0) return false;
  if (currentStore.adminClaimed) return false;
  const hasAnyAdminPassword = currentStore.members.some(
    (m) => m.accessRole === 'admin' && Boolean(m.username && m.passwordHash)
  );
  return !hasAnyAdminPassword;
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
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Vui lòng đăng nhập để tiếp tục.' });
      return;
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' });
      return;
    }
    const member = currentStore.members.find((m) => m.id === payload.sub);
    if (!member || !member.accountActive) {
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
      const primaryAdmin =
        currentStore.members.find((m) => m.accessRole === 'admin') ?? currentStore.members[0];
      res.json({
        needsAdminSetup: needsAdminSetup(currentStore),
        envAdminConfigured: getEnvAdminPassword().length > 0,
        defaultAdminUsername: primaryAdmin?.username || 'admin',
        defaultAdminName: primaryAdmin?.name || 'Quản trị viên',
      });
    })
  );

  app.post(
    '/api/auth/setup-admin',
    asyncHandler(async (req, res) => {
    const currentStore = await ensureStoreLoaded(true);
    if (!needsAdminSetup(currentStore)) {
      res.status(409).json({
        error: 'Tài khoản Quản trị viên đã được thiết lập. Vui lòng đăng nhập.',
      });
      return;
    }

    const username = normalizeUsername(req.body?.username || 'admin');
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const adminName =
      typeof req.body?.name === 'string' && req.body.name.trim()
        ? req.body.name.trim().slice(0, 80)
        : undefined;

    if (!isValidUsername(username)) {
      res.status(400).json({
        error:
          'Tên đăng nhập dài 3–32 ký tự, chỉ gồm chữ thường, số, dấu chấm, gạch dưới hoặc gạch ngang.',
      });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Mật khẩu phải từ 6 ký tự trở lên.' });
      return;
    }

    const primaryAdmin =
      currentStore.members.find((m) => m.accessRole === 'admin') ?? currentStore.members[0];
    const { salt, hash } = hashPassword(password);
    primaryAdmin.username = username;
    primaryAdmin.passwordSalt = salt;
    primaryAdmin.passwordHash = hash;
    primaryAdmin.accountActive = true;
    primaryAdmin.accessRole = 'admin';
    if (adminName) {
      primaryAdmin.name = adminName;
    }
    currentStore.adminClaimed = true;
    await persistStore(currentStore);

    const token = signToken(primaryAdmin);
    res.status(201).json({
      token,
      user: toPublicMember(primaryAdmin, primaryAdmin),
      members: currentStore.members.map((m) => toPublicMember(m, primaryAdmin)),
    });
    })
  );

  app.post(
    '/api/auth/login',
    asyncHandler(async (req, res) => {
    const currentStore = await ensureStoreLoaded();
    if (needsAdminSetup(currentStore)) {
      res.status(409).json({
        error: 'Hệ thống chưa thiết lập mật khẩu Quản trị viên ban đầu.',
        needsAdminSetup: true,
      });
      return;
    }

    const identifier = normalizeUsername(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!identifier || !password) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' });
      return;
    }

    const envAdminPwd = getEnvAdminPassword();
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

    if (!member || (!member.username && !isPrimaryEnvAdmin)) {
      res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng.' });
      return;
    }

    if (!member.accountActive) {
      res
        .status(403)
        .json({ error: 'Tài khoản này đang bị tạm khóa. Vui lòng liên hệ Admin.' });
      return;
    }

    let valid = false;
    if (isPrimaryEnvAdmin && timingSafeStringEqual(password, envAdminPwd)) {
      valid = true;
    } else if (member.passwordSalt && member.passwordHash) {
      valid = verifyPassword(password, member.passwordSalt, member.passwordHash);
    }

    if (!valid) {
      res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng.' });
      return;
    }

    const token = signToken(member);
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

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.authTokenJti) {
      revokedTokenIds.add(req.authTokenJti);
    }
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

    const member = req.authMember!;
    const envAdminPwd = getEnvAdminPassword();
    if (member.id === 'mem-1' && envAdminPwd.length > 0) {
      res.status(400).json({
        error: 'Mật khẩu Admin đang được quản lý qua biến môi trường ADMIN_PASSWORD.',
      });
      return;
    }

    if (
      !member.passwordSalt ||
      !member.passwordHash ||
      !verifyPassword(currentPassword, member.passwordSalt, member.passwordHash)
    ) {
      res.status(401).json({ error: 'Mật khẩu hiện tại không chính xác.' });
      return;
    }

    const { salt, hash } = hashPassword(newPassword);
    member.passwordSalt = salt;
    member.passwordHash = hash;
    await persistStore(store);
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

    store.members.unshift(newMember);
    await persistStore(store);
    await upsertMemberToSupabaseTeam(newMember);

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
      target.accountActive = true;
    } else if (username) {
      target.username = username;
    }

    if (hasActiveFlag) {
      target.accountActive = req.body.accountActive;
    }

    await persistStore(store);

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
