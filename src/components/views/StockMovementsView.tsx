import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Download,
  Plus,
  ScanLine,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { DEPARTMENTS } from '../../data/seedData';
import type {
  Asset,
  StockMovement,
  StockMovementType,
  Supply,
  TeamMember,
} from '../../types/workspace';
import { exportRowsToCSV, formatDateVN, getTodayISO } from '../../utils/formatters';
import { EmptyState, Modal } from '../ui/Primitives';
import { QrScannerModal, type QrItemPayload } from '../ui/QrTools';

export interface UnifiedStockItem {
  key: string; // 'asset:<id>' | 'supply:<id>'
  kind: 'asset' | 'supply';
  id: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  quantity: number;
}

interface StockMovementsViewProps {
  movements: StockMovement[];
  supplies: Supply[];
  assets: Asset[];
  members: TeamMember[];
  onRecordMovement: (payload: {
    itemKey: string;
    type: StockMovementType;
    quantity: number;
    department: string;
    handledById: string;
    reason: string;
    date: string;
  }) => string | null;
  preselectedItemKey?: string | null;
  onClearPreselected?: () => void;
}

const MOVEMENT_TYPES: StockMovementType[] = [
  'Xuất sử dụng',
  'Nhập kho',
  'Điều chỉnh kiểm kê',
];

const HANDOVER_DEPARTMENTS_STORAGE_KEY = 'qlp_handover_departments_v1';

function loadStoredDepartments(): string[] {
  try {
    const raw = window.localStorage.getItem(HANDOVER_DEPARTMENTS_STORAGE_KEY);
    if (!raw) return [...DEPARTMENTS];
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
  return [...DEPARTMENTS];
}

export function StockMovementsView({
  movements,
  supplies,
  assets,
  members,
  onRecordMovement,
  preselectedItemKey,
  onClearPreselected,
}: StockMovementsViewProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('Tất cả');
  const [modalOpen, setModalOpen] = useState(false);

  // Unified catalog combining Quần áo / Giày dép / Túi / VPP from both Assets & Supplies
  const catalogItems = useMemo<UnifiedStockItem[]>(() => {
    const fromAssets: UnifiedStockItem[] = assets.map((a) => ({
      key: `asset:${a.id}`,
      kind: 'asset',
      id: a.id,
      code: a.code,
      name: a.name,
      category: a.category,
      unit: a.category.toLowerCase().includes('giày') ? 'Đôi' : 'Cái',
      quantity: typeof a.quantity === 'number' ? Math.max(0, a.quantity) : 1,
    }));
    const fromSupplies: UnifiedStockItem[] = supplies.map((s) => ({
      key: `supply:${s.id}`,
      kind: 'supply',
      id: s.id,
      code: s.code,
      name: s.name,
      category: s.category,
      unit: s.unit || 'Cái',
      quantity: Math.max(0, s.quantity),
    }));
    return [...fromAssets, ...fromSupplies];
  }, [assets, supplies]);

  const [departments, setDepartments] = useState<string[]>(() => loadStoredDepartments());
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [newDeptName, setNewDeptName] = useState('');
  const [deptError, setDeptError] = useState('');

  const [itemKey, setItemKey] = useState<string>(catalogItems[0]?.key ?? '');
  const [type, setType] = useState<StockMovementType>('Xuất sử dụng');
  const [quantity, setQuantity] = useState<number>(1);
  const [department, setDepartment] = useState<string>(() => loadStoredDepartments()[0] ?? '');
  const [receiverName, setReceiverName] = useState('');
  const [handledById, setHandledById] = useState<string>(members[0]?.id ?? '');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [error, setError] = useState('');

  // QR Scanner state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerIntent, setScannerIntent] = useState<'quick-export' | 'modal-fill'>('quick-export');
  const [scanNotice, setScanNotice] = useState('');

  useEffect(() => {
    try {
      window.localStorage.setItem(HANDOVER_DEPARTMENTS_STORAGE_KEY, JSON.stringify(departments));
    } catch {
      // ignore storage quota errors
    }
  }, [departments]);

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const selectedItem = useMemo(
    () => catalogItems.find((item) => item.key === itemKey),
    [catalogItems, itemKey]
  );

  useEffect(() => {
    if (preselectedItemKey) {
      const normalizedKey = preselectedItemKey.includes(':')
        ? preselectedItemKey
        : `supply:${preselectedItemKey}`;
      setItemKey(normalizedKey);
      setType('Xuất sử dụng');
      setQuantity(1);
      setDepartment(departments[0] ?? '');
      setReceiverName('');
      setReason('');
      setError('');
      setScanNotice('');
      setDate(getTodayISO());
      setModalOpen(true);
      onClearPreselected?.();
    }
  }, [preselectedItemKey, onClearPreselected, departments]);

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return movements.filter((m) => {
      if (typeFilter !== 'Tất cả' && m.type !== typeFilter) return false;
      if (!q) return true;
      const handler = memberMap.get(m.handledById)?.name.toLowerCase() ?? '';
      return (
        m.voucherCode.toLowerCase().includes(q) ||
        m.supplyCode.toLowerCase().includes(q) ||
        m.supplyName.toLowerCase().includes(q) ||
        m.department.toLowerCase().includes(q) ||
        m.reason.toLowerCase().includes(q) ||
        handler.includes(q)
      );
    });
  }, [movements, search, typeFilter, memberMap]);

  function openNewVoucherModal(initialType: StockMovementType = 'Xuất sử dụng') {
    setItemKey(catalogItems[0]?.key ?? '');
    setType(initialType);
    setQuantity(1);
    setDepartment(departments[0] ?? '');
    setReceiverName('');
    setHandledById(members[0]?.id ?? '');
    setReason('');
    setDate(getTodayISO());
    setError('');
    setScanNotice('');
    setModalOpen(true);
  }

  function handleAddDepartment(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newDeptName.trim();
    if (!trimmed) {
      setDeptError('Vui lòng nhập tên phòng ban.');
      return;
    }
    if (departments.some((d) => d.toLowerCase() === trimmed.toLowerCase())) {
      setDeptError(`Phòng ban "${trimmed}" đã tồn tại.`);
      return;
    }
    setDepartments((prev) => [...prev, trimmed]);
    if (modalOpen) {
      setDepartment(trimmed);
    }
    setNewDeptName('');
    setDeptError('');
  }

  function handleRemoveDepartment(deptToRemove: string) {
    if (departments.length <= 1) {
      setDeptError('Cần giữ lại ít nhất 1 phòng ban để xuất sử dụng.');
      return;
    }
    const next = departments.filter((d) => d !== deptToRemove);
    setDepartments(next);
    if (department === deptToRemove) {
      setDepartment(next[0] ?? '');
    }
    setDeptError('');
  }

  function openQuickScan(intent: 'quick-export' | 'modal-fill') {
    setScannerIntent(intent);
    setScannerOpen(true);
  }

  function handleQrDetected(payload: QrItemPayload) {
    const codeQuery = (payload.code ?? '').trim().toLowerCase();
    const nameQuery = (payload.name ?? '').trim().toLowerCase();

    let matched = catalogItems.find((item) => {
      if (codeQuery && item.code.toLowerCase() === codeQuery) return true;
      return false;
    });

    if (!matched && nameQuery) {
      matched = catalogItems.find((item) => item.name.toLowerCase() === nameQuery);
    }

    if (!matched && codeQuery) {
      matched = catalogItems.find(
        (item) =>
          item.code.toLowerCase().includes(codeQuery) ||
          item.name.toLowerCase().includes(codeQuery)
      );
    }

    const effectiveType: StockMovementType =
      scannerIntent === 'quick-export' ? 'Xuất sử dụng' : type;

    if (scannerIntent === 'quick-export') {
      setType('Xuất sử dụng');
      setQuantity(1);
      setDate(getTodayISO());
      setDepartment((prev) => (prev && departments.includes(prev) ? prev : departments[0] ?? ''));
      setReceiverName('');
      setModalOpen(true);
    }

    if (matched) {
      setItemKey(matched.key);
      setError('');
      setScanNotice(
        `Đã quét mã QR: ${matched.code} — ${matched.name} (Tồn kho: ${matched.quantity} ${matched.unit})`
      );
      if (!reason.trim()) {
        const targetDept = department || departments[0] || '';
        setReason(
          effectiveType === 'Nhập kho'
            ? `Nhập kho ${matched.name} qua quét QR`
            : `Xuất bàn giao ${matched.name}${targetDept ? ` cho ${targetDept}` : ''} (quét QR)`
        );
      }
    } else {
      setScanNotice('');
      setError(
        `Không tìm thấy vật phẩm mã "${payload.code ?? payload.raw}" trong kho. Vui lòng chọn thủ công hoặc thêm vật phẩm trước.`
      );
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!itemKey || !selectedItem) {
      setError('Vui lòng chọn vật phẩm hoặc quét mã QR.');
      return;
    }

    const resolvedDept =
      type === 'Xuất sử dụng' ? department || departments[0] || '' : '';

    const receiverSuffix =
      type === 'Xuất sử dụng' && receiverName.trim()
        ? ` · Người nhận: ${receiverName.trim()}`
        : '';
    const defaultReason =
      type === 'Xuất sử dụng'
        ? `Xuất bàn giao ${selectedItem.name}${resolvedDept ? ` cho ${resolvedDept}` : ''}${receiverSuffix}`
        : type === 'Nhập kho'
          ? `Nhập kho ${selectedItem.name}`
          : `Điều chỉnh kiểm kê ${selectedItem.name}`;

    const finalReason = reason.trim()
      ? `${reason.trim()}${receiverSuffix && !reason.includes(receiverName.trim()) ? receiverSuffix : ''}`
      : defaultReason;

    const err = onRecordMovement({
      itemKey,
      type,
      quantity: Number(quantity),
      department: resolvedDept,
      handledById,
      reason: finalReason,
      date,
    });
    if (err) {
      setError(err);
      return;
    }
    setModalOpen(false);
  }

  function handleExportCSV() {
    exportRowsToCSV(
      `so-nhap-xuat-ban-giao-${getTodayISO()}.csv`,
      [
        'Số phiếu',
        'Ngày',
        'Loại phiếu',
        'Mã vật phẩm',
        'Tên vật phẩm',
        'Số lượng',
        'Đơn vị',
        'Tồn sau giao dịch',
        'Phòng nhận',
        'Người lập phiếu',
        'Nội dung bàn giao',
      ],
      filteredMovements.map((m) => [
        m.voucherCode,
        m.date,
        m.type,
        m.supplyCode,
        m.supplyName,
        m.quantity,
        m.unit,
        m.stockAfter,
        m.type === 'Nhập kho' ? '' : m.department,
        memberMap.get(m.handledById)?.name ?? '',
        m.reason,
      ])
    );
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
              placeholder="Tìm số phiếu, mã đồ, tên quần áo/giày dép, phòng nhận..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openQuickScan('quick-export')}
              disabled={catalogItems.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ScanLine className="h-3.5 w-3.5" />
              <span>Quét QR xuất bàn giao</span>
            </button>

            <button
              type="button"
              onClick={() => openNewVoucherModal('Nhập kho')}
              disabled={catalogItems.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Lập phiếu nhập / xuất</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setDeptError('');
                setNewDeptName('');
                setDeptModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Building2 className="h-3.5 w-3.5 text-slate-500" />
              <span>Phòng ban ({departments.length})</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              <span>Xuất CSV</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto max-w-full">
            {['Tất cả', ...MOVEMENT_TYPES].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  typeFilter === t
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {filteredMovements.length} phiếu nhập kho / xuất bàn giao
          </div>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filteredMovements.length === 0 ? (
          <EmptyState
            title="Chưa có phiếu nhập / xuất bàn giao"
            description="Dùng điện thoại quét mã QR để xuất bàn giao quần áo, giày dép, túi, văn phòng phẩm cho phòng khác hoặc lập phiếu nhập kho."
            actionLabel="Quét QR xuất bàn giao"
            onAction={() => openQuickScan('quick-export')}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap">Số phiếu / Ngày</th>
                  <th className="py-3 px-4 whitespace-nowrap">Loại nghiệp vụ</th>
                  <th className="py-3 px-4">Vật phẩm & Nội dung bàn giao</th>
                  <th className="py-3 px-4 whitespace-nowrap">Phòng nhận / Người lập</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Biến động</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Tồn sau phiếu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredMovements.map((mov) => {
                  const handler = memberMap.get(mov.handledById);
                  const isImport = mov.type === 'Nhập kho';
                  const isExport = mov.type === 'Xuất sử dụng';
                  return (
                    <tr key={mov.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">
                        <div className="font-semibold text-slate-800">{mov.voucherCode}</div>
                        <div className="text-slate-400 tabular-nums mt-0.5">
                          {formatDateVN(mov.date)}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {isImport ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                            <ArrowDownLeft className="h-3.5 w-3.5" />
                            Nhập kho
                          </span>
                        ) : isExport ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                            <ArrowUpRight className="h-3.5 w-3.5 text-amber-700" />
                            Xuất bàn giao
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700">
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            Điều chỉnh kiểm kê
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 min-w-[240px]">
                        <div className="font-medium text-slate-900">
                          <span className="font-mono text-xs text-slate-500 mr-1.5">
                            {mov.supplyCode}
                          </span>
                          {mov.supplyName}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">{mov.reason}</div>
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        {!isImport && mov.department ? (
                          <>
                            <div className="text-slate-800 font-medium">{mov.department}</div>
                            <div className="text-slate-500 mt-0.5">{handler?.name ?? '—'}</div>
                          </>
                        ) : (
                          <div className="text-slate-700 font-medium">{handler?.name ?? '—'}</div>
                        )}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          isImport
                            ? 'text-emerald-700'
                            : isExport
                              ? 'text-slate-900'
                              : 'text-blue-700'
                        }`}
                      >
                        {isImport ? '+' : isExport ? '-' : '→ '}
                        {mov.quantity} {mov.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        {mov.stockAfter} {mov.unit}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Stock Voucher Modal (with Built-in Mobile QR Scan Button) */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Phiếu nhập kho / xuất bàn giao vật phẩm"
        subtitle="Quét mã QR bằng điện thoại để chọn nhanh quần áo, giày dép, túi hoặc văn phòng phẩm"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="p-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md">
              {error}
            </div>
          )}

          {scanNotice && (
            <div className="p-2.5 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md flex items-center gap-1.5 font-medium">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{scanNotice}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Loại phiếu</label>
            <div className="grid grid-cols-3 gap-2">
              {MOVEMENT_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setType(t);
                    setError('');
                  }}
                  className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                    type === t
                      ? 'bg-blue-50 border-blue-600 text-blue-700'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {t === 'Xuất sử dụng' ? 'Xuất sử dụng / Bàn giao' : t}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-xs font-medium text-slate-700">
                Chọn vật phẩm (Quần áo, Giày dép, Túi, VPP) *
              </label>
              <button
                type="button"
                onClick={() => openQuickScan('modal-fill')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded transition-colors whitespace-nowrap cursor-pointer"
              >
                <ScanLine className="h-3.5 w-3.5" />
                <span>Quét mã QR</span>
              </button>
            </div>
            <select
              value={itemKey}
              onChange={(e) => {
                setItemKey(e.target.value);
                setScanNotice('');
                setError('');
              }}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
            >
              {assets.length > 0 && (
                <optgroup label="Quần áo, Giày dép, Túi & VPP (Tài sản)">
                  {catalogItems
                    .filter((i) => i.kind === 'asset')
                    .map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.code} — {item.name} (Tồn: {item.quantity} {item.unit})
                      </option>
                    ))}
                </optgroup>
              )}
              {supplies.length > 0 && (
                <optgroup label="Kho đồ & Văn phòng phẩm (Vật tư)">
                  {catalogItems
                    .filter((i) => i.kind === 'supply')
                    .map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.code} — {item.name} (Tồn: {item.quantity} {item.unit})
                      </option>
                    ))}
                </optgroup>
              )}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {type === 'Điều chỉnh kiểm kê'
                  ? `Số tồn thực tế mới (${selectedItem?.unit ?? 'đơn vị'}) *`
                  : `Số lượng ${type === 'Nhập kho' ? 'nhập' : 'xuất bàn giao'} (${selectedItem?.unit ?? 'đơn vị'}) *`}
              </label>
              <input
                type="number"
                min={type === 'Điều chỉnh kiểm kê' ? 0 : 1}
                required
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
              {selectedItem && (
                <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                  Tồn hiện tại: {selectedItem.quantity} {selectedItem.unit}
                  {type === 'Nhập kho' &&
                    ` → Sau nhập: ${selectedItem.quantity + Math.max(0, quantity)}`}
                  {type === 'Xuất sử dụng' &&
                    ` → Sau xuất: ${selectedItem.quantity - Math.max(0, quantity)}`}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {type === 'Nhập kho'
                  ? 'Ngày nhập kho'
                  : type === 'Xuất sử dụng'
                    ? 'Ngày bàn giao'
                    : 'Ngày kiểm kê'}
              </label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          {type === 'Xuất sử dụng' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-xs font-medium text-slate-700">
                    Phòng ban nhận bàn giao
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setDeptError('');
                      setNewDeptName('');
                      setDeptModalOpen(true);
                    }}
                    className="text-[11px] font-medium text-brand hover:underline cursor-pointer"
                  >
                    Thêm / xóa phòng ban
                  </button>
                </div>
                <select
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
                >
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Người nhận bàn giao (tuỳ chọn)
                </label>
                <input
                  type="text"
                  value={receiverName}
                  onChange={(e) => setReceiverName(e.target.value)}
                  placeholder="VD: Chị Lan - Phòng Kinh doanh"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Người lập phiếu
              </label>
              <select
                value={handledById}
                onChange={(e) => setHandledById(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.employeeCode})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {type === 'Nhập kho'
                ? 'Ghi chú nhập kho (để trống sẽ tự điền)'
                : 'Ghi chú bàn giao (để trống sẽ tự điền)'}
            </label>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                type === 'Nhập kho'
                  ? 'VD: Nhập kho lô áo đồng phục size M, L và giày bảo hộ từ nhà cung cấp...'
                  : 'VD: Xuất bàn giao đồng phục size L và giày cho nhân sự mới Phòng Kinh doanh...'
              }
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md cursor-pointer"
            >
              Xác nhận phiếu
            </button>
          </div>
        </form>
      </Modal>

      {/* Manage Handover Departments Modal (Add / Delete) */}
      <Modal
        open={deptModalOpen}
        onClose={() => setDeptModalOpen(false)}
        title="Quản lý phòng ban nhận bàn giao"
        subtitle="Thêm phòng ban mới hoặc xóa phòng ban không cần sử dụng khi xuất đồ"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          {deptError && (
            <div className="p-2.5 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md">
              {deptError}
            </div>
          )}

          <form onSubmit={handleAddDepartment} className="flex items-center gap-2">
            <input
              type="text"
              value={newDeptName}
              onChange={(e) => {
                setNewDeptName(e.target.value);
                if (deptError) setDeptError('');
              }}
              placeholder="Nhập tên phòng ban mới..."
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
            {departments.map((dept) => {
              const count = movements.filter(
                (m) => m.type === 'Xuất sử dụng' && m.department === dept
              ).length;
              return (
                <div
                  key={dept}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-slate-800">{dept}</span>
                    <span className="ml-2 text-slate-400 font-mono tabular-nums">
                      ({count} phiếu xuất)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveDepartment(dept)}
                    title={`Xóa phòng ban ${dept}`}
                    aria-label={`Xóa phòng ban ${dept}`}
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
              onClick={() => setDeptModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md cursor-pointer"
            >
              Xong
            </button>
          </div>
        </div>
      </Modal>

      {/* Mobile QR Scanner Modal */}
      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        title={
          scannerIntent === 'quick-export'
            ? 'Quét mã QR xuất bàn giao vật phẩm'
            : 'Quét mã QR chọn vật phẩm'
        }
        subtitle="Hướng camera điện thoại vào tem QR trên quần áo, giày dép, túi hoặc văn phòng phẩm"
        onDetected={handleQrDetected}
      />
    </div>
  );
}
