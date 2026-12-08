import React, { useMemo, useState } from 'react';
import {
  Award,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ATTENDANCE_TYPES } from '../../data/seedData';
import type {
  ApprovalStatus,
  AttendanceRequest,
  AttendanceRequestType,
  TeamMember,
} from '../../types/workspace';
import {
  addDaysISO,
  expandDateRangeISO,
  exportSheetsToExcel,
  formatDateVN,
  generateId,
  getTodayISO,
} from '../../utils/formatters';
import { Avatar, EmptyState, Modal, StatusText } from '../ui/Primitives';

interface AttendanceViewProps {
  requests: AttendanceRequest[];
  members: TeamMember[];
  currentUser: TeamMember;
  onSaveRequest: (req: AttendanceRequest) => void;
  onDeleteRequest: (id: string) => void;
}

const APPROVAL_STATUSES: ApprovalStatus[] = ['Chờ duyệt', 'Đã duyệt', 'Từ chối'];

function inferHours(req: AttendanceRequest): number {
  if (typeof req.durationHours === 'number') return req.durationHours;
  const text = req.timeOrDuration.toLowerCase();
  if (text.includes('cả ngày') || text.includes('1 ngày')) return 8.5;
  if (text.includes('buổi sáng') || text.includes('4h')) return 4;
  if (text.includes('buổi chiều') || text.includes('4.5h')) return 4.5;
  const minMatch = text.match(/(\d+)\s*phút/);
  if (minMatch) return Math.round((Number(minMatch[1]) / 60) * 100) / 100;
  const hourMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:giờ|tiếng|h)/);
  if (hourMatch) return Number(hourMatch[1]);
  return req.requestType.startsWith('Nghỉ') ? 8.5 : 1;
}

function inferSessions(req: AttendanceRequest): number {
  if (typeof req.sessions === 'number') return req.sessions;
  if (!req.requestType.startsWith('Nghỉ')) return 0;
  const hrs = inferHours(req);
  return hrs >= 7 ? 1 : 0.5;
}

export function AttendanceView({
  requests,
  members,
  currentUser,
  onSaveRequest,
  onDeleteRequest,
}: AttendanceViewProps) {
  const isAdmin = currentUser.accessRole === 'admin';
  const todayISO = getTodayISO();
  const [todayYear, todayMonth] = todayISO.split('-').map(Number);

  const [subTab, setSubTab] = useState<'log' | 'rating'>('log');
  const [logScope, setLogScope] = useState<'month' | 'today'>('month');
  const [monthYear, setMonthYear] = useState({ year: todayYear, month: todayMonth - 1 });
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('Tất cả');
  const [statusFilter, setStatusFilter] = useState('Tất cả');
  const [modalOpen, setModalOpen] = useState(false);

  // Modal Form (supports 1 ngày/Hôm nay & Dài ngày)
  const [memberId, setMemberId] = useState(currentUser.id);
  const [requestType, setRequestType] = useState<AttendanceRequestType>('Đi muộn');
  const [dateScope, setDateScope] = useState<'single' | 'range'>('single');
  const [requestDate, setRequestDate] = useState(todayISO);
  const [rangeStart, setRangeStart] = useState(todayISO);
  const [rangeEnd, setRangeEnd] = useState(addDaysISO(todayISO, 2));
  const [skipWeekends, setSkipWeekends] = useState(false);
  const [timeOrDuration, setTimeOrDuration] = useState('30 phút (đến 08:30)');
  const [durationHours, setDurationHours] = useState<number>(0.5);
  const [sessions, setSessions] = useState<number>(0);
  const [unexcused, setUnexcused] = useState(false);
  const [autoApprove, setAutoApprove] = useState(isAdmin);
  const [reason, setReason] = useState('');

  // Excel Export modal state
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportFrom, setExportFrom] = useState(todayISO);
  const [exportTo, setExportTo] = useState(todayISO);

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const monthPrefix = `${monthYear.year}-${String(monthYear.month + 1).padStart(2, '0')}`;

  const monthRequests = useMemo(() => {
    return requests.filter(
      (r) => r.requestDate.startsWith(monthPrefix) && (isAdmin || r.memberId === currentUser.id)
    );
  }, [requests, monthPrefix, isAdmin, currentUser.id]);

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base =
      logScope === 'today'
        ? requests.filter(
            (r) => r.requestDate === todayISO && (isAdmin || r.memberId === currentUser.id)
          )
        : monthRequests;
    return base
      .filter((r) => {
        if (typeFilter !== 'Tất cả' && r.requestType !== typeFilter) return false;
        if (statusFilter !== 'Tất cả' && r.status !== statusFilter) return false;
        if (!q) return true;
        const mName = memberMap.get(r.memberId)?.name.toLowerCase() ?? '';
        return (
          mName.includes(q) ||
          r.requestType.toLowerCase().includes(q) ||
          r.reason.toLowerCase().includes(q) ||
          r.timeOrDuration.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.requestDate.localeCompare(a.requestDate));
  }, [logScope, requests, todayISO, isAdmin, currentUser.id, monthRequests, search, typeFilter, statusFilter, memberMap]);

  // A/B/C Rating Board (Admin sees full team; regular User sees only their own record)
  const ratingRows = useMemo(() => {
    const visibleMembers = isAdmin ? members : members.filter((m) => m.id === currentUser.id);
    return visibleMembers.map((member) => {
      const mReqs = requests.filter(
        (r) =>
          r.memberId === member.id &&
          r.requestDate.startsWith(monthPrefix) &&
          r.status !== 'Từ chối'
      );

      const lateReqs = mReqs.filter((r) => r.requestType === 'Đi muộn');
      const earlyReqs = mReqs.filter((r) => r.requestType === 'Về sớm');
      const leaveReqs = mReqs.filter((r) => r.requestType.startsWith('Nghỉ'));
      const unexcusedCount = mReqs.filter((r) => r.unexcused).length;

      const lateEarlyCount = lateReqs.length + earlyReqs.length;
      const leaveSessions = leaveReqs.reduce((s, r) => s + inferSessions(r), 0);
      const totalAbsenceHours =
        Math.round(mReqs.reduce((s, r) => s + inferHours(r), 0) * 100) / 100;

      // Thang 12: Nghỉ >= 2 buổi/tháng (-0.5đ mỗi 2 buổi), Đi muộn/Về sớm >= 3 lần (-0.5đ), Nghỉ không phép (-1đ/lần)
      let deduction = 0;
      const reasons: string[] = [];
      if (leaveSessions >= 2) {
        const d = Math.floor(leaveSessions / 2) * 0.5;
        deduction += d;
        reasons.push(`Nghỉ ${leaveSessions} buổi (-${d}đ)`);
      }
      if (lateEarlyCount >= 3) {
        const d = (lateEarlyCount - 2) * 0.5;
        deduction += d;
        reasons.push(`Muộn/sớm ${lateEarlyCount} lần (-${d}đ)`);
      }
      if (unexcusedCount > 0) {
        deduction += unexcusedCount;
        reasons.push(`Không phép ${unexcusedCount} lần (-${unexcusedCount}đ)`);
      }

      const score = Math.max(0, Math.round((12 - deduction) * 10) / 10);
      const grade: 'A' | 'B' | 'C' = score >= 11 ? 'A' : score >= 9.5 ? 'B' : 'C';
      const watchLevel: 'Ổn định' | 'Lưu ý' | 'Cần nhắc nhở' =
        grade === 'A' ? 'Ổn định' : grade === 'B' ? 'Lưu ý' : 'Cần nhắc nhở';

      return {
        member,
        lateCount: lateReqs.length,
        earlyCount: earlyReqs.length,
        leaveSessions,
        unexcusedCount,
        totalAbsenceHours,
        deduction,
        score,
        grade,
        watchLevel,
        detail: reasons.length > 0 ? reasons.join(' · ') : 'Đủ công, không vi phạm',
      };
    });
  }, [members, requests, monthPrefix, isAdmin, currentUser.id]);

  const stats = useMemo(() => {
    const pending = monthRequests.filter((r) => r.status === 'Chờ duyệt').length;
    const totalHours =
      Math.round(
        monthRequests
          .filter((r) => r.status !== 'Từ chối')
          .reduce((sum, r) => sum + inferHours(r), 0) * 100
      ) / 100;
    const attentionCount = ratingRows.filter((r) => r.watchLevel !== 'Ổn định').length;
    const todayPeopleCount = isAdmin
      ? new Set(
          requests
            .filter((r) => r.requestDate === todayISO && r.status !== 'Từ chối')
            .map((r) => r.memberId)
        ).size
      : 0;
    return { pending, totalHours, attentionCount, todayPeopleCount };
  }, [monthRequests, ratingRows, isAdmin, requests, todayISO]);

  function shiftMonth(delta: number) {
    const d = new Date(monthYear.year, monthYear.month + delta, 1);
    setMonthYear({ year: d.getFullYear(), month: d.getMonth() });
  }

  function openModal(initialScope: 'single' | 'range' = 'single') {
    setMemberId(currentUser.id);
    setDateScope(initialScope);
    setRequestType(initialScope === 'range' ? 'Nghỉ phép năm' : 'Đi muộn');
    setRequestDate(todayISO);
    setRangeStart(todayISO);
    setRangeEnd(addDaysISO(todayISO, 2));
    setSkipWeekends(false);
    setTimeOrDuration(initialScope === 'range' ? 'Cả ngày · 8.5h' : '30 phút (đến 08:30)');
    setDurationHours(initialScope === 'range' ? 8.5 : 0.5);
    setSessions(initialScope === 'range' ? 1 : 0);
    setUnexcused(false);
    setAutoApprove(isAdmin);
    setReason('');
    setModalOpen(true);
  }

  function handleTypeChange(next: AttendanceRequestType) {
    setRequestType(next);
    if (next === 'Đi muộn') {
      setTimeOrDuration('30 phút (đến 08:30)');
      setDurationHours(0.5);
      setSessions(0);
    } else if (next === 'Về sớm') {
      setTimeOrDuration('1 tiếng (về 16:30)');
      setDurationHours(1);
      setSessions(0);
    } else {
      setTimeOrDuration('Cả ngày · 8.5h');
      setDurationHours(8.5);
      setSessions(1);
    }
  }

  function applyQuickPreset(label: string, hrs: number, sess: number) {
    setTimeOrDuration(label);
    setDurationHours(hrs);
    setSessions(sess);
  }

  const expandedDates = useMemo(() => {
    if (dateScope === 'range') {
      return expandDateRangeISO(rangeStart, rangeEnd, skipWeekends);
    }
    return [requestDate];
  }, [dateScope, rangeStart, rangeEnd, skipWeekends, requestDate]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim() || expandedDates.length === 0) return;
    const status: ApprovalStatus = isAdmin && autoApprove ? 'Đã duyệt' : 'Chờ duyệt';

    for (const dt of expandedDates) {
      onSaveRequest({
        id: generateId('att'),
        memberId: isAdmin ? memberId : currentUser.id,
        requestType,
        requestDate: dt,
        timeOrDuration: timeOrDuration.trim() || 'Trong ngày',
        durationHours,
        sessions,
        unexcused,
        reason: reason.trim(),
        status,
        approvedById: status === 'Đã duyệt' ? currentUser.id : undefined,
        adminNote: status === 'Đã duyệt' ? `Ghi nhận & duyệt bởi ${currentUser.name}` : '',
        createdAt: todayISO,
      });
    }
    setModalOpen(false);
  }

  function handleDecision(req: AttendanceRequest, nextStatus: 'Đã duyệt' | 'Từ chối') {
    onSaveRequest({
      ...req,
      status: nextStatus,
      approvedById: currentUser.id,
      adminNote: `${nextStatus} bởi ${currentUser.name}`,
    });
  }

  function exportAttendanceExcel(fromDate: string, toDate: string, tag: string) {
    const list = requests
      .filter(
        (r) =>
          r.requestDate >= fromDate &&
          r.requestDate <= toDate &&
          (isAdmin || r.memberId === currentUser.id)
      )
      .sort((a, b) => a.requestDate.localeCompare(b.requestDate));

    exportSheetsToExcel(`cham-cong-${tag}.xlsx`, [
      {
        name: 'Đi muộn - Về sớm - Nghỉ',
        headers: [
          'Ngày',
          'Mã NV',
          'Nhân viên',
          'Loại đơn',
          'Thời lượng',
          'Số giờ',
          'Không phép',
          'Lý do',
          'Trạng thái',
        ],
        rows:
          list.length > 0
            ? list.map((r) => {
                const m = memberMap.get(r.memberId);
                return [
                  formatDateVN(r.requestDate),
                  m?.employeeCode ?? '',
                  m?.name ?? '',
                  r.requestType,
                  r.timeOrDuration,
                  inferHours(r),
                  r.unexcused ? 'Có (-1đ)' : 'Không',
                  r.reason,
                  r.status,
                ];
              })
            : [['Không có bản ghi trong khoảng thời gian đã chọn', '', '', '', '', 0, '', '', '']],
      },
      {
        name: 'Xếp loại A-B-C',
        headers: [
          'Mã NV',
          'Họ và tên',
          'Đi muộn (lần)',
          'Về sớm (lần)',
          'Nghỉ phép (buổi)',
          'Không phép (lần)',
          'Tổng giờ vắng',
          'Điểm (thang 12)',
          'Xếp loại',
          'Mức theo dõi',
        ],
        rows: ratingRows.map((r) => [
          r.member.employeeCode,
          r.member.name,
          r.lateCount,
          r.earlyCount,
          r.leaveSessions,
          r.unexcusedCount,
          r.totalAbsenceHours,
          r.score,
          r.grade,
          r.watchLevel,
        ]),
      },
    ]);
  }

  const isLeaveType = requestType.startsWith('Nghỉ');

  return (
    <div className="space-y-5">
      {/* Month Bar & Sub-tabs */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setSubTab('log')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                subTab === 'log'
                  ? 'bg-white text-brand shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              <span>Nhật ký chi tiết ({monthRequests.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('rating')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                subTab === 'rating'
                  ? 'bg-white text-brand shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Award className="h-3.5 w-3.5" />
              <span>{isAdmin ? 'Bảng xếp loại (A/B/C)' : 'Xếp loại của tôi'}</span>
            </button>
          </div>

          <div className="flex items-center gap-1 border border-slate-200 rounded-md bg-white px-1 py-0.5">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Tháng trước"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-2 text-xs font-semibold text-slate-900 font-mono tabular-nums whitespace-nowrap">
              Tháng {monthYear.month + 1}/{monthYear.year}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="Tháng sau"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportAttendanceExcel(todayISO, todayISO, `hom-nay-${todayISO}`)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Excel hôm nay</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const daysInM = new Date(monthYear.year, monthYear.month + 1, 0).getDate();
              setExportFrom(`${monthPrefix}-01`);
              setExportTo(`${monthPrefix}-${String(daysInM).padStart(2, '0')}`);
              setExportModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            <span>Xuất Excel dài ngày</span>
          </button>
          <button
            type="button"
            onClick={() => openModal('range')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-brand bg-brand-soft hover:bg-brand-soft-hover border border-brand rounded-md whitespace-nowrap"
          >
            <CalendarRange className="h-3.5 w-3.5" />
            <span>Nghỉ dài ngày</span>
          </button>
          <button
            type="button"
            onClick={() => openModal('single')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Ghi nhận hôm nay</span>
          </button>
        </div>
      </div>

      {/* Summary KPIs (Admin sees room-wide stats; User sees only personal stats) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">
            {isAdmin ? 'Đơn chờ phê duyệt (Toàn phòng)' : 'Đơn của tôi chờ duyệt'}
          </div>
          <div
            className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
              stats.pending > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {stats.pending}
          </div>
          <div className="text-xs text-slate-400 mt-0.5">
            {isAdmin
              ? `Hôm nay: ${stats.todayPeopleCount} người nghỉ / muộn / sớm`
              : `Tháng ${monthYear.month + 1}/${monthYear.year}`}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">
            {isAdmin ? 'Tổng giờ vắng toàn phòng' : 'Tổng giờ vắng của tôi'}
          </div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {stats.totalHours} giờ
          </div>
          <div className="text-xs text-slate-400 mt-0.5">Không tính đơn bị từ chối</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          {isAdmin ? (
            <>
              <div className="text-xs font-medium text-slate-500">Nhân sự cần lưu ý</div>
              <div
                className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
                  stats.attentionCount > 0 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {stats.attentionCount} người
              </div>
              <div className="text-xs text-slate-400 mt-0.5">Xếp loại B hoặc C trong tháng</div>
            </>
          ) : (
            <>
              <div className="text-xs font-medium text-slate-500">Xếp loại chuyên cần của tôi</div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-emerald-700">
                Loại {ratingRows[0]?.grade ?? 'A'} ({ratingRows[0]?.score ?? 12}/12)
              </div>
              <div className="text-xs text-slate-400 mt-0.5">
                {ratingRows[0]?.watchLevel ?? 'Ổn định'} · Tháng {monthYear.month + 1}
              </div>
            </>
          )}
        </div>
      </div>

      {subTab === 'log' ? (
        <>
          {/* Filter Bar */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isAdmin ? 'Tìm nhân viên hoặc lý do...' : 'Tìm loại đơn hoặc lý do của tôi...'}
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-brand focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => setLogScope('today')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    logScope === 'today'
                      ? 'bg-white text-brand shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Hôm nay
                </button>
                <button
                  type="button"
                  onClick={() => setLogScope('month')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    logScope === 'month'
                      ? 'bg-white text-brand shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tháng {monthYear.month + 1}
                </button>
              </div>

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                aria-label="Lọc theo loại đơn"
                className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-700"
              >
                <option value="Tất cả">Tất cả loại đơn</option>
                {ATTENDANCE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                {['Tất cả', ...APPROVAL_STATUSES].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      statusFilter === st
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Detail Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            {filteredRequests.length === 0 ? (
              <EmptyState
                title={
                  logScope === 'today'
                    ? 'Hôm nay chưa có đơn đi muộn / về sớm / nghỉ'
                    : `Chưa có bản ghi trong Tháng ${monthYear.month + 1}/${monthYear.year}`
                }
                description="Bấm Ghi nhận hôm nay hoặc Nghỉ dài ngày để đăng ký đi muộn, về sớm hoặc nghỉ phép."
                actionLabel="Ghi nhận hôm nay"
                onAction={() => openModal('single')}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4 whitespace-nowrap">Nhân viên</th>
                      <th className="py-3 px-4 whitespace-nowrap">Phân loại</th>
                      <th className="py-3 px-4 whitespace-nowrap">Ngày & Thời lượng</th>
                      <th className="py-3 px-4">Lý do</th>
                      <th className="py-3 px-4 whitespace-nowrap">Trạng thái</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredRequests.map((req) => {
                      const member = memberMap.get(req.memberId);
                      return (
                        <tr key={req.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="flex items-center gap-2.5">
                              {member && <Avatar name={member.name} src={member.avatar} size="sm" />}
                              <div>
                                <div className="text-xs font-semibold text-slate-900">
                                  {member?.name ?? '—'}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {member?.employeeCode} · {member?.unit}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs whitespace-nowrap">
                            <div className="font-semibold text-slate-800">{req.requestType}</div>
                            {req.unexcused && (
                              <div className="text-[11px] text-rose-700 font-medium">
                                Không phép (-1đ)
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs whitespace-nowrap">
                            <div className="font-mono tabular-nums font-medium text-slate-900">
                              {formatDateVN(req.requestDate)}
                            </div>
                            <div className="text-slate-500 mt-0.5">{req.timeOrDuration}</div>
                          </td>
                          <td className="py-3 px-4 min-w-[230px]">
                            <div className="text-xs text-slate-800 leading-relaxed">
                              {req.reason}
                            </div>
                            {req.adminNote && (
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                {req.adminNote}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <StatusText
                              label={req.status}
                              tone={
                                req.status === 'Đã duyệt'
                                  ? 'success'
                                  : req.status === 'Từ chối'
                                    ? 'danger'
                                    : 'warning'
                              }
                            />
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {isAdmin && req.status === 'Chờ duyệt' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleDecision(req, 'Đã duyệt')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded transition-colors"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    <span>Duyệt</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDecision(req, 'Từ chối')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded transition-colors"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                    <span>Từ chối</span>
                                  </button>
                                </>
                              )}
                              {(isAdmin ||
                                (req.memberId === currentUser.id && req.status === 'Chờ duyệt')) && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteRequest(req.id)}
                                  aria-label="Xóa bản ghi"
                                  className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded transition-colors"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        /* A/B/C Rating Board */
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              {isAdmin ? 'Bảng xếp loại chuyên cần (A / B / C)' : 'Xếp loại chuyên cần của tôi (A / B / C)'} — Tháng {monthYear.month + 1}/{monthYear.year}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Thang 12 điểm: Nghỉ từ 2 buổi/tháng (-0.5đ) · Muộn/Về sớm từ lần 3 (-0.5đ/lần) · Nghỉ
              không phép (-1đ/lần)
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap">Nhân viên</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Đi muộn / Về sớm</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Nghỉ phép</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Tổng giờ vắng</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Điểm (12)</th>
                  <th className="py-3 px-4 whitespace-nowrap">Xếp loại & Theo dõi</th>
                  <th className="py-3 px-4">Chi tiết trừ điểm</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {ratingRows.map((row) => (
                  <tr key={row.member.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={row.member.name} src={row.member.avatar} size="sm" />
                        <div>
                          <div className="font-semibold text-slate-900">{row.member.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {row.member.employeeCode}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {row.lateCount} muộn · {row.earlyCount} sớm
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {row.leaveSessions} buổi
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {row.totalAbsenceHours}h
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {row.score}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusText
                        label={`Loại ${row.grade} · ${row.watchLevel}`}
                        tone={
                          row.grade === 'A'
                            ? 'success'
                            : row.grade === 'B'
                              ? 'warning'
                              : 'danger'
                        }
                      />
                    </td>
                    <td className="py-3 px-4 text-slate-500">{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Create Attendance Modal with Quick Presets */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Ghi nhận Đi muộn · Về sớm · Nghỉ"
        subtitle="Chọn nhanh thời lượng hoặc nhập khung giờ cụ thể để cập nhật vào bảng chuyên cần"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nhân viên</label>
              <select
                value={isAdmin ? memberId : currentUser.id}
                disabled={!isAdmin}
                onChange={(e) => setMemberId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md disabled:bg-slate-50"
              >
                {(isAdmin ? members : [currentUser]).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.employeeCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Loại đơn *</label>
              <select
                value={requestType}
                onChange={(e) => handleTypeChange(e.target.value as AttendanceRequestType)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
              >
                {ATTENDANCE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Chọn nhanh thời lượng
            </label>
            <div className="flex flex-wrap gap-1.5">
              {isLeaveType ? (
                <>
                  <button
                    type="button"
                    onClick={() => applyQuickPreset('Cả ngày · 8.5h', 8.5, 1)}
                    className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-brand-soft hover:text-brand rounded transition-colors"
                  >
                    Cả ngày (1 buổi · 8.5h)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickPreset('Buổi sáng · 4h', 4, 0.5)}
                    className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-brand-soft hover:text-brand rounded transition-colors"
                  >
                    Buổi sáng (0.5 buổi · 4h)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickPreset('Buổi chiều · 4.5h', 4.5, 0.5)}
                    className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-brand-soft hover:text-brand rounded transition-colors"
                  >
                    Buổi chiều (0.5 buổi · 4.5h)
                  </button>
                </>
              ) : (
                <>
                  {[
                    { label: '15 phút', hrs: 0.25 },
                    { label: '30 phút', hrs: 0.5 },
                    { label: '1 tiếng', hrs: 1 },
                    { label: '2 tiếng', hrs: 2 },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => applyQuickPreset(p.label, p.hrs, 0)}
                      className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-brand-soft hover:text-brand rounded transition-colors"
                    >
                      {p.label}
                    </button>
                  ))}
                </>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">Phạm vi thời gian</span>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => setDateScope('single')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                    dateScope === 'single'
                      ? 'bg-white text-brand shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  1 ngày / Hôm nay
                </button>
                <button
                  type="button"
                  onClick={() => setDateScope('range')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                    dateScope === 'range'
                      ? 'bg-white text-brand shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Dài ngày
                </button>
              </div>
            </div>

            {dateScope === 'single' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Ngày áp dụng *
                  </label>
                  <input
                    type="date"
                    required
                    value={requestDate}
                    onChange={(e) => setRequestDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Khung giờ / Thời lượng *
                  </label>
                  <input
                    type="text"
                    required
                    value={timeOrDuration}
                    onChange={(e) => setTimeOrDuration(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3 p-3 bg-slate-50 border border-slate-200/80 rounded-lg">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Từ ngày *
                    </label>
                    <input
                      type="date"
                      required
                      value={rangeStart}
                      onChange={(e) => {
                        setRangeStart(e.target.value);
                        if (e.target.value > rangeEnd) setRangeEnd(e.target.value);
                      }}
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Đến ngày *
                    </label>
                    <input
                      type="date"
                      required
                      min={rangeStart}
                      value={rangeEnd}
                      onChange={(e) => setRangeEnd(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label className="inline-flex items-center gap-2 text-slate-600">
                    <input
                      type="checkbox"
                      checked={skipWeekends}
                      onChange={(e) => setSkipWeekends(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Bỏ qua Thứ 7 & Chủ nhật</span>
                  </label>
                  <span className="font-mono tabular-nums font-semibold text-brand">
                    {expandedDates.length} ngày áp dụng
                  </span>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Khung giờ / Thời lượng mỗi ngày *
                  </label>
                  <input
                    type="text"
                    required
                    value={timeOrDuration}
                    onChange={(e) => setTimeOrDuration(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
                  />
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Lý do (việc gia đình, khám bệnh, kẹt xe...) *
            </label>
            <textarea
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-brand focus:outline-none"
            />
          </div>

          <div className="space-y-2">
            {isAdmin && (
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={unexcused}
                  onChange={(e) => setUnexcused(e.target.checked)}
                  className="rounded border-slate-300 text-rose-600"
                />
                <span>Nghỉ / vắng không phép (-1 điểm trực tiếp vào bảng xếp loại A/B/C)</span>
              </label>
            )}
            {isAdmin && (
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={autoApprove}
                  onChange={(e) => setAutoApprove(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Phê duyệt luôn khi ghi nhận</span>
              </label>
            )}
          </div>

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
              className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md"
            >
              {expandedDates.length > 1
                ? `Ghi nhận (${expandedDates.length} ngày)`
                : isAdmin && autoApprove
                  ? 'Xác nhận ghi nhận'
                  : 'Gửi yêu cầu'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Excel Range Export Modal */}
      <Modal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title="Xuất Excel Chấm công (.xlsx)"
        subtitle="Chọn khoảng ngày dài hoặc cả tháng để xuất file Excel gồm Nhật ký & Bảng xếp loại A/B/C"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Từ ngày</label>
              <input
                type="date"
                value={exportFrom}
                onChange={(e) => {
                  setExportFrom(e.target.value);
                  if (e.target.value > exportTo) setExportTo(e.target.value);
                }}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Đến ngày</label>
              <input
                type="date"
                min={exportFrom}
                value={exportTo}
                onChange={(e) => setExportTo(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setExportModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={() => {
                exportAttendanceExcel(exportFrom, exportTo, `${exportFrom}-den-${exportTo}`);
                setExportModalOpen(false);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Tải xuống Excel (.xlsx)</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
