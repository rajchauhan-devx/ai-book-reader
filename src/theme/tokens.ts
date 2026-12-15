const actionColors = {
  action: '#DEF85D',
  actionPressed: '#C8DF4C',
  onAction: '#15161B',
  white: '#FFFFFF',
} as const;

export const lightColors = {
  ...actionColors,
  canvas: '#F3F3EF',
  surface: '#FAFAF7',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#E7E8E4',
  ink: '#202026',
  inkMuted: '#585B66',
  brand: '#425815',
  brandPressed: '#33450E',
  onBrand: '#FFFFFF',
  brandSoft: '#E5EEC9',
  listen: '#425815',
  listenSoft: '#E5EEC9',
  highlight: '#E4F58F',
  danger: '#B32628',
  success: '#425815',
  border: '#DADCD7',
  overlay: 'rgba(15, 16, 21, 0.58)',
  tabBar: '#E7E8E4',
  bookCoverBg: '#E0E2E0',
} as const;

export const darkColors = {
  ...actionColors,
  canvas: '#15161B',
  surface: '#1C1E25',
  surfaceElevated: '#282A34',
  surfaceMuted: '#24262F',
  ink: '#F7F8FA',
  inkMuted: '#B0B3BF',
  brand: actionColors.action,
  brandPressed: actionColors.actionPressed,
  onBrand: actionColors.onAction,
  brandSoft: 'rgba(222, 248, 93, 0.14)',
  listen: actionColors.action,
  listenSoft: 'rgba(222, 248, 93, 0.14)',
  highlight: '#39441F',
  danger: '#FF939A',
  success: actionColors.action,
  border: '#383A45',
  overlay: 'rgba(5, 6, 9, 0.72)',
  tabBar: '#24262F',
  bookCoverBg: '#22243B',
} as const;

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
  xxxl: 64,
} as const;

export const radius = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 20,
  xl: 26,
  pill: 999,
} as const;

export const typography = {
  display: { fontSize: 36, lineHeight: 42, fontWeight: '800' as const, letterSpacing: -1.35 },
  pageTitle: { fontSize: 26, lineHeight: 32, fontWeight: '700' as const, letterSpacing: -0.3 },
  sectionTitle: { fontSize: 22, lineHeight: 28, fontWeight: '700' as const, letterSpacing: -0.55 },
  title: { fontSize: 16, lineHeight: 22, fontWeight: '600' as const },
  body: { fontSize: 15, lineHeight: 23, fontWeight: '400' as const },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600' as const },
  small: { fontSize: 12, lineHeight: 17, fontWeight: '500' as const },
  caption: { fontSize: 11, lineHeight: 15, fontWeight: '500' as const },
  reader: { fontSize: 19, lineHeight: 32, fontWeight: '400' as const },
} as const;

export type AppColors = {
  [K in keyof typeof lightColors]: string;
};
export type ThemePreference = 'system' | 'light' | 'dark';
