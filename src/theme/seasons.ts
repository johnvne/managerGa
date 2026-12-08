export type SeasonThemeId = 'blue' | 'spring' | 'summer' | 'autumn' | 'winter';

export interface SeasonThemeConfig {
  id: SeasonThemeId;
  label: string;
  shortLabel: string;
  description: string;
  swatch: string;
  chartPrimary: string;
  chartSecondary: string;
  chartMuted: string;
}

export const SEASON_STORAGE_KEY = 'qlp_theme_season_v1';

export const SEASON_THEMES: SeasonThemeConfig[] = [
  {
    id: 'blue',
    label: 'Xanh chuẩn',
    shortLabel: 'Xanh',
    description: 'Tông xanh dương hiện đại, rõ nét cho vận hành hằng ngày',
    swatch: '#1D4ED8',
    chartPrimary: '#2563EB',
    chartSecondary: '#60A5FA',
    chartMuted: '#CBD5E1',
  },
  {
    id: 'spring',
    label: 'Mùa Xuân',
    shortLabel: 'Xuân',
    description: 'Xanh ngọc lộc biếc tươi mới, dịu mắt',
    swatch: '#0D9488',
    chartPrimary: '#0D9488',
    chartSecondary: '#34D399',
    chartMuted: '#CBD5E1',
  },
  {
    id: 'summer',
    label: 'Mùa Hạ',
    shortLabel: 'Hạ',
    description: 'Xanh đại dương rực rỡ, thoáng sáng',
    swatch: '#0284C7',
    chartPrimary: '#0284C7',
    chartSecondary: '#38BDF8',
    chartMuted: '#CBD5E1',
  },
  {
    id: 'autumn',
    label: 'Mùa Thu',
    shortLabel: 'Thu',
    description: 'Xanh lam trầm hòa sắc hổ phách nhẹ nhàng',
    swatch: '#1E40AF',
    chartPrimary: '#1E40AF',
    chartSecondary: '#D97706',
    chartMuted: '#D6D3D1',
  },
  {
    id: 'winter',
    label: 'Mùa Đông',
    shortLabel: 'Đông',
    description: 'Xanh băng giá & xanh navy thanh lịch',
    swatch: '#1E3A8A',
    chartPrimary: '#1E3A8A',
    chartSecondary: '#6366F1',
    chartMuted: '#CBD5E1',
  },
];

export function detectCalendarSeason(): SeasonThemeId {
  const month = new Date().getMonth() + 1; // 1..12
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'autumn';
  return 'winter';
}

export function getSeasonTheme(id: SeasonThemeId): SeasonThemeConfig {
  return SEASON_THEMES.find((t) => t.id === id) ?? SEASON_THEMES[0];
}

export function loadSavedSeason(): SeasonThemeId {
  try {
    const raw = window.localStorage.getItem(SEASON_STORAGE_KEY);
    if (raw && SEASON_THEMES.some((t) => t.id === raw)) {
      return raw as SeasonThemeId;
    }
  } catch {
    // ignore storage access issues
  }
  return 'blue';
}

export function saveSeason(id: SeasonThemeId): void {
  try {
    window.localStorage.setItem(SEASON_STORAGE_KEY, id);
  } catch {
    // ignore
  }
}
