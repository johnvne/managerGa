import React, { useMemo, useState } from 'react';
import {
  BarChart2,
  Calendar,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  Layers,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ATTENDANCE_TYPES } from '../../data/seedData';
import type {
  AttendanceRequest,
  AttendanceRequestType,
  OvertimeRequest,
  TeamMember,
} from '../../types/workspace';
import {
  addDaysISO,
  expandDateRangeISO,
  exportSheetsToExcel,
  formatDateVN,
  generateId,
  getInitials,
  getTodayISO,
} from '../../utils/formatters';
import { Avatar, Modal } from '../ui/Primitives';

interface OvertimeViewProps {
  requests: OvertimeRequest[];
  attendanceRequests: AttendanceRequest[];
  members: TeamMember[];
  currentUser: TeamMember;
  chartPrimaryColor?: string;
  onSaveRequest: (req: OvertimeRequest) => void;
  onDeleteRequest: (id: string) => void;
  onSaveAttendance: (req: AttendanceRequest) => void;
  onDeleteAttendance: (id: string) => void;
}

const DAY_TYPE_STORAGE_KEY = 'quanlyphong_ot_day_types_v1';

type OtDayType = 'Ngày đi làm' | 'Ngày nghỉ';

function loadDayTypeOverrides(): Record<string, OtDayType> {
  try {
    const raw = window.localStorage.getItem(DAY_TYPE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, OtDayType> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === 'Ngày đi làm' || v === 'Ngày nghỉ') {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveDayTypeOverrides(overrides: Record<string, OtDayType>): void {
  try {
    window.localStorage.setItem(DAY_TYPE_STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore storage quota errors
  }
}

function getDefaultDayType(iso: string): OtDayType {
  const dObj = new Date(iso + 'T00:00:00');
  const day = dObj.getDay();
  return day === 0 || day === 6 ? 'Ngày nghỉ' : 'Ngày đi làm';
}

function getEffectiveDayType(
  iso: string,
  overrides: Record<string, OtDayType>
): OtDayType {
  return overrides[iso] ?? getDefaultDayType(iso);
}

function getDefaultTimesForDayType(type: OtDayType): { start: string; end: string } {
  return type === 'Ngày nghỉ'
    ? { start: '08:00', end: '20:00' }
    : { start: '17:30', end: '20:00' };
}

function calcOtHours(
  start: string,
  end: string,
  dayType: OtDayType
): number {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  if ([sh, sm, eh, em].some(Number.isNaN)) return 0;
  const diffMin = eh * 60 + em - (sh * 60 + sm);
  if (diffMin <= 0) return 0;
  let hours = diffMin / 60;
  if (dayType === 'Ngày nghỉ') {
    if (hours > 8) hours -= 1;
    else if (hours > 4) hours -= 0.5;
  }
  return Math.max(0, Math.round(hours * 100) / 100);
}

const WEEKDAYS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'CN'];

function toISO(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getMonthBounds(year: number, monthIndex: number): { start: string; end: string } {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  return {
    start: toISO(year, monthIndex, 1),
    end: toISO(year, monthIndex, daysInMonth),
  };
}

export function OvertimeView({
  requests,
  attendanceRequests,
  members,
  currentUser,
  chartPrimaryColor = '#2563EB',
  onSaveRequest,
  onDeleteRequest,
  onSaveAttendance,
  onDeleteAttendance,
}: OvertimeViewProps) {
  const isAdmin = currentUser.accessRole === 'admin';
  const todayISO = getTodayISO();
  const [todayYear, todayMonth] = todayISO.split('-').map(Number);

  const [viewMode, setViewMode] = useState<'calendar' | 'stats'>('calendar');
  const [monthYear, setMonthYear] = useState({ year: todayYear, month: todayMonth - 1 });
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedDates, setSelectedDates] = useState<string[]>([todayISO]);
  const [focusedDate, setFocusedDate] = useState<string>(todayISO);

  // Unified Registration Modal state (OT + Nghỉ / Đi muộn / Về sớm)
  const [modalOpen, setModalOpen] = useState(false);
  const [regMode, setRegMode] = useState<'ot' | 'attendance'>('ot');
  const [dateScope, setDateScope] = useState<'single' | 'range'>('single');
  const [rangeStart, setRangeStart] = useState(todayISO);
  const [rangeEnd, setRangeEnd] = useState(addDaysISO(todayISO, 2));
  const [skipWeekends, setSkipWeekends] = useState(false);

  // Admin per-date day type configuration (Ngày đi làm / Ngày nghỉ)
  const [dayTypeOverrides, setDayTypeOverrides] = useState<Record<string, OtDayType>>(() =>
    loadDayTypeOverrides()
  );

  // Common form fields
  const [memberId, setMemberId] = useState(currentUser.id);
  const [error, setError] = useState('');

  // OT fields (default working day 17:30 - 20:00, day off 08:00 - 20:00)
  const [dayType, setDayType] = useState<OtDayType>('Ngày đi làm');
  const [startTime, setStartTime] = useState('17:30');
  const [endTime, setEndTime] = useState('20:00');

  // Attendance fields (Nghỉ / Đi muộn / Về sớm)
  const [attType, setAttType] = useState<AttendanceRequestType>('Nghỉ phép năm');
  const [attDurationText, setAttDurationText] = useState('Cả ngày · 8.5h');
  const [attDurationHours, setAttDurationHours] = useState<number>(8.5);
  const [attSessions, setAttSessions] = useState<number>(1);
  const [attReason, setAttReason] = useState('');

  // Excel Export Modal state
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportMode, setExportMode] = useState<'today' | 'month' | 'range'>('today');
  const [exportFrom, setExportFrom] = useState(todayISO);
  const [exportTo, setExportTo] = useState(todayISO);

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const monthPrefix = `${monthYear.year}-${String(monthYear.month + 1).padStart(2, '0')}`;

  // All confirmed OT entries (no approval needed, everyone sees team OT headcount)
  const activeOTRequests = useMemo(
    () => requests.filter((r) => r.status !== 'Từ chối'),
    [requests]
  );

  const activeAttendanceRequests = useMemo(
    () => attendanceRequests.filter((r) => r.status !== 'Từ chối'),
    [attendanceRequests]
  );

  const monthOTRequests = useMemo(
    () => activeOTRequests.filter((r) => r.workDate.startsWith(monthPrefix)),
    [activeOTRequests, monthPrefix]
  );

  const monthAttendanceRequests = useMemo(
    () => activeAttendanceRequests.filter((r) => r.requestDate.startsWith(monthPrefix)),
    [activeAttendanceRequests, monthPrefix]
  );

  // Today's OT headcount & Admin-only attendance stats
  const todayStats = useMemo(() => {
    const todayOT = activeOTRequests.filter((r) => r.workDate === todayISO);
    const todayOTMemberIds = Array.from(new Set(todayOT.map((r) => r.memberId)));
    const todayOTHours = todayOT.reduce((s, r) => s + r.hours, 0);
    const todayAtt = isAdmin
      ? activeAttendanceRequests.filter((r) => r.requestDate === todayISO)
      : [];
    const todayAttMemberIds = Array.from(new Set(todayAtt.map((r) => r.memberId)));
    return {
      otPeopleCount: todayOTMemberIds.length,
      otPeopleNames: todayOTMemberIds
        .map((id) => memberMap.get(id)?.name ?? '')
        .filter(Boolean),
      otHours: Math.round(todayOTHours * 100) / 100,
      otEntries: todayOT.length,
      attPeopleCount: todayAttMemberIds.length,
      attEntries: todayAtt.length,
    };
  }, [activeOTRequests, activeAttendanceRequests, todayISO, memberMap, isAdmin]);

  // Month KPIs
  const monthSummary = useMemo(() => {
    const uniqueOTMembers = new Set(monthOTRequests.map((r) => r.memberId)).size;
    const totalHours = monthOTRequests.reduce((s, r) => s + r.hours, 0);
    const leavePeople = isAdmin
      ? new Set(
          monthAttendanceRequests
            .filter((r) => r.requestType.startsWith('Nghỉ'))
            .map((r) => r.memberId)
        ).size
      : 0;
    const lateEarlyPeople = isAdmin
      ? new Set(
          monthAttendanceRequests
            .filter((r) => r.requestType === 'Đi muộn' || r.requestType === 'Về sớm')
            .map((r) => r.memberId)
        ).size
      : 0;
    const myOTDays = new Set(
      monthOTRequests
        .filter((r) => r.memberId === currentUser.id)
        .map((r) => r.workDate)
    ).size;
    return {
      uniqueOTMembers,
      totalHours: Math.round(totalHours * 100) / 100,
      otSessions: monthOTRequests.length,
      myOTDays,
      leavePeople,
      lateEarlyPeople,
    };
  }, [monthOTRequests, monthAttendanceRequests, isAdmin, currentUser.id]);

  // Calendar grid for monthYear
  const calendarDays = useMemo(() => {
    const firstDay = new Date(monthYear.year, monthYear.month, 1);
    const daysInMonth = new Date(monthYear.year, monthYear.month + 1, 0).getDate();
    const startOffset = (firstDay.getDay() + 6) % 7; // Monday = 0
    const cells: (string | null)[] = [];
    for (let i = 0; i < startOffset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push(toISO(monthYear.year, monthYear.month, d));
    }
    return cells;
  }, [monthYear]);

  // Aggregate per-day stats (simple OT member list + Admin-only leave/late headcounts)
  const dayInfoMap = useMemo(() => {
    const map = new Map<
      string,
      {
        otMemberIds: string[];
        otHours: number;
        leaveMemberIds: Set<string>;
        lateEarlyMemberIds: Set<string>;
      }
    >();

    const ensure = (iso: string) => {
      let entry = map.get(iso);
      if (!entry) {
        entry = {
          otMemberIds: [],
          otHours: 0,
          leaveMemberIds: new Set(),
          lateEarlyMemberIds: new Set(),
        };
        map.set(iso, entry);
      }
      return entry;
    };

    for (const r of monthOTRequests) {
      const e = ensure(r.workDate);
      if (!e.otMemberIds.includes(r.memberId)) {
        e.otMemberIds.push(r.memberId);
      }
      e.otHours = Math.round((e.otHours + r.hours) * 100) / 100;
    }

    if (isAdmin) {
      for (const a of monthAttendanceRequests) {
        const e = ensure(a.requestDate);
        if (a.requestType.startsWith('Nghỉ')) e.leaveMemberIds.add(a.memberId);
        else e.lateEarlyMemberIds.add(a.memberId);
      }
    }

    return map;
  }, [monthOTRequests, monthAttendanceRequests, isAdmin]);

  // Focused date detail records (non-admin only sees their own attendance entries)
  const focusedDayDetails = useMemo(() => {
    const otList = activeOTRequests.filter((r) => r.workDate === focusedDate);
    const attList = activeAttendanceRequests.filter(
      (r) => r.requestDate === focusedDate && (isAdmin || r.memberId === currentUser.id)
    );
    const otPeople = new Set(otList.map((r) => r.memberId)).size;
    const attPeople = isAdmin ? new Set(attList.map((r) => r.memberId)).size : 0;
    return { otList, attList, otPeople, attPeople };
  }, [activeOTRequests, activeAttendanceRequests, focusedDate, isAdmin, currentUser.id]);

  // Daily OT chart & member ranking
  const dailyChartData = useMemo(() => {
    const daysInMonth = new Date(monthYear.year, monthYear.month + 1, 0).getDate();
    const rows: { day: string; hours: number; people: number }[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = toISO(monthYear.year, monthYear.month, d);
      const info = dayInfoMap.get(iso);
      if (info && info.otHours > 0) {
        rows.push({ day: `${d}/${monthYear.month + 1}`, hours: info.otHours, people: info.otMemberIds.length });
      }
    }
    return rows.length > 0 ? rows : [{ day: `1/${monthYear.month + 1}`, hours: 0, people: 0 }];
  }, [monthYear, dayInfoMap]);

  const memberRanking = useMemo(() => {
    return members
      .map((m) => {
        const mOT = monthOTRequests.filter((r) => r.memberId === m.id);
        const hours = mOT.reduce((s, r) => s + r.hours, 0);
        const mAtt = monthAttendanceRequests.filter((a) => a.memberId === m.id);
        return {
          member: m,
          hours: Math.round(hours * 100) / 100,
          sessions: mOT.length,
          attCount: mAtt.length,
        };
      })
      .sort((a, b) => b.hours - a.hours);
  }, [members, monthOTRequests, monthAttendanceRequests]);

  // Active target dates for modal submission
  const effectiveModalDates = useMemo(() => {
    if (dateScope === 'range') {
      return expandDateRangeISO(rangeStart, rangeEnd, skipWeekends);
    }
    return selectedDates.length > 0 ? selectedDates : [focusedDate || todayISO];
  }, [dateScope, rangeStart, rangeEnd, skipWeekends, selectedDates, focusedDate, todayISO]);

  const computedOtHours = useMemo(
    () => calcOtHours(startTime, endTime, dayType),
    [startTime, endTime, dayType]
  );

  // Export preview counts
  const exportRange = useMemo(() => {
    if (exportMode === 'today') return { from: todayISO, to: todayISO };
    if (exportMode === 'month') {
      const b = getMonthBounds(monthYear.year, monthYear.month);
      return { from: b.start, to: b.end };
    }
    return { from: exportFrom, to: exportTo };
  }, [exportMode, todayISO, monthYear, exportFrom, exportTo]);

  const exportFiltered = useMemo(() => {
    const ot = activeOTRequests
      .filter((r) => r.workDate >= exportRange.from && r.workDate <= exportRange.to)
      .sort((a, b) => a.workDate.localeCompare(b.workDate));
    const att = isAdmin
      ? activeAttendanceRequests
          .filter((a) => a.requestDate >= exportRange.from && a.requestDate <= exportRange.to)
          .sort((a, b) => a.requestDate.localeCompare(b.requestDate))
      : [];
    const otPeople = new Set(ot.map((r) => r.memberId)).size;
    return { ot, att, otPeople };
  }, [activeOTRequests, activeAttendanceRequests, exportRange, isAdmin]);

  function shiftMonth(delta: number) {
    setMonthYear((prev) => {
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  }

  function jumpToToday() {
    setMonthYear({ year: todayYear, month: todayMonth - 1 });
    setFocusedDate(todayISO);
    setSelectedDates([todayISO]);
  }

  function handleSetDateDayType(dates: string[], nextType: OtDayType) {
    if (!isAdmin || dates.length === 0) return;
    setDayTypeOverrides((prev) => {
      const next = { ...prev };
      for (const iso of dates) {
        if (getDefaultDayType(iso) === nextType) {
          delete next[iso];
        } else {
          next[iso] = nextType;
        }
      }
      saveDayTypeOverrides(next);
      return next;
    });
  }

  function applyDayTypeAndDefaultTimes(nextType: OtDayType) {
    const defTimes = getDefaultTimesForDayType(nextType);
    setDayType(nextType);
    setStartTime(defTimes.start);
    setEndTime(defTimes.end);
  }

  function openRegistrationModal(opts: {
    mode: 'ot' | 'attendance';
    scope: 'single' | 'range';
    dates?: string[];
  }) {
    const baseDates = opts.dates && opts.dates.length > 0 ? opts.dates : [focusedDate || todayISO];
    const firstDate = baseDates[0];
    setRegMode(opts.mode);
    setDateScope(opts.scope);
    setSelectedDates(baseDates);
    setRangeStart(firstDate);
    setRangeEnd(addDaysISO(firstDate, 2));
    setSkipWeekends(false);
    setMemberId(currentUser.id);
    setError('');

    const effectiveType = getEffectiveDayType(firstDate, dayTypeOverrides);
    applyDayTypeAndDefaultTimes(effectiveType);

    setAttType('Nghỉ phép năm');
    setAttDurationText('Cả ngày · 8.5h');
    setAttDurationHours(8.5);
    setAttSessions(1);
    setAttReason('');

    setModalOpen(true);
  }

  function handleDayClick(iso: string) {
    setFocusedDate(iso);
    if (multiSelectMode) {
      setSelectedDates((prev) =>
        prev.includes(iso)
          ? prev.length > 1
            ? prev.filter((d) => d !== iso)
            : prev
          : [...prev, iso].sort()
      );
      return;
    }
    setSelectedDates([iso]);
    openRegistrationModal({ mode: 'ot', scope: 'single', dates: [iso] });
  }

  function handleAttTypeChange(nextType: AttendanceRequestType) {
    setAttType(nextType);
    if (nextType === 'Đi muộn') {
      setAttDurationText('30 phút');
      setAttDurationHours(0.5);
      setAttSessions(0);
    } else if (nextType === 'Về sớm') {
      setAttDurationText('30 phút');
      setAttDurationHours(0.5);
      setAttSessions(0);
    } else {
      setAttDurationText('Cả ngày · 8.5h');
      setAttDurationHours(8.5);
      setAttSessions(1);
    }
  }

  function handleSubmitRegistration(e: React.FormEvent) {
    e.preventDefault();
    if (effectiveModalDates.length === 0) {
      setError('Khoảng ngày không hợp lệ. Vui lòng kiểm tra lại Từ ngày – Đến ngày.');
      return;
    }

    if (regMode === 'ot') {
      if (computedOtHours <= 0) {
        setError('Giờ kết thúc phải lớn hơn giờ bắt đầu.');
        return;
      }
      // OT requires NO approval — immediately recorded as confirmed ('Đã duyệt')
      for (const workDate of effectiveModalDates) {
        onSaveRequest({
          id: generateId('ot'),
          memberId: isAdmin ? memberId : currentUser.id,
          workDate,
          startTime,
          endTime,
          hours: computedOtHours,
          dayType,
          reason: '',
          status: 'Đã duyệt',
          adminNote: '',
          createdAt: todayISO,
        });
      }
    } else {
      if (!attReason.trim()) {
        setError('Vui lòng nhập lý do đăng ký nghỉ / đi muộn / về sớm.');
        return;
      }
      for (const requestDate of effectiveModalDates) {
        onSaveAttendance({
          id: generateId('att'),
          memberId: isAdmin ? memberId : currentUser.id,
          requestType: attType,
          requestDate,
          timeOrDuration: attDurationText.trim() || '1 giờ',
          durationHours: attDurationHours,
          sessions: attSessions,
          unexcused: false,
          reason: attReason.trim(),
          status: isAdmin ? 'Đã duyệt' : 'Chờ duyệt',
          approvedById: isAdmin ? currentUser.id : undefined,
          adminNote: '',
          createdAt: todayISO,
        });
      }
    }

    setMultiSelectMode(false);
    setModalOpen(false);
  }

  function runExcelExport(
    fromDate: string,
    toDate: string,
    labelTag: string
  ) {
    const otList = activeOTRequests
      .filter((r) => r.workDate >= fromDate && r.workDate <= toDate)
      .sort((a, b) => a.workDate.localeCompare(b.workDate));
    const attList = isAdmin
      ? activeAttendanceRequests
          .filter((a) => a.requestDate >= fromDate && a.requestDate <= toDate)
          .sort((a, b) => a.requestDate.localeCompare(b.requestDate))
      : [];

    const totalOTPeople = new Set(otList.map((r) => r.memberId)).size;
    const totalOTHours = Math.round(otList.reduce((s, r) => s + r.hours, 0) * 100) / 100;

    const otSheet = {
      name: 'Đăng ký tăng ca',
      headers: [
        'Ngày',
        'Mã NV',
        'Nhân sự',
        'Bộ phận',
        'Loại ngày',
        'Từ giờ',
        'Đến giờ',
        'Số giờ OT',
      ],
      rows:
        otList.length > 0
          ? otList.map((r) => {
              const m = memberMap.get(r.memberId);
              return [
                formatDateVN(r.workDate),
                m?.employeeCode ?? '',
                m?.name ?? '',
                m?.unit ?? '',
                r.dayType ?? 'Ngày đi làm',
                r.startTime,
                r.endTime,
                r.hours,
              ];
            })
          : [['Không có đăng ký tăng ca trong giai đoạn này', '', '', '', '', '', '', 0]],
    };

    if (!isAdmin) {
      const otSummaryRows = members.map((m) => {
        const mOT = otList.filter((r) => r.memberId === m.id);
        const otHours = Math.round(mOT.reduce((s, r) => s + r.hours, 0) * 100) / 100;
        return [m.employeeCode, m.name, m.unit, mOT.length, otHours];
      });
      otSummaryRows.push([
        'TỔNG CỘNG',
        `${totalOTPeople} người tăng ca`,
        `${formatDateVN(fromDate)} - ${formatDateVN(toDate)}`,
        otList.length,
        totalOTHours,
      ]);

      exportSheetsToExcel(`quan-ly-phong-${labelTag}.xlsx`, [
        otSheet,
        {
          name: 'Tổng hợp tăng ca',
          headers: ['Mã NV', 'Họ tên', 'Bộ phận', 'Số buổi OT', 'Tổng giờ OT'],
          rows: otSummaryRows,
        },
      ]);
      return;
    }

    const summaryRows = members.map((m) => {
      const mOT = otList.filter((r) => r.memberId === m.id);
      const mAtt = attList.filter((a) => a.memberId === m.id);
      const otHours = Math.round(mOT.reduce((s, r) => s + r.hours, 0) * 100) / 100;
      const leaveDays = mAtt.filter((a) => a.requestType.startsWith('Nghỉ')).length;
      const lateEarly = mAtt.filter(
        (a) => a.requestType === 'Đi muộn' || a.requestType === 'Về sớm'
      ).length;
      return [
        m.employeeCode,
        m.name,
        m.unit,
        mOT.length,
        otHours,
        leaveDays,
        lateEarly,
      ];
    });

    summaryRows.push([
      'TỔNG CỘNG',
      `${totalOTPeople} người tăng ca`,
      `${formatDateVN(fromDate)} - ${formatDateVN(toDate)}`,
      otList.length,
      totalOTHours,
      attList.filter((a) => a.requestType.startsWith('Nghỉ')).length,
      attList.filter((a) => a.requestType === 'Đi muộn' || a.requestType === 'Về sớm').length,
    ]);

    exportSheetsToExcel(`quan-ly-phong-${labelTag}.xlsx`, [
      otSheet,
      {
        name: 'Nghỉ - Muộn - Sớm',
        headers: [
          'Ngày',
          'Mã NV',
          'Nhân sự',
          'Loại đăng ký',
          'Thời lượng',
          'Lý do',
          'Trạng thái',
        ],
        rows:
          attList.length > 0
            ? attList.map((a) => {
                const m = memberMap.get(a.memberId);
                return [
                  formatDateVN(a.requestDate),
                  m?.employeeCode ?? '',
                  m?.name ?? '',
                  a.requestType,
                  a.timeOrDuration,
                  a.reason,
                  a.status,
                ];
              })
            : [['Không có bản ghi nghỉ / đi muộn / về sớm', '', '', '', '', '', '']],
      },
      {
        name: 'Tổng hợp nhân sự',
        headers: [
          'Mã NV',
          'Họ tên',
          'Bộ phận',
          'Số buổi OT',
          'Tổng giờ OT',
          'Số lượt nghỉ',
          'Số lượt muộn / sớm',
        ],
        rows: summaryRows,
      },
    ]);
  }

  const isAttLeave = attType.startsWith('Nghỉ');

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'calendar'
                  ? 'bg-white text-brand shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Calendar className="h-3.5 w-3.5" />
              <span>Lịch & Đăng ký</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('stats')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'stats'
                  ? 'bg-white text-brand shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart2 className="h-3.5 w-3.5" />
              <span>Thống kê & Xếp hạng</span>
            </button>
          </div>

          <div className="flex items-center gap-1 border border-slate-200 rounded-lg bg-white px-1 py-0.5">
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

          <button
            type="button"
            onClick={jumpToToday}
            className="px-3 py-1.5 text-xs font-medium text-brand bg-brand-soft hover:bg-brand-soft-hover rounded-lg transition-colors whitespace-nowrap"
          >
            Hôm nay
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => runExcelExport(todayISO, todayISO, `hom-nay-${todayISO}`)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Excel hôm nay</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const b = getMonthBounds(monthYear.year, monthYear.month);
              setExportMode('range');
              setExportFrom(b.start);
              setExportTo(b.end);
              setExportModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            <span>Xuất Excel dài ngày</span>
          </button>

          <button
            type="button"
            onClick={() =>
              openRegistrationModal({
                mode: 'ot',
                scope: 'range',
                dates: [focusedDate || todayISO],
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-brand bg-brand-soft hover:bg-brand-soft-hover border border-brand rounded-lg transition-colors whitespace-nowrap"
          >
            <CalendarRange className="h-3.5 w-3.5" />
            <span>Đăng ký dài ngày</span>
          </button>

          <button
            type="button"
            onClick={() =>
              openRegistrationModal({
                mode: 'ot',
                scope: 'single',
                dates: multiSelectMode ? selectedDates : [todayISO],
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>
              {multiSelectMode && selectedDates.length > 1
                ? `Đăng ký ${selectedDates.length} ngày`
                : 'Đăng ký hôm nay'}
            </span>
          </button>
        </div>
      </div>

      {/* KPI Summary Cards — Highlighting OT Headcount */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/90 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span>Người đăng ký tăng ca hôm nay</span>
            <Users className="h-4 w-4 text-brand shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold font-mono tabular-nums text-brand">
              {todayStats.otPeopleCount} người
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              · {todayStats.otHours} giờ
            </span>
          </div>
          <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
            {activeOTRequests.some(
              (r) => r.workDate === todayISO && r.memberId === currentUser.id
            ) ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span className="text-emerald-700 font-medium">Bạn đã đăng ký OT hôm nay</span>
              </>
            ) : (
              <span>
                Bạn đã đăng ký {monthSummary.myOTDays} ngày OT trong tháng {monthYear.month + 1}
              </span>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Nhân sự tăng ca Tháng {monthYear.month + 1}
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
              {monthSummary.uniqueOTMembers}/{members.length}
            </span>
            <span className="text-xs text-slate-500">người</span>
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {monthSummary.otSessions} lượt · Tự động ghi nhận (không cần duyệt)
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Tổng giờ OT Tháng {monthYear.month + 1}
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {monthSummary.totalHours} giờ
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {isAdmin
              ? `Nghỉ: ${monthSummary.leavePeople} người · Muộn/Sớm: ${monthSummary.lateEarlyPeople} người`
              : `${monthSummary.otSessions} lượt đăng ký OT trong tháng`}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-xl p-4 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500">Chọn nhanh nhiều ngày trên lịch</div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-600 leading-snug">
              {multiSelectMode
                ? `Đã chọn ${selectedDates.length} ngày`
                : 'Nhấn vào ngày để đăng ký OT hoặc Nghỉ'}
            </span>
            <button
              type="button"
              onClick={() => {
                setMultiSelectMode((prev) => !prev);
                if (multiSelectMode) setSelectedDates([todayISO]);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                multiSelectMode
                  ? 'bg-brand-soft border-brand-solid text-brand'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>{multiSelectMode ? 'Hủy chọn' : 'Chọn nhiều ngày'}</span>
            </button>
          </div>
        </div>
      </div>

      {viewMode === 'calendar' ? (
        /* Clear, Simple Monthly Calendar (OT headcount only + green checkmark for current user's OT days; Leave/Late Admin-only) */
        <section className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="text-xs text-slate-600">
              Nhấn vào bất kỳ ngày nào để đăng ký <strong className="text-slate-900">Tăng ca</strong>
              {isAdmin ? ', Nghỉ phép hoặc Đi muộn / Về sớm.' : ' hoặc gửi đơn nghỉ / đi muộn cá nhân.'}
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-brand inline-block" />
                Số người tăng ca
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                Bạn đã đăng ký OT ({monthSummary.myOTDays} ngày)
              </span>
              {isAdmin && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-amber-500 inline-block" />
                  Nghỉ / muộn / sớm (Admin)
                </span>
              )}
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            {/* Crisp Weekday Header Bar */}
            <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200 divide-x divide-slate-200">
              {WEEKDAYS.map((wd, idx) => (
                <div
                  key={wd}
                  className={`text-center text-xs font-semibold py-2.5 ${
                    idx >= 5 ? 'text-rose-600 bg-rose-50/40' : 'text-slate-700'
                  }`}
                >
                  {wd}
                </div>
              ))}
            </div>

            {/* Clean Bordered Calendar Cells */}
            <div className="grid grid-cols-7 bg-slate-200 gap-px">
              {calendarDays.map((iso, idx) => {
                if (!iso) {
                  return (
                    <div
                      key={`empty-${idx}`}
                      className="min-h-[96px] sm:min-h-[104px] bg-slate-50/70"
                    />
                  );
                }
                const dayNum = Number(iso.split('-')[2]);
                const info = dayInfoMap.get(iso);
                const isToday = iso === todayISO;
                const isSelected = selectedDates.includes(iso);
                const isFocused = focusedDate === iso;
                const cellDayType = getEffectiveDayType(iso, dayTypeOverrides);
                const isDayOff = cellDayType === 'Ngày nghỉ';
                const hasDayTypeOverride = Boolean(dayTypeOverrides[iso]);

                const otMemberIds = info?.otMemberIds ?? [];
                const otPeople = otMemberIds.length;
                const hasMyOt = otMemberIds.includes(currentUser.id);
                const orderedOtIds = hasMyOt
                  ? [currentUser.id, ...otMemberIds.filter((id) => id !== currentUser.id)]
                  : otMemberIds;
                const otPeopleList = orderedOtIds
                  .map((id) => memberMap.get(id))
                  .filter((m): m is TeamMember => Boolean(m));
                const visibleOtMembers = otPeopleList.slice(0, 2);
                const extraOtCount = Math.max(0, otPeopleList.length - visibleOtMembers.length);

                const leavePeople = isAdmin ? info?.leaveMemberIds.size ?? 0 : 0;
                const lateEarlyPeople = isAdmin ? info?.lateEarlyMemberIds.size ?? 0 : 0;
                const hasAdminAtt = isAdmin && (leavePeople > 0 || lateEarlyPeople > 0);

                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => handleDayClick(iso)}
                    title={
                      otPeople > 0
                        ? `Ngày ${formatDateVN(iso)} (${cellDayType}): ${otPeopleList.map((m) => m.name).join(', ')} (${otPeople} người OT)`
                        : `Ngày ${formatDateVN(iso)} (${cellDayType}): Chưa có đăng ký OT`
                    }
                    className={`min-h-[96px] sm:min-h-[104px] p-2.5 text-left flex flex-col justify-between transition-colors focus:outline-none ${
                      isSelected && multiSelectMode
                        ? 'bg-blue-50 ring-2 ring-inset ring-brand-solid'
                        : isToday
                          ? 'bg-blue-50/50 ring-2 ring-inset ring-brand-solid'
                          : isFocused
                            ? 'bg-slate-50 ring-1 ring-inset ring-brand'
                            : isDayOff
                              ? 'bg-rose-50/35 hover:bg-blue-50/30'
                              : 'bg-white hover:bg-blue-50/30'
                    }`}
                  >
                    {/* Top Row: Day Number + Override Label + Green Checkmark if Current User Registered OT */}
                    <div className="flex items-center justify-between gap-1 w-full">
                      <div className="flex items-center gap-1 min-w-0">
                        <span
                          className={`text-xs font-mono tabular-nums font-semibold ${
                            isToday
                              ? 'h-6 w-6 rounded-full bg-brand text-white inline-flex items-center justify-center'
                              : isDayOff
                                ? 'text-rose-600'
                                : 'text-slate-800'
                          }`}
                        >
                          {dayNum}
                        </span>
                        {hasDayTypeOverride && (
                          <span
                            className={`text-[10px] font-medium truncate ${
                              isDayOff ? 'text-rose-600' : 'text-brand'
                            }`}
                          >
                            {isDayOff ? 'Nghỉ' : 'Đi làm'}
                          </span>
                        )}
                      </div>

                      {hasMyOt && (
                        <span
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700"
                          aria-label="Bạn đã đăng ký tăng ca ngày này"
                        >
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                        </span>
                      )}
                    </div>

                    {/* Center: Compact Member Initials + "+N" Overflow */}
                    <div className="mt-2 min-w-0">
                      {otPeople > 0 ? (
                        <div className="flex items-center gap-1 flex-wrap">
                          <div className="flex items-center -space-x-1">
                            {visibleOtMembers.map((member) => {
                              const isMe = member.id === currentUser.id;
                              return (
                                <span
                                  key={member.id}
                                  title={member.name}
                                  className={`h-6 w-6 rounded-full border border-white text-[10px] font-bold inline-flex items-center justify-center shrink-0 ${
                                    isMe
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-blue-100 text-blue-800'
                                  }`}
                                >
                                  {getInitials(member.name)}
                                </span>
                              );
                            })}
                          </div>
                          {extraOtCount > 0 && (
                            <span className="text-xs font-mono tabular-nums font-semibold text-brand">
                              +{extraOtCount}
                            </span>
                          )}
                        </div>
                      ) : (
                        !hasAdminAtt && <span className="text-xs text-slate-300">—</span>
                      )}
                    </div>

                    {/* Bottom: Admin-Only Leave / Late Count */}
                    {hasAdminAtt && (
                      <div className="mt-1 pt-1 border-t border-slate-100 text-[10px] font-medium text-amber-700 truncate">
                        {leavePeople > 0 ? `${leavePeople} nghỉ` : ''}
                        {leavePeople > 0 && lateEarlyPeople > 0 ? ' · ' : ''}
                        {lateEarlyPeople > 0 ? `${lateEarlyPeople} muộn/sớm` : ''}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Day Quick Action Strip + Admin Day Type Toggle */}
          <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span>
                <span className="font-semibold text-slate-900 font-mono tabular-nums">
                  {formatDateVN(focusedDate)}
                </span>
                {focusedDate === todayISO && (
                  <span className="text-brand font-medium"> (Hôm nay)</span>
                )}
              </span>

              {isAdmin ? (
                <div
                  role="group"
                  aria-label={`Thiết lập loại ngày cho ${formatDateVN(focusedDate)}`}
                  className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200/80 rounded-md"
                >
                  {(['Ngày đi làm', 'Ngày nghỉ'] as const).map((dt) => {
                    const active = getEffectiveDayType(focusedDate, dayTypeOverrides) === dt;
                    return (
                      <button
                        key={dt}
                        type="button"
                        onClick={() => handleSetDateDayType([focusedDate], dt)}
                        className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? dt === 'Ngày nghỉ'
                              ? 'bg-rose-600 text-white shadow-xs'
                              : 'bg-brand text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {dt}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <span
                  className={`font-medium ${
                    getEffectiveDayType(focusedDate, dayTypeOverrides) === 'Ngày nghỉ'
                      ? 'text-rose-600'
                      : 'text-slate-700'
                  }`}
                >
                  · {getEffectiveDayType(focusedDate, dayTypeOverrides)}
                </span>
              )}

              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums font-medium text-brand">
                {focusedDayDetails.otPeople} người tăng ca
              </span>
              {isAdmin && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-amber-700">
                    {focusedDayDetails.attPeople} người nghỉ / muộn / sớm
                  </span>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  openRegistrationModal({ mode: 'ot', scope: 'single', dates: [focusedDate] })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md whitespace-nowrap"
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Đăng ký tăng ca</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  openRegistrationModal({
                    mode: 'attendance',
                    scope: 'single',
                    dates: [focusedDate],
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap"
              >
                <CalendarDays className="h-3.5 w-3.5 text-amber-600" />
                <span>Đăng ký nghỉ / Đi muộn</span>
              </button>
            </div>
          </div>
        </section>
      ) : (
        /* Statistics & Member OT Ranking View */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <section className="xl:col-span-7 bg-white border border-slate-200/90 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900">
              Biểu đồ giờ & Số người OT trong Tháng {monthYear.month + 1}/{monthYear.year}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 mb-4">
              Tổng hợp trực tiếp theo từng ngày có nhân sự đăng ký tăng ca
            </p>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyChartData} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="day"
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="hours"
                    name="Tổng giờ OT"
                    fill={chartPrimaryColor}
                    radius={[4, 4, 0, 0]}
                    barSize={24}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="xl:col-span-5 bg-white border border-slate-200/90 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Xếp hạng giờ OT Tháng {monthYear.month + 1}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {monthSummary.uniqueOTMembers} người tham gia tăng ca trong tháng
              </p>
            </div>
            <div className="divide-y divide-slate-100">
              {memberRanking.map((row, idx) => (
                <div
                  key={row.member.id}
                  className="px-5 py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-5 text-xs font-mono font-semibold text-slate-400 text-right">
                      {idx + 1}.
                    </span>
                    <Avatar name={row.member.name} src={row.member.avatar} size="sm" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {row.member.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {row.sessions} buổi OT
                        {isAdmin ? ` · ${row.attCount} lượt nghỉ/muộn` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="text-sm font-mono tabular-nums font-semibold text-brand shrink-0">
                    {row.hours} giờ
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Unified Calendar Registration Modal (Single date from calendar OR Multi-day from top button) */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          dateScope === 'range'
            ? 'Đăng ký dài ngày'
            : selectedDates.length > 1
              ? `Đăng ký lịch (${selectedDates.length} ngày)`
              : `Đăng ký lịch ngày ${formatDateVN(selectedDates[0] ?? todayISO)}`
        }
        subtitle={
          dateScope === 'range'
            ? 'Chọn khoảng Từ ngày – Đến ngày để ghi nhận Tăng ca hoặc Nghỉ / Đi muộn / Về sớm'
            : 'Ghi nhận trực tiếp Tăng ca (không cần phê duyệt) hoặc Nghỉ / Đi muộn / Về sớm'
        }
      >
        <form onSubmit={handleSubmitRegistration} className="space-y-4">
          {/* Compact summary of existing registrations on clicked single day */}
          {dateScope === 'single' &&
            selectedDates.length === 1 &&
            (focusedDayDetails.otList.length > 0 || focusedDayDetails.attList.length > 0) && (
              <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-lg space-y-2">
                <div className="text-xs font-semibold text-slate-700">
                  Đã đăng ký ngày {formatDateVN(selectedDates[0])}
                </div>
                <div className="space-y-1.5 max-h-32 overflow-y-auto">
                  {focusedDayDetails.otList.map((r) => {
                    const m = memberMap.get(r.memberId);
                    const canDelete = isAdmin || r.memberId === currentUser.id;
                    return (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-2 text-xs text-slate-700"
                      >
                        <span className="truncate">
                          <strong className="text-brand">OT {r.hours}h</strong> · {m?.name} (
                          {r.startTime}–{r.endTime})
                        </span>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => onDeleteRequest(r.id)}
                            aria-label="Xóa đăng ký tăng ca"
                            className="p-1 text-slate-400 hover:text-rose-700 rounded shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {focusedDayDetails.attList.map((a) => {
                    const m = memberMap.get(a.memberId);
                    const canDelete = isAdmin || a.memberId === currentUser.id;
                    return (
                      <div
                        key={a.id}
                        className="flex items-center justify-between gap-2 text-xs text-slate-700"
                      >
                        <span className="truncate">
                          <strong className="text-amber-700">{a.requestType}</strong> · {m?.name} (
                          {a.timeOrDuration})
                        </span>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => onDeleteAttendance(a.id)}
                            aria-label="Xóa đăng ký nghỉ / đi muộn"
                            className="p-1 text-slate-400 hover:text-rose-700 rounded shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          {error && (
            <div className="p-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md">
              {error}
            </div>
          )}

          {/* Mode Switch: Tăng ca vs Nghỉ / Đi muộn / Về sớm */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setRegMode('ot');
                setError('');
              }}
              className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors ${
                regMode === 'ot'
                  ? 'bg-white text-brand shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đăng ký tăng ca (OT)
            </button>
            <button
              type="button"
              onClick={() => {
                setRegMode('attendance');
                setError('');
              }}
              className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors ${
                regMode === 'attendance'
                  ? 'bg-white text-brand shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Nghỉ / Đi muộn / Về sớm
            </button>
          </div>

          {/* Member selector (no Date Scope toggle inside calendar popup; multi-day uses top button) */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nhân sự</label>
            <select
              value={memberId}
              disabled={!isAdmin}
              onChange={(e) => setMemberId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md disabled:bg-slate-50"
            >
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.employeeCode})
                </option>
              ))}
            </select>
          </div>

          {/* Date Picker(s) */}
          {dateScope === 'single' ? (
            selectedDates.length > 1 ? (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Các ngày đã chọn trên lịch ({selectedDates.length} ngày)
                </label>
                <div className="px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md text-slate-700">
                  {selectedDates.map(formatDateVN).join(', ')}
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700">Ngày áp dụng *</label>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDates([todayISO]);
                      setFocusedDate(todayISO);
                      applyDayTypeAndDefaultTimes(getEffectiveDayType(todayISO, dayTypeOverrides));
                    }}
                    className="text-[11px] font-medium text-brand hover:underline"
                  >
                    Chọn hôm nay ({formatDateVN(todayISO)})
                  </button>
                </div>
                <input
                  type="date"
                  required
                  value={selectedDates[0] ?? todayISO}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setSelectedDates([nextDate]);
                    if (nextDate) {
                      setFocusedDate(nextDate);
                      applyDayTypeAndDefaultTimes(
                        getEffectiveDayType(nextDate, dayTypeOverrides)
                      );
                    }
                  }}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
                />
              </div>
            )
          ) : (
            <div className="space-y-2.5 p-3 bg-slate-50 border border-slate-200/80 rounded-lg">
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
                  Tổng {effectiveModalDates.length} ngày
                </span>
              </div>
            </div>
          )}

          {regMode === 'ot' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 border border-slate-200/80 rounded-lg">
                <div>
                  <div className="text-xs font-medium text-slate-700">
                    Loại ngày áp dụng {isAdmin ? '(Admin chọn)' : '(Theo thiết lập Admin)'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {dayType === 'Ngày đi làm'
                      ? 'Mặc định 17:30 – 20:00 (có thể điều chỉnh)'
                      : 'Mặc định 08:00 – 20:00 (có thể điều chỉnh)'}
                  </div>
                </div>

                {isAdmin ? (
                  <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-md">
                    {(['Ngày đi làm', 'Ngày nghỉ'] as const).map((dt) => (
                      <button
                        key={dt}
                        type="button"
                        onClick={() => {
                          applyDayTypeAndDefaultTimes(dt);
                          if (dateScope === 'single') {
                            handleSetDateDayType(selectedDates, dt);
                          }
                        }}
                        className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                          dayType === dt
                            ? dt === 'Ngày nghỉ'
                              ? 'bg-rose-600 text-white shadow-xs'
                              : 'bg-brand text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {dt}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span
                    className={`text-xs font-semibold ${
                      dayType === 'Ngày nghỉ' ? 'text-rose-600' : 'text-brand'
                    }`}
                  >
                    {dayType}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Giờ bắt đầu *
                  </label>
                  <input
                    type="time"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Giờ kết thúc *
                  </label>
                  <input
                    type="time"
                    required
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Giờ OT / ngày
                  </label>
                  <div className="px-3 py-2 text-sm font-mono tabular-nums font-semibold bg-brand-soft border border-brand rounded-md text-brand">
                    {computedOtHours} giờ
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Loại đăng ký *
                </label>
                <select
                  value={attType}
                  onChange={(e) => handleAttTypeChange(e.target.value as AttendanceRequestType)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
                >
                  {ATTENDANCE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Chọn nhanh thời lượng
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {isAttLeave ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setAttDurationText('Cả ngày · 8.5h');
                          setAttDurationHours(8.5);
                          setAttSessions(1);
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-brand-soft hover:text-brand rounded transition-colors"
                      >
                        Cả ngày (8.5h)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAttDurationText('Buổi sáng · 4h');
                          setAttDurationHours(4);
                          setAttSessions(0.5);
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-brand-soft hover:text-brand rounded transition-colors"
                      >
                        Buổi sáng (4h)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAttDurationText('Buổi chiều · 4.5h');
                          setAttDurationHours(4.5);
                          setAttSessions(0.5);
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-brand-soft hover:text-brand rounded transition-colors"
                      >
                        Buổi chiều (4.5h)
                      </button>
                    </>
                  ) : (
                    [
                      { label: '15 phút', hrs: 0.25 },
                      { label: '30 phút', hrs: 0.5 },
                      { label: '1 tiếng', hrs: 1 },
                      { label: '2 tiếng', hrs: 2 },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => {
                          setAttDurationText(p.label);
                          setAttDurationHours(p.hrs);
                          setAttSessions(0);
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-brand-soft hover:text-brand rounded transition-colors"
                      >
                        {p.label}
                      </button>
                    ))
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Chi tiết khung giờ / thời lượng *
                </label>
                <input
                  type="text"
                  required
                  value={attDurationText}
                  onChange={(e) => setAttDurationText(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-brand focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Lý do *</label>
                <textarea
                  rows={3}
                  required
                  value={attReason}
                  onChange={(e) => setAttReason(e.target.value)}
                  placeholder="Nhập lý do nghỉ phép, đi muộn hoặc về sớm..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-brand focus:outline-none"
                />
              </div>
            </>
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
              className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md"
            >
              {regMode === 'ot'
                ? effectiveModalDates.length > 1
                  ? `Ghi nhận tăng ca (${effectiveModalDates.length} ngày)`
                  : 'Xác nhận đăng ký tăng ca'
                : effectiveModalDates.length > 1
                  ? `Ghi nhận ${attType} (${effectiveModalDates.length} ngày)`
                  : `Ghi nhận ${attType}`}
            </button>
          </div>
        </form>
      </Modal>

      {/* Excel Export Modal (Hôm nay / Tháng / Dài ngày) */}
      <Modal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title="Xuất báo cáo Excel (.xlsx)"
        subtitle={
          isAdmin
            ? 'Gồm 3 sheet: Đăng ký tăng ca, Nghỉ - Đi muộn - Về sớm và Tổng hợp số người/giờ OT'
            : 'Gồm 2 sheet: Đăng ký tăng ca và Tổng hợp số người/giờ OT'
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'today', label: 'Hôm nay' },
                { id: 'month', label: `Tháng ${monthYear.month + 1}/${monthYear.year}` },
                { id: 'range', label: 'Dài ngày (Tùy chọn)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setExportMode(opt.id)}
                className={`py-2 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  exportMode === opt.id
                    ? 'bg-white text-brand shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {exportMode === 'range' && (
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
          )}

          <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-lg text-xs text-slate-600 space-y-1">
            <div className="font-medium text-slate-900">
              Khoảng xuất:{' '}
              <span className="font-mono tabular-nums">
                {formatDateVN(exportRange.from)} → {formatDateVN(exportRange.to)}
              </span>
            </div>
            <div className="font-mono tabular-nums">
              Tăng ca: <strong className="text-brand">{exportFiltered.otPeople} người</strong> (
              {exportFiltered.ot.length} lượt)
              {isAdmin && (
                <>
                  {' '}
                  · Nghỉ / Đi muộn / Về sớm:{' '}
                  <strong className="text-slate-900">{exportFiltered.att.length} lượt</strong>
                </>
              )}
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
                const tag =
                  exportMode === 'today'
                    ? `hom-nay-${todayISO}`
                    : `${exportRange.from}-den-${exportRange.to}`;
                runExcelExport(exportRange.from, exportRange.to, tag);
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
