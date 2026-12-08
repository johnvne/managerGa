import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Download,
  Eye,
  FolderCog,
  Pencil,
  Plus,
  QrCode,
  ScanLine,
  Search,
  Trash2,
} from 'lucide-react';
import { ASSET_CATEGORIES, ASSET_STATUSES } from '../../data/seedData';
import type { Asset, AssetStatus } from '../../types/workspace';
import {
  exportRowsToCSV,
  formatDateVN,
  formatVND,
  generateId,
  getTodayISO,
} from '../../utils/formatters';
import { AssetStatusText, EmptyState, Modal } from '../ui/Primitives';
import { QrLabelModal, QrScannerModal, type QrItemPayload } from '../ui/QrTools';

interface AssetsViewProps {
  assets: Asset[];
  onSaveAsset: (asset: Asset) => void;
  onDeleteAsset: (id: string) => void;
  onOpenStockAction?: (itemKey: string) => void;
  externalCreateTrigger?: number;
}

const CATEGORIES_STORAGE_KEY = 'qlp_asset_categories_v2';

function loadStoredCategories(): string[] {
  try {
    const raw = window.localStorage.getItem(CATEGORIES_STORAGE_KEY);
    if (!raw) return [...ASSET_CATEGORIES];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const cleaned = parsed
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter(Boolean);
      if (cleaned.length > 0) return cleaned;
    }
  } catch {
    // fallback to defaults
  }
  return [...ASSET_CATEGORIES];
}

function getStockQuantity(asset: Asset): number {
  if (typeof asset.quantity === 'number' && !Number.isNaN(asset.quantity)) {
    return Math.max(0, asset.quantity);
  }
  return 1;
}

function getDamagedQuantity(asset: Asset): number {
  if (typeof asset.damagedQuantity === 'number' && !Number.isNaN(asset.damagedQuantity)) {
    return Math.max(0, asset.damagedQuantity);
  }
  return asset.status === 'Hư hỏng' ? 1 : 0;
}

interface AssetFormState {
  code: string;
  name: string;
  category: string;
  location: string;
  purchaseDate: string;
  purchaseValue: number;
  quantity: number;
  damagedQuantity: number;
  status: AssetStatus;
  notes: string;
}

export function AssetsView({
  assets,
  onSaveAsset,
  onDeleteAsset,
  onOpenStockAction,
  externalCreateTrigger = 0,
}: AssetsViewProps) {
  const [categories, setCategories] = useState<string[]>(() => loadStoredCategories());
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('Tất cả');
  const [categoryFilter, setCategoryFilter] = useState<string>('Tất cả');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<AssetFormState>({
    code: '',
    name: '',
    category: categories[0] ?? 'Quần áo đồng phục',
    location: '',
    purchaseDate: getTodayISO(),
    purchaseValue: 0,
    quantity: 1,
    damagedQuantity: 0,
    status: 'Đang sử dụng',
    notes: '',
  });
  const [formError, setFormError] = useState('');
  const [detailAsset, setDetailAsset] = useState<Asset | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Asset | null>(null);
  const [qrTarget, setQrTarget] = useState<Asset | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Category Manager Modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [catError, setCatError] = useState('');

  useEffect(() => {
    try {
      window.localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(categories));
    } catch {
      // ignore storage quota errors
    }
  }, [categories]);

  useEffect(() => {
    if (externalCreateTrigger > 0) {
      openCreateModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalCreateTrigger]);

  // Combine managed categories with any category already used by existing assets for filtering
  const filterCategories = useMemo(() => {
    const set = new Set<string>(categories);
    for (const a of assets) {
      if (a.category) set.add(a.category);
    }
    return Array.from(set);
  }, [categories, assets]);

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((item) => {
      if (statusFilter !== 'Tất cả' && item.status !== statusFilter) return false;
      if (categoryFilter !== 'Tất cả' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q)
      );
    });
  }, [assets, search, statusFilter, categoryFilter]);

  const summary = useMemo(() => {
    let totalStock = 0;
    let totalDamaged = 0;
    let totalValue = 0;
    for (const a of filteredAssets) {
      const qty = getStockQuantity(a);
      totalStock += qty;
      totalDamaged += getDamagedQuantity(a);
      totalValue += a.purchaseValue * qty;
    }
    return { totalStock, totalDamaged, totalValue };
  }, [filteredAssets]);

  function suggestNextCode() {
    const nextNum = String(assets.length + 1).padStart(3, '0');
    return `VP-${nextNum}`;
  }

  function handleQrFillForm(payload: QrItemPayload) {
    if (payload.category && !categories.includes(payload.category)) {
      setCategories((prev) => [...prev, payload.category!]);
    }
    setForm((prev) => ({
      ...prev,
      code: payload.code || prev.code,
      name: payload.name || prev.name,
      category: payload.category || prev.category,
      purchaseValue: payload.price ?? prev.purchaseValue,
    }));
    setFormError('');
  }

  function openCreateModal() {
    setEditingId(null);
    setForm({
      code: suggestNextCode(),
      name: '',
      category: categories[0] ?? '',
      location: '',
      purchaseDate: getTodayISO(),
      purchaseValue: 0,
      quantity: 1,
      damagedQuantity: 0,
      status: 'Đang sử dụng',
      notes: '',
    });
    setFormError('');
    setFormOpen(true);
  }

  function openEditModal(asset: Asset) {
    setEditingId(asset.id);
    setForm({
      code: asset.code,
      name: asset.name,
      category: asset.category,
      location: asset.location,
      purchaseDate: asset.purchaseDate,
      purchaseValue: asset.purchaseValue,
      quantity: getStockQuantity(asset),
      damagedQuantity: getDamagedQuantity(asset),
      status: asset.status === 'Hư hỏng' ? 'Hư hỏng' : 'Đang sử dụng',
      notes: asset.notes,
    });
    setFormError('');
    setFormOpen(true);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedCode = form.code.trim();
    const trimmedName = form.name.trim();
    if (!trimmedCode || !trimmedName) {
      setFormError('Vui lòng nhập đầy đủ mã tài sản và tên tài sản.');
      return;
    }
    const duplicate = assets.find(
      (a) => a.code.toLowerCase() === trimmedCode.toLowerCase() && a.id !== editingId
    );
    if (duplicate) {
      setFormError(`Mã tài sản "${trimmedCode}" đã tồn tại trong hệ thống.`);
      return;
    }

    const qty = Math.max(0, Math.floor(Number(form.quantity) || 0));
    const dmg = Math.max(0, Math.floor(Number(form.damagedQuantity) || 0));
    const prev = editingId ? assets.find((a) => a.id === editingId) : undefined;

    onSaveAsset({
      id: editingId ?? generateId('ast'),
      code: trimmedCode,
      name: trimmedName,
      category: form.category.trim() || categories[0] || 'Khác',
      serialNumber: prev?.serialNumber ?? '',
      department: prev?.department ?? '',
      custodianId: prev?.custodianId ?? '',
      location: form.location.trim(),
      purchaseDate: form.purchaseDate,
      warrantyUntil: prev?.warrantyUntil ?? '',
      purchaseValue: Math.max(0, Number(form.purchaseValue) || 0),
      quantity: qty,
      damagedQuantity: dmg,
      status: form.status,
      notes: form.notes.trim(),
      updatedAt: getTodayISO(),
    });
    setFormOpen(false);
  }

  function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      setCatError('Vui lòng nhập tên danh mục.');
      return;
    }
    if (categories.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      setCatError(`Danh mục "${trimmed}" đã tồn tại.`);
      return;
    }
    setCategories((prev) => [...prev, trimmed]);
    setNewCategoryName('');
    setCatError('');
  }

  function handleRemoveCategory(catToRemove: string) {
    if (categories.length <= 1) {
      setCatError('Cần giữ lại ít nhất 1 danh mục tài sản.');
      return;
    }
    const next = categories.filter((c) => c !== catToRemove);
    setCategories(next);
    if (categoryFilter === catToRemove) {
      setCategoryFilter('Tất cả');
    }
    if (form.category === catToRemove) {
      setForm((prev) => ({ ...prev, category: next[0] ?? '' }));
    }
    setCatError('');
  }

  function handleExportCSV() {
    exportRowsToCSV(
      `danh-sach-tai-san-${getTodayISO()}.csv`,
      [
        'Mã tài sản',
        'Tên tài sản',
        'Danh mục',
        'Giá (VNĐ)',
        'Số lượng tồn',
        'Số lượng hư hỏng',
        'Tình trạng',
        'Vị trí',
        'Ngày mua',
        'Ghi chú',
      ],
      filteredAssets.map((a) => [
        a.code,
        a.name,
        a.category,
        a.purchaseValue,
        getStockQuantity(a),
        getDamagedQuantity(a),
        a.status,
        a.location,
        a.purchaseDate,
        a.notes,
      ])
    );
  }

  const formCategoryOptions = useMemo(() => {
    if (form.category && !categories.includes(form.category)) {
      return [form.category, ...categories];
    }
    return categories;
  }, [categories, form.category]);

  return (
    <div className="space-y-5">
      {/* Filter & Action Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo mã tài sản, tên tài sản hoặc danh mục..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Lọc theo danh mục tài sản"
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="Tất cả">Tất cả danh mục</option>
              {filterCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setCatError('');
                setNewCategoryName('');
                setCatModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderCog className="h-3.5 w-3.5 text-slate-500" />
              <span>Danh mục ({categories.length})</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              <span>Xuất CSV</span>
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm tài sản</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto max-w-full">
            {['Tất cả', ...ASSET_STATUSES].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
            {filteredAssets.length} mã <span aria-hidden="true">·</span> Tồn:{' '}
            <span className="font-semibold text-slate-900">{summary.totalStock}</span>{' '}
            <span aria-hidden="true">·</span> Hư hỏng:{' '}
            <span className="font-semibold text-rose-600">{summary.totalDamaged}</span>{' '}
            <span aria-hidden="true">·</span> Tổng giá trị{' '}
            <span className="font-semibold text-slate-900">{formatVND(summary.totalValue)}</span>
          </div>
        </div>
      </div>

      {/* Assets Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filteredAssets.length === 0 ? (
          <EmptyState
            title="Không tìm thấy tài sản phù hợp"
            description="Thay đổi từ khóa tìm kiếm hoặc bộ lọc danh mục, hoặc thêm tài sản mới vào sổ quản lý."
            actionLabel="Thêm tài sản mới"
            onAction={openCreateModal}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap">Mã tài sản</th>
                  <th className="py-3 px-4">Tên tài sản</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Giá</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Số lượng tồn</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Số lượng hư hỏng</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredAssets.map((asset) => {
                  const qty = getStockQuantity(asset);
                  const dmg = getDamagedQuantity(asset);

                  return (
                    <tr
                      key={asset.id}
                      className="hover:bg-slate-50/80 transition-colors align-middle"
                    >
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-700 whitespace-nowrap">
                        {asset.code}
                      </td>
                      <td className="py-3 px-4 min-w-[240px]">
                        <button
                          type="button"
                          onClick={() => setDetailAsset(asset)}
                          className="font-medium text-slate-900 hover:text-blue-700 text-left transition-colors cursor-pointer"
                        >
                          {asset.name}
                        </button>
                        {asset.category && (
                          <div className="text-xs text-slate-500 mt-0.5">{asset.category}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-medium text-slate-900 whitespace-nowrap">
                        {formatVND(asset.purchaseValue)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {qty}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                        <span
                          className={
                            dmg > 0 ? 'font-semibold text-rose-600' : 'text-slate-400'
                          }
                        >
                          {dmg}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {onOpenStockAction && (
                            <button
                              type="button"
                              onClick={() => onOpenStockAction(`asset:${asset.id}`)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <ArrowLeftRight className="h-3 w-3" />
                              <span>Nhập / Xuất</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setQrTarget(asset)}
                            title="Xem / In mã QR"
                            aria-label={`Mã QR ${asset.name}`}
                            className="p-1.5 text-slate-500 hover:text-brand hover:bg-brand-soft rounded transition-colors cursor-pointer"
                          >
                            <QrCode className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDetailAsset(asset)}
                            title="Xem chi tiết"
                            aria-label={`Xem chi tiết ${asset.name}`}
                            className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded transition-colors cursor-pointer"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(asset)}
                            title="Chỉnh sửa"
                            aria-label={`Chỉnh sửa ${asset.name}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(asset)}
                            title="Xóa tài sản"
                            aria-label={`Xóa ${asset.name}`}
                            className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded transition-colors cursor-pointer"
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

      {/* Create / Edit Asset Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Cập nhật hồ sơ tài sản' : 'Thêm tài sản mới'}
        subtitle="Nhập mã, tên, danh mục, giá, số lượng tồn và số lượng hư hỏng"
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex items-center justify-between gap-2 p-2.5 bg-blue-50/70 border border-blue-100 rounded-lg">
            <span className="text-xs text-slate-600">
              Có sẵn mã QR trên sản phẩm? Quét để tự động điền thông tin.
            </span>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ScanLine className="h-3.5 w-3.5" />
              <span>Quét QR</span>
            </button>
          </div>

          {formError && (
            <div className="p-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Mã tài sản *
              </label>
              <input
                type="text"
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="QA-009"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tên tài sản *
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="VD: Áo Polo đồng phục xanh dương Size L"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700">Danh mục</label>
                <button
                  type="button"
                  onClick={() => {
                    setCatError('');
                    setNewCategoryName('');
                    setCatModalOpen(true);
                  }}
                  className="text-[11px] font-medium text-brand hover:underline cursor-pointer"
                >
                  Thêm / xóa danh mục
                </button>
              </div>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              >
                {formCategoryOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tình trạng</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as AssetStatus })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              >
                {ASSET_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Giá (VNĐ)
              </label>
              <input
                type="number"
                min={0}
                step={100000}
                value={form.purchaseValue}
                onChange={(e) =>
                  setForm({ ...form, purchaseValue: Number(e.target.value) || 0 })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Số lượng tồn
              </label>
              <input
                type="number"
                min={0}
                step={1}
                value={form.quantity}
                onChange={(e) =>
                  setForm({ ...form, quantity: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Số lượng hư hỏng
              </label>
              <input
                type="number"
                min={0}
                step={1}
                value={form.damagedQuantity}
                onChange={(e) =>
                  setForm({
                    ...form,
                    damagedQuantity: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Vị trí lưu trữ
              </label>
              <input
                type="text"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="VD: Phòng điều hành A2 - Tầng 1"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ngày mua</label>
              <input
                type="date"
                value={form.purchaseDate}
                onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Ghi chú</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Ghi chú thêm về tài sản hoặc tình trạng thực tế..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md transition-colors cursor-pointer"
            >
              {editingId ? 'Lưu thay đổi' : 'Thêm tài sản'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Manage Asset Categories Modal (Add / Delete) */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title="Quản lý danh mục tài sản"
        subtitle="Thêm danh mục mới hoặc xóa các danh mục không cần sử dụng"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          {catError && (
            <div className="p-2.5 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md">
              {catError}
            </div>
          )}

          <form onSubmit={handleAddCategory} className="flex items-center gap-2">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => {
                setNewCategoryName(e.target.value);
                if (catError) setCatError('');
              }}
              placeholder="Nhập tên danh mục mới..."
              className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Thêm</span>
            </button>
          </form>

          <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-64 overflow-y-auto">
            {categories.map((cat) => {
              const count = assets.filter((a) => a.category === cat).length;
              return (
                <div
                  key={cat}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-slate-800">{cat}</span>
                    <span className="ml-2 text-slate-400 font-mono tabular-nums">
                      ({count} tài sản)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveCategory(cat)}
                    title={`Xóa danh mục ${cat}`}
                    aria-label={`Xóa danh mục ${cat}`}
                    className="p-1 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setCatModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md cursor-pointer"
            >
              Xong
            </button>
          </div>
        </div>
      </Modal>

      {/* Asset Detail Modal */}
      <Modal
        open={Boolean(detailAsset)}
        onClose={() => setDetailAsset(null)}
        title={detailAsset?.name ?? ''}
        subtitle={detailAsset ? `${detailAsset.code} · ${detailAsset.category}` : undefined}
        maxWidthClass="max-w-lg"
      >
        {detailAsset && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <span className="text-xs text-slate-500">Tình trạng hiện tại</span>
              <AssetStatusText status={detailAsset.status} />
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
              <div>
                <dt className="text-slate-500">Mã tài sản</dt>
                <dd className="font-mono font-semibold text-slate-900 mt-0.5">
                  {detailAsset.code}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Giá</dt>
                <dd className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {formatVND(detailAsset.purchaseValue)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Số lượng tồn</dt>
                <dd className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {getStockQuantity(detailAsset)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Số lượng hư hỏng</dt>
                <dd
                  className={`font-mono font-semibold mt-0.5 tabular-nums ${
                    getDamagedQuantity(detailAsset) > 0 ? 'text-rose-600' : 'text-slate-500'
                  }`}
                >
                  {getDamagedQuantity(detailAsset)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Vị trí lưu trữ</dt>
                <dd className="font-medium text-slate-900 mt-0.5">
                  {detailAsset.location || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Ngày mua</dt>
                <dd className="font-mono text-slate-900 mt-0.5 tabular-nums">
                  {formatDateVN(detailAsset.purchaseDate)}
                </dd>
              </div>
            </dl>

            <div className="pt-3 border-t border-slate-100">
              <div className="text-xs text-slate-500 mb-1">Ghi chú</div>
              <p className="text-xs text-slate-700 leading-relaxed">
                {detailAsset.notes || 'Không có ghi chú bổ sung.'}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  const target = detailAsset;
                  setDetailAsset(null);
                  openEditModal(target);
                }}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                Chỉnh sửa hồ sơ
              </button>
              <button
                type="button"
                onClick={() => setDetailAsset(null)}
                className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Xác nhận xóa tài sản"
        maxWidthClass="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 leading-relaxed">
              Bạn có chắc chắn muốn xóa tài sản{' '}
              <span className="font-semibold text-slate-900">
                {deleteTarget.code} — {deleteTarget.name}
              </span>{' '}
              khỏi sổ quản lý? Thao tác này không thể hoàn tác.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteAsset(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-md cursor-pointer"
              >
                Xóa tài sản
              </button>
            </div>
          </div>
        )}
      </Modal>
      {/* QR Code Label Modal */}
      <QrLabelModal
        open={Boolean(qrTarget)}
        onClose={() => setQrTarget(null)}
        item={
          qrTarget
            ? {
                kind: 'asset',
                code: qrTarget.code,
                name: qrTarget.name,
                category: qrTarget.category,
                unit: 'Cái',
                price: qrTarget.purchaseValue,
              }
            : null
        }
      />

      {/* QR Code Scanner Modal for Quick Fill */}
      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        title="Quét mã QR lấy thông tin sản phẩm"
        subtitle="Quét mã QR trên quần áo, giày dép, túi hoặc văn phòng phẩm để tự động điền"
        onDetected={handleQrFillForm}
      />
    </div>
  );
}
