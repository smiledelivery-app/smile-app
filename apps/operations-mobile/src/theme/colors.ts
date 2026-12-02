// Teal is the operations brand primary, matching the customer app.
// `green` remains the compatibility key used throughout the mobile UI.
export const lightColors={ink:'#1f2321',green:'#00666f',mint:'#e5f1f1',cream:'#f6f5f2',paper:'#fbfbfa',card:'#ffffff',muted:'#4f5451',accent:'#f0a12b',line:'#eaeae7',isDark:false,lime:'#e5f1f1',orange:'#f0a12b'} as const;
export const darkColors={ink:'#eff0e7',green:'#80cbd1',mint:'#1d393d',cream:'#19241e',paper:'#0a120e',card:'#111a15',muted:'#b5bcb3',accent:'#f2b56b',line:'rgba(239,240,231,0.09)',isDark:true,lime:'#1d393d',orange:'#f2b56b'} as const;
export type AppColors=typeof lightColors|typeof darkColors;
