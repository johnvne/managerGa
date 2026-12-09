import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  Asset,
  AttendanceRequest,
  MaintenanceRecord,
  OvertimeRequest,
  StockMovement,
  Supply,
  TaskSubtask,
  TeamMember,
  TeamTask,
  WorkspaceState,
} from '../types/workspace';

const LOCAL_SUBTASKS_KEY = 'qlp_task_subtasks_v1';

function readLocalSubtasksMap(): Record<string, TaskSubtask[]> {
  try {
    const raw = window.localStorage.getItem(LOCAL_SUBTASKS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, TaskSubtask[]>) : {};
  } catch {
    return {};
  }
}

function writeLocalSubtasks(taskId: string, subtasks?: TaskSubtask[]): void {
  try {
    const map = readLocalSubtasksMap();
    if (subtasks && subtasks.length > 0) {
      map[taskId] = subtasks;
    } else {
      delete map[taskId];
    }
    window.localStorage.setItem(LOCAL_SUBTASKS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

function parseSubtasks(raw: unknown): TaskSubtask[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `sub-${Math.random().toString(36).slice(2, 8)}`,
      title: typeof item.title === 'string' ? item.title : '',
      completed: Boolean(item.completed),
      completedAt: typeof item.completedAt === 'string' ? item.completedAt : undefined,
    }))
    .filter((item) => item.title.trim().length > 0);
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabasePublicKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;

export const isSupabaseConfigured = Boolean(
  supabaseUrl && supabasePublicKey && supabaseUrl.startsWith('http')
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabasePublicKey!)
  : null;

export async function fetchWorkspaceFromSupabase(): Promise<Partial<WorkspaceState> | null> {
  if (!supabase) return null;
  try {
    const [
      membersRes,
      tasksRes,
      overtimeRes,
      attendanceRes,
      assetsRes,
      suppliesRes,
      movementsRes,
      maintenanceRes,
    ] = await Promise.all([
      supabase
        .from('team_members')
        .select(
          'id, employee_code, name, role, access_role, unit, email, phone, shift, status, avatar, created_at'
        ),
      supabase.from('daily_tasks').select('*').order('work_date', { ascending: false }),
      supabase.from('overtime_requests').select('*').order('work_date', { ascending: false }),
      supabase.from('attendance_requests').select('*').order('request_date', { ascending: false }),
      supabase.from('assets').select('*'),
      supabase.from('supplies').select('*'),
      supabase.from('stock_movements').select('*').order('movement_date', { ascending: false }),
      supabase.from('maintenance_records').select('*').order('scheduled_date', { ascending: false }),
    ]);

    if (
      membersRes.error ||
      tasksRes.error ||
      overtimeRes.error ||
      attendanceRes.error ||
      assetsRes.error ||
      suppliesRes.error ||
      movementsRes.error ||
      maintenanceRes.error
    ) {
      return null;
    }

    return {
      members: (membersRes.data ?? []).map((r) => ({
        id: r.id,
        employeeCode: r.employee_code,
        name: r.name,
        role: r.role,
        accessRole: r.access_role === 'admin' ? 'admin' : 'user',
        unit: r.unit,
        email: r.email,
        phone: r.phone ?? '',
        shift: r.shift,
        status: r.status,
        avatar: r.avatar ?? undefined,
      })),
      tasks: (tasksRes.data ?? []).map((r) => {
        const localMap = readLocalSubtasksMap();
        const hasRemoteSubtasksCol = Object.prototype.hasOwnProperty.call(r, 'subtasks');
        const resolvedSubtasks = hasRemoteSubtasksCol
          ? parseSubtasks(r.subtasks)
          : (localMap[r.id] ?? []);
        return {
          id: r.id,
          title: r.title,
          description: r.description ?? '',
          assigneeId: r.assignee_id ?? '',
          createdById: r.created_by_id ?? undefined,
          periodType:
            r.period_type === 'month' || r.period_type === 'year' ? r.period_type : 'day',
          priority: r.priority,
          status: r.status,
          reviewStatus:
            r.review_status ?? (r.status === 'Hoàn thành' ? 'Chờ phê duyệt' : 'Chưa đánh giá'),
          reviewRating: r.review_rating ? Number(r.review_rating) : undefined,
          reviewNote: r.review_note ?? '',
          reviewedById: r.reviewed_by_id ?? undefined,
          workDate: r.work_date,
          dueDate: r.due_date,
          completedAt: r.completed_at ?? undefined,
          relatedAssetCode: r.related_asset_code ?? undefined,
          category: r.category,
          subtasks: resolvedSubtasks,
          createdAt: r.created_at?.slice(0, 10) ?? r.work_date,
        };
      }),
      overtimeRequests: (overtimeRes.data ?? []).map((r) => ({
        id: r.id,
        memberId: r.member_id,
        workDate: r.work_date,
        startTime: r.start_time,
        endTime: r.end_time,
        hours: Number(r.hours),
        dayType: r.day_type === 'Ngày nghỉ' ? 'Ngày nghỉ' : 'Ngày đi làm',
        reason: r.reason,
        status: r.status,
        approvedById: r.approved_by_id ?? undefined,
        adminNote: r.admin_note ?? '',
        createdAt: r.created_at?.slice(0, 10) ?? r.work_date,
      })),
      attendanceRequests: (attendanceRes.data ?? []).map((r) => ({
        id: r.id,
        memberId: r.member_id,
        requestType: r.request_type,
        requestDate: r.request_date,
        timeOrDuration: r.time_or_duration,
        durationHours: r.duration_hours != null ? Number(r.duration_hours) : undefined,
        sessions: r.sessions != null ? Number(r.sessions) : undefined,
        unexcused: Boolean(r.unexcused),
        reason: r.reason,
        status: r.status,
        approvedById: r.approved_by_id ?? undefined,
        adminNote: r.admin_note ?? '',
        createdAt: r.created_at?.slice(0, 10) ?? r.request_date,
      })),
      assets: (assetsRes.data ?? []).map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        category: r.category,
        serialNumber: r.serial_number ?? '',
        department: r.department ?? '',
        custodianId: r.custodian_id ?? '',
        location: r.location ?? '',
        purchaseDate: r.purchase_date ?? '',
        warrantyUntil: r.warranty_until ?? '',
        purchaseValue: Number(r.purchase_value ?? 0),
        quantity: r.quantity != null ? Number(r.quantity) : 1,
        damagedQuantity: r.damaged_quantity != null ? Number(r.damaged_quantity) : 0,
        status: r.status === 'Hư hỏng' ? 'Hư hỏng' : 'Đang sử dụng',
        notes: r.notes ?? '',
        updatedAt: r.updated_at,
      })),
      supplies: (suppliesRes.data ?? []).map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        category: r.category,
        unit: r.unit,
        quantity: Number(r.quantity ?? 0),
        minQuantity: Number(r.min_quantity ?? 0),
        unitPrice: Number(r.unit_price ?? 0),
        condition: r.condition === 'Hư hỏng' ? 'Hư hỏng' : 'Hoạt động tốt',
        location: r.location ?? '',
        supplier: r.supplier ?? '',
        notes: r.notes ?? '',
        updatedAt: r.updated_at,
      })),
      movements: (movementsRes.data ?? []).map((r) => ({
        id: r.id,
        voucherCode: r.voucher_code,
        supplyId: r.supply_id ?? '',
        supplyCode: r.supply_code,
        supplyName: r.supply_name,
        unit: r.unit,
        type: r.movement_type,
        quantity: Number(r.quantity ?? 0),
        stockAfter: Number(r.stock_after ?? 0),
        department: r.department,
        handledById: r.handled_by_id ?? '',
        reason: r.reason ?? '',
        date: r.movement_date,
      })),
      maintenance: (maintenanceRes.data ?? []).map((r) => ({
        id: r.id,
        code: r.code,
        assetId: r.asset_id ?? '',
        assetCode: r.asset_code,
        assetName: r.asset_name,
        type: r.maintenance_type,
        scheduledDate: r.scheduled_date,
        assigneeId: r.assignee_id ?? '',
        estimatedCost: Number(r.estimated_cost ?? 0),
        status: r.status,
        notes: r.notes ?? '',
      })),
    };
  } catch {
    return null;
  }
}

async function safeRun(fn: () => Promise<unknown>) {
  if (!supabase) return;
  try {
    await fn();
  } catch {
    // Graceful fallback to localStorage if tables are not yet provisioned on Supabase
  }
}

export const supabaseSync = {
  upsertMember(m: TeamMember) {
    return safeRun(async () => {
      await supabase!.from('team_members').upsert({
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
    });
  },
  deleteMember(id: string) {
    return safeRun(async () => {
      await supabase!.from('team_members').delete().eq('id', id);
    });
  },
  upsertTask(t: TeamTask) {
    writeLocalSubtasks(t.id, t.subtasks);
    return safeRun(async () => {
      const baseRow = {
        id: t.id,
        title: t.title,
        description: t.description,
        assignee_id: t.assigneeId || null,
        created_by_id: t.createdById ?? null,
        period_type: t.periodType ?? 'day',
        priority: t.priority,
        status: t.status,
        review_status: t.reviewStatus,
        review_rating: t.reviewRating ?? null,
        review_note: t.reviewNote ?? '',
        reviewed_by_id: t.reviewedById ?? null,
        work_date: t.workDate,
        due_date: t.dueDate,
        completed_at: t.completedAt ?? null,
        related_asset_code: t.relatedAssetCode ?? null,
        category: t.category,
      };
      const { error } = await supabase!.from('daily_tasks').upsert({
        ...baseRow,
        subtasks: t.subtasks ?? [],
      });
      if (error) {
        const msg = (error.message || '').toLowerCase();
        if (
          error.code === 'PGRST204' ||
          error.code === '42703' ||
          msg.includes('subtasks') ||
          msg.includes('column')
        ) {
          await supabase!.from('daily_tasks').upsert(baseRow);
        }
      }
    });
  },
  deleteTask(id: string) {
    writeLocalSubtasks(id, undefined);
    return safeRun(async () => {
      await supabase!.from('daily_tasks').delete().eq('id', id);
    });
  },
  upsertOvertime(o: OvertimeRequest) {
    return safeRun(async () => {
      await supabase!.from('overtime_requests').upsert({
        id: o.id,
        member_id: o.memberId,
        work_date: o.workDate,
        start_time: o.startTime,
        end_time: o.endTime,
        hours: o.hours,
        day_type: o.dayType ?? 'Ngày đi làm',
        reason: o.reason,
        status: o.status,
        approved_by_id: o.approvedById ?? null,
        admin_note: o.adminNote,
      });
    });
  },
  deleteOvertime(id: string) {
    return safeRun(async () => {
      await supabase!.from('overtime_requests').delete().eq('id', id);
    });
  },
  upsertAttendance(a: AttendanceRequest) {
    return safeRun(async () => {
      await supabase!.from('attendance_requests').upsert({
        id: a.id,
        member_id: a.memberId,
        request_type: a.requestType,
        request_date: a.requestDate,
        time_or_duration: a.timeOrDuration,
        duration_hours: a.durationHours ?? null,
        sessions: a.sessions ?? 1,
        unexcused: Boolean(a.unexcused),
        reason: a.reason,
        status: a.status,
        approved_by_id: a.approvedById ?? null,
        admin_note: a.adminNote,
      });
    });
  },
  deleteAttendance(id: string) {
    return safeRun(async () => {
      await supabase!.from('attendance_requests').delete().eq('id', id);
    });
  },
  upsertAsset(a: Asset) {
    return safeRun(async () => {
      await supabase!.from('assets').upsert({
        id: a.id,
        code: a.code,
        name: a.name,
        category: a.category,
        serial_number: a.serialNumber,
        department: a.department,
        custodian_id: a.custodianId || null,
        location: a.location,
        purchase_date: a.purchaseDate || null,
        warranty_until: a.warrantyUntil || null,
        purchase_value: a.purchaseValue,
        quantity: typeof a.quantity === 'number' ? a.quantity : 1,
        damaged_quantity: typeof a.damagedQuantity === 'number' ? a.damagedQuantity : 0,
        status: a.status,
        notes: a.notes,
        updated_at: a.updatedAt,
      });
    });
  },
  deleteAsset(id: string) {
    return safeRun(async () => {
      await supabase!.from('assets').delete().eq('id', id);
    });
  },
  upsertSupply(s: Supply) {
    return safeRun(async () => {
      await supabase!.from('supplies').upsert({
        id: s.id,
        code: s.code,
        name: s.name,
        category: s.category,
        unit: s.unit,
        quantity: s.quantity,
        min_quantity: s.minQuantity,
        unit_price: s.unitPrice,
        condition: s.condition,
        location: s.location,
        supplier: s.supplier,
        notes: s.notes,
        updated_at: s.updatedAt,
      });
    });
  },
  deleteSupply(id: string) {
    return safeRun(async () => {
      await supabase!.from('supplies').delete().eq('id', id);
    });
  },
  insertMovement(m: StockMovement) {
    return safeRun(async () => {
      await supabase!.from('stock_movements').upsert({
        id: m.id,
        voucher_code: m.voucherCode,
        supply_id: m.supplyId || null,
        supply_code: m.supplyCode,
        supply_name: m.supplyName,
        unit: m.unit,
        movement_type: m.type,
        quantity: m.quantity,
        stock_after: m.stockAfter,
        department: m.department,
        handled_by_id: m.handledById || null,
        reason: m.reason,
        movement_date: m.date,
      });
    });
  },
  upsertMaintenance(r: MaintenanceRecord) {
    return safeRun(async () => {
      await supabase!.from('maintenance_records').upsert({
        id: r.id,
        code: r.code,
        asset_id: r.assetId || null,
        asset_code: r.assetCode,
        asset_name: r.assetName,
        maintenance_type: r.type,
        scheduled_date: r.scheduledDate,
        assignee_id: r.assigneeId || null,
        estimated_cost: r.estimatedCost,
        status: r.status,
        notes: r.notes,
      });
    });
  },
  deleteMaintenance(id: string) {
    return safeRun(async () => {
      await supabase!.from('maintenance_records').delete().eq('id', id);
    });
  },
};
