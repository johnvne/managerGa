import React from 'react';
import {
  CalendarClock,
  CheckSquare,
  Clock,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Users,
  X,
} from 'lucide-react';
import type { NavSection, TeamMember } from '../../types/workspace';
import { Avatar } from '../ui/Primitives';

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  currentUser: TeamMember;
  onOpenChangePassword: () => void;
  onLogout: () => void;
  counts: {
    incompleteTasks: number;
    pendingOvertime: number;
    pendingAttendance: number;
  };
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeSection,
  onSelect,
  currentUser,
  onOpenChangePassword,
  onLogout,
  counts,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const isAdmin = currentUser.accessRole === 'admin';

  const navItems: {
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    meta?: string;
    alert?: boolean;
  }[] = [
    {
      id: 'overview',
      label: 'Dashboard',
      icon: LayoutDashboard,
    },
    {
      id: 'tasks',
      label: 'Quản lý công việc',
      icon: CheckSquare,
      meta: counts.incompleteTasks > 0 ? String(counts.incompleteTasks) : undefined,
      alert: counts.incompleteTasks > 0,
    },
    {
      id: 'overtime',
      label: 'Đăng ký tăng ca',
      icon: Clock,
      meta: isAdmin && counts.pendingOvertime > 0 ? String(counts.pendingOvertime) : undefined,
      alert: isAdmin && counts.pendingOvertime > 0,
    },
    {
      id: 'attendance',
      label: 'Đi muộn / Về sớm',
      icon: CalendarClock,
      meta: isAdmin && counts.pendingAttendance > 0 ? String(counts.pendingAttendance) : undefined,
      alert: isAdmin && counts.pendingAttendance > 0,
    },
    {
      id: 'assets',
      label: 'Quản lý tài sản',
      icon: HardDrive,
    },
    ...(isAdmin
      ? [
          {
            id: 'team' as NavSection,
            label: 'Nhân viên',
            icon: Users,
          },
        ]
      : []),
  ];

  const handleSelect = (id: NavSection) => {
    onSelect(id);
    onCloseMobile();
  };

  const content = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200/90 w-64 shrink-0 print:hidden">
      {/* Brand Lockup */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200/80 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-brand text-white flex items-center justify-center shrink-0">
            <LayoutDashboard className="h-4 w-4" />
          </div>
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap truncate">
            Quản lý phòng
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Đóng thanh điều hướng"
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Authenticated Account Card */}
      <div className="px-4 py-3.5 border-b border-slate-100 space-y-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar name={currentUser.name} src={currentUser.avatar} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-slate-900 truncate">{currentUser.name}</div>
            <div className="text-[11px] text-slate-500 truncate">
              {isAdmin ? 'Admin' : 'Nhân viên'}
              {currentUser.username ? ` · @${currentUser.username}` : ''}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onOpenChangePassword();
            }}
            className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200/80 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <KeyRound className="h-3 w-3 shrink-0" />
            <span>Đổi MK</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onLogout();
            }}
            className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium text-rose-700 bg-rose-50/70 hover:bg-rose-100 border border-rose-200/70 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="h-3 w-3 shrink-0" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </div>

      {/* Core Menu Items */}
      <nav className="flex-1 overflow-y-auto py-4 px-3" aria-label="Điều hướng chính">
        <div className="px-2.5 mb-2 text-xs font-medium text-slate-400">
          Danh mục quản lý
        </div>
        <ul className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-brand-soft text-brand font-semibold'
                      : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-brand' : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.meta && (
                    <span
                      className={`text-xs font-mono tabular-nums shrink-0 ${
                        item.alert
                          ? 'text-amber-700 font-medium'
                          : isActive
                            ? 'text-brand'
                            : 'text-slate-400'
                      }`}
                    >
                      {item.meta}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0 print:hidden">{content}</aside>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex bg-slate-900/40 print:hidden"
          onClick={onCloseMobile}
        >
          <div onClick={(e) => e.stopPropagation()}>{content}</div>
        </div>
      )}
    </>
  );
}
