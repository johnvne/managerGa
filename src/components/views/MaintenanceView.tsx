import React, { useMemo, useState } from 'react';
import { Check, Pencil, Play, Plus, Search, Trash2 } from 'lucide-react';
import type {
  Asset,
  MaintenanceRecord,
  MaintenanceStatus,
  MaintenanceType,
  TeamMember,
} from '../../types/workspace';
import { formatDateVN, formatVND, generateId, getTodayISO } from '../../utils/formatters';
import { Avatar, EmptyState, Modal, StatusText } from '../ui/Primitives';

interface MaintenanceViewProps {
  records: MaintenanceRecord[];
  assets: Asset[];
  members: TeamMember[];
  onSaveRecord: (record: MaintenanceRecord, syncAssetActive?: boolean) => void;
  onDeleteRecord: (id: string) => void;
}

const MAINTENANCE_TYPES: MaintenanceType[] = [
  'Bảo dưỡng định kỳ',
  'Sửa chữa',
  'Hiệu chuẩn',
  'Kiểm kê tài sản',
];

const MAINTENANCE_STATUSES: MaintenanceStatus[] = [
  'Lên kế hoạch',
  'Đang thực hiện',
  'Hoàn thành',
];

export function MaintenanceView({
  records,
  assets,
  members,
  onSaveRecord,
  onDeleteRecord,
}: MaintenanceViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('Tất cả');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MaintenanceRecord | null>(null);

  const [assetId, setAssetId] = useState(assets[0]?.id ?? '');
  const [type, setType] = useState<MaintenanceType>('Bảo dưỡng định kỳ');
  const [scheduledDate, setScheduledDate] = useState(getTodayISO());
  const [assigneeId, setAssigneeId] = useState(members[2]?.id ?? members[0]?.id ?? '');
  const [estimatedCost, setEstimatedCost] = useState(0);
  const [status, setStatus] = useState<MaintenanceStatus>('Lên kế hoạch');
  const [notes, setNotes] = useState('');

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((rec) => {
      if (statusFilter !== 'Tất cả' && rec.status !== statusFilter) return false;
      if (!q) return true;
      const assignee = memberMap.get(rec.assigneeId)?.name.toLowerCase() ?? '';
      return (
        rec.code.toLowerCase().includes(q) ||
        rec.assetCode.toLowerCase().includes(q) ||
        rec.assetName.toLowerCase().includes(q) ||
        rec.type.toLowerCase().includes(q) ||
        rec.notes.toLowerCase().includes(q) ||
        assignee.includes(q)
      );
    });
  }, [records, search, statusFilter, memberMap]);

  const totalEstimatedCost = useMemo(
    () => filteredRecords.reduce((sum, r) => sum + r.estimatedCost, 0),
    [filteredRecords]
  );

  function openCreateModal() {
    setEditingId(null);
    setAssetId(assets[0]?.id ?? '');
    setType('Bảo dưỡng định kỳ');
    setScheduledDate(getTodayISO());
    setAssigneeId(members[2]?.id ?? members[0]?.id ?? '');
    setEstimatedCost(0);
    setStatus('Lên kế hoạch');
    setNotes('');
    setModalOpen(true);
  }

  function openEditModal(rec: MaintenanceRecord) {
    setEditingId(rec.id);
    setAssetId(rec.assetId);
    setType(rec.type);
    setScheduledDate(rec.scheduledDate);
    setAssigneeId(rec.assigneeId);
    setEstimatedCost(rec.estimatedCost);
    setStatus(rec.status);
    setNotes(rec.notes);
    setModalOpen(true);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const asset = assetMap.get(assetId);
    if (!asset) return;

    const existing = records.find((r) => r.id === editingId);
    const code =
      existing?.code ??
      `BT-${new Date().getFullYear()}-${String(records.length + 1).padStart(3, '0')}`;

    onSaveRecord(
      {
        id: editingId ?? generateId('mnt'),
        code,
        assetId: asset.id,
        assetCode: asset.code,
        assetName: asset.name,
        type,
        scheduledDate,
        assigneeId,
        estimatedCost: Math.max(0, Number(estimatedCost) || 0),
        status,
        notes: notes.trim(),
      },
      status === 'Hoàn thành'
    );
    setModalOpen(false);
  }

  function advanceStatus(rec: MaintenanceRecord, nextStatus: MaintenanceStatus) {
    onSaveRecord({ ...rec, status: nextStatus }, nextStatus === 'Hoàn thành');
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã phiếu, tài sản, kỹ thuật viên hoặc nội dung..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            disabled={assets.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tạo lịch bảo trì / kiểm kê</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto max-w-full">
            {['Tất cả', ...MAINTENANCE_STATUSES].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {filteredRecords.length} kế hoạch <span aria-hidden="true">·</span> Dự toán{' '}
            <span className="font-semibold text-slate-900">{formatVND(totalEstimatedCost)}</span>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filteredRecords.length === 0 ? (
          <EmptyState
            title="Chưa có kế hoạch bảo trì hoặc kiểm kê"
            description="Lập lịch bảo dưỡng định kỳ, sửa chữa thiết bị hoặc kiểm kê tài sản theo quý."
            actionLabel="Tạo kế hoạch mới"
            onAction={openCreateModal}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap">Mã / Ngày thực hiện</th>
                  <th className="py-3 px-4">Tài sản & Hạng mục</th>
                  <th className="py-3 px-4 whitespace-nowrap">Phụ trách</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Chi phí dự toán</th>
                  <th className="py-3 px-4 whitespace-nowrap">Trạng thái</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredRecords.map((rec) => {
                  const assignee = memberMap.get(rec.assigneeId);
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">
                        <div className="font-semibold text-slate-800">{rec.code}</div>
                        <div className="text-slate-400 tabular-nums mt-0.5">
                          {formatDateVN(rec.scheduledDate)}
                        </div>
                      </td>
                      <td className="py-3 px-4 min-w-[240px]">
                        <div className="font-medium text-slate-900">
                          <span className="font-mono text-xs text-slate-500 mr-1.5">
                            {rec.assetCode}
                          </span>
                          {rec.assetName}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          <span className="font-medium text-slate-700">{rec.type}</span>
                          {rec.notes && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span>{rec.notes}</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          {assignee && (
                            <Avatar name={assignee.name} src={assignee.avatar} size="sm" />
                          )}
                          <span className="text-xs font-medium text-slate-800">
                            {assignee?.name ?? 'Chưa phân công'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-medium text-slate-900 whitespace-nowrap">
                        {rec.estimatedCost > 0 ? formatVND(rec.estimatedCost) : 'Nội bộ'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusText
                          label={rec.status}
                          tone={
                            rec.status === 'Hoàn thành'
                              ? 'success'
                              : rec.status === 'Đang thực hiện'
                                ? 'warning'
                                : 'info'
                          }
                        />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {rec.status === 'Lên kế hoạch' && (
                            <button
                              type="button"
                              onClick={() => advanceStatus(rec, 'Đang thực hiện')}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 rounded transition-colors"
                            >
                              <Play className="h-3 w-3" />
                              <span>Bắt đầu</span>
                            </button>
                          )}
                          {rec.status === 'Đang thực hiện' && (
                            <button
                              type="button"
                              onClick={() => advanceStatus(rec, 'Hoàn thành')}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded transition-colors"
                            >
                              <Check className="h-3 w-3" />
                              <span>Hoàn thành</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(rec)}
                            aria-label={`Sửa ${rec.code}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(rec)}
                            aria-label={`Xóa ${rec.code}`}
                            className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded transition-colors"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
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

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Cập nhật phiếu bảo trì / kiểm kê' : 'Tạo kế hoạch bảo trì / kiểm kê'}
        subtitle="Khi chuyển sang Hoàn thành, tài sản đang bảo trì/hư hỏng sẽ tự động cập nhật về Đang sử dụng"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Tài sản áp dụng *</label>
            <select
              value={assetId}
              onChange={(e) => setAssetId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
            >
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name} ({a.status})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Loại công việc</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as MaintenanceType)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              >
                {MAINTENANCE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Ngày dự kiến thực hiện
              </label>
              <input
                type="date"
                required
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phụ trách</label>
              <select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Dự toán chi phí (VNĐ)
              </label>
              <input
                type="number"
                min={0}
                step={50000}
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(Number(e.target.value) || 0)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Trạng thái</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as MaintenanceStatus)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              >
                {MAINTENANCE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Hạng mục kiểm tra / sửa chữa
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Mô tả chi tiết công việc cần thực hiện..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
            />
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
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
            >
              {editingId ? 'Lưu cập nhật' : 'Tạo kế hoạch'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Xóa phiếu bảo trì / kiểm kê"
        maxWidthClass="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Xác nhận xóa kế hoạch <span className="font-semibold text-slate-900">{deleteTarget.code}</span> cho tài sản {deleteTarget.assetName}?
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
                onClick={() => {
                  onDeleteRecord(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-md"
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
