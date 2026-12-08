// Shared Smile brand palette for the operations app.
export const lightColors={ink:'#17261D',green:'#1E5B3A',mint:'#E3EFE6',cream:'#FFFFFF',paper:'#FFFFFF',card:'#FFFFFF',muted:'#5A675E',accent:'#F2A33A',line:'#E6E0D2',isDark:false,lime:'#E3EFE6',orange:'#F2A33A'} as const;
export const darkColors={ink:'#FFFFFF',green:'#1E5B3A',mint:'#183E2B',cream:'#17261D',paper:'#0E1711',card:'#17261D',muted:'#C5D0C7',accent:'#F2A33A',line:'rgba(255,255,255,0.09)',isDark:true,lime:'#183E2B',orange:'#F2A33A'} as const;
export type AppColors=typeof lightColors|typeof darkColors;