import type { AppColors } from './colors';

export const customerPalette=(colors:AppColors)=>({
  canvas:colors.isDark?'#0c1510':'#ffffff',
  surface:colors.isDark?'#142019':'#ffffff',
  surfaceAlt:colors.isDark?'#1b2b21':'#fcfcfb',
  border:colors.isDark?'#2a3b30':'#f2f2ef',
  ink:colors.ink,
  muted:colors.muted,
  primary:colors.green,
  balance:colors.isDark?'#0e4b50':colors.green,
  primarySoft:colors.mint,
  heroArtBackground:colors.isDark?'#24535a':'#bdebf0',
  accent:colors.accent,
  accentSoft:colors.isDark?'#1d393d':'#e5f1f1',
  warning:colors.isDark?'#e4b75f':'#926510',
  danger:colors.isDark?'#f0877a':'#a33d32',
});

export const customerSpace={xs:4,sm:8,md:12,lg:16,xl:20,xxl:24,section:30} as const;
export const customerRadius={sm:10,md:14,lg:20,xl:26,pill:999} as const;
