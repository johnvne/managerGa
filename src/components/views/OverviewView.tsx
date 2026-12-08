import { useMemo } from 'react';
import { ArrowRight, ArrowUpRight, CalendarDays } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AssetSubTab,
  NavSection,
  TaskPeriodType,
  TeamMember,
  TeamTask,
  WorkspaceState,
} from '../../types/workspace';
import { formatCompactVND, getTodayISO } from '../../utils/formatters';

interface OverviewViewProps {
  data: WorkspaceState;
  currentUser: TeamMember;
  onNavigate: (
    section: NavSection,
    assetTab?: AssetSubTab,
    taskPeriod?: 'all' | TaskPeriodType
  ) => void;
}

const CHART_PRIMARY = '#2563EB';

function shortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length <= 2) return fullName;
  return `${parts[parts.length - 2]} ${parts[parts.length - 1]}`;
}

function getTaskPeriod(task: TeamTask): TaskPeriodType {
  if (task.periodType === 'month' || task.periodType === 'year') {
    return task.periodType;
  }
  return 'day';
}

function summarizeTasks(list: TeamTask[]) {
  const total = list.length;
  const done = list.filter((t) => t.status === 'Hoàn thành').length;
  const waiting = list.filter((t) => t.status === 'Chờ xử lý').length;
  const inProgress = list.filter((t) => t.status === 'Đang thực hiện').length;
  const incomplete = total - done;
  return { total, done, incomplete, waiting, inProgress };
}

export function OverviewView({
  data,
  currentUser,
  onNavigate,
}: OverviewViewProps) {
  const isAdmin = currentUser.accessRole === 'admin';
  const todayISO = getTodayISO();
  const currentMonthPrefix = todayISO.slice(0, 7);
  const [curYear, curMonth] = currentMonthPrefix.split('-');

  // --- Scope tasks, OT, and attendance by role (Admin = full room, User = self only) ---
  const scopedTasks = useMemo(
    () => (isAdmin ? data.tasks : data.tasks.filter((t) => t.assigneeId === currentUser.id)),
    [data.tasks, isAdmin, currentUser.id]
  );

  // --- Task Metrics: Day, Month, Year & Statuses ---
  const taskAnalytics = useMemo(() => {
    const dayList = scopedTasks.filter((t) => getTaskPeriod(t) === 'day');
    const monthList = scopedTasks.filter((t) => getTaskPeriod(t) === 'month');
    const yearList = scopedTasks.filter((t) => getTaskPeriod(t) === 'year');

    const day = summarizeTasks(dayList);
    const month = summarizeTasks(monthList);
    const year = summarizeTasks(yearList);
    const all = summarizeTasks(scopedTasks);

    const periodChart = [
      {
        period: 'Trong ngày',
        completed: day.done,
        incomplete: day.incomplete,
        waiting: day.waiting,
      },
      {
        period: 'Trong tháng',
        completed: month.done,
        incomplete: month.incomplete,
        waiting: month.waiting,
      },
      {
        period: 'Của năm',
        completed: year.done,
        incomplete: year.incomplete,
        waiting: year.waiting,
      },
    ];

    const statusDonut = [
      { name: 'Hoàn thành', value: all.done, color: '#10B981' },
      { name: 'Đang thực hiện', value: all.inProgress, color: CHART_PRIMARY },
      { name: 'Đang chờ', value: all.waiting, color: '#F59E0B' },
    ];

    return { day, month, year, all, periodChart, statusDonut };
  }, [scopedTasks]);

  // --- KPIs across OT, Attendance, and (Admin-only) Assets ---
  const activeOT = useMemo(
    () =>
      data.overtimeRequests.filter(
        (r) => r.status !== 'Từ chối' && (isAdmin || r.memberId === currentUser.id)
      ),
    [data.overtimeRequests, isAdmin, currentUser.id]
  );
  const todayOT = useMemo(
    () => activeOT.filter((r) => r.workDate === todayISO),
    [activeOT, todayISO]
  );
  const todayOTPeople = useMemo(
    () => new Set(todayOT.map((r) => r.memberId)).size,
    [todayOT]
  );
  const todayOTHours = useMemo(
    () => Math.round(todayOT.reduce((sum, r) => sum + r.hours, 0) * 100) / 100,
    [todayOT]
  );
  const monthOT = useMemo(
    () => activeOT.filter((r) => r.workDate.startsWith(currentMonthPrefix)),
    [activeOT, currentMonthPrefix]
  );
  const monthOTPeople = useMemo(
    () => new Set(monthOT.map((r) => r.memberId)).size,
    [monthOT]
  );
  const myMonthOTDays = useMemo(
    () => new Set(monthOT.map((r) => r.workDate)).size,
    [monthOT]
  );
  const totalOTHours = useMemo(
    () => Math.round(monthOT.reduce((sum, r) => sum + r.hours, 0) * 100) / 100,
    [monthOT]
  );

  // Attendance summaries (Admin = room-wide; User = own records only)
  const scopedAttendance = useMemo(
    () =>
      isAdmin
        ? data.attendanceRequests
        : data.attendanceRequests.filter((r) => r.memberId === currentUser.id),
    [data.attendanceRequests, isAdmin, currentUser.id]
  );

  const todayAttendancePeople = useMemo(() => {
    return new Set(
      scopedAttendance
        .filter((r) => r.requestDate === todayISO && r.status !== 'Từ chối')
        .map((r) => r.memberId)
    ).size;
  }, [scopedAttendance, todayISO]);

  const monthAttendance = useMemo(
    () =>
      scopedAttendance.filter(
        (r) => r.requestDate.startsWith(currentMonthPrefix) && r.status !== 'Từ chối'
      ),
    [scopedAttendance, currentMonthPrefix]
  );
  const pendingAttendance = useMemo(
    () => scopedAttendance.filter((r) => r.status === 'Chờ duyệt').length,
    [scopedAttendance]
  );
  const myMonthLateEarly = useMemo(
    () =>
      monthAttendance.filter(
        (r) => r.requestType === 'Đi muộn' || r.requestType === 'Về sớm'
      ).length,
    [monthAttendance]
  );
  const myMonthLeave = useMemo(
    () => monthAttendance.filter((r) => r.requestType.startsWith('Nghỉ')).length,
    [monthAttendance]
  );

  const totalAssetValue = data.assets.reduce((sum, a) => sum + a.purchaseValue, 0);
  const totalSupplyValue = data.supplies.reduce((sum, s) => sum + s.quantity * s.unitPrice, 0);
  const totalSupplyUnits = data.supplies.reduce((sum, s) => sum + s.quantity, 0);
  const damagedAssets = data.assets.filter((a) => a.status === 'Hư hỏng').length;
  const lowSupplies = data.supplies.filter((s) => s.quantity <= s.minQuantity).length;
  const damagedSupplies = data.supplies.filter((s) => s.condition === 'Hư hỏng').length;

  // --- Chart: Overtime Hours (Admin = by Member; User = own daily OT in month) ---
  const memberOTChartData = useMemo(() => {
    return data.members.map((member) => {
      const mOT = monthOT.filter((r) => r.memberId === member.id);
      const hours = mOT.reduce((s, r) => s + r.hours, 0);
      return {
        name: shortName(member.name),
        hours: Math.round(hours * 10) / 10,
        sessions: mOT.length,
      };
    });
  }, [data.members, monthOT]);

  const myDailyOTChartData = useMemo(() => {
    if (isAdmin) return [];
    const byDate = new Map<string, number>();
    for (const r of monthOT) {
      byDate.set(r.workDate, Math.round(((byDate.get(r.workDate) ?? 0) + r.hours) * 10) / 10);
    }
    const rows = Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([iso, hours]) => ({
        day: `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}`,
        hours,
      }));
    return rows.length > 0 ? rows : [{ day: `T${Number(curMonth)}`, hours: 0 }];
  }, [isAdmin, monthOT, curMonth]);

  // --- Chart: Asset Health Donut (Admin only) ---
  const assetHealthData = useMemo(() => {
    const activeAssets = data.assets.filter((a) => a.status === 'Đang sử dụng').length;
    const issueAssets = data.assets.filter((a) => a.status === 'Hư hỏng').length;

    return [
      { name: 'Đang sử dụng', value: activeAssets, color: CHART_PRIMARY },
      { name: 'Hư hỏng', value: issueAssets, color: '#DC2626' },
    ];
  }, [data.assets]);

  // --- Chart: Attendance Breakdown by Member (Admin-only) ---
  const attendanceByMemberData = useMemo(() => {
    if (!isAdmin) return [];
    return data.members.map((member) => {
      const mReqs = data.attendanceRequests.filter(
        (r) => r.memberId === member.id && r.status !== 'Từ chối'
      );
      const lateOrEarly = mReqs.filter(
        (r) => r.requestType === 'Đi muộn' || r.requestType === 'Về sớm'
      ).length;
      const leave = mReqs.filter((r) => r.requestType.startsWith('Nghỉ')).length;
      return {
        name: shortName(member.name),
        lateOrEarly,
        leave,
      };
    });
  }, [data.members, data.attendanceRequests, isAdmin]);

  const quickQueues = useMemo(() => {
    if (!isAdmin) {
      return [
        {
          label: 'Công việc chưa hoàn thành của tôi',
          detail: `Hôm nay: ${taskAnalytics.day.total} · Tháng: ${taskAnalytics.month.total} · Năm: ${taskAnalytics.year.total}`,
          countText: `${taskAnalytics.all.incomplete} chưa xong`,
          highlight: taskAnalytics.all.incomplete > 0,
          onClick: () => onNavigate('tasks', undefined, 'day'),
        },
        {
          label: 'Đăng ký tăng ca của tôi',
          detail: `Tháng ${Number(curMonth)}/${curYear}: ${myMonthOTDays} ngày · ${totalOTHours} giờ OT`,
          countText: todayOTHours > 0 ? `Hôm nay ${todayOTHours}h` : `${myMonthOTDays} ngày`,
          highlight: todayOTHours > 0,
          onClick: () => onNavigate('overtime'),
        },
        {
          label: 'Đi muộn / Về sớm / Nghỉ phép của tôi',
          detail: `Tháng ${Number(curMonth)}: ${myMonthLateEarly} lần muộn/sớm · ${myMonthLeave} lượt nghỉ`,
          countText: pendingAttendance > 0 ? `${pendingAttendance} chờ duyệt` : `${monthAttendance.length} đơn`,
          highlight: pendingAttendance > 0,
          onClick: () => onNavigate('attendance'),
        },
      ];
    }

    return [
      {
        label: 'Công việc chưa hoàn thành & đang chờ',
        detail: `Ngày: ${taskAnalytics.day.total} · Tháng: ${taskAnalytics.month.total} · Năm: ${taskAnalytics.year.total} (${taskAnalytics.all.waiting} đang chờ)`,
        countText: `${taskAnalytics.all.incomplete} chưa xong`,
        highlight: taskAnalytics.all.incomplete > 0,
        onClick: () => onNavigate('tasks', undefined, 'all'),
      },
      {
        label: 'Nhân sự đăng ký tăng ca hôm nay',
        detail: `Tháng ${Number(curMonth)}/${curYear}: ${monthOTPeople} người · ${totalOTHours} giờ OT`,
        countText: `${todayOTPeople} người`,
        highlight: todayOTPeople > 0,
        onClick: () => onNavigate('overtime'),
      },
      {
        label: 'Nghỉ phép / Đi muộn / Về sớm (Chỉ Admin)',
        detail: `Hôm nay: ${todayAttendancePeople} người · Tháng ${Number(curMonth)}: ${monthAttendance.length} đơn`,
        countText: `${pendingAttendance} chờ duyệt`,
        highlight: pendingAttendance > 0 || todayAttendancePeople > 0,
        onClick: () => onNavigate('attendance'),
      },
      {
        label: 'Tài sản & vật tư cần kiểm kê',
        detail: `${damagedAssets} tài sản hư hỏng · ${lowSupplies} vật tư sắp hết · ${damagedSupplies} mã hỏng`,
        countText: `${damagedAssets + lowSupplies} lưu ý`,
        highlight: damagedAssets + lowSupplies > 0,
        onClick: () => onNavigate('assets', 'reports'),
      },
    ];
  }, [
    isAdmin,
    taskAnalytics,
    curMonth,
    curYear,
    myMonthOTDays,
    todayOTHours,
    myMonthLateEarly,
    myMonthLeave,
    monthOTPeople,
    totalOTHours,
    todayOTPeople,
    todayAttendancePeople,
    monthAttendance.length,
    pendingAttendance,
    damagedAssets,
    lowSupplies,
    damagedSupplies,
    onNavigate,
  ]);

  const taskCompletionPct =
    taskAnalytics.all.total > 0
      ? Math.round((taskAnalytics.all.done / taskAnalytics.all.total) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Default Blue Executive Welcome Header Banner */}
      <section className="rounded-xl bg-brand-banner text-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-white/80 font-medium">
            <CalendarDays className="h-3.5 w-3.5 shrink-0" />
            <span className="font-mono tabular-nums">
              Tháng {Number(curMonth)}/{curYear}
            </span>
            <span aria-hidden="true">·</span>
            <span>{isAdmin ? 'Chế độ quản trị viên' : 'Nhân sự phòng'}</span>
          </div>
          <h2 className="mt-1.5 text-lg sm:text-xl font-semibold tracking-tight text-white">
            Xin chào, {currentUser.name}
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-white/80 max-w-2xl">
            {isAdmin
              ? 'Theo dõi nhanh công việc theo ngày, tháng, năm cùng tình hình tăng ca và tài sản của phòng.'
              : 'Theo dõi số lượng công việc, giờ tăng ca và tình hình đi muộn / về sớm của riêng bạn.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
          <button
            type="button"
            onClick={() => onNavigate('overtime')}
            className="px-3.5 py-2 text-xs font-medium text-blue-900 bg-white hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap"
          >
            Lịch đăng ký tăng ca
          </button>
        </div>
      </section>

      {/* TASK OVERVIEW SECTION: Trong ngày · Trong tháng · Của năm */}
      <section aria-label="Tổng quan công việc" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {isAdmin
                ? 'Tổng quan công việc (Trong ngày · Trong tháng · Của năm)'
                : 'Công việc của tôi (Trong ngày · Trong tháng · Của năm)'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {isAdmin
                ? 'Thống kê số lượng đầu việc theo từng chu kỳ và trạng thái hoàn thành, chưa hoàn thành, đang chờ'
                : 'Thống kê số lượng đầu việc cá nhân theo từng chu kỳ và trạng thái hoàn thành'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('tasks', undefined, isAdmin ? 'all' : 'day')}
            className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-1 whitespace-nowrap"
          >
            Mở Quản lý công việc
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* 3 Period Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {(
            [
              {
                period: 'day' as TaskPeriodType,
                title: 'Công việc trong ngày',
                stats: taskAnalytics.day,
              },
              {
                period: 'month' as TaskPeriodType,
                title: 'Công việc trong tháng',
                stats: taskAnalytics.month,
              },
              {
                period: 'year' as TaskPeriodType,
                title: 'Công việc của năm',
                stats: taskAnalytics.year,
              },
            ] as const
          ).map((item) => (
            <button
              key={item.period}
              type="button"
              onClick={() => onNavigate('tasks', undefined, item.period)}
              className="bg-white border border-slate-200/90 hover:border-brand-solid rounded-xl p-5 text-left transition-colors group"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">{item.title}</span>
                <span className="text-xs font-medium text-brand inline-flex items-center gap-0.5 group-hover:underline whitespace-nowrap">
                  Xem
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-2.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                {item.stats.total} công việc
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs tabular-nums">
                <span className="text-emerald-700 font-medium">
                  {item.stats.done} hoàn thành
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="text-brand font-medium">
                  {item.stats.incomplete} chưa xong
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="text-amber-700 font-medium">
                  {item.stats.waiting} đang chờ
                </span>
              </div>
            </button>
          ))}
        </div>

        {/* Task Charts Row: Grouped Bar Chart by Period + Status Summary Donut */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
          <div className="xl:col-span-7 bg-white border border-slate-200/90 rounded-xl p-5 flex flex-col">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  Biểu đồ công việc theo chu kỳ
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  So sánh số lượng Hoàn thành, Chưa hoàn thành và Đang chờ theo Ngày / Tháng / Năm
                </p>
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-600">
                Tổng cộng:{' '}
                <span className="font-semibold text-slate-900">{taskAnalytics.all.total}</span> việc
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-600 mb-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500 inline-block" />
                Hoàn thành ({taskAnalytics.all.done})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-xs inline-block"
                  style={{ backgroundColor: CHART_PRIMARY }}
                />
                Chưa hoàn thành ({taskAnalytics.all.incomplete})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-amber-500 inline-block" />
                Đang chờ ({taskAnalytics.all.waiting})
              </span>
            </div>

            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={taskAnalytics.periodChart}
                  margin={{ top: 8, right: 12, left: -16, bottom: 4 }}
                  barGap={6}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="period"
                    tick={{ fill: '#334155', fontSize: 12 }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F8FAFC' }}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="completed"
                    name="Hoàn thành"
                    fill="#10B981"
                    barSize={22}
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="incomplete"
                    name="Chưa hoàn thành"
                    fill={CHART_PRIMARY}
                    barSize={22}
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="waiting"
                    name="Đang chờ"
                    fill="#F59E0B"
                    barSize={22}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="xl:col-span-5 bg-white border border-slate-200/90 rounded-xl p-5 flex flex-col justify-between">
            <div className="flex items-start justify-between gap-3 mb-2">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  {isAdmin ? 'Trạng thái hoàn thành toàn phòng' : 'Trạng thái hoàn thành của tôi'}
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isAdmin
                    ? 'Tổng hợp tất cả công việc trong ngày, trong tháng và của năm'
                    : 'Tổng hợp các công việc cá nhân trong ngày, trong tháng và của năm'}
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                {taskCompletionPct}% xong
              </span>
            </div>

            <div className="relative h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={taskAnalytics.statusDonut}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={54}
                    outerRadius={76}
                    paddingAngle={2}
                    stroke="#FFFFFF"
                    strokeWidth={2}
                  >
                    {taskAnalytics.statusDonut.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                  {taskAnalytics.all.total}
                </span>
                <span className="text-[11px] text-slate-500">Tổng việc</span>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-700">
                  <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500 shrink-0" />
                  <span>Công việc hoàn thành</span>
                </span>
                <span className="font-mono tabular-nums font-semibold text-emerald-700">
                  {taskAnalytics.all.done} việc
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-700">
                  <span
                    className="h-2.5 w-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: CHART_PRIMARY }}
                  />
                  <span>Công việc chưa hoàn thành</span>
                </span>
                <span className="font-mono tabular-nums font-semibold text-brand">
                  {taskAnalytics.all.incomplete} việc ({taskAnalytics.all.inProgress} đang làm)
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-700">
                  <span className="h-2.5 w-2.5 rounded-xs bg-amber-500 shrink-0" />
                  <span>Công việc đang chờ</span>
                </span>
                <span className="font-mono tabular-nums font-semibold text-amber-700">
                  {taskAnalytics.all.waiting} việc
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Row 2: Operational KPI Cards (Admin = Room OT, Attendance, Assets; User = Personal OT & Attendance only) */}
      <section aria-label="Chỉ số tăng ca và chuyên cần">
        {isAdmin ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200/90 rounded-xl p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">Người tăng ca hôm nay</span>
                <button
                  type="button"
                  onClick={() => onNavigate('overtime')}
                  className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-0.5 whitespace-nowrap"
                >
                  Lịch OT
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-semibold text-brand font-mono tabular-nums">
                  {todayOTPeople} người
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  · {todayOTHours}h
                </span>
              </div>
              <div className="mt-2 text-xs text-slate-500 tabular-nums">
                Tháng {Number(curMonth)}: {monthOTPeople} người · {totalOTHours} giờ OT
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-xl p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Nghỉ / Đi muộn / Về sớm
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('attendance')}
                  className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-0.5 whitespace-nowrap"
                >
                  Chi tiết
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div
                className={`mt-3 text-2xl font-semibold font-mono tabular-nums ${
                  todayAttendancePeople > 0 || pendingAttendance > 0
                    ? 'text-amber-700'
                    : 'text-slate-900'
                }`}
              >
                {todayAttendancePeople} người hôm nay
              </div>
              <div className="mt-2 text-xs text-slate-500 tabular-nums">
                {pendingAttendance} chờ duyệt · {monthAttendance.length} đơn tháng {Number(curMonth)}
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-xl p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">Tổng giá trị tài sản & Kho</span>
                <button
                  type="button"
                  onClick={() => onNavigate('assets', 'assets')}
                  className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-0.5 whitespace-nowrap"
                >
                  Tài sản
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-3 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                {formatCompactVND(totalAssetValue + totalSupplyValue)}
              </div>
              <div className="mt-2 text-xs text-slate-500 tabular-nums">
                {data.assets.length} tài sản cố định · {data.supplies.length} mã vật tư
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-xl p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">Tình trạng tài sản & Kho</span>
                <button
                  type="button"
                  onClick={() => onNavigate('assets', 'reports')}
                  className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-0.5 whitespace-nowrap"
                >
                  Kiểm kê
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div
                className={`mt-3 text-2xl font-semibold font-mono tabular-nums ${
                  damagedAssets + lowSupplies > 0 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {damagedAssets + lowSupplies} lưu ý
              </div>
              <div className="mt-2 text-xs text-slate-500 tabular-nums">
                {damagedAssets} tài sản hư hỏng · {lowSupplies} vật tư sắp hết
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200/90 rounded-xl p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Tăng ca của tôi (Tháng {Number(curMonth)}/{curYear})
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('overtime')}
                  className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-0.5 whitespace-nowrap"
                >
                  Lịch OT
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-semibold text-brand font-mono tabular-nums">
                  {totalOTHours} giờ
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  · {myMonthOTDays} ngày OT
                </span>
              </div>
              <div className="mt-2 text-xs text-slate-500 tabular-nums">
                {todayOTHours > 0
                  ? `Hôm nay đã đăng ký ${todayOTHours} giờ tăng ca`
                  : 'Hôm nay chưa đăng ký tăng ca'}
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-xl p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Đi muộn / Về sớm / Nghỉ của tôi
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('attendance')}
                  className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-0.5 whitespace-nowrap"
                >
                  Chi tiết
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div
                className={`mt-3 text-2xl font-semibold font-mono tabular-nums ${
                  pendingAttendance > 0 ? 'text-amber-700' : 'text-slate-900'
                }`}
              >
                {monthAttendance.length} đơn tháng {Number(curMonth)}
              </div>
              <div className="mt-2 text-xs text-slate-500 tabular-nums">
                {myMonthLateEarly} lần muộn/sớm · {myMonthLeave} lượt nghỉ · {pendingAttendance} chờ duyệt
              </div>
            </div>
          </div>
        )}
      </section>

      {isAdmin ? (
        <>
          {/* Row 3 (Admin): Overtime Bar Chart + Asset Status Donut */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
            <section className="xl:col-span-7 bg-white border border-slate-200/90 rounded-xl p-5 flex flex-col">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Thống kê giờ tăng ca theo thành viên
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Phân bổ tổng giờ tăng ca trong tháng {Number(curMonth)}/{curYear} ({monthOTPeople} nhân sự tham gia)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('overtime')}
                  className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  Mở lịch tăng ca
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={memberOTChartData}
                    margin={{ top: 8, right: 12, left: -16, bottom: 4 }}
                    barSize={28}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: '#475569', fontSize: 12 }}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: '#64748B', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      unit="h"
                    />
                    <Tooltip
                      cursor={{ fill: '#F8FAFC' }}
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar
                      dataKey="hours"
                      name="Tổng giờ OT (giờ)"
                      fill={CHART_PRIMARY}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="xl:col-span-5 bg-white border border-slate-200/90 rounded-xl p-5 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-3 mb-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Hiện trạng tài sản</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Phân loại tài sản đang sử dụng và hư hỏng
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('assets', 'assets')}
                  className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  Xem tài sản
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="relative h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={assetHealthData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={58}
                      outerRadius={82}
                      paddingAngle={2}
                      stroke="#FFFFFF"
                      strokeWidth={2}
                    >
                      {assetHealthData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                    {data.assets.length}
                  </span>
                  <span className="text-[11px] text-slate-500">Tài sản</span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-2">
                {assetHealthData.map((row) => {
                  const pct =
                    data.assets.length > 0 ? Math.round((row.value / data.assets.length) * 100) : 0;
                  return (
                    <div key={row.name} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 text-slate-700">
                        <span
                          className="h-2.5 w-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: row.color }}
                        />
                        <span>{row.name}</span>
                      </span>
                      <span className="font-mono tabular-nums font-medium text-slate-900">
                        {row.value} thiết bị ({pct}%)
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Row 4 (Admin): Attendance Chart + Quick Action Queues */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
            <section className="xl:col-span-7 bg-white border border-slate-200/90 rounded-xl p-5 flex flex-col">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Tổng hợp đi muộn, về sớm và nghỉ phép
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Chỉ hiển thị với quản trị viên — số lượt ghi nhận theo từng nhân sự
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('attendance')}
                  className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  Xem xếp loại A/B/C
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-5 text-xs text-slate-600 mb-3">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-xs inline-block"
                    style={{ backgroundColor: CHART_PRIMARY }}
                  />
                  Đi muộn / Về sớm
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-amber-500 inline-block" />
                  Nghỉ phép / Nghỉ việc riêng
                </span>
              </div>

              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={attendanceByMemberData}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
                    barGap={4}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fill: '#64748B', fontSize: 11 }}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={110}
                      tick={{ fill: '#334155', fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#F8FAFC' }}
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar
                      dataKey="lateOrEarly"
                      name="Đi muộn / Về sớm (lượt)"
                      fill={CHART_PRIMARY}
                      barSize={12}
                      radius={[0, 3, 3, 0]}
                    />
                    <Bar
                      dataKey="leave"
                      name="Nghỉ phép / Nghỉ (lượt)"
                      fill="#F59E0B"
                      barSize={12}
                      radius={[0, 3, 3, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="xl:col-span-5 bg-white border border-slate-200/90 rounded-xl p-5 flex flex-col justify-between">
              <div>
                <div className="mb-4">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Mục cần theo dõi & Xử lý nhanh
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Nhấn trực tiếp từng dòng để chuyển tới màn hình xử lý chi tiết
                  </p>
                </div>

                <div className="divide-y divide-slate-100 border-t border-b border-slate-100">
                  {quickQueues.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={item.onClick}
                      className="w-full py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 transition-colors group"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 group-hover:text-brand transition-colors">
                          {item.label}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 truncate">{item.detail}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-mono tabular-nums font-semibold whitespace-nowrap ${
                            item.highlight ? 'text-amber-700' : 'text-slate-400'
                          }`}
                        >
                          {item.countText}
                        </span>
                        <ArrowRight className="h-4 w-4 text-slate-300 group-hover:text-brand transition-colors" />
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-4 flex items-center justify-between text-xs text-slate-500">
                <span>Tồn kho vật tư hiện có</span>
                <button
                  type="button"
                  onClick={() => onNavigate('assets', 'supplies')}
                  className="font-medium text-brand hover:underline whitespace-nowrap"
                >
                  {totalSupplyUnits.toLocaleString('vi-VN')} đơn vị · Mở kho vật tư
                </button>
              </div>
            </section>
          </div>
        </>
      ) : (
        /* Row 3 (User): Personal Daily OT Chart + Personal Quick Links */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
          <section className="xl:col-span-7 bg-white border border-slate-200/90 rounded-xl p-5 flex flex-col">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Giờ tăng ca của tôi trong tháng {Number(curMonth)}/{curYear}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tổng cộng {totalOTHours} giờ trên {myMonthOTDays} ngày tăng ca
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('overtime')}
                className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                Mở lịch tăng ca
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={myDailyOTChartData}
                  margin={{ top: 8, right: 12, left: -16, bottom: 4 }}
                  barSize={28}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="day"
                    tick={{ fill: '#475569', fontSize: 12 }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    unit="h"
                  />
                  <Tooltip
                    cursor={{ fill: '#F8FAFC' }}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="hours"
                    name="Giờ OT của tôi (giờ)"
                    fill={CHART_PRIMARY}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="xl:col-span-5 bg-white border border-slate-200/90 rounded-xl p-5 flex flex-col justify-between">
            <div>
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-slate-900">
                  Mục cần theo dõi của tôi
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Nhấn trực tiếp để xem chi tiết công việc, tăng ca hoặc đi muộn / về sớm của bạn
                </p>
              </div>

              <div className="divide-y divide-slate-100 border-t border-b border-slate-100">
                {quickQueues.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.onClick}
                    className="w-full py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 transition-colors group"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 group-hover:text-brand transition-colors">
                        {item.label}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 truncate">{item.detail}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-xs font-mono tabular-nums font-semibold whitespace-nowrap ${
                          item.highlight ? 'text-amber-700' : 'text-slate-400'
                        }`}
                      >
                        {item.countText}
                      </span>
                      <ArrowRight className="h-4 w-4 text-slate-300 group-hover:text-brand transition-colors" />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
