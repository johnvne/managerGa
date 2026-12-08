import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  Unlock,
} from 'lucide-react';
import type { CreateMemberPayload, UpdateAccountPayload, UpdateMemberPayload } from '../../lib/authApi';
import type {
  MemberAccessRole,
  MemberShift,
  MemberStatus,
  TeamMember,
} from '../../types/workspace';
import { Avatar, EmptyState, Modal, StatusText } from '../ui/Primitives';

interface TeamViewProps {
  members: TeamMember[];
  currentUser: TeamMember;
  onCreateMember: (payload: CreateMemberPayload) => Promise<TeamMember>;
  onUpdateMember: (id: string, payload: UpdateMemberPayload) => Promise<TeamMember>;
  onUpdateAccount: (id: string, payload: UpdateAccountPayload) => Promise<TeamMember>;
  onDeleteMember: (id: string) => Promise<void>;
}

const MEMBER_STATUSES: MemberStatus[] = ['Đang làm việc', 'Đang công tác', 'Nghỉ phép'];

function generateRandomPassword(length = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#';
  const bytes = new Uint8Array(length);
  window.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function suggestUsername(employeeCode: string, name: string): string {
  const cleanName = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (cleanName.length >= 2) {
    const last = cleanName[cleanName.length - 1];
    const initials = cleanName
      .slice(0, -1)
      .map((part) => part[0])
      .join('');
    const candidate = `${last}.${initials}`.replace(/[^a-z0-9._-]/g, '');
    if (candidate.length >= 3) return candidate;
  }
  return employeeCode.toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'nhanvien';
}

export function TeamView({
  members,
  currentUser,
  onCreateMember,
  onUpdateMember,
  onUpdateAccount,
  onDeleteMember,
}: TeamViewProps) {
  const isAdmin = currentUser.accessRole === 'admin';
  const [search, setSearch] = useState('');

  // Add / Edit Member Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [employeeCode, setEmployeeCode] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [accessRole, setAccessRole] = useState<MemberAccessRole>('user');
  const [unit, setUnit] = useState('Tổ Kỹ thuật & Bảo trì');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [shift, setShift] = useState<MemberShift>('Hành chính');
  const [status, setStatus] = useState<MemberStatus>('Đang làm việc');

  // Optional account creation during "Thêm nhân viên"
  const [createAccountNow, setCreateAccountNow] = useState(true);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Account Provision / Reset Password Modal
  const [accountTarget, setAccountTarget] = useState<TeamMember | null>(null);
  const [accUsername, setAccUsername] = useState('');
  const [accPassword, setAccPassword] = useState('');
  const [accError, setAccError] = useState('');
  const [accSubmitting, setAccSubmitting] = useState(false);

  // One-time Issued Credentials Confirmation Modal (never persisted in plaintext)
  const [issuedCreds, setIssuedCreds] = useState<{
    name: string;
    employeeCode: string;
    username: string;
    password: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  // Delete Confirm Modal
  const [deleteTarget, setDeleteTarget] = useState<TeamMember | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.employeeCode.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q) ||
        m.unit.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        (m.username?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [members, search]);

  const stats = useMemo(() => {
    const total = members.length;
    const withAccount = members.filter((m) => m.hasAccount).length;
    const admins = members.filter((m) => m.accessRole === 'admin').length;
    const locked = members.filter((m) => m.hasAccount && m.accountActive === false).length;
    return { total, withAccount, admins, locked };
  }, [members]);

  function openCreateModal() {
    const nextCode = `NV-${String(members.length + 1).padStart(3, '0')}`;
    setEditingId(null);
    setFormError('');
    setEmployeeCode(nextCode);
    setName('');
    setRole('');
    setAccessRole('user');
    setUnit('Tổ Kỹ thuật & Bảo trì');
    setEmail('');
    setPhone('');
    setShift('Hành chính');
    setStatus('Đang làm việc');
    setCreateAccountNow(true);
    setNewUsername(nextCode.toLowerCase());
    setNewPassword(generateRandomPassword());
    setModalOpen(true);
  }

  function openEditModal(m: TeamMember) {
    setEditingId(m.id);
    setFormError('');
    setEmployeeCode(m.employeeCode);
    setName(m.name);
    setRole(m.role);
    setAccessRole(m.accessRole);
    setUnit(m.unit);
    setEmail(m.email);
    setPhone(m.phone);
    setShift(m.shift);
    setStatus(m.status);
    setCreateAccountNow(false);
    setNewUsername('');
    setNewPassword('');
    setModalOpen(true);
  }

  function openAccountModal(m: TeamMember) {
    setAccountTarget(m);
    setAccUsername(m.username || suggestUsername(m.employeeCode, m.name));
    setAccPassword(m.hasAccount ? '' : generateRandomPassword());
    setAccError('');
  }

  async function handleMemberSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!name.trim() || !employeeCode.trim()) {
      setFormError('Vui lòng nhập đầy đủ Mã nhân viên và Họ tên.');
      return;
    }

    setSubmitting(true);
    try {
      if (editingId) {
        await onUpdateMember(editingId, {
          employeeCode: employeeCode.trim(),
          name: name.trim(),
          role: role.trim() || 'Nhân viên phòng',
          accessRole,
          unit: unit.trim(),
          email: email.trim(),
          phone: phone.trim(),
          shift,
          status,
        });
        setModalOpen(false);
      } else {
        const shouldIssue = createAccountNow;
        if (shouldIssue) {
          if (!newUsername.trim() || newPassword.length < 6) {
            setFormError('Vui lòng nhập tên đăng nhập và mật khẩu tối thiểu 6 ký tự.');
            setSubmitting(false);
            return;
          }
        }
        const created = await onCreateMember({
          employeeCode: employeeCode.trim(),
          name: name.trim(),
          role: role.trim() || 'Nhân viên phòng',
          accessRole,
          unit: unit.trim(),
          email: email.trim(),
          phone: phone.trim(),
          shift,
          status,
          username: shouldIssue ? newUsername.trim().toLowerCase() : undefined,
          password: shouldIssue ? newPassword : undefined,
        });
        setModalOpen(false);
        if (shouldIssue && created.username) {
          setCopied(false);
          setIssuedCreds({
            name: created.name,
            employeeCode: created.employeeCode,
            username: created.username,
            password: newPassword,
          });
        }
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể lưu thông tin nhân viên.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAccountSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!accountTarget) return;
    setAccError('');

    if (!accUsername.trim()) {
      setAccError('Vui lòng nhập tên đăng nhập.');
      return;
    }
    if (accPassword && accPassword.length < 6) {
      setAccError('Mật khẩu phải có ít nhất 6 ký tự.');
      return;
    }
    if (!accountTarget.hasAccount && !accPassword) {
      setAccError('Vui lòng nhập mật khẩu ban đầu cho nhân viên.');
      return;
    }

    setAccSubmitting(true);
    try {
      const updated = await onUpdateAccount(accountTarget.id, {
        username: accUsername.trim().toLowerCase(),
        password: accPassword || undefined,
        accountActive: true,
      });
      const plainPass = accPassword;
      setAccountTarget(null);
      if (plainPass && updated.username) {
        setCopied(false);
        setIssuedCreds({
          name: updated.name,
          employeeCode: updated.employeeCode,
          username: updated.username,
          password: plainPass,
        });
      }
    } catch (err) {
      setAccError(err instanceof Error ? err.message : 'Không thể cập nhật tài khoản.');
    } finally {
      setAccSubmitting(false);
    }
  }

  async function handleToggleLock(m: TeamMember) {
    try {
      await onUpdateAccount(m.id, { accountActive: m.accountActive === false });
    } catch {
      // Error toast handled by parent
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteError('');
    setDeleting(true);
    try {
      await onDeleteMember(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Không thể xóa nhân viên.');
    } finally {
      setDeleting(false);
    }
  }

  function handleCopyCredentials() {
    if (!issuedCreds) return;
    const text = `Tài khoản đăng nhập Quản lý phòng\nNhân viên: ${issuedCreds.name} (${issuedCreds.employeeCode})\nTên đăng nhập: ${issuedCreds.username}\nMật khẩu: ${issuedCreds.password}`;
    navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => {});
  }

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/90 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Tổng số nhân viên</div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {stats.total} người
          </div>
          <div className="mt-1 text-xs text-slate-500">Danh sách nhân sự hiện tại trong phòng</div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Đã cấp tài khoản đăng nhập</div>
          <div className="mt-2 text-2xl font-semibold text-brand font-mono tabular-nums">
            {stats.withAccount}/{stats.total}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {stats.total - stats.withAccount} nhân viên chưa có tài khoản
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Quản trị viên (Admin)</div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {stats.admins} người
          </div>
          <div className="mt-1 text-xs text-slate-500">Quyền quản lý nhân sự & cấp tài khoản</div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Tài khoản tạm khóa</div>
          <div className="mt-2 text-2xl font-semibold text-amber-700 font-mono tabular-nums">
            {stats.locked} tài khoản
          </div>
          <div className="mt-1 text-xs text-slate-500">Không thể đăng nhập cho tới khi mở lại</div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm họ tên, mã NV, tên đăng nhập, chức vụ..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-brand focus:outline-none"
          />
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Thêm nhân viên</span>
          </button>
        )}
      </div>

      {/* Employee Directory Table */}
      <div className="bg-white border border-slate-200/90 rounded-xl overflow-hidden">
        {filteredMembers.length === 0 ? (
          <EmptyState
            title="Không tìm thấy nhân viên"
            description="Thay đổi từ khóa tìm kiếm hoặc thêm nhân viên mới vào phòng."
            actionLabel={isAdmin ? 'Thêm nhân viên' : undefined}
            onAction={isAdmin ? openCreateModal : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap w-12">STT</th>
                  <th className="py-3 px-4 whitespace-nowrap">Nhân viên</th>
                  <th className="py-3 px-4 whitespace-nowrap">Tài khoản đăng nhập</th>
                  <th className="py-3 px-4 whitespace-nowrap">Quyền hệ thống</th>
                  <th className="py-3 px-4 whitespace-nowrap">Trạng thái</th>
                  {isAdmin && <th className="py-3 px-4 text-right whitespace-nowrap">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredMembers.map((m, idx) => {
                  const isSelf = m.id === currentUser.id;
                  const isLocked = m.hasAccount && m.accountActive === false;

                  return (
                    <tr key={m.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-400">
                        {idx + 1}.
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <Avatar name={m.name} src={m.avatar} size="md" />
                          <div>
                            <div className="font-semibold text-slate-900">
                              {m.name}
                              {isSelf && (
                                <span className="ml-1.5 text-xs font-medium text-brand">(Bạn)</span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500">
                              <span className="font-mono">{m.employeeCode}</span>
                              <span aria-hidden="true"> · </span>
                              <span>{m.role}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        {m.hasAccount && m.username ? (
                          <div>
                            <div className="font-mono font-semibold text-slate-900">
                              @{m.username}
                            </div>
                            <div className="mt-0.5">
                              <StatusText
                                label={isLocked ? 'Tài khoản bị khóa' : 'Đang hoạt động'}
                                tone={isLocked ? 'danger' : 'success'}
                              />
                            </div>
                          </div>
                        ) : (
                          <StatusText label="Chưa cấp tài khoản" tone="neutral" />
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <div className="font-medium text-slate-800 inline-flex items-center gap-1">
                          {m.accessRole === 'admin' && <Shield className="h-3.5 w-3.5 text-brand" />}
                          <span>
                            {m.accessRole === 'admin' ? 'Quản trị viên (Admin)' : 'Nhân viên (User)'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusText
                          label={m.status}
                          tone={
                            m.status === 'Đang làm việc'
                              ? 'success'
                              : m.status === 'Đang công tác'
                                ? 'info'
                                : 'neutral'
                          }
                        />
                      </td>
                      {isAdmin && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openAccountModal(m)}
                              title={m.hasAccount ? 'Cấp lại mật khẩu / Sửa TK' : 'Cấp tài khoản đăng nhập'}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-brand bg-brand-soft hover:bg-brand-soft-hover rounded-md transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              <span>{m.hasAccount ? 'Đổi MK' : 'Cấp TK'}</span>
                            </button>
                            {m.hasAccount && !isSelf && (
                              <button
                                type="button"
                                onClick={() => handleToggleLock(m)}
                                aria-label={isLocked ? `Mở khóa ${m.name}` : `Khóa tài khoản ${m.name}`}
                                title={isLocked ? 'Mở khóa tài khoản' : 'Khóa tài khoản'}
                                className="p-1.5 text-slate-500 hover:text-amber-700 hover:bg-amber-50 rounded-md transition-colors cursor-pointer"
                              >
                                {isLocked ? (
                                  <Unlock className="h-4 w-4" />
                                ) : (
                                  <Lock className="h-4 w-4" />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(m)}
                              aria-label={`Sửa ${m.name}`}
                              title="Sửa thông tin"
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            {!isSelf && members.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteError('');
                                  setDeleteTarget(m);
                                }}
                                aria-label={`Xóa ${m.name}`}
                                title="Xóa nhân viên"
                                className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Employee Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Cập nhật hồ sơ nhân viên' : 'Thêm nhân viên mới'}
      >
        <form onSubmit={handleMemberSubmit} className="space-y-4">
          {formError && (
            <div className="p-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mã NV *</label>
              <input
                type="text"
                required
                value={employeeCode}
                onChange={(e) => setEmployeeCode(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Họ và tên *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => {
                  const val = e.target.value;
                  setName(val);
                  if (!editingId && createAccountNow) {
                    setNewUsername(suggestUsername(employeeCode, val));
                  }
                }}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Chức vụ</label>
              <input
                type="text"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="VD: Kỹ sư Vận hành"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Quyền hệ thống
              </label>
              <select
                value={accessRole}
                onChange={(e) => setAccessRole(e.target.value as MemberAccessRole)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
              >
                <option value="user">Nhân viên (User)</option>
                <option value="admin">Quản trị viên (Admin)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Số điện thoại</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Trạng thái</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as MemberStatus)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
              >
                {MEMBER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Account Provisioning Section (only on Create) */}
          {!editingId && (
            <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-lg space-y-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={createAccountNow}
                  onChange={(e) => setCreateAccountNow(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Cấp tài khoản đăng nhập hệ thống ngay cho nhân viên này</span>
              </label>

              {createAccountNow && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Tên đăng nhập *
                    </label>
                    <input
                      type="text"
                      required={createAccountNow}
                      value={newUsername}
                      onChange={(e) => setNewUsername(e.target.value)}
                      placeholder="VD: duc.lh"
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-medium text-slate-700">Mật khẩu ban đầu *</label>
                      <button
                        type="button"
                        onClick={() => setNewPassword(generateRandomPassword())}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-brand hover:underline cursor-pointer"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Tạo ngẫu nhiên</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      required={createAccountNow}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Tối thiểu 6 ký tự"
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-md cursor-pointer"
            >
              {submitting ? 'Đang lưu...' : editingId ? 'Lưu cập nhật' : 'Thêm nhân viên'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Provision / Reset Employee Account Modal */}
      <Modal
        open={Boolean(accountTarget)}
        onClose={() => setAccountTarget(null)}
        title={
          accountTarget?.hasAccount
            ? 'Cấp lại mật khẩu / Cập nhật tài khoản'
            : 'Cấp tài khoản đăng nhập hệ thống'
        }
        subtitle={
          accountTarget ? `${accountTarget.name} (${accountTarget.employeeCode})` : undefined
        }
        maxWidthClass="max-w-md"
        closeOnBackdropClick={false}
      >
        {accountTarget && (
          <form onSubmit={handleAccountSubmit} className="space-y-4">
            {accError && (
              <div className="p-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">
                {accError}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tên đăng nhập *
              </label>
              <input
                type="text"
                required
                value={accUsername}
                onChange={(e) => setAccUsername(e.target.value)}
                placeholder="VD: duc.lh"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                3–32 ký tự: chữ thường, số, dấu chấm (.), gạch dưới (_) hoặc gạch ngang (-).
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700">
                  Mật khẩu mới (tối thiểu 6 ký tự) *
                </label>
                <button
                  type="button"
                  onClick={() => setAccPassword(generateRandomPassword())}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-brand hover:underline cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Tạo mật khẩu mới</span>
                </button>
              </div>
              <input
                type="text"
                required={!accountTarget.hasAccount}
                value={accPassword}
                onChange={(e) => setAccPassword(e.target.value)}
                placeholder="Nhập mật khẩu cấp cho nhân viên..."
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setAccountTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={accSubmitting}
                className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-md cursor-pointer"
              >
                {accSubmitting ? 'Đang cấp...' : 'Lưu & Cấp tài khoản'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* One-time Copyable Issued Credentials Modal */}
      <Modal
        open={Boolean(issuedCreds)}
        onClose={() => setIssuedCreds(null)}
        title="Đã cấp tài khoản đăng nhập"
        subtitle="Gửi thông tin bên dưới cho nhân viên (mật khẩu chỉ hiển thị 1 lần để bảo mật)"
        maxWidthClass="max-w-md"
        closeOnBackdropClick={false}
      >
        {issuedCreds && (
          <div className="space-y-4">
            <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-xl space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Nhân viên:</span>
                <span className="font-semibold text-slate-900">
                  {issuedCreds.name} ({issuedCreds.employeeCode})
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Tên đăng nhập:</span>
                <span className="font-mono font-semibold text-brand">{issuedCreds.username}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Mật khẩu:</span>
                <span className="font-mono font-semibold text-slate-900">
                  {issuedCreds.password}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={handleCopyCredentials}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-brand bg-brand-soft hover:bg-brand-soft-hover rounded-lg cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Đã sao chép' : 'Sao chép thông tin'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIssuedCreds(null)}
                className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
              >
                Đã xong
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Confirm Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Xóa nhân viên"
        maxWidthClass="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            {deleteError && (
              <div className="p-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">
                {deleteError}
              </div>
            )}
            <p className="text-sm text-slate-600">
              Xác nhận xóa nhân viên{' '}
              <span className="font-semibold text-slate-900">{deleteTarget.name}</span> cùng tài
              khoản đăng nhập khỏi hệ thống?
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-60 rounded-md cursor-pointer"
              >
                {deleting ? 'Đang xóa...' : 'Xóa nhân viên'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
