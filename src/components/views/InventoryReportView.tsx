import { useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  Printer,
  RefreshCw,
  Search,
  Square,
} from 'lucide-react';
import { ASSET_CATEGORIES, SUPPLY_CATEGORIES } from '../../data/seedData';
import type { Asset, Supply } from '../../types/workspace';
import {
  exportRowsToCSV,
  formatCompactVND,
  formatDateVN,
  formatVND,
  getTodayISO,
} from '../../utils/formatters';
import { EmptyState, StatusText } from '../ui/Primitives';

interface InventoryReportViewProps {
  supplies: Supply[];
  assets: Asset[];
  onToggleSupplyCondition: (supply: Supply) => void;
  onToggleAssetCondition: (asset: Asset) => void;
}

type AuditScope = 'all' | 'supplies' | 'assets';
type AuditConditionFilter = 'Tất cả' | 'Hoạt động tốt' | 'Hư hỏng';

interface AuditRow {
  uid: string;
  source: 'Vật tư kho' | 'Tài sản cố định';
  rawId: string;
  code: string;
  name: string;
  category: string;
  location: string;
  quantity: number;
  unit: string;
  value: number;
  condition: 'Hoạt động tốt' | 'Hư hỏng';
  statusDetail: string;
  updatedAt: string;
  notes: string;
}

export function InventoryReportView({
  supplies,
  assets,
  onToggleSupplyCondition,
  onToggleAssetCondition,
}: InventoryReportViewProps) {
  const [scope, setScope] = useState<AuditScope>('all');
  const [categoryFilter, setCategoryFilter] = useState('Tất cả');
  const [conditionFilter, setConditionFilter] = useState<AuditConditionFilter>('Tất cả');
  const [search, setSearch] = useState('');
  const [verifiedIds, setVerifiedIds] = useState<Record<string, boolean>>({});

  const allRows = useMemo<AuditRow[]>(() => {
    const supplyRows: AuditRow[] = supplies.map((s) => ({
      uid: `sup:${s.id}`,
      source: 'Vật tư kho',
      rawId: s.id,
      code: s.code,
      name: s.name,
      category: s.category,
      location: s.location,
      quantity: s.quantity,
      unit: s.unit,
      value: s.quantity * s.unitPrice,
      condition: s.condition,
      statusDetail:
        s.quantity <= 0
          ? 'Hết tồn kho'
          : s.quantity <= s.minQuantity
            ? `Dưới định mức (${s.minQuantity})`
            : 'Đủ tồn kho',
      updatedAt: s.updatedAt,
      notes: s.notes,
    }));

    const assetRows: AuditRow[] = assets.map((a) => {
      const qty = typeof a.quantity === 'number' ? Math.max(0, a.quantity) : 1;
      const dmg = typeof a.damagedQuantity === 'number' ? Math.max(0, a.damagedQuantity) : 0;
      const isDamaged = dmg > 0 || a.status === 'Hư hỏng';
      return {
        uid: `ast:${a.id}`,
        source: 'Tài sản cố định',
        rawId: a.id,
        code: a.code,
        name: a.name,
        category: a.category,
        location: a.location,
        quantity: qty,
        unit: 'Cái',
        value: a.purchaseValue * qty,
        condition: isDamaged ? 'Hư hỏng' : 'Hoạt động tốt',
        statusDetail: a.status,
        updatedAt: a.updatedAt,
        notes: a.notes,
      };
    });

    if (scope === 'supplies') return supplyRows;
    if (scope === 'assets') return assetRows;
    return [...supplyRows, ...assetRows];
  }, [supplies, assets, scope]);

  const availableCategories = useMemo(() => {
    const supplyCatSet = new Set<string>([...SUPPLY_CATEGORIES]);
    for (const s of supplies) {
      if (s.category) supplyCatSet.add(s.category);
    }
    const assetCatSet = new Set<string>([...ASSET_CATEGORIES]);
    for (const a of assets) {
      if (a.category) assetCatSet.add(a.category);
    }
    const dynamicSupplyCats = Array.from(supplyCatSet);
    const dynamicAssetCats = Array.from(assetCatSet);
    if (scope === 'supplies') return dynamicSupplyCats;
    if (scope === 'assets') return dynamicAssetCats;
    return [...dynamicSupplyCats, ...dynamicAssetCats];
  }, [scope, assets, supplies]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((row) => {
      if (categoryFilter !== 'Tất cả' && row.category !== categoryFilter) return false;
      if (conditionFilter !== 'Tất cả' && row.condition !== conditionFilter) return false;
      if (!q) return true;
      return (
        row.code.toLowerCase().includes(q) ||
        row.name.toLowerCase().includes(q) ||
        row.category.toLowerCase().includes(q) ||
        row.location.toLowerCase().includes(q)
      );
    });
  }, [allRows, categoryFilter, conditionFilter, search]);

  const metrics = useMemo(() => {
    const totalUnits = filteredRows.reduce((sum, r) => sum + r.quantity, 0);
    const workingItems = filteredRows.filter((r) => r.condition === 'Hoạt động tốt');
    const damagedItems = filteredRows.filter((r) => r.condition === 'Hư hỏng');
    const workingUnits = workingItems.reduce((sum, r) => sum + r.quantity, 0);
    const damagedUnits = damagedItems.reduce((sum, r) => sum + r.quantity, 0);
    const totalValue = filteredRows.reduce((sum, r) => sum + r.value, 0);
    const verifiedCount = filteredRows.filter((r) => verifiedIds[r.uid]).length;

    return {
      skuCount: filteredRows.length,
      totalUnits,
      workingCount: workingItems.length,
      workingUnits,
      damagedCount: damagedItems.length,
      damagedUnits,
      totalValue,
      verifiedCount,
    };
  }, [filteredRows, verifiedIds]);

  const categorySummary = useMemo(() => {
    const map = new Map<
      string,
      {
        category: string;
        skuCount: number;
        totalUnits: number;
        workingCount: number;
        damagedCount: number;
        totalValue: number;
      }
    >();

    for (const row of filteredRows) {
      const existing = map.get(row.category) ?? {
        category: row.category,
        skuCount: 0,
        totalUnits: 0,
        workingCount: 0,
        damagedCount: 0,
        totalValue: 0,
      };
      existing.skuCount += 1;
      existing.totalUnits += row.quantity;
      if (row.condition === 'Hoạt động tốt') existing.workingCount += 1;
      else existing.damagedCount += 1;
      existing.totalValue += row.value;
      map.set(row.category, existing);
    }

    return Array.from(map.values()).sort((a, b) => b.totalUnits - a.totalUnits);
  }, [filteredRows]);

  function toggleVerify(uid: string) {
    setVerifiedIds((prev) => ({ ...prev, [uid]: !prev[uid] }));
  }

  function handleScopeChange(nextScope: AuditScope) {
    setScope(nextScope);
    setCategoryFilter('Tất cả');
  }

  function handleToggleCondition(row: AuditRow) {
    if (row.source === 'Vật tư kho') {
      const target = supplies.find((s) => s.id === row.rawId);
      if (target) onToggleSupplyCondition(target);
    } else {
      const target = assets.find((a) => a.id === row.rawId);
      if (target) onToggleAssetCondition(target);
    }
  }

  function handleExportAuditCSV() {
    exportRowsToCSV(
      `bao-cao-kiem-ke-${getTodayISO()}.csv`,
      [
        'Nhóm nguồn',
        'Mã',
        'Tên vật tư / tài sản',
        'Loại',
        'Vị trí',
        'Số lượng tồn',
        'Đơn vị',
        'Tình trạng',
        'Chi tiết trạng thái',
        'Giá trị ước tính (VNĐ)',
        'Đã kiểm kê',
        'Ghi chú',
      ],
      filteredRows.map((r) => [
        r.source,
        r.code,
        r.name,
        r.category,
        r.location,
        r.quantity,
        r.unit,
        r.condition,
        r.statusDetail,
        r.value,
        verifiedIds[r.uid] ? 'Đã kiểm đếm' : 'Chưa kiểm',
        r.notes,
      ])
    );
  }

  return (
    <div className="space-y-6">
      {/* Audit Overview KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">
            Tổng số lượng hiện có trong kho
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {metrics.totalUnits.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            Trên {metrics.skuCount} mã vật tư & tài sản theo bộ lọc
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Hoạt động tốt / Đạt chuẩn</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-emerald-700">
            {metrics.workingUnits.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {metrics.workingCount} mã đang hoạt động bình thường
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Hư hỏng / Cần xử lý</div>
          <div
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              metrics.damagedCount > 0 ? 'text-rose-700' : 'text-emerald-700'
            }`}
          >
            {metrics.damagedUnits.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {metrics.damagedCount} mã cần bảo trì, sửa chữa hoặc đổi trả
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Giá trị kiểm kê ước tính</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatCompactVND(metrics.totalValue)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            Đã đối chiếu: {metrics.verifiedCount} / {metrics.skuCount} mục
          </div>
        </div>
      </div>

      {/* Filter & Print/Export Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm mã, tên vật tư, vị trí kệ..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Lọc theo loại vật tư"
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-700"
            >
              <option value="Tất cả">Tất cả loại vật tư / tài sản</option>
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {metrics.verifiedCount > 0 && (
              <button
                type="button"
                onClick={() => setVerifiedIds({})}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Đặt lại dấu kiểm</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5 text-slate-500" />
              <span>In biên bản</span>
            </button>
            <button
              type="button"
              onClick={handleExportAuditCSV}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-brand hover:bg-brand-hover rounded-md whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Xuất báo cáo CSV</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(
                [
                  { id: 'all', label: 'Tất cả kho' },
                  { id: 'supplies', label: 'Vật tư tiêu hao' },
                  { id: 'assets', label: 'Tài sản cố định' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleScopeChange(opt.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    scope === opt.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(['Tất cả', 'Hoạt động tốt', 'Hư hỏng'] as const).map((cond) => (
                <button
                  key={cond}
                  type="button"
                  onClick={() => setConditionFilter(cond)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    conditionFilter === cond
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cond === 'Tất cả' ? 'Mọi tình trạng' : cond}
                </button>
              ))}
            </div>
          </div>

          <div className="text-xs text-slate-500 font-mono tabular-nums">
            Ngày báo cáo: {formatDateVN(getTodayISO())}
          </div>
        </div>
      </div>

      {/* Category Summary Table */}
      {categorySummary.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              Tổng hợp số lượng tồn kho theo loại vật tư & tài sản
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Loại vật tư / Danh mục</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Số mã hàng</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Tổng SL tồn</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Hoạt động tốt</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Hư hỏng</th>
                  <th className="py-2.5 px-5 text-right whitespace-nowrap">Giá trị ước tính</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {categorySummary.map((row) => (
                  <tr key={row.category} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 px-5 font-medium text-slate-900">{row.category}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-600">
                      {row.skuCount}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {row.totalUnits.toLocaleString('vi-VN')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs font-medium text-emerald-700">
                      {row.workingCount} mã
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs font-medium text-rose-700">
                      {row.damagedCount > 0 ? `${row.damagedCount} mã` : '0'}
                    </td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums text-xs font-medium text-slate-900 whitespace-nowrap">
                      {formatVND(row.totalValue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Detailed Periodic Audit Checklist */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Bảng đối chiếu kiểm kê định kỳ
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Đánh dấu từng mục đã kiểm đếm thực tế hoặc cập nhật nhanh tình trạng hư hỏng tại chỗ
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-600 shrink-0">
            Tiến độ: {metrics.verifiedCount}/{metrics.skuCount} mục
          </div>
        </div>

        {filteredRows.length === 0 ? (
          <EmptyState
            title="Không có vật tư hoặc tài sản phù hợp bộ lọc kiểm kê"
            description="Thử chọn lại Mọi tình trạng hoặc Tất cả loại vật tư để xem toàn bộ danh sách tồn kho."
            actionLabel="Xóa bộ lọc"
            onAction={() => {
              setScope('all');
              setCategoryFilter('Tất cả');
              setConditionFilter('Tất cả');
              setSearch('');
            }}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4 w-10 print:hidden">Kiểm</th>
                  <th className="py-3 px-4 whitespace-nowrap">Mã & Nguồn</th>
                  <th className="py-3 px-4">Tên vật tư / Tài sản & Loại</th>
                  <th className="py-3 px-4 whitespace-nowrap">Vị trí</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Số lượng tồn</th>
                  <th className="py-3 px-4 whitespace-nowrap">Tình trạng</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap print:hidden">
                    Cập nhật nhanh
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredRows.map((row) => {
                  const checked = Boolean(verifiedIds[row.uid]);
                  return (
                    <tr
                      key={row.uid}
                      className={`transition-colors ${
                        checked ? 'bg-emerald-50/35' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-3 px-4 print:hidden">
                        <button
                          type="button"
                          onClick={() => toggleVerify(row.uid)}
                          aria-label={`Đánh dấu đã kiểm kê ${row.name}`}
                          className={
                            checked
                              ? 'text-emerald-700 hover:text-emerald-800'
                              : 'text-slate-300 hover:text-slate-600'
                          }
                        >
                          {checked ? (
                            <CheckSquare className="h-4 w-4" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-slate-800">
                          {row.code}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{row.source}</div>
                      </td>
                      <td className="py-3 px-4 min-w-[230px]">
                        <div className="font-medium text-slate-900">{row.name}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          <span>{row.category}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{row.statusDetail}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-slate-600 whitespace-nowrap">
                        {row.location || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {row.quantity} {row.unit}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusText
                          label={row.condition}
                          tone={row.condition === 'Hoạt động tốt' ? 'success' : 'danger'}
                        />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap print:hidden">
                        <button
                          type="button"
                          onClick={() => handleToggleCondition(row)}
                          className="text-xs font-medium text-slate-600 hover:text-blue-700 px-2.5 py-1 border border-slate-200 hover:border-blue-300 rounded bg-white transition-colors"
                        >
                          {row.condition === 'Hoạt động tốt'
                            ? 'Báo hư hỏng'
                            : 'Đánh dấu tốt'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
