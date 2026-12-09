import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronRight,
  CornerDownRight,
  Download,
  Eye,
  Layers,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  TaskPeriodType,
  TaskPriority,
  TaskStatus,
  TaskSubtask,
  TeamMember,
  TeamTask,
} from '../../types/workspace';
import {
  exportSheetsToExcel,
  formatDateVN,
  generateId,
  getTodayISO,
} from '../../utils/formatters';
import { Avatar, EmptyState, Modal, StatusText } from '../ui/Primitives';

interface TasksViewProps {
  tasks: TeamTask[];
  members: TeamMember[];
  currentUser: TeamMember;
  initialPeriod?: 'all' | TaskPeriodType;
  externalCreateTrigger?: number;
  onSaveTask: (task: TeamTask, customNotice?: string) => void;
  onDeleteTask: (id: string) => void;
}

const TASK_PRIORITIES: TaskPriority[] = ['Cao', 'Trung bình', 'Thấp'];
const TASK_STATUSES: TaskStatus[] = ['Chờ xử lý', 'Đang thực hiện', 'Hoàn thành'];

const PERIOD_META: Record<
  TaskPeriodType,
  { label: string; shortLabel: string; icon: typeof Calendar }
> = {
  day: { label: 'Việc hôm nay', shortLabel: 'Hôm nay', icon: Calendar },
  month: { label: 'Việc tháng', shortLabel: 'Việc tháng', icon: CalendarDays },
  year: { label: 'Việc năm', shortLabel: 'Việc năm', icon: CalendarRange },
};

function getPeriodType(task: TeamTask): TaskPeriodType {
  if (task.periodType === 'month' || task.periodType === 'year') {
    return task.periodType;
  }
  return 'day';
}

function getDefaultDueDate(period: TaskPeriodType, today: string): string {
  const [yStr, mStr] = today.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (period === 'day') return today;
  if (period === 'month') {
    const lastDay = new Date(y, m, 0).getDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  }
  return `${y}-12-31`;
}

function getTaskProgress(task: TeamTask): {
  done: number;
  total: number;
  percent: number;
  hasSubtasks: boolean;
} {
  const list = task.subtasks ?? [];
  const total = list.length;
  if (total > 0) {
    const done = list.filter((s) => s.completed).length;
    return {
      done,
      total,
      percent: Math.round((done / total) * 100),
      hasSubtasks: true,
    };
  }
  return {
    done: task.status === 'Hoàn thành' ? 1 : 0,
    total: 0,
    percent: task.status === 'Hoàn thành' ? 100 : 0,
    hasSubtasks: false,
  };
}

export function TasksView({
  tasks,
  members,
  currentUser,
  initialPeriod = 'day',
  externalCreateTrigger = 0,
  onSaveTask,
  onDeleteTask,
}: TasksViewProps) {
  const today = getTodayISO();
  const [todayYear, todayMonth] = today.split('-');
  const isAdmin = currentUser.accessRole === 'admin';

  // Period tab: all | day | month | year
  const [periodTab, setPeriodTab] = useState<'all' | TaskPeriodType>(initialPeriod);

  // Quick task creation (available to BOTH User and Admin, with assignee selection)
  const [quickTitle, setQuickTitle] = useState('');
  const [quickPeriod, setQuickPeriod] = useState<TaskPeriodType>(
    initialPeriod === 'all' ? 'day' : initialPeriod
  );
  const [quickAssigneeId, setQuickAssigneeId] = useState(currentUser.id);
  const [quickPriority, setQuickPriority] = useState<TaskPriority>('Trung bình');
  const [quickStatus, setQuickStatus] = useState<TaskStatus>('Chờ xử lý');

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'Tất cả' | 'Hoàn thành' | 'Chờ xử lý' | 'Đang thực hiện'
  >('Tất cả');
  const [memberFilter, setMemberFilter] = useState<string>('Tất cả');

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formPeriod, setFormPeriod] = useState<TaskPeriodType>('day');
  const [formAssignee, setFormAssignee] = useState(currentUser.id);
  const [formPriority, setFormPriority] = useState<TaskPriority>('Trung bình');
  const [formStatus, setFormStatus] = useState<TaskStatus>('Chờ xử lý');
  const [formWorkDate, setFormWorkDate] = useState(today);
  const [formDueDate, setFormDueDate] = useState(today);
  const [formSubtasks, setFormSubtasks] = useState<TaskSubtask[]>([]);
  const [formSubtaskDraft, setFormSubtaskDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<TeamTask | null>(null);

  // Expanded parent tasks (click task title to reveal subtask checklist)
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});
  const [inlineSubtaskDrafts, setInlineSubtaskDrafts] = useState<Record<string, string>>({});

  // Non-admin users only see their own assigned tasks; Admins see all tasks
  const scopedTasks = useMemo(
    () => (isAdmin ? tasks : tasks.filter((t) => t.assigneeId === currentUser.id)),
    [tasks, isAdmin, currentUser.id]
  );

  // Task Detail Popup Modal
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);

  const detailTask = useMemo(
    () => (detailTaskId ? scopedTasks.find((t) => t.id === detailTaskId) ?? null : null),
    [scopedTasks, detailTaskId]
  );

  useEffect(() => {
    setPeriodTab(initialPeriod);
    if (initialPeriod !== 'all') {
      setQuickPeriod(initialPeriod);
    }
  }, [initialPeriod]);

  useEffect(() => {
    setQuickAssigneeId(currentUser.id);
    if (!isAdmin) {
      setMemberFilter('Tất cả');
    }
  }, [currentUser.id, isAdmin]);

  useEffect(() => {
    if (externalCreateTrigger > 0) {
      openCreateModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalCreateTrigger]);

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  // Period counts across visible tasks
  const periodCounts = useMemo(() => {
    let day = 0;
    let month = 0;
    let year = 0;
    for (const t of scopedTasks) {
      const p = getPeriodType(t);
      if (p === 'day') day += 1;
      else if (p === 'month') month += 1;
      else year += 1;
    }
    return { all: scopedTasks.length, day, month, year };
  }, [scopedTasks]);

  // Scope tasks by period tab first (for KPI strip)
  const periodScopedTasks = useMemo(() => {
    if (periodTab === 'all') return scopedTasks;
    return scopedTasks.filter((t) => getPeriodType(t) === periodTab);
  }, [scopedTasks, periodTab]);

  // KPI metrics for current period tab
  const kpiStats = useMemo(() => {
    const total = periodScopedTasks.length;
    const completed = periodScopedTasks.filter((t) => t.status === 'Hoàn thành').length;
    const waiting = periodScopedTasks.filter((t) => t.status === 'Chờ xử lý').length;
    const inProgress = periodScopedTasks.filter((t) => t.status === 'Đang thực hiện').length;
    const incomplete = total - completed;
    const completionPct = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, completed, incomplete, waiting, inProgress, completionPct };
  }, [periodScopedTasks]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return periodScopedTasks
      .filter((t) => {
        if (statusFilter === 'Hoàn thành' && t.status !== 'Hoàn thành') return false;
        if (statusFilter === 'Chờ xử lý' && t.status !== 'Chờ xử lý') return false;
        if (statusFilter === 'Đang thực hiện' && t.status !== 'Đang thực hiện') return false;

        if (memberFilter === '__mine__' && t.assigneeId !== currentUser.id) return false;
        if (memberFilter === '__assigned_by_me__' && t.createdById !== currentUser.id) {
          return false;
        }
        if (
          memberFilter !== 'Tất cả' &&
          memberFilter !== '__mine__' &&
          memberFilter !== '__assigned_by_me__' &&
          t.assigneeId !== memberFilter
        ) {
          return false;
        }

        if (!q) return true;
        const assigneeName = memberMap.get(t.assigneeId)?.name.toLowerCase() ?? '';
        const creatorName = t.createdById
          ? memberMap.get(t.createdById)?.name.toLowerCase() ?? ''
          : '';
        const subtaskMatch = (t.subtasks ?? []).some((s) =>
          s.title.toLowerCase().includes(q)
        );
        return (
          t.title.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          assigneeName.includes(q) ||
          creatorName.includes(q) ||
          subtaskMatch ||
          (t.relatedAssetCode?.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => {
        const aDone = a.status === 'Hoàn thành' ? 1 : 0;
        const bDone = b.status === 'Hoàn thành' ? 1 : 0;
        return aDone - bDone;
      });
  }, [periodScopedTasks, search, statusFilter, memberFilter, currentUser.id, memberMap]);

  function handleSelectPeriodTab(next: 'all' | TaskPeriodType) {
    setPeriodTab(next);
    if (next !== 'all') {
      setQuickPeriod(next);
    }
  }

  function handleQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title) return;
    const targetAssigneeId = isAdmin ? quickAssigneeId : currentUser.id;
    const assigneeName = memberMap.get(targetAssigneeId)?.name ?? currentUser.name;
    const dueDate = getDefaultDueDate(quickPeriod, today);
    onSaveTask(
      {
        id: generateId('tsk'),
        title,
        description: '',
        assigneeId: targetAssigneeId,
        createdById: currentUser.id,
        periodType: quickPeriod,
        priority: quickPriority,
        status: quickStatus,
        reviewStatus: 'Chưa đánh giá',
        workDate: today,
        dueDate,
        category: 'Vận hành nhóm',
        createdAt: today,
      },
      isAdmin
        ? `Đã tạo công việc ${PERIOD_META[quickPeriod].label.toLowerCase()} và giao cho ${assigneeName}`
        : `Đã tạo công việc ${PERIOD_META[quickPeriod].label.toLowerCase()} của tôi`
    );
    setQuickTitle('');
  }

  function handleCompleteTask(task: TeamTask) {
    if (task.status === 'Hoàn thành') return;
    const nowIso = new Date().toISOString();
    const completedSubtasks = (task.subtasks ?? []).map((s) =>
      s.completed ? s : { ...s, completed: true, completedAt: nowIso }
    );
    onSaveTask(
      {
        ...task,
        status: 'Hoàn thành',
        reviewStatus: 'Chưa đánh giá',
        completedAt: nowIso,
        subtasks: completedSubtasks,
      },
      `Đã xác nhận hoàn thành: "${task.title}"`
    );
  }

  function handleRestartTask(task: TeamTask) {
    if (!isAdmin) return;
    onSaveTask(
      {
        ...task,
        status: 'Đang thực hiện',
        reviewStatus: 'Chưa đánh giá',
        completedAt: undefined,
      },
      `Đã khởi động lại công việc: "${task.title}"`
    );
  }

  function handleStartTask(task: TeamTask) {
    onSaveTask(
      {
        ...task,
        status: 'Đang thực hiện',
      },
      `Đã chuyển sang Đang thực hiện: "${task.title}"`
    );
  }

  function toggleExpandTask(taskId: string) {
    setExpandedTaskIds((prev) => ({ ...prev, [taskId]: !prev[taskId] }));
  }

  function handleToggleSubtask(task: TeamTask, subtaskId: string) {
    if (task.status === 'Hoàn thành') return;
    const nowIso = new Date().toISOString();
    const nextSubtasks = (task.subtasks ?? []).map((s) =>
      s.id === subtaskId
        ? { ...s, completed: !s.completed, completedAt: !s.completed ? nowIso : undefined }
        : s
    );
    const doneCount = nextSubtasks.filter((s) => s.completed).length;
    const nextStatus: TaskStatus =
      doneCount > 0 && task.status === 'Chờ xử lý' ? 'Đang thực hiện' : task.status;
    const pct = nextSubtasks.length > 0 ? Math.round((doneCount / nextSubtasks.length) * 100) : 0;

    onSaveTask(
      {
        ...task,
        status: nextStatus,
        subtasks: nextSubtasks,
      },
      `Tiến độ "${task.title}": ${pct}% (${doneCount}/${nextSubtasks.length} việc con)`
    );
  }

  function handleAddInlineSubtask(task: TeamTask, rawTitle?: string) {
    if (task.status === 'Hoàn thành') return;
    const title = (rawTitle ?? inlineSubtaskDrafts[task.id] ?? '').trim();
    if (!title) return;
    const nextSubtasks: TaskSubtask[] = [
      ...(task.subtasks ?? []),
      {
        id: generateId('sub'),
        title,
        completed: false,
      },
    ];
    onSaveTask(
      {
        ...task,
        subtasks: nextSubtasks,
      },
      `Đã thêm công việc con vào "${task.title}"`
    );
    setInlineSubtaskDrafts((prev) => ({ ...prev, [task.id]: '' }));
    setExpandedTaskIds((prev) => ({ ...prev, [task.id]: true }));
  }

  function handleRemoveSubtask(task: TeamTask, subtaskId: string) {
    if (task.status === 'Hoàn thành') return;
    const nextSubtasks = (task.subtasks ?? []).filter((s) => s.id !== subtaskId);
    onSaveTask(
      {
        ...task,
        subtasks: nextSubtasks,
      },
      `Đã xóa công việc con khỏi "${task.title}"`
    );
  }

  function handleAddFormSubtask() {
    const title = formSubtaskDraft.trim();
    if (!title) return;
    setFormSubtasks((prev) => [
      ...prev,
      { id: generateId('sub'), title, completed: false },
    ]);
    setFormSubtaskDraft('');
  }

  function openCreateModal() {
    const defaultPeriod: TaskPeriodType = periodTab === 'all' ? 'day' : periodTab;
    setEditingId(null);
    setFormTitle('');
    setFormDesc('');
    setFormPeriod(defaultPeriod);
    setFormAssignee(currentUser.id);
    setFormPriority('Trung bình');
    setFormStatus('Chờ xử lý');
    setFormWorkDate(today);
    setFormDueDate(getDefaultDueDate(defaultPeriod, today));
    setFormSubtasks([]);
    setFormSubtaskDraft('');
    setModalOpen(true);
  }

  function openEditModal(task: TeamTask) {
    if (task.status === 'Hoàn thành') return;
    setEditingId(task.id);
    setFormTitle(task.title);
    setFormDesc(task.description);
    setFormPeriod(getPeriodType(task));
    setFormAssignee(task.assigneeId);
    setFormPriority(task.priority);
    setFormStatus(task.status);
    setFormWorkDate(task.workDate);
    setFormDueDate(task.dueDate);
    setFormSubtasks((task.subtasks ?? []).map((s) => ({ ...s })));
    setFormSubtaskDraft('');
    setModalOpen(true);
  }

  function handleModalSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!formTitle.trim()) return;
    const prev = scopedTasks.find((t) => t.id === editingId);
    const pendingDraft = formSubtaskDraft.trim();
    const mergedSubtasks = pendingDraft
      ? [...formSubtasks, { id: generateId('sub'), title: pendingDraft, completed: false }]
      : formSubtasks;
    const finalSubtasks =
      formStatus === 'Hoàn thành'
        ? mergedSubtasks.map((s) =>
            s.completed ? s : { ...s, completed: true, completedAt: new Date().toISOString() }
          )
        : mergedSubtasks;

    onSaveTask({
      id: editingId ?? generateId('tsk'),
      title: formTitle.trim(),
      description: formDesc.trim(),
      assigneeId: isAdmin ? formAssignee : currentUser.id,
      createdById: prev?.createdById ?? currentUser.id,
      periodType: formPeriod,
      priority: formPriority,
      status: formStatus,
      reviewStatus: 'Chưa đánh giá',
      workDate: formWorkDate,
      dueDate: formDueDate,
      completedAt:
        formStatus === 'Hoàn thành' ? prev?.completedAt ?? new Date().toISOString() : undefined,
      relatedAssetCode: prev?.relatedAssetCode,
      category: prev?.category ?? 'Vận hành nhóm',
      subtasks: finalSubtasks,
      createdAt: prev?.createdAt ?? today,
    });
    setModalOpen(false);
  }

  function handleExportExcel() {
    const detailHeaders = [
      'STT',
      'Chu kỳ',
      'Tiêu đề công việc',
      'Tiến độ (%)',
      'Việc con',
      'Mô tả',
      'Hạng mục',
      'Người giao',
      'Người thực hiện',
      'Độ ưu tiên',
      'Trạng thái',
      'Ngày bắt đầu',
      'Hạn hoàn thành',
    ];
    const detailRows: (string | number)[][] = filteredTasks.map((t, idx) => {
      const progress = getTaskProgress(t);
      return [
        idx + 1,
        PERIOD_META[getPeriodType(t)].label,
        t.title,
        `${progress.percent}%`,
        progress.hasSubtasks ? `${progress.done}/${progress.total}` : '—',
        t.description,
        t.category,
        t.createdById ? memberMap.get(t.createdById)?.name ?? '' : '',
        memberMap.get(t.assigneeId)?.name ?? '',
        t.priority,
        t.status === 'Chờ xử lý' ? 'Đang chờ' : t.status,
        formatDateVN(t.workDate),
        formatDateVN(t.dueDate),
      ];
    });

    const summaryHeaders = [
      'Chu kỳ',
      'Tổng công việc',
      'Hoàn thành',
      'Chưa hoàn thành',
      'Đang thực hiện',
      'Đang chờ',
    ];
    const summaryRows: (string | number)[][] = (['day', 'month', 'year'] as TaskPeriodType[]).map(
      (p) => {
        const subset = scopedTasks.filter((t) => getPeriodType(t) === p);
        const done = subset.filter((t) => t.status === 'Hoàn thành').length;
        const waiting = subset.filter((t) => t.status === 'Chờ xử lý').length;
        const inProgress = subset.filter((t) => t.status === 'Đang thực hiện').length;
        return [
          PERIOD_META[p].label,
          subset.length,
          done,
          subset.length - done,
          inProgress,
          waiting,
        ];
      }
    );

    exportSheetsToExcel(`Quan_ly_cong_viec_${today}.xlsx`, [
      { name: 'Danh sách công việc', headers: detailHeaders, rows: detailRows },
      { name: 'Tổng hợp chu kỳ', headers: summaryHeaders, rows: summaryRows },
    ]);
  }

  const periodTabs: {
    id: 'all' | TaskPeriodType;
    label: string;
    count: number;
    icon: typeof Layers;
  }[] = [
    { id: 'day', label: 'Việc hôm nay', count: periodCounts.day, icon: Calendar },
    { id: 'month', label: 'Việc tháng', count: periodCounts.month, icon: CalendarDays },
    { id: 'year', label: 'Việc năm', count: periodCounts.year, icon: CalendarRange },
    { id: 'all', label: 'Tất cả', count: periodCounts.all, icon: Layers },
  ];

  const periodContextLabel =
    periodTab === 'day'
      ? `Hôm nay (${formatDateVN(today)})`
      : periodTab === 'month'
        ? `Tháng ${Number(todayMonth)}/${todayYear}`
        : periodTab === 'year'
          ? `Năm ${todayYear}`
          : 'Tất cả chu kỳ';

  return (
    <div className="space-y-5">
      {/* Period Switcher (Việc hôm nay / Việc tháng / Việc năm / Tất cả) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200/90 rounded-lg">
          {periodTabs.map((tab) => {
            const Icon = tab.icon;
            const active = periodTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectPeriodTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-brand text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{tab.label}</span>
                <span
                  className={`font-mono tabular-nums text-[11px] ${
                    active ? 'text-white/85' : 'text-slate-400'
                  }`}
                >
                  ({tab.count})
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleExportExcel}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Xuất Excel</span>
        </button>
      </div>

      {/* 4 Clean KPI Cards for Selected Period (click to quick-filter) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setStatusFilter('Tất cả')}
          className={`text-left bg-white border rounded-xl p-4 transition-colors cursor-pointer ${
            statusFilter === 'Tất cả'
              ? 'border-brand ring-1 ring-brand/20'
              : 'border-slate-200/90 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">
            Tổng công việc — {periodContextLabel}
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {kpiStats.total} việc
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            Hôm nay: {periodCounts.day} · Tháng: {periodCounts.month} · Năm: {periodCounts.year}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('Hoàn thành')}
          className={`text-left bg-white border rounded-xl p-4 transition-colors cursor-pointer ${
            statusFilter === 'Hoàn thành'
              ? 'border-emerald-500 ring-1 ring-emerald-500/20'
              : 'border-slate-200/90 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">Đã hoàn thành</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
              {kpiStats.completed} việc
            </span>
            <span className="text-xs font-mono tabular-nums text-emerald-600">
              ({kpiStats.completionPct}%)
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Nhấn để xem danh sách đã hoàn thành
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('Đang thực hiện')}
          className={`text-left bg-white border rounded-xl p-4 transition-colors cursor-pointer ${
            statusFilter === 'Đang thực hiện'
              ? 'border-brand ring-1 ring-brand/20'
              : 'border-slate-200/90 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">Đang thực hiện</div>
          <div className="mt-2 text-2xl font-semibold text-brand font-mono tabular-nums">
            {kpiStats.inProgress} việc
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            Nhấn để xem công việc đang thực hiện
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('Chờ xử lý')}
          className={`text-left bg-white border rounded-xl p-4 transition-colors cursor-pointer ${
            statusFilter === 'Chờ xử lý'
              ? 'border-amber-500 ring-1 ring-amber-500/20'
              : 'border-slate-200/90 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">Chờ xử lý</div>
          <div className="mt-2 text-2xl font-semibold text-amber-700 font-mono tabular-nums">
            {kpiStats.waiting} việc
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Đầu việc mới chưa bắt đầu
          </div>
        </button>
      </div>

      {/* Quick Create Bar */}
      <form
        onSubmit={handleQuickAdd}
        className="bg-white border border-slate-200/90 rounded-xl p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {isAdmin
                ? 'Tạo đầu mục công việc & chỉ định người thực hiện'
                : 'Tạo đầu mục công việc của tôi'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isAdmin
                ? 'Thêm đầu việc theo ngày / tháng / năm và giao trực tiếp cho thành viên trong phòng'
                : 'Thêm nhanh đầu việc cá nhân theo ngày / tháng / năm'}
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="text-xs font-medium text-brand hover:underline whitespace-nowrap"
          >
            Mở form chi tiết
          </button>
        </div>

        <div className="flex flex-col xl:flex-row items-stretch xl:items-center gap-2.5">
          <input
            type="text"
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            placeholder={
              isAdmin ? 'Nhập đầu mục công việc cần giao...' : 'Nhập đầu mục công việc của tôi...'
            }
            className="flex-1 px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-brand focus:outline-none"
          />

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={quickPeriod}
              onChange={(e) => setQuickPeriod(e.target.value as TaskPeriodType)}
              aria-label="Chu kỳ công việc"
              className="px-2.5 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              <option value="day">Việc hôm nay</option>
              <option value="month">Việc tháng</option>
              <option value="year">Việc năm</option>
            </select>

            {isAdmin && (
              <select
                value={quickAssigneeId}
                onChange={(e) => setQuickAssigneeId(e.target.value)}
                aria-label="Chỉ định người thực hiện"
                className="px-2.5 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    Giao: {m.name} {m.id === currentUser.id ? '(Tôi)' : ''}
                  </option>
                ))}
              </select>
            )}

            <select
              value={quickStatus}
              onChange={(e) => setQuickStatus(e.target.value as TaskStatus)}
              aria-label="Trạng thái ban đầu"
              className="px-2.5 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              <option value="Chờ xử lý">Chờ xử lý</option>
              <option value="Đang thực hiện">Đang thực hiện</option>
              <option value="Hoàn thành">Hoàn thành</option>
            </select>

            <select
              value={quickPriority}
              onChange={(e) => setQuickPriority(e.target.value as TaskPriority)}
              aria-label="Độ ưu tiên"
              className="px-2.5 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              {TASK_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  Ưu tiên {p}
                </option>
              ))}
            </select>

            <button
              type="submit"
              disabled={!quickTitle.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isAdmin ? 'Giao việc' : 'Thêm việc'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isAdmin
                  ? 'Tìm tiêu đề, mô tả, người giao, người làm...'
                  : 'Tìm tiêu đề hoặc mô tả công việc của tôi...'
              }
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-brand focus:outline-none"
            />
          </div>

          {isAdmin && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={memberFilter}
                onChange={(e) => setMemberFilter(e.target.value)}
                aria-label="Lọc theo thành viên"
                className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
              >
                <option value="Tất cả">Tất cả thành viên</option>
                <option value="__mine__">Việc giao cho tôi ({currentUser.name})</option>
                <option value="__assigned_by_me__">Việc do tôi tạo / giao</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.accessRole === 'admin' ? 'Admin' : 'User'})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-100">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
            {(
              [
                { id: 'Tất cả', label: 'Tất cả', count: kpiStats.total },
                { id: 'Chờ xử lý', label: 'Chờ xử lý', count: kpiStats.waiting },
                { id: 'Đang thực hiện', label: 'Đang thực hiện', count: kpiStats.inProgress },
                { id: 'Hoàn thành', label: 'Hoàn thành', count: kpiStats.completed },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{opt.label}</span>
                <span className="ml-1 font-mono tabular-nums text-[11px] text-slate-400">
                  ({opt.count})
                </span>
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {periodContextLabel} · Hiển thị {filteredTasks.length} đầu việc
          </div>
        </div>
      </div>

      {/* Numbered Task Table — matching Duyệt / Từ chối pattern from AttendanceView */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filteredTasks.length === 0 ? (
          <EmptyState
            title="Chưa có đầu việc nào khớp bộ lọc"
            description="Tạo đầu mục công việc mới ở khung phía trên hoặc chuyển sang xem chu kỳ và trạng thái khác."
            actionLabel="Xem tất cả công việc"
            onAction={() => {
              setPeriodTab('all');
              setStatusFilter('Tất cả');
              setMemberFilter('Tất cả');
              setSearch('');
            }}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap w-14">STT</th>
                  <th className="py-3 px-4 whitespace-nowrap">Tên công việc</th>
                  <th className="py-3 px-4 whitespace-nowrap">Ưu tiên</th>
                  <th className="py-3 px-4 whitespace-nowrap">Tiến độ</th>
                  <th className="py-3 px-4 whitespace-nowrap">Trạng thái</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredTasks.map((task, index) => {
                  const isDone = task.status === 'Hoàn thành';
                  const isWaiting = task.status === 'Chờ xử lý';
                  const canManage =
                    isAdmin ||
                    task.assigneeId === currentUser.id ||
                    task.createdById === currentUser.id;
                  const progress = getTaskProgress(task);
                  const subtasks = [...(task.subtasks ?? [])].sort(
                    (a, b) => Number(a.completed) - Number(b.completed)
                  );
                  const isExpanded = Boolean(expandedTaskIds[task.id]);
                  const draftValue = inlineSubtaskDrafts[task.id] ?? '';
                  const allSubtasksDone =
                    progress.hasSubtasks && progress.done === progress.total && !isDone;

                  return (
                    <React.Fragment key={task.id}>
                      {/* Parent Task Row */}
                      <tr
                        className={`transition-colors ${
                          isExpanded ? 'bg-slate-50/75' : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="py-3 px-4 align-middle text-xs font-mono tabular-nums font-semibold whitespace-nowrap">
                          <span className={isDone ? 'text-sky-500' : 'text-rose-400'}>
                            {index + 1}.
                          </span>
                        </td>
                        <td className="py-3 px-4 align-middle min-w-[260px]">
                          <button
                            type="button"
                            onClick={() => toggleExpandTask(task.id)}
                            aria-expanded={isExpanded}
                            className="group inline-flex items-center gap-1.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/30 rounded"
                            title={
                              isExpanded
                                ? 'Thu gọn danh sách công việc con'
                                : 'Nhấn để mở danh sách công việc con'
                            }
                          >
                            <ChevronRight
                              className={`h-4 w-4 shrink-0 text-slate-400 group-hover:text-slate-700 transition-transform duration-150 ${
                                isExpanded ? 'rotate-90 text-brand' : ''
                              }`}
                            />
                            <span
                              className={`text-sm font-medium group-hover:underline transition-colors ${
                                isDone
                                  ? 'text-sky-600 group-hover:text-sky-700'
                                  : 'text-rose-500 group-hover:text-rose-600'
                              }`}
                            >
                              {task.title}
                            </span>
                            {progress.hasSubtasks && (
                              <span className="text-[11px] font-mono tabular-nums text-slate-400 ml-1 whitespace-nowrap">
                                ({progress.done}/{progress.total} việc con)
                              </span>
                            )}
                          </button>
                        </td>
                        <td className="py-3 px-4 align-middle whitespace-nowrap">
                          <StatusText
                            label={task.priority}
                            tone={
                              task.priority === 'Cao'
                                ? 'danger'
                                : task.priority === 'Trung bình'
                                  ? 'warning'
                                  : 'neutral'
                            }
                          />
                        </td>
                        <td className="py-3 px-4 align-middle whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <div
                              className="h-1.5 w-20 bg-slate-100 rounded-full overflow-hidden shrink-0"
                              role="progressbar"
                              aria-valuenow={progress.percent}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label={`Tiến độ hoàn thành ${progress.percent}%`}
                            >
                              <div
                                className={`h-full rounded-full transition-all duration-200 ${
                                  progress.percent === 100
                                    ? 'bg-emerald-500'
                                    : progress.percent > 0
                                      ? 'bg-brand'
                                      : 'bg-slate-200'
                                }`}
                                style={{ width: `${progress.percent}%` }}
                              />
                            </div>
                            <span
                              className={`text-xs font-mono tabular-nums font-semibold w-9 ${
                                progress.percent === 100
                                  ? 'text-emerald-700'
                                  : progress.percent > 0
                                    ? 'text-brand'
                                    : 'text-slate-400'
                              }`}
                            >
                              {progress.percent}%
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 align-middle whitespace-nowrap">
                          <StatusText
                            label={
                              isDone
                                ? 'Hoàn thành'
                                : isWaiting
                                  ? 'Chờ xử lý'
                                  : 'Đang thực hiện'
                            }
                            tone={isDone ? 'success' : isWaiting ? 'warning' : 'info'}
                          />
                        </td>
                        <td className="py-3 px-4 align-middle text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {!isDone && canManage && (
                              <button
                                type="button"
                                onClick={() => {
                                  setExpandedTaskIds((prev) => ({ ...prev, [task.id]: true }));
                                }}
                                aria-label={`Thêm công việc con cho ${task.title}`}
                                title="Thêm công việc con"
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-brand bg-brand-soft/80 hover:bg-brand-soft rounded transition-colors whitespace-nowrap cursor-pointer"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>Việc con</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setDetailTaskId(task.id)}
                              aria-label={`Xem chi tiết ${task.title}`}
                              title="Xem chi tiết"
                              className="p-1.5 text-slate-400 hover:text-brand hover:bg-brand-soft/60 rounded transition-colors cursor-pointer"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            {!isDone ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleCompleteTask(task)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                                    allSubtasksDone
                                      ? 'text-white bg-emerald-600 hover:bg-emerald-700'
                                      : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                                  }`}
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  <span>Hoàn thành</span>
                                </button>
                                {canManage && (
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(task)}
                                    aria-label={`Chỉnh sửa công việc ${task.title}`}
                                    title="Chỉnh sửa"
                                    className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </button>
                                )}
                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(task)}
                                    aria-label={`Xóa công việc ${task.title}`}
                                    title="Xóa"
                                    className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </>
                            ) : isAdmin ? (
                              <button
                                type="button"
                                onClick={() => setDetailTaskId(task.id)}
                                title="Nhấn để khởi động lại hoặc xóa đề mục"
                                className="text-xs text-slate-500 hover:text-brand hover:underline transition-colors cursor-pointer ml-1"
                              >
                                Đã khóa
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400 ml-1">Đã khóa</span>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* Aligned Subtask Rows when Parent Task is Expanded */}
                      {isExpanded &&
                        subtasks.map((sub, subIdx) => (
                          <tr
                            key={sub.id}
                            className="bg-slate-50/60 hover:bg-slate-100/60 transition-colors"
                          >
                            <td className="py-2.5 px-4 align-middle text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap">
                              {index + 1}.{subIdx + 1}
                            </td>
                            <td className="py-2.5 px-4 pl-9 align-middle min-w-[260px]">
                              <div className="inline-flex items-center gap-2">
                                <CornerDownRight className="h-3.5 w-3.5 text-slate-300 shrink-0" />
                                <span
                                  className={`text-sm ${
                                    sub.completed
                                      ? 'line-through text-slate-400'
                                      : 'text-slate-800'
                                  }`}
                                >
                                  {sub.title}
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-4 align-middle text-xs text-slate-400 whitespace-nowrap">
                              —
                            </td>
                            <td className="py-2.5 px-4 align-middle whitespace-nowrap">
                              <span
                                className={`text-xs font-mono tabular-nums font-medium ${
                                  sub.completed ? 'text-emerald-700' : 'text-slate-400'
                                }`}
                              >
                                {sub.completed ? '100%' : '0%'}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 align-middle whitespace-nowrap">
                              <StatusText
                                label={sub.completed ? 'Hoàn thành' : 'Chưa xong'}
                                tone={sub.completed ? 'success' : 'neutral'}
                              />
                            </td>
                            <td className="py-2.5 px-4 align-middle text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                {!isDone ? (
                                  <>
                                    {sub.completed ? (
                                      <button
                                        type="button"
                                        onClick={() => handleToggleSubtask(task, sub.id)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded transition-colors whitespace-nowrap cursor-pointer"
                                        title="Nhấn để bỏ đánh dấu hoàn thành"
                                      >
                                        <RotateCcw className="h-3 w-3" />
                                        <span>Bỏ chọn</span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => handleToggleSubtask(task, sub.id)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded transition-colors whitespace-nowrap cursor-pointer"
                                      >
                                        <Check className="h-3.5 w-3.5" />
                                        <span>Hoàn thành</span>
                                      </button>
                                    )}
                                    {canManage && (
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveSubtask(task, sub.id)}
                                        aria-label={`Xóa công việc con ${sub.title}`}
                                        title="Xóa việc con"
                                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                                      >
                                        <X className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </>
                                ) : (
                                  <span className="text-xs text-slate-400">Đã khóa</span>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}

                      {/* Inline Add Subtask Row when Parent Task is Expanded */}
                      {isExpanded && !isDone && canManage && (
                        <tr className="bg-slate-50/90">
                          <td className="py-2.5 px-4 align-middle text-xs font-mono text-slate-400 whitespace-nowrap">
                            +
                          </td>
                          <td colSpan={4} className="py-2.5 px-4 pl-9 align-middle">
                            <input
                              type="text"
                              value={draftValue}
                              onChange={(e) =>
                                setInlineSubtaskDrafts((prev) => ({
                                  ...prev,
                                  [task.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddInlineSubtask(task);
                                }
                              }}
                              placeholder={
                                subtasks.length === 0
                                  ? 'Chưa có mục con — nhập tên công việc con cần làm rồi nhấn Enter...'
                                  : 'Thêm công việc con khác rồi nhấn Enter...'
                              }
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:border-brand focus:outline-none"
                            />
                          </td>
                          <td className="py-2.5 px-4 align-middle text-right whitespace-nowrap">
                            <button
                              type="button"
                              disabled={!draftValue.trim()}
                              onClick={() => handleAddInlineSubtask(task)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Thêm việc con</span>
                            </button>
                          </td>
                        </tr>
                      )}

                      {isExpanded && subtasks.length === 0 && (isDone || !canManage) && (
                        <tr className="bg-slate-50/75">
                          <td
                            colSpan={6}
                            className="py-2.5 px-4 pl-14 text-xs text-slate-400"
                          >
                            {isDone
                              ? 'Công việc lớn đã hoàn thành và không có mục con.'
                              : 'Chưa có công việc con nào trong đầu việc này.'}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Task Detail Popup Modal (opened by clicking task title) */}
      <Modal
        open={Boolean(detailTask)}
        onClose={() => setDetailTaskId(null)}
        title={detailTask?.title ?? 'Chi tiết công việc'}
        subtitle={
          detailTask
            ? `${PERIOD_META[getPeriodType(detailTask)].label} · ${detailTask.category}`
            : undefined
        }
        maxWidthClass="max-w-xl"
      >
        {detailTask && (() => {
          const assignee = memberMap.get(detailTask.assigneeId);
          const creator = detailTask.createdById
            ? memberMap.get(detailTask.createdById)
            : undefined;
          const isDone = detailTask.status === 'Hoàn thành';
          const isWaiting = detailTask.status === 'Chờ xử lý';
          const canManage =
            isAdmin ||
            detailTask.assigneeId === currentUser.id ||
            detailTask.createdById === currentUser.id;

          return (
            <div className="space-y-4">
              {/* Status & Priority Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 bg-slate-50 border border-slate-200/80 rounded-lg text-xs">
                <div>
                  <div className="text-slate-500 mb-1">Trạng thái</div>
                  <StatusText
                    label={
                      isDone
                        ? 'Hoàn thành'
                        : isWaiting
                          ? 'Chờ xử lý'
                          : 'Đang thực hiện'
                    }
                    tone={isDone ? 'success' : isWaiting ? 'warning' : 'info'}
                  />
                </div>
                <div>
                  <div className="text-slate-500 mb-1">Mức độ ưu tiên</div>
                  <StatusText
                    label={detailTask.priority}
                    tone={
                      detailTask.priority === 'Cao'
                        ? 'danger'
                        : detailTask.priority === 'Trung bình'
                          ? 'warning'
                          : 'neutral'
                    }
                  />
                </div>
                <div>
                  <div className="text-slate-500 mb-1">Ngày bắt đầu</div>
                  <div className="font-mono tabular-nums font-medium text-slate-900">
                    {formatDateVN(detailTask.workDate)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 mb-1">Hạn hoàn thành</div>
                  <div className="font-mono tabular-nums font-medium text-slate-900">
                    {formatDateVN(detailTask.dueDate)}
                  </div>
                </div>
              </div>

              {/* People & Metadata */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 border border-slate-200/80 rounded-lg flex items-center gap-2.5">
                  {assignee && <Avatar name={assignee.name} src={assignee.avatar} size="sm" />}
                  <div className="min-w-0">
                    <div className="text-slate-500">Người thực hiện</div>
                    <div className="font-semibold text-slate-900 truncate">
                      {assignee?.name ?? 'Chưa phân công'}
                    </div>
                  </div>
                </div>
                <div className="p-3 border border-slate-200/80 rounded-lg flex items-center gap-2.5">
                  {creator && <Avatar name={creator.name} src={creator.avatar} size="sm" />}
                  <div className="min-w-0">
                    <div className="text-slate-500">Người giao việc</div>
                    <div className="font-semibold text-slate-900 truncate">
                      {creator?.name ?? '—'}
                    </div>
                  </div>
                </div>
              </div>

              {detailTask.relatedAssetCode && (
                <div className="text-xs text-slate-600">
                  <span className="text-slate-500">Tài sản liên quan:</span>{' '}
                  <span className="font-mono font-medium text-slate-900">
                    {detailTask.relatedAssetCode}
                  </span>
                </div>
              )}

              {/* Description */}
              <div>
                <div className="text-xs font-medium text-slate-700 mb-1">Mô tả chi tiết</div>
                <div className="p-3 bg-slate-50/70 border border-slate-200/70 rounded-lg text-sm text-slate-700 leading-relaxed">
                  {detailTask.description || 'Chưa có mô tả chi tiết cho đầu việc này.'}
                </div>
              </div>

              {/* Subtasks Checklist & Progress inside Detail Modal */}
              {(() => {
                const dProgress = getTaskProgress(detailTask);
                const dSubtasks = detailTask.subtasks ?? [];
                const dDraft = inlineSubtaskDrafts[detailTask.id] ?? '';
                return (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-700">
                        Tiến độ công việc con
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-brand">
                        {dProgress.percent}%{' '}
                        <span className="font-normal text-slate-400">
                          ({dProgress.done}/{dProgress.total} việc con)
                        </span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${
                          dProgress.percent === 100 ? 'bg-emerald-500' : 'bg-brand'
                        }`}
                        style={{ width: `${dProgress.percent}%` }}
                      />
                    </div>

                    {dSubtasks.length > 0 && (
                      <ul className="divide-y divide-slate-100 border border-slate-200/80 rounded-lg px-3">
                        {dSubtasks.map((sub) => (
                          <li
                            key={sub.id}
                            className="flex items-center justify-between gap-2 py-2 text-sm"
                          >
                            <button
                              type="button"
                              disabled={isDone}
                              onClick={() => handleToggleSubtask(detailTask, sub.id)}
                              className={`flex-1 flex items-center gap-2 text-left ${
                                isDone ? 'cursor-default' : 'cursor-pointer'
                              }`}
                            >
                              <span
                                className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${
                                  sub.completed
                                    ? 'bg-emerald-600 border-emerald-600 text-white'
                                    : 'bg-white border-slate-300'
                                }`}
                              >
                                {sub.completed && <Check className="h-3 w-3 stroke-[2.5]" />}
                              </span>
                              <span
                                className={
                                  sub.completed
                                    ? 'line-through text-slate-400'
                                    : 'text-slate-800'
                                }
                              >
                                {sub.title}
                              </span>
                            </button>
                            {!isDone && canManage && (
                              <button
                                type="button"
                                onClick={() => handleRemoveSubtask(detailTask, sub.id)}
                                className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                                aria-label={`Xóa công việc con ${sub.title}`}
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}

                    {!isDone && canManage && (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={dDraft}
                          onChange={(e) =>
                            setInlineSubtaskDrafts((prev) => ({
                              ...prev,
                              [detailTask.id]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddInlineSubtask(detailTask);
                            }
                          }}
                          placeholder="Thêm công việc con..."
                          className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:border-brand focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={!dDraft.trim()}
                          onClick={() => handleAddInlineSubtask(detailTask)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Thêm</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Footer Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
                  {!isDone ? (
                    <>
                      {isWaiting && (
                        <button
                          type="button"
                          onClick={() => handleStartTask(detailTask)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-brand bg-brand-soft hover:opacity-90 rounded transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>Bắt đầu làm</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCompleteTask(detailTask)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Hoàn thành</span>
                      </button>
                    </>
                  ) : isAdmin ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleRestartTask(detailTask)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-brand bg-brand-soft hover:opacity-90 rounded transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Khởi động lại</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDetailTaskId(null);
                          setDeleteTarget(detailTask);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Xóa đề mục</span>
                      </button>
                    </>
                  ) : (
                    <span className="text-xs text-slate-400">
                      Công việc đã hoàn thành — đã khóa thao tác
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!isDone && canManage && (
                    <button
                      type="button"
                      onClick={() => {
                        setDetailTaskId(null);
                        openEditModal(detailTask);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Chỉnh sửa</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDetailTaskId(null)}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Create / Edit Detail Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Cập nhật đầu việc' : 'Tạo công việc chi tiết'}
      >
        <form onSubmit={handleModalSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Tiêu đề công việc *
            </label>
            <input
              type="text"
              required
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="VD: Kiểm kê thiết bị phòng họp tầng 3"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:border-brand focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Mô tả chi tiết</label>
            <textarea
              rows={3}
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              placeholder="Ghi chú phạm vi công việc, kết quả cần bàn giao..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:border-brand focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Chu kỳ công việc
              </label>
              <select
                value={formPeriod}
                onChange={(e) => {
                  const next = e.target.value as TaskPeriodType;
                  setFormPeriod(next);
                  if (!editingId) {
                    setFormDueDate(getDefaultDueDate(next, today));
                  }
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              >
                <option value="day">Việc hôm nay</option>
                <option value="month">Việc tháng</option>
                <option value="year">Việc năm</option>
              </select>
            </div>
            {isAdmin && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Chỉ định người thực hiện
                </label>
                <select
                  value={formAssignee}
                  onChange={(e) => setFormAssignee(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.employeeCode})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Độ ưu tiên</label>
              <select
                value={formPriority}
                onChange={(e) => setFormPriority(e.target.value as TaskPriority)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              >
                {TASK_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Trạng thái</label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as TaskStatus)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              >
                {TASK_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s === 'Chờ xử lý' ? 'Đang chờ (Chờ xử lý)' : s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ngày bắt đầu</label>
              <input
                type="date"
                value={formWorkDate}
                onChange={(e) => setFormWorkDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Hạn hoàn thành</label>
              <input
                type="date"
                value={formDueDate}
                onChange={(e) => setFormDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          {/* Subtasks editor inside Create / Edit Modal */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between text-xs">
              <label className="font-medium text-slate-700">
                Công việc con (chia nhỏ để tính % hoàn thành)
              </label>
              {formSubtasks.length > 0 && (
                <span className="font-mono tabular-nums text-slate-500">
                  {formSubtasks.filter((s) => s.completed).length}/{formSubtasks.length} đã xong
                </span>
              )}
            </div>

            {formSubtasks.length > 0 && (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg px-3 max-h-40 overflow-y-auto">
                {formSubtasks.map((sub) => (
                  <li key={sub.id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                    <button
                      type="button"
                      onClick={() =>
                        setFormSubtasks((prev) =>
                          prev.map((item) =>
                            item.id === sub.id
                              ? { ...item, completed: !item.completed }
                              : item
                          )
                        )
                      }
                      className="flex-1 flex items-center gap-2 text-left cursor-pointer"
                    >
                      <span
                        className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${
                          sub.completed
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white border-slate-300'
                        }`}
                      >
                        {sub.completed && <Check className="h-3 w-3 stroke-[2.5]" />}
                      </span>
                      <span
                        className={
                          sub.completed ? 'line-through text-slate-400' : 'text-slate-800'
                        }
                      >
                        {sub.title}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFormSubtasks((prev) => prev.filter((item) => item.id !== sub.id))
                      }
                      aria-label={`Xóa ${sub.title}`}
                      className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={formSubtaskDraft}
                onChange={(e) => setFormSubtaskDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddFormSubtask();
                  }
                }}
                placeholder="Nhập công việc con rồi nhấn Thêm..."
                className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg focus:border-brand focus:outline-none"
              />
              <button
                type="button"
                disabled={!formSubtaskDraft.trim()}
                onClick={handleAddFormSubtask}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Thêm</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-lg"
            >
              {editingId ? 'Lưu cập nhật' : 'Tạo công việc'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirm Modal (Admin only) */}
      <Modal
        open={isAdmin && Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Xóa đầu việc"
        maxWidthClass="max-w-md"
      >
        {isAdmin && deleteTarget && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Bạn muốn xóa công việc{' '}
              <span className="font-semibold text-slate-900">{deleteTarget.title}</span>?
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!isAdmin) return;
                  onDeleteTask(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
              >
                Xóa
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
