import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from '../node_modules/.pnpm/sharp@0.35.5_@types+node@22.20.5/node_modules/sharp/dist/index.mjs';

const outputRoot=path.resolve('play-store-assets/customer');
const inputRoot=path.resolve('customer-screenshots');
const iconPath=path.resolve('apps/customer-mobile/assets/play-store-icon.png');
const palette={teal:'#00666f',mint:'#e5f1f1',amber:'#f0a12b',paper:'#fbfbfa',ink:'#1f2321'};

// Only app captures are used. The home-scroll capture is cropped above the
// gallery toolbar. Profile/account captures are omitted because they show PII.
const screens=[
  {file:'WhatsApp Image 2026-12-06 at 12.25.43 AM.jpeg',name:'home-top',title:'Find a new favourite.',subtitle:'Browse the kitchens and stores around you.'},
  {file:'WhatsApp Image 2026-12-06 at 12.25.44 AM.jpeg',name:'home-discovery',title:'Popular near you',subtitle:'Browse what’s open around you.',crop:{left:0,top:0,width:540,height:960}},
  {file:'WhatsApp Image 2026-12-06 at 12.25.45 AM (1).jpeg',name:'orders',title:'Your orders',subtitle:'3 ongoing · 4 initiated'},
  {file:'WhatsApp Image 2026-12-06 at 12.25.45 AM (3).jpeg',name:'wallet',title:'Wallet',subtitle:'Your money, all in one place'},
  {file:'WhatsApp Image 2026-12-06 at 12.25.45 AM.jpeg',name:'discover',title:'Search for food, stores...',subtitle:'Restaurants · Groceries · Pharmacy'},
  {file:'WhatsApp Image 2026-12-06 at 12.25.46 AM (1).jpeg',name:'order-progress',title:'Order details',subtitle:'Delivery progress'},
  {file:'WhatsApp Image 2026-12-06 at 12.25.46 AM (3).jpeg',name:'delivered-order',title:'Delivered',subtitle:'Your order has been handed over.'},
  {file:'WhatsApp Image 2026-12-06 at 12.25.46 AM.jpeg',name:'faqs',title:'FAQs',subtitle:'Quick answers about orders, payments, and your account.'},
];

function svgText(text,x,y,size,color,weight=700){
  const safe=text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return `<text x="${x}" y="${y}" font-family="Arial,sans-serif" font-size="${size}" font-weight="${weight}" fill="${color}">${safe}</text>`;
}
async function cleanScreen(item){
  const source=path.join(inputRoot,item.file);
  const meta=await sharp(source).metadata();
  const crop=item.crop??{left:0,top:0,width:meta.width,height:meta.width*2};
  return sharp(source).extract(crop).jpeg({quality:94,mozjpeg:true}).toBuffer();
}
async function addIconAssets(dir){
  await fs.mkdir(dir,{recursive:true});
  for(let i=1;i<=8;i++) await sharp(iconPath).resize(512,512,{fit:'cover'}).png({compressionLevel:9}).toFile(path.join(dir,`app-icon-${String(i).padStart(2,'0')}.png`));
}
async function addFeatureGraphics(dir,prepared){
  await fs.mkdir(dir,{recursive:true});
  for(let i=0;i<8;i++){
    const item=screens[i], snap=prepared[i];
    const panel=await sharp(snap).resize(285,470,{fit:'contain',background:'#ffffff'}).png().toBuffer();
    const bg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500"><rect width="1024" height="500" fill="${palette.paper}"/><path d="M690 0h334v500H690z" fill="${palette.mint}"/><circle cx="934" cy="78" r="88" fill="${palette.teal}"/><circle cx="934" cy="78" r="46" fill="${palette.amber}"/><text x="64" y="92" font-family="Arial,sans-serif" font-size="34" font-weight="800" fill="${palette.teal}">Smile</text>${svgText(item.title,64,204,38,palette.ink,800)}${svgText(item.subtitle,64,252,20,'#4f5451',400)}<rect x="64" y="292" width="116" height="5" rx="2.5" fill="${palette.amber}"/><text x="64" y="353" font-family="Arial,sans-serif" font-size="16" font-weight="700" fill="${palette.teal}">Discover local favourites, delivered with a smile.</text></svg>`);
    await sharp(bg).composite([{input:panel,left:716,top:15}]).png({compressionLevel:9}).toFile(path.join(dir,`featured-${String(i+1).padStart(2,'0')}-${item.name}.png`));
  }
}
async function addPhoneScreenshots(dir,prepared){
  await fs.mkdir(dir,{recursive:true});
  for(let i=0;i<8;i++) await sharp(prepared[i]).png({compressionLevel:9}).toFile(path.join(dir,`phone-${String(i+1).padStart(2,'0')}-${screens[i].name}.png`));
}
async function addPortraitSet(dir,prepared,width,height,prefix){
  await fs.mkdir(dir,{recursive:true});
  for(let i=0;i<8;i++){
    await sharp({create:{width,height,channels:3,background:'#ffffff'}})
      .composite([{input:await sharp(prepared[i]).resize(width,height,{fit:'contain',background:'#ffffff'}).png().toBuffer(),left:0,top:0}])
      .png({compressionLevel:9}).toFile(path.join(dir,`${prefix}-${String(i+1).padStart(2,'0')}-${screens[i].name}.png`));
  }
}
async function addFoldableSet(dir,prepared){
  await fs.mkdir(dir,{recursive:true});
  for(let i=0;i<8;i++){
    const width=i<4?1200:i<7?1600:1000,height=i<4?1200:i<7?1200:1600;
    const form=i<4?'square-1x1':i<7?'unfolded-wide-4x3':'folded-portrait-10x16';
    await sharp({create:{width,height,channels:3,background:'#ffffff'}})
      .composite([{input:await sharp(prepared[i]).resize(width,height,{fit:'contain',background:'#ffffff'}).png().toBuffer(),left:0,top:0}])
      .png({compressionLevel:9}).toFile(path.join(dir,`foldable-${String(i+1).padStart(2,'0')}-${form}-${screens[i].name}.png`));
  }
}
async function addWidePromos(dir,prepared,kind,width,height){
  await fs.mkdir(dir,{recursive:true});
  for(let i=0;i<8;i++){
    const item=screens[i];
    const panel=await sharp(prepared[i]).resize(430,height-40,{fit:'contain',background:'#ffffff'}).png().toBuffer();
    const bg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${palette.paper}"/><rect x="${width*.67}" width="${width*.33}" height="${height}" fill="${palette.mint}"/><text x="72" y="125" font-family="Arial,sans-serif" font-size="30" font-weight="800" fill="${palette.teal}">Smile</text>${svgText(item.title,72,260,42,palette.ink,800)}${svgText(item.subtitle,72,320,23,'#4f5451',400)}<rect x="72" y="362" width="130" height="6" rx="3" fill="${palette.amber}"/><text x="72" y="425" font-family="Arial,sans-serif" font-size="20" font-weight="700" fill="${palette.teal}">Discover local favourites, delivered with a smile.</text><text x="72" y="${height-64}" font-family="Arial,sans-serif" font-size="15" fill="#4f5451">${kind==='desktop'?'Smile for Android':'Smile · Customer app'}</text></svg>`);
    await sharp(bg).composite([{input:panel,left:Math.round(width*.70),top:20}]).png({compressionLevel:9}).toFile(path.join(dir,`${kind}-${String(i+1).padStart(2,'0')}-${item.name}.png`));
  }
}

// Clear the prior two-app output only. Source screenshots remain untouched.
await fs.rm(path.resolve('play-store-assets'),{recursive:true,force:true});
const prepared=[];
for(const screen of screens) prepared.push(await cleanScreen(screen));
await fs.mkdir(outputRoot,{recursive:true});
await addIconAssets(path.join(outputRoot,'app-icon'));
await addFeatureGraphics(path.join(outputRoot,'featured-graphic'),prepared);
await addPhoneScreenshots(path.join(outputRoot,'phone-screenshots'),prepared);
await addPortraitSet(path.join(outputRoot,'tablet-screenshots'),prepared,1200,2133,'tablet');
await addFoldableSet(path.join(outputRoot,'foldable-screenshots'),prepared);
await addPortraitSet(path.join(outputRoot,'10-inch-tablet-screenshots'),prepared,1200,2133,'tablet-10-inch');
await addWidePromos(path.join(outputRoot,'desktop-assets'),prepared,'desktop',1600,900);
await addWidePromos(path.join(outputRoot,'android-xr-assets'),prepared,'android-xr',1920,1080);

const readme=`# Smile customer Play Store graphics\n\nEvery category contains eight PNGs. The phone screenshots use eight supplied customer app captures, with the home-scroll capture cropped above its gallery toolbar. Screens showing the profile name and account email were excluded. The source files in ../../customer-screenshots were not modified.\n\nThe app icon files are copies of the existing customer Play Store icon. Tablet and foldable folders place the supplied phone captures on correctly shaped neutral canvases; they do not imply a native tablet or foldable layout. Desktop and Android XR folders are promotional graphics built around the supplied app captures.\n\nFoldable aspect coverage: 1:1 inner screenshots at 1200×1200, 4:3 unfolded screenshots at 1600×1200, and a 10:16 folded portrait screenshot at 1000×1600.\n\nOther dimensions: icon 512×512; featured graphic 1024×500; phone 540×1080; tablet and 10-inch tablet 1200×2133; desktop 1600×900; Android XR 1920×1080.\n`;
await fs.writeFile(path.join(outputRoot,'README.md'),readme);
console.log('Built 64 customer PNG assets across eight categories from customer-screenshots.');
