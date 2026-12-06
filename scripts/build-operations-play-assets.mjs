import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from '../node_modules/.pnpm/sharp@0.35.5_@types+node@22.20.5/node_modules/sharp/dist/index.mjs';

const outputRoot=path.resolve('play-store-assets/operations');
const inputRoot=path.resolve('operations-screenshots');
const iconPath=path.resolve('apps/operations-mobile/assets/play-store-icon.png');
const palette={teal:'#00666f',mint:'#e5f1f1',amber:'#f0a12b',paper:'#fbfbfa',ink:'#1f2321'};
const screens=[
  {file:'WhatsApp Image 2026-12-06 at 12.34.30 AM.jpeg',name:'rider-dashboard',title:'Rider dashboard',subtitle:'Your shift at a glance.'},
  {file:'WhatsApp Image 2026-12-06 at 12.34.31 AM (1).jpeg',name:'rider-wallet',title:'Wallet',subtitle:'Your role’s earnings and payouts.'},
  {file:'WhatsApp Image 2026-12-06 at 12.34.31 AM (3).jpeg',name:'vendor-overview',title:'Overview',subtitle:'Manage incoming orders and your store menu.'},
  {file:'WhatsApp Image 2026-12-06 at 12.34.31 AM.jpeg',name:'rider-offers',title:'Offers',subtitle:'Offers sent to eligible riders nearby.'},
  {file:'WhatsApp Image 2026-12-06 at 12.34.32 AM (1).jpeg',name:'store-products',title:'Products & extras',subtitle:'List each thing you sell and set a separate price for every extra.'},
  {file:'WhatsApp Image 2026-12-06 at 12.34.32 AM (2).jpeg',name:'vendor-wallet',title:'Wallet',subtitle:'Your role’s earnings and payouts.'},
  {file:'WhatsApp Image 2026-12-06 at 12.34.32 AM (3).jpeg',name:'vendor-profile',title:'Profile',subtitle:'Manage your personal details and your store.'},
  {file:'WhatsApp Image 2026-12-06 at 12.34.32 AM.jpeg',name:'store-orders',title:'Orders',subtitle:'0 incoming · 3 accepted · 4 total'},
];
function svgText(text,x,y,size,color,weight=700){
  const safe=text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return `<text x="${x}" y="${y}" font-family="Arial,sans-serif" font-size="${size}" font-weight="${weight}" fill="${color}">${safe}</text>`;
}
async function prepareScreen(item){
  const source=path.join(inputRoot,item.file),meta=await sharp(source).metadata();
  return sharp(source).extract({left:0,top:0,width:meta.width,height:meta.width*2}).jpeg({quality:94,mozjpeg:true}).toBuffer();
}
async function addIcons(dir){
  await fs.mkdir(dir,{recursive:true});
  for(let i=1;i<=8;i++) await sharp(iconPath).resize(512,512,{fit:'cover'}).png({compressionLevel:9}).toFile(path.join(dir,`app-icon-${String(i).padStart(2,'0')}.png`));
}
async function addFeatureGraphics(dir,prepared){
  await fs.mkdir(dir,{recursive:true});
  for(let i=0;i<8;i++){
    const item=screens[i],panel=await sharp(prepared[i]).resize(285,470,{fit:'contain',background:'#ffffff'}).png().toBuffer();
    const bg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500"><rect width="1024" height="500" fill="${palette.paper}"/><path d="M690 0h334v500H690z" fill="${palette.mint}"/><circle cx="934" cy="78" r="88" fill="${palette.teal}"/><circle cx="934" cy="78" r="46" fill="${palette.amber}"/><text x="64" y="92" font-family="Arial,sans-serif" font-size="34" font-weight="800" fill="${palette.teal}">Smile OPS</text>${svgText(item.title,64,204,38,palette.ink,800)}${svgText(item.subtitle,64,252,20,'#4f5451',400)}<rect x="64" y="292" width="116" height="5" rx="2.5" fill="${palette.amber}"/><text x="64" y="353" font-family="Arial,sans-serif" font-size="16" font-weight="700" fill="${palette.teal}">One workspace for vendors and riders.</text></svg>`);
    await sharp(bg).composite([{input:panel,left:716,top:15}]).png({compressionLevel:9}).toFile(path.join(dir,`featured-${String(i+1).padStart(2,'0')}-${item.name}.png`));
  }
}
async function addPhones(dir,prepared){
  await fs.mkdir(dir,{recursive:true});
  for(let i=0;i<8;i++) await sharp(prepared[i]).png({compressionLevel:9}).toFile(path.join(dir,`phone-${String(i+1).padStart(2,'0')}-${screens[i].name}.png`));
}
async function addCanvasSet(dir,prepared,prefix,width,height,wide=false){
  await fs.mkdir(dir,{recursive:true});
  for(let i=0;i<8;i++){
    if(wide){
      const panel=await sharp(prepared[i]).resize(430,height-40,{fit:'contain',background:'#ffffff'}).png().toBuffer();
      const bg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${palette.paper}"/><rect x="${width*.67}" width="${width*.33}" height="${height}" fill="${palette.mint}"/><text x="72" y="125" font-family="Arial,sans-serif" font-size="30" font-weight="800" fill="${palette.teal}">Smile OPS</text>${svgText(screens[i].title,72,260,42,palette.ink,800)}${svgText(screens[i].subtitle,72,320,23,'#4f5451',400)}<rect x="72" y="362" width="130" height="6" rx="3" fill="${palette.amber}"/><text x="72" y="425" font-family="Arial,sans-serif" font-size="20" font-weight="700" fill="${palette.teal}">One workspace for vendors and riders.</text><text x="72" y="${height-64}" font-family="Arial,sans-serif" font-size="15" fill="#4f5451">Smile Operations · Android</text></svg>`);
      await sharp(bg).composite([{input:panel,left:Math.round(width*.70),top:20}]).png({compressionLevel:9}).toFile(path.join(dir,`${prefix}-${String(i+1).padStart(2,'0')}-${screens[i].name}.png`));
    }else{
      const img=await sharp(prepared[i]).resize(width,height,{fit:'contain',background:'#ffffff'}).png().toBuffer();
      await sharp({create:{width,height,channels:3,background:'#ffffff'}}).composite([{input:img,left:0,top:0}]).png({compressionLevel:9}).toFile(path.join(dir,`${prefix}-${String(i+1).padStart(2,'0')}-${screens[i].name}.png`));
    }
  }
}
async function addFoldables(dir,prepared){
  await fs.mkdir(dir,{recursive:true});
  for(let i=0;i<8;i++){
    const width=i<4?1200:i<7?1600:1000,height=i<4?1200:i<7?1200:1600;
    const form=i<4?'square-1x1':i<7?'unfolded-wide-4x3':'folded-portrait-10x16';
    const img=await sharp(prepared[i]).resize(width,height,{fit:'contain',background:'#ffffff'}).png().toBuffer();
    await sharp({create:{width,height,channels:3,background:'#ffffff'}}).composite([{input:img,left:0,top:0}]).png({compressionLevel:9}).toFile(path.join(dir,`foldable-${String(i+1).padStart(2,'0')}-${form}-${screens[i].name}.png`));
  }
}
const prepared=[];
for(const item of screens) prepared.push(await prepareScreen(item));
await fs.mkdir(outputRoot,{recursive:true});
await addIcons(path.join(outputRoot,'app-icon'));
await addFeatureGraphics(path.join(outputRoot,'featured-graphic'),prepared);
await addPhones(path.join(outputRoot,'phone-screenshots'),prepared);
await addCanvasSet(path.join(outputRoot,'tablet-screenshots'),prepared,'tablet',1200,2133);
await addFoldables(path.join(outputRoot,'foldable-screenshots'),prepared);
await addCanvasSet(path.join(outputRoot,'10-inch-tablet-screenshots'),prepared,'tablet-10-inch',1200,2133);
await addCanvasSet(path.join(outputRoot,'desktop-assets'),prepared,'desktop',1600,900,true);
await addCanvasSet(path.join(outputRoot,'android-xr-assets'),prepared,'android-xr',1920,1080,true);

const readme=`# Smile Operations Play Store graphics\n\nEight PNGs are included in every category and built from the supplied operations screenshots. The rider account capture containing a phone number and email was excluded; the source folder was not modified.\n\nThe app icons copy the existing Operations Play Store icon. Tablet and foldable files place the supplied phone captures on neutral canvases; they do not represent native tablet or foldable layouts. Desktop and Android XR files are promotional compositions around the original app captures.\n\nFoldable aspect coverage: 1:1 inner screenshots at 1200×1200, 4:3 unfolded screenshots at 1600×1200, and a 10:16 folded portrait screenshot at 1000×1600.\n\nOther dimensions: icon 512×512; feature graphic 1024×500; phone 540×1080; tablet and 10-inch tablet 1200×2133; desktop 1600×900; Android XR 1920×1080.\n`;
await fs.writeFile(path.join(outputRoot,'README.md'),readme);
console.log('Built 64 Operations PNG assets across eight categories from operations-screenshots.');
