import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, LayoutDashboard, Lock, ShieldCheck, User } from 'lucide-react';
import { authApi, type AuthSessionResponse, type AuthStatusResponse } from '../../lib/authApi';

interface LoginViewProps {
  authStatus: AuthStatusResponse;
  onAuthenticated: (session: AuthSessionResponse) => void;
}

export function LoginView({ authStatus, onAuthenticated }: LoginViewProps) {
  const isSetupMode = authStatus.needsAdminSetup;

  const [username, setUsername] = useState(
    isSetupMode ? authStatus.defaultAdminUsername || 'admin' : ''
  );
  const [adminName, setAdminName] = useState(authStatus.defaultAdminName || 'Nguyễn Minh Quân');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (isSetupMode) {
      if (password.length < 6) {
        setError('Mật khẩu Quản trị viên phải có ít nhất 6 ký tự.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Mật khẩu xác nhận không khớp.');
        return;
      }
      setLoading(true);
      try {
        const session = await authApi.setupAdmin({
          username: username.trim(),
          password,
          name: adminName.trim() || undefined,
        });
        onAuthenticated(session);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Không thể thiết lập tài khoản Admin.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!username.trim() || !password) {
      setError('Vui lòng nhập tên đăng nhập và mật khẩu.');
      return;
    }

    setLoading(true);
    try {
      const session = await authApi.login(username.trim(), password);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng nhập thất bại.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-slate-200/90 rounded-2xl shadow-sm overflow-hidden">
        {/* Clean Blue Header Strip */}
        <div className="bg-brand-banner px-6 py-6 text-white">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <LayoutDashboard className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">Quản lý phòng</h1>
              <p className="text-xs text-blue-100 mt-0.5">
                {isSetupMode
                  ? 'Thiết lập tài khoản Quản trị viên (Admin) lần đầu'
                  : 'Đăng nhập hệ thống quản lý công việc, tăng ca & tài sản'}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {isSetupMode && (
            <div className="p-3.5 bg-blue-50 border border-blue-200/80 rounded-lg text-xs text-slate-700 leading-relaxed flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-brand shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-slate-900">Khởi tạo Quản trị viên</div>
                <p className="mt-0.5 text-slate-600">
                  Tạo mật khẩu Admin đầu tiên để vào hệ thống và cấp tài khoản đăng nhập cho các nhân
                  viên trong phòng.
                </p>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg"
            >
              {error}
            </div>
          )}

          {isSetupMode && (
            <div>
              <label
                htmlFor="setup-admin-name"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Họ tên Quản trị viên
              </label>
              <input
                id="setup-admin-name"
                type="text"
                required
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
                placeholder="VD: Nguyễn Minh Quân"
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-lg text-slate-900 focus:border-brand focus:outline-none"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="login-username"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              {isSetupMode ? 'Tên đăng nhập Admin *' : 'Tên đăng nhập hoặc Mã NV *'}
            </label>
            <div className="relative">
              <User className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-username"
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={isSetupMode ? 'admin' : 'VD: admin hoặc nv-003'}
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-lg text-slate-900 focus:border-brand focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              {isSetupMode ? 'Mật khẩu mới (tối thiểu 6 ký tự) *' : 'Mật khẩu *'}
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu..."
                className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-200 rounded-lg text-slate-900 focus:border-brand focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {isSetupMode && (
            <div>
              <label
                htmlFor="setup-confirm-password"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Xác nhận mật khẩu *
              </label>
              <div className="relative">
                <KeyRound className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="setup-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Nhập lại mật khẩu..."
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-lg text-slate-900 focus:border-brand focus:outline-none"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            {loading
              ? 'Đang xử lý...'
              : isSetupMode
                ? 'Hoàn tất thiết lập & Đăng nhập'
                : 'Đăng nhập'}
          </button>

          {!isSetupMode && (
            <p className="text-center text-xs text-slate-500 pt-1">
              Tài khoản nhân viên do Quản trị viên cấp trong mục <strong className="text-slate-700">Nhân viên</strong>.
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
