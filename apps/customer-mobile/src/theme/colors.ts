// `green` remains the compatibility key for the customer brand's teal primary.
export const lightColors={ink:'#1f2321',green:'#00666f',mint:'#e5f1f1',cream:'#f6f5f2',paper:'#fbfbfa',card:'#ffffff',muted:'#4f5451',accent:'#43b6bd',line:'#eaeae7',isDark:false} as const;
export const darkColors={ink:'#eff0e7',green:'#80cbd1',mint:'#1d393d',cream:'#19241e',paper:'#0a120e',card:'#111a15',muted:'#b5bcb3',accent:'#9bdde0',line:'rgba(239,240,231,0.09)',isDark:true} as const;
export type AppColors=typeof lightColors|typeof darkColors;
