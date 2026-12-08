import type { AppColors } from './colors';

export const customerPalette=(colors:AppColors)=>({
  canvas:colors.background,
  surface:colors.card,
  surfaceAlt:colors.isDark?'#1b2b21':'#F7F8F5',
  border:colors.border,
  ink:colors.ink,
  muted:colors.muted,
  primary:colors.primary,
  primaryDark:colors.primaryDark,
  balance:colors.primaryDark,
  primarySoft:colors.primaryTint,
  heroArtBackground:colors.primaryTint,
  accent:colors.accent,
  accentSoft:colors.accentTint,
  onAccent:colors.onAccent,
  onPrimary:colors.onPrimary,
  warning:colors.isDark?'#e4b75f':'#926510',
  danger:colors.isDark?'#f0877a':'#a33d32',
});

export const customerSpace={xs:4,sm:8,md:12,lg:16,xl:20,xxl:24,section:22} as const;
export const customerRadius={sm:12,md:18,lg:18,xl:22,pill:999} as const;
