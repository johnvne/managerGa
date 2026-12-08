import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Download,
  FolderCog,
  Pencil,
  Plus,
  QrCode,
  Ruler,
  ScanLine,
  Search,
  Trash2,
} from 'lucide-react';
import { SUPPLY_CATEGORIES } from '../../data/seedData';
import type { Supply } from '../../types/workspace';
import { exportRowsToCSV, formatVND, generateId, getTodayISO } from '../../utils/formatters';
import { EmptyState, Modal, StatusText } from '../ui/Primitives';
import { QrLabelModal, QrScannerModal, type QrItemPayload } from '../ui/QrTools';

interface SuppliesViewProps {
  supplies: Supply[];
  onSaveSupply: (supply: Supply) => void;
  onDeleteSupply: (id: string) => void;
  onOpenStockAction: (supplyId: string) => void;
}

const SUPPLY_CATEGORIES_STORAGE_KEY = 'qlp_supply_categories_v2';
const SUPPLY_UNITS_STORAGE_KEY = 'qlp_supply_units_v2';

const DEFAULT_SUPPLY_UNITS = ['Cái', 'Bộ', 'Đôi', 'Chiếc', 'Hộp', 'Ram', 'Túi', 'Thùng'];

function loadStoredList(storageKey: string, fallback: readonly string[]): string[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [...fallback];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const cleaned = parsed
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter(Boolean);
      if (cleaned.length > 0) return cleaned;
    }
  } catch {
    // ignore storage errors
  }
  return [...fallback];
}

const STOCK_FILTERS = ['Tất cả', 'Còn tồn kho', 'Hết tồn kho'] as const;

interface SupplyFormState {
  code: string;
  name: string;
  category: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  location: string;
  supplier: string;
  notes: string;
}

export function SuppliesView({
  supplies,
  onSaveSupply,
  onDeleteSupply,
  onOpenStockAction,
}: SuppliesViewProps) {
  const [categories, setCategories] = useState<string[]>(() =>
    loadStoredList(SUPPLY_CATEGORIES_STORAGE_KEY, SUPPLY_CATEGORIES)
  );
  const [units, setUnits] = useState<string[]>(() =>
    loadStoredList(SUPPLY_UNITS_STORAGE_KEY, DEFAULT_SUPPLY_UNITS)
  );

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Tất cả');
  const [stockFilter, setStockFilter] = useState<(typeof STOCK_FILTERS)[number]>('Tất cả');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SupplyFormState>({
    code: '',
    name: '',
    category: categories[0] ?? 'Quần áo',
    unit: units[0] ?? 'Cái',
    quantity: 0,
    unitPrice: 0,
    location: '',
    supplier: '',
    notes: '',
  });
  const [formError, setFormError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Supply | null>(null);
  const [qrTarget, setQrTarget] = useState<Supply | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Manage Supply Categories Modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [catError, setCatError] = useState('');

  // Manage Supply Units Modal
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [newUnitName, setNewUnitName] = useState('');
  const [unitError, setUnitError] = useState('');

  useEffect(() => {
    try {
      window.localStorage.setItem(SUPPLY_CATEGORIES_STORAGE_KEY, JSON.stringify(categories));
    } catch {
      // ignore storage quota errors
    }
  }, [categories]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SUPPLY_UNITS_STORAGE_KEY, JSON.stringify(units));
    } catch {
      // ignore storage quota errors
    }
  }, [units]);

  const filterCategories = useMemo(() => {
    const set = new Set<string>(categories);
    for (const s of supplies) {
      if (s.category) set.add(s.category);
    }
    return Array.from(set);
  }, [categories, supplies]);

  const formCategoryOptions = useMemo(() => {
    if (form.category && !categories.includes(form.category)) {
      return [form.category, ...categories];
    }
    return categories;
  }, [categories, form.category]);

  const formUnitOptions = useMemo(() => {
    if (form.unit && !units.includes(form.unit)) {
      return [form.unit, ...units];
    }
    return units;
  }, [units, form.unit]);

  const filteredSupplies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return supplies.filter((item) => {
      if (categoryFilter !== 'Tất cả' && item.category !== categoryFilter) return false;
      if (stockFilter === 'Hết tồn kho' && item.quantity > 0) return false;
      if (stockFilter === 'Còn tồn kho' && item.quantity <= 0) return false;
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        item.supplier.toLowerCase().includes(q)
      );
    });
  }, [supplies, search, categoryFilter, stockFilter]);

  const totalStockValue = useMemo(
    () => filteredSupplies.reduce((sum, s) => sum + s.quantity * s.unitPrice, 0),
    [filteredSupplies]
  );

  function openCreateModal() {
    const nextNum = String(supplies.length + 1).padStart(3, '0');
    setEditingId(null);
    setForm({
      code: `VT-${nextNum}`,
      name: '',
      category: categories[0] ?? '',
      unit: units[0] ?? 'Cái',
      quantity: 0,
      unitPrice: 0,
      location: '',
      supplier: '',
      notes: '',
    });
    setFormError('');
    setFormOpen(true);
  }

  function handleQrFillForm(payload: QrItemPayload) {
    if (payload.category && !categories.includes(payload.category)) {
      setCategories((prev) => [...prev, payload.category!]);
    }
    if (payload.unit && !units.includes(payload.unit)) {
      setUnits((prev) => [...prev, payload.unit!]);
    }
    setForm((prev) => ({
      ...prev,
      code: payload.code || prev.code,
      name: payload.name || prev.name,
      category: payload.category || prev.category,
      unit: payload.unit || prev.unit,
      unitPrice: payload.price ?? prev.unitPrice,
    }));
    setFormError('');
  }

  function openEditModal(item: Supply) {
    setEditingId(item.id);
    setForm({
      code: item.code,
      name: item.name,
      category: item.category,
      unit: item.unit,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      location: item.location,
      supplier: item.supplier,
      notes: item.notes,
    });
    setFormError('');
    setFormOpen(true);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const code = form.code.trim();
    const name = form.name.trim();
    if (!code || !name) {
      setFormError('Vui lòng nhập đầy đủ mã vật tư và tên vật tư.');
      return;
    }
    const duplicate = supplies.find(
      (s) => s.code.toLowerCase() === code.toLowerCase() && s.id !== editingId
    );
    if (duplicate) {
      setFormError(`Mã vật tư "${code}" đã tồn tại.`);
      return;
    }

    const prev = editingId ? supplies.find((s) => s.id === editingId) : undefined;

    onSaveSupply({
      id: editingId ?? generateId('sup'),
      code,
      name,
      category: form.category.trim() || categories[0] || 'Khác',
      unit: form.unit.trim() || units[0] || 'Cái',
      quantity: Math.max(0, Number(form.quantity) || 0),
      minQuantity: prev?.minQuantity ?? 0,
      unitPrice: Math.max(0, Number(form.unitPrice) || 0),
      condition: prev?.condition ?? 'Hoạt động tốt',
      location: form.location.trim(),
      supplier: form.supplier.trim(),
      notes: form.notes.trim(),
      updatedAt: getTodayISO(),
    });
    setFormOpen(false);
  }

  function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      setCatError('Vui lòng nhập tên nhóm vật tư.');
      return;
    }
    if (categories.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      setCatError(`Nhóm vật tư "${trimmed}" đã tồn tại.`);
      return;
    }
    setCategories((prev) => [...prev, trimmed]);
    setNewCategoryName('');
    setCatError('');
  }

  function handleRemoveCategory(catToRemove: string) {
    if (categories.length <= 1) {
      setCatError('Cần giữ lại ít nhất 1 nhóm vật tư.');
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

  function handleAddUnit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newUnitName.trim();
    if (!trimmed) {
      setUnitError('Vui lòng nhập tên đơn vị tính.');
      return;
    }
    if (units.some((u) => u.toLowerCase() === trimmed.toLowerCase())) {
      setUnitError(`Đơn vị "${trimmed}" đã tồn tại.`);
      return;
    }
    setUnits((prev) => [...prev, trimmed]);
    setNewUnitName('');
    setUnitError('');
  }

  function handleRemoveUnit(unitToRemove: string) {
    if (units.length <= 1) {
      setUnitError('Cần giữ lại ít nhất 1 đơn vị tính.');
      return;
    }
    const next = units.filter((u) => u !== unitToRemove);
    setUnits(next);
    if (form.unit === unitToRemove) {
      setForm((prev) => ({ ...prev, unit: next[0] ?? 'Cái' }));
    }
    setUnitError('');
  }

  function handleExportCSV() {
    exportRowsToCSV(
      `ton-kho-vat-tu-${getTodayISO()}.csv`,
      [
        'Mã vật tư',
        'Tên vật tư',
        'Nhóm vật tư',
        'Đơn vị tính',
        'Tồn kho',
        'Đơn giá (VNĐ)',
        'Thành tiền tồn (VNĐ)',
        'Vị trí kệ',
        'Nhà cung cấp',
      ],
      filteredSupplies.map((s) => [
        s.code,
        s.name,
        s.category,
        s.unit,
        s.quantity,
        s.unitPrice,
        s.quantity * s.unitPrice,
        s.location,
        s.supplier,
      ])
    );
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã vật tư, tên, nhóm, vị trí kệ hoặc nhà cung cấp..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Lọc theo nhóm vật tư"
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="Tất cả">Tất cả nhóm vật tư</option>
              {filterCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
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
              <span>Nhóm ({categories.length})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setUnitError('');
                setNewUnitName('');
                setUnitModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Ruler className="h-3.5 w-3.5 text-slate-500" />
              <span>Đơn vị ({units.length})</span>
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
              <span>Thêm vật tư</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto max-w-full">
            {STOCK_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStockFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  stockFilter === st
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
            {filteredSupplies.length} mã vật tư <span aria-hidden="true">·</span> Giá trị tồn{' '}
            <span className="font-semibold text-slate-900">{formatVND(totalStockValue)}</span>
          </div>
        </div>
      </div>

      {/* Supplies Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filteredSupplies.length === 0 ? (
          <EmptyState
            title="Chưa có vật tư khớp bộ lọc"
            description="Thử xóa từ khóa lọc hoặc khai báo mã vật tư tiêu hao mới vào kho."
            actionLabel="Thêm vật tư mới"
            onAction={openCreateModal}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap">Mã VT</th>
                  <th className="py-3 px-4">Tên vật tư & Nhà cung cấp</th>
                  <th className="py-3 px-4 whitespace-nowrap">Vị trí kệ</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Số lượng tồn</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Đơn giá / Thành tiền</th>
                  <th className="py-3 px-4 whitespace-nowrap">Tồn kho</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredSupplies.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-700 whitespace-nowrap">
                      {item.code}
                    </td>
                    <td className="py-3 px-4 min-w-[230px]">
                      <div className="font-medium text-slate-900">{item.name}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        <span>{item.category}</span>
                        {item.supplier && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{item.supplier}</span>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-slate-600 whitespace-nowrap">
                      {item.location || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={`text-sm font-semibold ${
                          item.quantity <= 0 ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {item.quantity}
                      </span>
                      <span className="text-xs text-slate-500"> {item.unit}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      <div className="font-medium text-slate-900">
                        {formatVND(item.quantity * item.unitPrice)}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {formatVND(item.unitPrice)} / {item.unit}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusText
                        label={item.quantity > 0 ? 'Còn tồn kho' : 'Hết tồn kho'}
                        tone={item.quantity > 0 ? 'success' : 'danger'}
                      />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenStockAction(`supply:${item.id}`)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <ArrowLeftRight className="h-3 w-3" />
                          <span>Nhập / Xuất</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setQrTarget(item)}
                          title="Xem / In mã QR"
                          aria-label={`Mã QR ${item.name}`}
                          className="p-1.5 text-slate-500 hover:text-brand hover:bg-brand-soft rounded transition-colors cursor-pointer"
                        >
                          <QrCode className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          title="Sửa vật tư"
                          aria-label={`Sửa ${item.name}`}
                          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          title="Xóa vật tư"
                          aria-label={`Xóa ${item.name}`}
                          className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Supply Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Cập nhật thông tin vật tư' : 'Khai báo vật tư kho mới'}
        subtitle="Nhập mã, tên, nhóm vật tư, đơn vị tính, tồn kho và đơn giá"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex items-center justify-between gap-2 p-2.5 bg-blue-50/70 border border-blue-100 rounded-lg">
            <span className="text-xs text-slate-600">
              Quét mã QR vật phẩm bằng điện thoại để tự động điền thông tin.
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
              <label className="block text-xs font-medium text-slate-700 mb-1">Mã vật tư *</label>
              <input
                type="text"
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="VT-QA-009"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Tên vật tư *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="VD: Áo sơ mi đồng phục Size L / Giày công sở"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700">Nhóm vật tư</label>
                <button
                  type="button"
                  onClick={() => {
                    setCatError('');
                    setNewCategoryName('');
                    setCatModalOpen(true);
                  }}
                  className="text-[11px] font-medium text-brand hover:underline cursor-pointer"
                >
                  Thêm / xóa nhóm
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
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700">Đơn vị tính</label>
                <button
                  type="button"
                  onClick={() => {
                    setUnitError('');
                    setNewUnitName('');
                    setUnitModalOpen(true);
                  }}
                  className="text-[11px] font-medium text-brand hover:underline cursor-pointer"
                >
                  Thêm / xóa đơn vị
                </button>
              </div>
              <select
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              >
                {formUnitOptions.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tồn kho ban đầu
              </label>
              <input
                type="number"
                min={0}
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Đơn giá (VNĐ)
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                value={form.unitPrice}
                onChange={(e) => setForm({ ...form, unitPrice: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Vị trí kệ / ngăn kho
              </label>
              <input
                type="text"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="VD: Kệ A2-03"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nhà cung cấp</label>
              <input
                type="text"
                value={form.supplier}
                onChange={(e) => setForm({ ...form, supplier: e.target.value })}
                placeholder="Tên đơn vị cung cấp"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Ghi chú quy cách</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md cursor-pointer"
            >
              {editingId ? 'Lưu cập nhật' : 'Thêm vật tư'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Manage Supply Categories Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title="Quản lý nhóm vật tư"
        subtitle="Thêm nhóm vật tư mới hoặc xóa nhóm không cần dùng"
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
              placeholder="Nhập tên nhóm vật tư mới..."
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
              const count = supplies.filter((s) => s.category === cat).length;
              return (
                <div
                  key={cat}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-slate-800">{cat}</span>
                    <span className="ml-2 text-slate-400 font-mono tabular-nums">
                      ({count} mã)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveCategory(cat)}
                    title={`Xóa nhóm ${cat}`}
                    aria-label={`Xóa nhóm ${cat}`}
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

      {/* Manage Supply Units Modal */}
      <Modal
        open={unitModalOpen}
        onClose={() => setUnitModalOpen(false)}
        title="Quản lý đơn vị tính"
        subtitle="Thêm đơn vị mới hoặc xóa đơn vị không cần dùng"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          {unitError && (
            <div className="p-2.5 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md">
              {unitError}
            </div>
          )}

          <form onSubmit={handleAddUnit} className="flex items-center gap-2">
            <input
              type="text"
              value={newUnitName}
              onChange={(e) => {
                setNewUnitName(e.target.value);
                if (unitError) setUnitError('');
              }}
              placeholder="VD: Thùng, Lốc, Tấm, Lít..."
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
            {units.map((u) => {
              const count = supplies.filter((s) => s.unit === u).length;
              return (
                <div
                  key={u}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-slate-800">{u}</span>
                    <span className="ml-2 text-slate-400 font-mono tabular-nums">
                      ({count} mã)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveUnit(u)}
                    title={`Xóa đơn vị ${u}`}
                    aria-label={`Xóa đơn vị ${u}`}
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
              onClick={() => setUnitModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md cursor-pointer"
            >
              Xong
            </button>
          </div>
        </div>
      </Modal>

      {/* Delete Confirmation */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Xác nhận xóa mã vật tư"
        maxWidthClass="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 leading-relaxed">
              Bạn muốn xóa vật tư{' '}
              <span className="font-semibold text-slate-900">
                {deleteTarget.code} — {deleteTarget.name}
              </span>{' '}
              khỏi danh mục kho?
            </p>
            <div className="flex items-center justify-end gap-2">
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
                  onDeleteSupply(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-md cursor-pointer"
              >
                Xóa vật tư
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
                kind: 'supply',
                code: qrTarget.code,
                name: qrTarget.name,
                category: qrTarget.category,
                unit: qrTarget.unit,
                price: qrTarget.unitPrice,
              }
            : null
        }
      />

      {/* QR Code Scanner Modal */}
      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        title="Quét mã QR lấy thông tin vật phẩm"
        subtitle="Đưa mã QR quần áo, giày dép, túi hoặc văn phòng phẩm vào khung hình"
        onDetected={handleQrFillForm}
      />
    </div>
  );
}
