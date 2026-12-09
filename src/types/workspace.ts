export type NavSection = 'overview' | 'tasks' | 'overtime' | 'attendance' | 'assets' | 'team';

export type AssetSubTab = 'assets' | 'supplies' | 'movements' | 'reports';

export type TaskPeriodType = 'day' | 'month' | 'year';

export type AssetCategory = string;

export type AssetStatus = 'Đang sử dụng' | 'Hư hỏng';

export interface Asset {
  id: string;
  code: string;
  name: string;
  category: AssetCategory;
  serialNumber: string;
  department: string;
  custodianId: string;
  location: string;
  purchaseDate: string;
  warrantyUntil: string;
  purchaseValue: number;
  quantity?: number;
  damagedQuantity?: number;
  status: AssetStatus;
  notes: string;
  updatedAt: string;
}

export type SupplyCategory = string;

export type SupplyCondition = 'Hoạt động tốt' | 'Hư hỏng';

export interface Supply {
  id: string;
  code: string;
  name: string;
  category: SupplyCategory;
  unit: string;
  quantity: number;
  minQuantity: number;
  unitPrice: number;
  condition: SupplyCondition;
  location: string;
  supplier: string;
  notes: string;
  updatedAt: string;
}

export type StockMovementType =
  | 'Nhập kho'
  | 'Xuất sử dụng'
  | 'Điều chỉnh kiểm kê';

export interface StockMovement {
  id: string;
  voucherCode: string;
  supplyId: string;
  supplyCode: string;
  supplyName: string;
  unit: string;
  type: StockMovementType;
  quantity: number;
  stockAfter: number;
  department: string;
  handledById: string;
  reason: string;
  date: string;
}

export type MaintenanceType =
  | 'Bảo dưỡng định kỳ'
  | 'Sửa chữa'
  | 'Hiệu chuẩn'
  | 'Kiểm kê tài sản';

export type MaintenanceStatus =
  | 'Lên kế hoạch'
  | 'Đang thực hiện'
  | 'Hoàn thành';

export interface MaintenanceRecord {
  id: string;
  code: string;
  assetId: string;
  assetCode: string;
  assetName: string;
  type: MaintenanceType;
  scheduledDate: string;
  assigneeId: string;
  estimatedCost: number;
  status: MaintenanceStatus;
  notes: string;
}

export type MemberShift =
  | 'Hành chính'
  | 'Ca sáng'
  | 'Ca chiều'
  | 'Trực luân phiên';

export type MemberStatus = 'Đang làm việc' | 'Đang công tác' | 'Nghỉ phép';
export type MemberAccessRole = 'admin' | 'user';

export interface TeamMember {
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
  hasAccount?: boolean;
  accountActive?: boolean;
}

export type TaskPriority = 'Cao' | 'Trung bình' | 'Thấp';
export type TaskStatus = 'Chờ xử lý' | 'Đang thực hiện' | 'Hoàn thành';
export type TaskReviewStatus =
  | 'Chưa đánh giá'
  | 'Chờ phê duyệt'
  | 'Đã duyệt đạt'
  | 'Cần bổ sung';
export type TaskCategory =
  | 'Kiểm kê'
  | 'Cấp phát vật tư'
  | 'Bảo trì thiết bị'
  | 'Vận hành nhóm';

export interface TaskSubtask {
  id: string;
  title: string;
  completed: boolean;
  completedAt?: string;
}

export interface TeamTask {
  id: string;
  title: string;
  description: string;
  assigneeId: string;
  createdById?: string;
  periodType?: TaskPeriodType;
  priority: TaskPriority;
  status: TaskStatus;
  reviewStatus: TaskReviewStatus;
  reviewRating?: number;
  reviewNote?: string;
  reviewedById?: string;
  workDate: string;
  dueDate: string;
  completedAt?: string;
  relatedAssetCode?: string;
  category: TaskCategory;
  subtasks?: TaskSubtask[];
  createdAt: string;
}

export type ApprovalStatus = 'Chờ duyệt' | 'Đã duyệt' | 'Từ chối';

export interface OvertimeRequest {
  id: string;
  memberId: string;
  workDate: string;
  dayType?: 'Ngày đi làm' | 'Ngày nghỉ';
  startTime: string;
  endTime: string;
  hours: number;
  reason: string;
  status: ApprovalStatus;
  approvedById?: string;
  adminNote: string;
  createdAt: string;
}

export type AttendanceRequestType =
  | 'Đi muộn'
  | 'Về sớm'
  | 'Nghỉ phép năm'
  | 'Nghỉ việc riêng'
  | 'Nghỉ ốm';

export interface AttendanceRequest {
  id: string;
  memberId: string;
  requestType: AttendanceRequestType;
  requestDate: string;
  timeOrDuration: string;
  durationHours?: number;
  sessions?: number;
  unexcused?: boolean;
  reason: string;
  status: ApprovalStatus;
  approvedById?: string;
  adminNote: string;
  createdAt: string;
}

export interface WorkspaceState {
  assets: Asset[];
  supplies: Supply[];
  movements: StockMovement[];
  maintenance: MaintenanceRecord[];
  members: TeamMember[];
  tasks: TeamTask[];
  overtimeRequests: OvertimeRequest[];
  attendanceRequests: AttendanceRequest[];
}
