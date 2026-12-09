import React, { startTransition, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Boxes,
  CheckCircle2,
  FileBarChart2,
  HardDrive,
  LayoutDashboard,
  Loader2,
  Menu,
  Plus,
} from 'lucide-react';
import { Sidebar } from './components/layout/Sidebar';
import { Modal } from './components/ui/Primitives';
import { AssetsView } from './components/views/AssetsView';
import { AttendanceView } from './components/views/AttendanceView';
import { InventoryReportView } from './components/views/InventoryReportView';
import { LoginView } from './components/views/LoginView';
import { OvertimeView } from './components/views/OvertimeView';
import { OverviewView } from './components/views/OverviewView';
import { StockMovementsView } from './components/views/StockMovementsView';
import { SuppliesView } from './components/views/SuppliesView';
import { TasksView } from './components/views/TasksView';
import { TeamView } from './components/views/TeamView';
import {
  loadWorkspaceData,
  saveWorkspaceData,
} from './data/seedData';
import {
  authApi,
  type AuthSessionResponse,
  type AuthStatusResponse,
  type CreateMemberPayload,
  type UpdateAccountPayload,
  type UpdateMemberPayload,
} from './lib/authApi';
import { fetchWorkspaceFromSupabase, supabaseSync } from './lib/supabase';
import type {
  Asset,
  AssetSubTab,
  AttendanceRequest,
  NavSection,
  OvertimeRequest,
  StockMovement,
  StockMovementType,
  Supply,
  TaskPeriodType,
  TeamMember,
  TeamTask,
  WorkspaceState,
} from './types/workspace';
import { generateId, getTodayISO } from './utils/formatters';

const SECTION_META: Record<NavSection, { title: string; subtitle: string }> = {
  overview: {
    title: 'Dashboard',
    subtitle: 'Tổng quan công việc, tăng ca, chuyên cần và tài sản của phòng với biểu đồ trực quan',
  },
  tasks: {
    title: 'Quản lý công việc',
    subtitle: 'Tạo đầu mục, chỉ định nhân sự thực hiện và cập nhật hoàn thành theo ngày, tháng, năm',
  },
  overtime: {
    title: 'Đăng ký tăng ca',
    subtitle: 'Đăng ký tăng ca (không cần duyệt), đăng ký nghỉ / đi muộn trên lịch và xuất Excel hôm nay / dài ngày',
  },
  attendance: {
    title: 'Đi muộn / Về sớm',
    subtitle: 'Đăng ký đi muộn, về sớm, nghỉ phép và theo dõi bảng xếp loại chuyên cần A/B/C',
  },
  assets: {
    title: 'Quản lý tài sản',
    subtitle: 'Quản lý quần áo, giày dép, túi, văn phòng phẩm — quét mã QR nhập kho và xuất bàn giao cho các phòng',
  },
  team: {
    title: 'Nhân viên',
    subtitle: 'Thêm, sửa, xóa nhân sự và cấp tài khoản đăng nhập hệ thống cho từng nhân viên',
  },
};

const ASSET_SUB_TABS: {
  id: AssetSubTab;
  label: string;
  icon: typeof HardDrive;
}[] = [
  { id: 'assets', label: 'Quần áo, Giày & Đồ dùng', icon: HardDrive },
  { id: 'supplies', label: 'Kho đồ & Văn phòng phẩm', icon: Boxes },
  { id: 'movements', label: 'Nhập / Xuất & Quét QR', icon: ArrowLeftRight },
  { id: 'reports', label: 'Báo cáo kiểm kê', icon: FileBarChart2 },
];

const NAV_PREF_KEY = 'qlp_ui_nav_v1';
const VALID_SECTIONS: NavSection[] = ['overview', 'tasks', 'overtime', 'attendance', 'assets', 'team'];
const VALID_ASSET_TABS: AssetSubTab[] = ['assets', 'supplies', 'movements', 'reports'];

function loadSavedNavPref(): { section: NavSection; assetSubTab: AssetSubTab } {
  try {
    const raw = window.localStorage.getItem(NAV_PREF_KEY);
    if (!raw) return { section: 'overview', assetSubTab: 'assets' };
    const parsed = JSON.parse(raw) as { section?: string; assetSubTab?: string };
    return {
      section: VALID_SECTIONS.includes(parsed.section as NavSection)
        ? (parsed.section as NavSection)
        : 'overview',
      assetSubTab: VALID_ASSET_TABS.includes(parsed.assetSubTab as AssetSubTab)
        ? (parsed.assetSubTab as AssetSubTab)
        : 'assets',
    };
  } catch {
    return { section: 'overview', assetSubTab: 'assets' };
  }
}

export default function App() {
  const initialNav = useMemo(() => loadSavedNavPref(), []);
  const [data, setData] = useState<WorkspaceState>(() => loadWorkspaceData());
  const [activeSection, setActiveSection] = useState<NavSection>(initialNav.section);
  const [assetSubTab, setAssetSubTab] = useState<AssetSubTab>(initialNav.assetSubTab);
  const [taskPeriodPreset, setTaskPeriodPreset] = useState<'all' | TaskPeriodType>('day');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [preselectedSupplyId, setPreselectedSupplyId] = useState<string | null>(null);
  const [assetCreateTrigger, setAssetCreateTrigger] = useState(0);
  const [taskCreateTrigger, setTaskCreateTrigger] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  // Server-verified Authentication state (Bearer token kept strictly in JS memory;
  // session persistence across page refreshes is handled by HttpOnly cookie)
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<TeamMember | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authLoadError, setAuthLoadError] = useState('');

  // Personal Change Password Modal
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [currPwd, setCurrPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);

  // Always enforce default blue theme
  useEffect(() => {
    document.documentElement.dataset.season = 'blue';
  }, []);

  // Persist pure UI navigation tab preference so refresh stays on the same screen
  useEffect(() => {
    try {
      window.localStorage.setItem(
        NAV_PREF_KEY,
        JSON.stringify({ section: activeSection, assetSubTab })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [activeSection, assetSubTab]);

  const [authReloadKey, setAuthReloadKey] = useState(0);

  // Restore existing HttpOnly session + load auth status in a single fast round-trip
  useEffect(() => {
    let active = true;
    setAuthLoading(true);
    setAuthLoadError('');
    authApi
      .getSession()
      .then((res) => {
        if (!active) return;
        setAuthStatus(res.status);
        if (res.authenticated && res.token && res.user) {
          setAuthToken(res.token);
          setAuthUser(res.user);
          if (Array.isArray(res.members)) {
            setData((prev) => ({
              ...prev,
              members: res.members!,
            }));
          }
        }
        setAuthLoadError('');
      })
      .catch((err) => {
        if (!active) return;
        setAuthLoadError(
          err instanceof Error ? err.message : 'Không thể kết nối máy chủ xác thực.'
        );
      })
      .finally(() => {
        if (!active) return;
        setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authReloadKey]);

  // Sync non-auth workspace data from Supabase if configured (database is source of truth)
  useEffect(() => {
    let active = true;
    fetchWorkspaceFromSupabase().then((remote) => {
      if (!active || !remote) return;
      setData((prev) => ({
        assets: remote.assets ?? [],
        supplies: remote.supplies ?? [],
        movements: remote.movements ?? [],
        maintenance: remote.maintenance ?? [],
        members: prev.members,
        tasks: remote.tasks ?? [],
        overtimeRequests: remote.overtimeRequests ?? [],
        attendanceRequests: remote.attendanceRequests ?? [],
      }));
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    saveWorkspaceData(data);
  }, [data]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const currentUser = useMemo(() => {
    if (!authUser) return null;
    return data.members.find((m) => m.id === authUser.id) ?? authUser;
  }, [data.members, authUser]);

  useEffect(() => {
    if (currentUser && currentUser.accessRole !== 'admin' && activeSection === 'team') {
      setActiveSection('overview');
    }
  }, [currentUser, activeSection]);

  const counts = useMemo(() => {
    const isAdminUser = currentUser?.accessRole === 'admin';
    const visibleTasks = isAdminUser
      ? data.tasks
      : currentUser
        ? data.tasks.filter((t) => t.assigneeId === currentUser.id)
        : [];
    const incompleteTasks = visibleTasks.filter((t) => t.status !== 'Hoàn thành').length;
    const pendingOvertime = data.overtimeRequests.filter((r) => r.status === 'Chờ duyệt').length;
    const pendingAttendance = data.attendanceRequests.filter((r) => r.status === 'Chờ duyệt').length;
    return {
      incompleteTasks,
      pendingOvertime,
      pendingAttendance,
    };
  }, [data, currentUser]);

  function showNotice(message: string) {
    setToast(message);
  }

  function handleAuthenticated(session: AuthSessionResponse) {
    setAuthToken(session.token);
    setAuthUser(session.user);
    setData((prev) => ({
      ...prev,
      members: session.members,
    }));
    setAuthStatus((prev) =>
      prev ? { ...prev, needsAdminSetup: false } : prev
    );
    setActiveSection('overview');
    showNotice(`Xin chào ${session.user.name}`);
  }

  async function handleLogout() {
    const token = authToken;
    setAuthToken(null);
    setAuthUser(null);
    setPwdModalOpen(false);
    try {
      await authApi.logout(token ?? '');
    } catch {
      // Best-effort server logout
    }
    try {
      const status = await authApi.getStatus();
      setAuthStatus(status);
    } catch {
      // Keep previous authStatus
    }
  }

  async function handleChangeOwnPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!authToken) return;
    setPwdError('');
    if (newPwd.length < 6) {
      setPwdError('Mật khẩu mới phải từ 6 ký tự trở lên.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setPwdSaving(true);
    try {
      await authApi.changePassword(authToken, currPwd, newPwd);
      setPwdModalOpen(false);
      setCurrPwd('');
      setNewPwd('');
      setConfirmPwd('');
      showNotice('Đã đổi mật khẩu thành công');
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Không thể đổi mật khẩu.');
    } finally {
      setPwdSaving(false);
    }
  }

  // --- Server-backed Member & Account Handlers ---
  async function handleCreateMember(payload: CreateMemberPayload): Promise<TeamMember> {
    if (!authToken) throw new Error('Phiên đăng nhập không hợp lệ.');
    const res = await authApi.createMember(authToken, payload);
    setData((prev) => ({ ...prev, members: res.members }));
    supabaseSync.upsertMember(res.member);
    showNotice(
      res.member.hasAccount
        ? `Đã thêm nhân viên ${res.member.name} và cấp tài khoản @${res.member.username}`
        : `Đã thêm nhân viên ${res.member.name}`
    );
    return res.member;
  }

  async function handleUpdateMember(
    id: string,
    payload: UpdateMemberPayload
  ): Promise<TeamMember> {
    if (!authToken) throw new Error('Phiên đăng nhập không hợp lệ.');
    const res = await authApi.updateMember(authToken, id, payload);
    setData((prev) => ({ ...prev, members: res.members }));
    if (authUser?.id === res.member.id) {
      setAuthUser(res.member);
    }
    supabaseSync.upsertMember(res.member);
    showNotice(`Đã cập nhật thông tin nhân viên ${res.member.name}`);
    return res.member;
  }

  async function handleUpdateAccount(
    id: string,
    payload: UpdateAccountPayload
  ): Promise<TeamMember> {
    if (!authToken) throw new Error('Phiên đăng nhập không hợp lệ.');
    const res = await authApi.updateAccount(authToken, id, payload);
    setData((prev) => ({ ...prev, members: res.members }));
    if (authUser?.id === res.member.id) {
      setAuthUser(res.member);
    }
    showNotice(
      payload.password
        ? `Đã cấp mật khẩu đăng nhập cho ${res.member.name}`
        : payload.accountActive === false
          ? `Đã khóa tài khoản ${res.member.name}`
          : `Đã cập nhật tài khoản ${res.member.name}`
    );
    return res.member;
  }

  async function handleDeleteMember(id: string): Promise<void> {
    if (!authToken) throw new Error('Phiên đăng nhập không hợp lệ.');
    const res = await authApi.deleteMember(authToken, id);
    setData((prev) => ({ ...prev, members: res.members }));
    supabaseSync.deleteMember(id);
    showNotice('Đã xóa nhân viên và thu hồi tài khoản');
  }

  function handleNavigate(
    section: NavSection,
    subTab?: AssetSubTab,
    taskPeriod?: 'all' | TaskPeriodType
  ) {
    if (section === 'team' && currentUser?.accessRole !== 'admin') {
      return;
    }
    startTransition(() => {
      setActiveSection(section);
      if (section === 'assets' && subTab) {
        setAssetSubTab(subTab);
      }
      if (section === 'tasks' && taskPeriod) {
        setTaskPeriodPreset(taskPeriod);
      }
    });
  }

  // --- Workspace CRUD Handlers ---
  function handleSaveAsset(asset: Asset) {
    setData((prev) => {
      const exists = prev.assets.some((a) => a.id === asset.id);
      return {
        ...prev,
        assets: exists
          ? prev.assets.map((a) => (a.id === asset.id ? asset : a))
          : [asset, ...prev.assets],
      };
    });
    supabaseSync.upsertAsset(asset);
    showNotice(`Đã lưu tài sản ${asset.code}`);
  }

  function handleDeleteAsset(id: string) {
    setData((prev) => ({
      ...prev,
      assets: prev.assets.filter((a) => a.id !== id),
    }));
    supabaseSync.deleteAsset(id);
    showNotice('Đã xóa tài sản khỏi danh sách');
  }

  function handleSaveSupply(supply: Supply) {
    setData((prev) => {
      const exists = prev.supplies.some((s) => s.id === supply.id);
      return {
        ...prev,
        supplies: exists
          ? prev.supplies.map((s) => (s.id === supply.id ? supply : s))
          : [supply, ...prev.supplies],
      };
    });
    supabaseSync.upsertSupply(supply);
    showNotice(`Đã lưu vật tư ${supply.code}`);
  }

  function handleDeleteSupply(id: string) {
    setData((prev) => ({
      ...prev,
      supplies: prev.supplies.filter((s) => s.id !== id),
    }));
    supabaseSync.deleteSupply(id);
    showNotice('Đã xóa mã vật tư');
  }

  function handleRecordMovement(payload: {
    itemKey: string;
    type: StockMovementType;
    quantity: number;
    department: string;
    handledById: string;
    reason: string;
    date: string;
  }): string | null {
    const isAsset = payload.itemKey.startsWith('asset:');
    const rawId = payload.itemKey.includes(':')
      ? payload.itemKey.split(':').slice(1).join(':')
      : payload.itemKey;

    const qty = Number(payload.quantity);
    if (Number.isNaN(qty) || (payload.type !== 'Điều chỉnh kiểm kê' && qty <= 0)) {
      return 'Số lượng phải lớn hơn 0.';
    }
    if (payload.type === 'Điều chỉnh kiểm kê' && qty < 0) {
      return 'Số tồn thực tế không thể nhỏ hơn 0.';
    }

    const prefix =
      payload.type === 'Nhập kho' ? 'PN' : payload.type === 'Xuất sử dụng' ? 'PX' : 'KK';
    const seq = String(data.movements.length + 1).padStart(3, '0');
    const voucherCode = `${prefix}-${new Date().getFullYear()}-${seq}`;

    if (isAsset) {
      const asset = data.assets.find((a) => a.id === rawId);
      if (!asset) return 'Không tìm thấy vật phẩm đã chọn.';
      const currentQty = typeof asset.quantity === 'number' ? Math.max(0, asset.quantity) : 1;
      const unit = asset.category.toLowerCase().includes('giày') ? 'Đôi' : 'Cái';

      let nextStock = currentQty;
      if (payload.type === 'Nhập kho') {
        nextStock = currentQty + qty;
      } else if (payload.type === 'Xuất sử dụng') {
        if (qty > currentQty) {
          return `Tồn kho hiện chỉ còn ${currentQty} ${unit}, không đủ để xuất ${qty} ${unit}.`;
        }
        nextStock = currentQty - qty;
      } else {
        nextStock = qty;
      }

      const movement: StockMovement = {
        id: generateId('mov'),
        voucherCode,
        supplyId: asset.id,
        supplyCode: asset.code,
        supplyName: asset.name,
        unit,
        type: payload.type,
        quantity: qty,
        stockAfter: nextStock,
        department: payload.department,
        handledById: payload.handledById,
        reason: payload.reason,
        date: payload.date,
      };

      const updatedAsset: Asset = {
        ...asset,
        quantity: nextStock,
        updatedAt: payload.date || getTodayISO(),
      };

      setData((prev) => ({
        ...prev,
        assets: prev.assets.map((a) => (a.id === asset.id ? updatedAsset : a)),
        movements: [movement, ...prev.movements],
      }));

      supabaseSync.upsertAsset(updatedAsset);
      supabaseSync.insertMovement(movement);
      showNotice(`Đã lập phiếu ${voucherCode} (${payload.type})`);
      return null;
    }

    const supply = data.supplies.find((s) => s.id === rawId);
    if (!supply) return 'Không tìm thấy vật phẩm đã chọn.';

    let nextStock = supply.quantity;
    if (payload.type === 'Nhập kho') {
      nextStock = supply.quantity + qty;
    } else if (payload.type === 'Xuất sử dụng') {
      if (qty > supply.quantity) {
        return `Tồn kho hiện chỉ còn ${supply.quantity} ${supply.unit}, không đủ để xuất ${qty} ${supply.unit}.`;
      }
      nextStock = supply.quantity - qty;
    } else {
      nextStock = qty;
    }

    const movement: StockMovement = {
      id: generateId('mov'),
      voucherCode,
      supplyId: supply.id,
      supplyCode: supply.code,
      supplyName: supply.name,
      unit: supply.unit,
      type: payload.type,
      quantity: qty,
      stockAfter: nextStock,
      department: payload.department,
      handledById: payload.handledById,
      reason: payload.reason,
      date: payload.date,
    };

    const updatedSupply: Supply = {
      ...supply,
      quantity: nextStock,
      updatedAt: payload.date || getTodayISO(),
    };

    setData((prev) => ({
      ...prev,
      supplies: prev.supplies.map((s) => (s.id === supply.id ? updatedSupply : s)),
      movements: [movement, ...prev.movements],
    }));

    supabaseSync.upsertSupply(updatedSupply);
    supabaseSync.insertMovement(movement);
    showNotice(`Đã lập phiếu ${voucherCode} (${payload.type})`);
    return null;
  }

  function handleSaveOvertime(req: OvertimeRequest) {
    setData((prev) => {
      const exists = prev.overtimeRequests.some((r) => r.id === req.id);
      return {
        ...prev,
        overtimeRequests: exists
          ? prev.overtimeRequests.map((r) => (r.id === req.id ? req : r))
          : [req, ...prev.overtimeRequests],
      };
    });
    supabaseSync.upsertOvertime(req);
    showNotice('Đã ghi nhận đăng ký tăng ca');
  }

  function handleDeleteOvertime(id: string) {
    setData((prev) => ({
      ...prev,
      overtimeRequests: prev.overtimeRequests.filter((r) => r.id !== id),
    }));
    supabaseSync.deleteOvertime(id);
    showNotice('Đã xóa đơn đăng ký tăng ca');
  }

  function handleSaveAttendance(req: AttendanceRequest) {
    setData((prev) => {
      const exists = prev.attendanceRequests.some((r) => r.id === req.id);
      return {
        ...prev,
        attendanceRequests: exists
          ? prev.attendanceRequests.map((r) => (r.id === req.id ? req : r))
          : [req, ...prev.attendanceRequests],
      };
    });
    supabaseSync.upsertAttendance(req);
    showNotice(`Đã cập nhật đơn ${req.requestType.toLowerCase()} (${req.status})`);
  }

  function handleDeleteAttendance(id: string) {
    setData((prev) => ({
      ...prev,
      attendanceRequests: prev.attendanceRequests.filter((r) => r.id !== id),
    }));
    supabaseSync.deleteAttendance(id);
    showNotice('Đã xóa đơn xin phép');
  }

  function handleSaveTask(task: TeamTask, customNotice?: string) {
    setData((prev) => {
      const exists = prev.tasks.some((t) => t.id === task.id);
      return {
        ...prev,
        tasks: exists
          ? prev.tasks.map((t) => (t.id === task.id ? task : t))
          : [task, ...prev.tasks],
      };
    });
    supabaseSync.upsertTask(task);
    showNotice(customNotice ?? `Đã lưu công việc "${task.title}"`);
  }

  function handleDeleteTask(id: string) {
    if (currentUser?.accessRole !== 'admin') return;
    setData((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== id),
    }));
    supabaseSync.deleteTask(id);
    showNotice('Đã xóa đầu việc');
  }

  function handleToggleSupplyCondition(supply: Supply) {
    const updated: Supply = {
      ...supply,
      condition: supply.condition === 'Hoạt động tốt' ? 'Hư hỏng' : 'Hoạt động tốt',
      updatedAt: getTodayISO(),
    };
    handleSaveSupply(updated);
  }

  function handleToggleAssetCondition(asset: Asset) {
    const isDamaged = asset.status === 'Hư hỏng';
    const updated: Asset = {
      ...asset,
      status: isDamaged ? 'Đang sử dụng' : 'Hư hỏng',
      updatedAt: getTodayISO(),
    };
    handleSaveAsset(updated);
  }

  // --- Auth Gate ---
  if (!authToken || !currentUser) {
    if (authLoading || !authStatus) {
      return (
        <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
          <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs px-7 py-7 max-w-sm w-full text-center space-y-4">
            <div className="mx-auto h-11 w-11 rounded-xl bg-brand text-white flex items-center justify-center shadow-xs">
              <LayoutDashboard className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-bold tracking-tight text-slate-900">
                Quản lý phòng
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                {authLoadError || 'Đang khôi phục phiên làm việc...'}
              </p>
            </div>
            {!authLoadError ? (
              <div className="flex justify-center pt-1">
                <Loader2 className="h-5 w-5 text-brand animate-spin" />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthReloadKey((k) => k + 1)}
                className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
              >
                Thử kết nối lại
              </button>
            )}
          </div>
        </div>
      );
    }
    return <LoginView onAuthenticated={handleAuthenticated} />;
  }

  const meta = SECTION_META[activeSection];

  return (
    <div className="min-h-screen flex bg-canvas text-slate-900 transition-colors duration-200">
      <Sidebar
        activeSection={activeSection}
        onSelect={(section) => {
          if (section === 'team' && currentUser.accessRole !== 'admin') return;
          startTransition(() => {
            setActiveSection(section);
            if (section === 'tasks') {
              setTaskPeriodPreset('day');
            }
          });
        }}
        currentUser={currentUser}
        onOpenChangePassword={() => {
          setCurrPwd('');
          setNewPwd('');
          setConfirmPwd('');
          setPwdError('');
          setPwdModalOpen(true);
        }}
        onLogout={handleLogout}
        counts={counts}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Single-Row Top Header */}
        <header className="sticky top-0 z-20 h-14 bg-white/95 backdrop-blur-xs border-b border-slate-200/80 px-4 sm:px-6 flex items-center justify-between gap-4 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Mở menu điều hướng"
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 whitespace-nowrap hidden sm:inline">
                Quản lý phòng
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 truncate">{meta.title}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeSection === 'overview' && (
              <button
                type="button"
                onClick={() => handleNavigate('tasks', undefined, 'day')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Thêm công việc</span>
              </button>
            )}
            {activeSection === 'tasks' && (
              <button
                type="button"
                onClick={() => setTaskCreateTrigger((c) => c + 1)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tạo công việc</span>
              </button>
            )}
            {activeSection === 'assets' && assetSubTab === 'assets' && (
              <button
                type="button"
                onClick={() => setAssetCreateTrigger((c) => c + 1)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Thêm tài sản</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeSection !== 'overview' && (
            <div className="mb-5">
              <p className="text-xs text-slate-500">{meta.subtitle}</p>
            </div>
          )}

          {activeSection === 'overview' && (
            <OverviewView
              data={data}
              currentUser={currentUser}
              onNavigate={handleNavigate}
            />
          )}

          {activeSection === 'tasks' && (
            <TasksView
              tasks={data.tasks}
              members={data.members}
              currentUser={currentUser}
              initialPeriod={taskPeriodPreset}
              externalCreateTrigger={taskCreateTrigger}
              onSaveTask={handleSaveTask}
              onDeleteTask={handleDeleteTask}
            />
          )}

          {activeSection === 'overtime' && (
            <OvertimeView
              requests={data.overtimeRequests}
              attendanceRequests={data.attendanceRequests}
              members={data.members}
              currentUser={currentUser}
              chartPrimaryColor="#2563EB"
              onSaveRequest={handleSaveOvertime}
              onDeleteRequest={handleDeleteOvertime}
              onSaveAttendance={handleSaveAttendance}
              onDeleteAttendance={handleDeleteAttendance}
            />
          )}

          {activeSection === 'attendance' && (
            <AttendanceView
              requests={data.attendanceRequests}
              members={data.members}
              currentUser={currentUser}
              onSaveRequest={handleSaveAttendance}
              onDeleteRequest={handleDeleteAttendance}
            />
          )}

          {activeSection === 'assets' && (
            <div className="space-y-5">
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200/90 rounded-lg print:hidden">
                {ASSET_SUB_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const active = assetSubTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setAssetSubTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-brand text-white'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {assetSubTab === 'assets' && (
                <AssetsView
                  assets={data.assets}
                  onSaveAsset={handleSaveAsset}
                  onDeleteAsset={handleDeleteAsset}
                  onOpenStockAction={(itemKey) => {
                    setPreselectedSupplyId(itemKey);
                    setAssetSubTab('movements');
                  }}
                  externalCreateTrigger={assetCreateTrigger}
                />
              )}

              {assetSubTab === 'supplies' && (
                <SuppliesView
                  supplies={data.supplies}
                  onSaveSupply={handleSaveSupply}
                  onDeleteSupply={handleDeleteSupply}
                  onOpenStockAction={(itemKey) => {
                    setPreselectedSupplyId(itemKey);
                    setAssetSubTab('movements');
                  }}
                />
              )}

              {assetSubTab === 'movements' && (
                <StockMovementsView
                  movements={data.movements}
                  supplies={data.supplies}
                  assets={data.assets}
                  members={data.members}
                  onRecordMovement={handleRecordMovement}
                  preselectedItemKey={preselectedSupplyId}
                  onClearPreselected={() => setPreselectedSupplyId(null)}
                />
              )}

              {assetSubTab === 'reports' && (
                <InventoryReportView
                  supplies={data.supplies}
                  assets={data.assets}
                  onToggleSupplyCondition={handleToggleSupplyCondition}
                  onToggleAssetCondition={handleToggleAssetCondition}
                />
              )}
            </div>
          )}

          {activeSection === 'team' && currentUser.accessRole === 'admin' && (
            <TeamView
              members={data.members}
              currentUser={currentUser}
              onCreateMember={handleCreateMember}
              onUpdateMember={handleUpdateMember}
              onUpdateAccount={handleUpdateAccount}
              onDeleteMember={handleDeleteMember}
            />
          )}
        </main>
      </div>

      {/* Personal Change Password Modal */}
      <Modal
        open={pwdModalOpen}
        onClose={() => setPwdModalOpen(false)}
        title="Đổi mật khẩu tài khoản"
        subtitle={`${currentUser.name}${currentUser.username ? ` (@${currentUser.username})` : ''}`}
        maxWidthClass="max-w-md"
        closeOnBackdropClick={false}
      >
        <form onSubmit={handleChangeOwnPassword} className="space-y-4">
          {pwdError && (
            <div className="p-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">
              {pwdError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Mật khẩu hiện tại *
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={currPwd}
              onChange={(e) => setCurrPwd(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-brand focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Mật khẩu mới (tối thiểu 6 ký tự) *
            </label>
            <input
              type="password"
              required
              autoComplete="new-password"
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-brand focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Xác nhận mật khẩu mới *
            </label>
            <input
              type="password"
              required
              autoComplete="new-password"
              value={confirmPwd}
              onChange={(e) => setConfirmPwd(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-brand focus:outline-none"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setPwdModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={pwdSaving}
              className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-md cursor-pointer"
            >
              {pwdSaving ? 'Đang lưu...' : 'Đổi mật khẩu'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Transient Confirmation Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 text-white text-xs font-medium rounded-lg shadow-lg print:hidden"
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
