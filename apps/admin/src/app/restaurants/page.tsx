'use client';

import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { ImagePlus, Search, Store } from 'lucide-react';
import { api, getToken } from '@/lib/api';
import { setToken } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { AdminSidebar } from '@/app/admin-sidebar';

type ProductExtra = { id: string; name: string; priceMinor: number; available: boolean };
type Product = { id: string; name: string; category: string; priceMinor: number; available: boolean; description: string; imageUrl: string | null; stock: number | null; addons: ProductExtra[] };
type Restaurant = { id: string; name: string; businessCategory: string; slug: string; address: string; description: string; contactPhone: string | null; openingTime: string; closingTime: string; logoUrl: string | null; coverImageUrl: string | null; latitude: number | null; longitude: number | null; isOpen: boolean; status: string; products: Product[]; _count: { orders: number; products: number } };
type RestaurantDraft = { name: string; businessCategory: string; slug: string; description: string; address: string; contactPhone: string; openingTime: string; closingTime: string; logoUrl: string; coverImageUrl: string; latitude: string; longitude: string };
type ProductDraft = { name: string; category: string; description: string; price: string; imageUrl: string; stock: string };
type PlaceSuggestion = { placeId: string; description: string };
type UploadSignature = { cloudName: string; apiKey: string; timestamp: number; folder: string; signature: string };
const blankRestaurant: RestaurantDraft = { name: '', businessCategory: 'RESTAURANT', slug: '', description: '', address: '', contactPhone: '', openingTime: '09:00', closingTime: '21:00', logoUrl: '', coverImageUrl: '', latitude: '', longitude: '' };
const blankProduct: ProductDraft = { name: '', category: '', description: '', price: '', imageUrl: '', stock: '' };
const fieldStyle: React.CSSProperties = { width: '100%', minWidth: 0, padding: '11px 12px', border: '1px solid #d9e2e8', borderRadius: 9, background: 'white', color: '#18312b', font: 'inherit' };
const labelStyle: React.CSSProperties = { display: 'grid', gap: 6, color: '#52645e', fontSize: 13, fontWeight: 600 };
const money = (minor: number) => "NGN " + (minor / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function RestaurantsPage() {
  const [ready, setReady] = useState(false);
  const [rows, setRows] = useState<Restaurant[]>([]);
  const [draft, setDraft] = useState(blankRestaurant);
  const [editingId, setEditingId] = useState('');
  const [productFor, setProductFor] = useState('');
  const [editingProduct, setEditingProduct] = useState<{ restaurantId: string; productId: string } | null>(null);
  const [productDraft, setProductDraft] = useState(blankProduct);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [locationSuggestions, setLocationSuggestions] = useState<PlaceSuggestion[]>([]);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationConfirmed, setLocationConfirmed] = useState(false);
  const [imageBusy, setImageBusy] = useState<'logo' | 'cover' | 'product' | ''>('');
  const [activeView, setActiveView] = useState<'create' | 'restaurants'>('restaurants');
  const [extraDraft, setExtraDraft] = useState({ productId: '', extraId: '', name: '', price: '' });
  const [restaurantSearch, setRestaurantSearch] = useState('');

  const load = async () => {
    setError('');
    try { setRows(await api<Restaurant[]>('/admin/restaurants')); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load restaurants.'); }
  };
  const filteredRows = rows.filter(row => `${row.name} ${row.slug} ${row.address}`.toLowerCase().includes(restaurantSearch.trim().toLowerCase()));
  const logout = async () => { try { await api('/auth/logout', { method: 'POST' }); } catch {} setToken(null); location.assign('/login'); };
  useEffect(() => { if (!getToken()) { location.assign('/login'); return; } setReady(true); void load(); }, []);
  useEffect(() => {
    const query = draft.address.trim();
    if (!ready || locationConfirmed || query.length < 3) { setLocationSuggestions([]); return; }
    let active = true;
    const timer = window.setTimeout(async () => {
      setLocationBusy(true);
      try { const rows = await api<PlaceSuggestion[]>(`/admin/restaurants/location-suggestions?q=${encodeURIComponent(query)}`); if (active) setLocationSuggestions(rows); }
      catch (reason) { if (active) { setLocationSuggestions([]); setError(reason instanceof Error ? reason.message : 'Could not search addresses.'); } }
      finally { if (active) setLocationBusy(false); }
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [draft.address, locationConfirmed, ready]);

  const restaurantPayload = (value: RestaurantDraft) => ({
    name: value.name.trim(), businessCategory: value.businessCategory, description: value.description.trim(), address: value.address.trim(),
    contactPhone: value.contactPhone.trim() || null, openingTime: value.openingTime, closingTime: value.closingTime,
    logoUrl: value.logoUrl.trim() || null, coverImageUrl: value.coverImageUrl.trim() || null,
    latitude: value.latitude.trim() ? Number(value.latitude) : null, longitude: value.longitude.trim() ? Number(value.longitude) : null,
  });
  const startEdit = (row: Restaurant) => {
    setLocationSuggestions([]); setLocationConfirmed(row.latitude !== null && row.longitude !== null);
    setEditingId(row.id); setDraft({ name: row.name, businessCategory: row.businessCategory, slug: row.slug, description: row.description, address: row.address, contactPhone: row.contactPhone ?? '', openingTime: row.openingTime, closingTime: row.closingTime, logoUrl: row.logoUrl ?? '', coverImageUrl: row.coverImageUrl ?? '', latitude: row.latitude == null ? '' : String(row.latitude), longitude: row.longitude == null ? '' : String(row.longitude) });
  };
  const selectLocation = async (place: PlaceSuggestion) => {
    setLocationBusy(true); setError('');
    try {
      const resolved = await api<{ latitude: number; longitude: number }>(`/admin/restaurants/resolve-location`, { method: 'POST', body: JSON.stringify({ placeId: place.placeId }) });
      setDraft(current => ({ ...current, address: place.description, latitude: String(resolved.latitude), longitude: String(resolved.longitude) }));
      setLocationConfirmed(true); setLocationSuggestions([]);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load the selected address.'); }
    finally { setLocationBusy(false); }
  };
  const uploadRestaurantImage = async (kind: 'logo' | 'cover' | 'product', event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Choose an image file.'); return; }
    if (file.size > 8 * 1024 * 1024) { setError('Choose an image smaller than 8 MB.'); return; }
    setImageBusy(kind); setError('');
    try {
      const signature = await api<UploadSignature>('/admin/restaurants/media/sign', { method: 'POST', body: '{}' });
      const form = new FormData();
      form.append('file', file); form.append('api_key', signature.apiKey); form.append('timestamp', String(signature.timestamp));
      form.append('folder', signature.folder); form.append('signature', signature.signature);
      const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(signature.cloudName)}/image/upload`, { method: 'POST', body: form });
      const uploaded = await response.json().catch(() => null) as { secure_url?: string; error?: { message?: string } } | null;
      if (!response.ok || !uploaded?.secure_url) throw new Error(uploaded?.error?.message ?? 'Could not upload the image.');
      if (kind === 'product') setProductDraft(current => ({ ...current, imageUrl: uploaded.secure_url! }));
      else setDraft(current => ({ ...current, [kind === 'logo' ? 'logoUrl' : 'coverImageUrl']: uploaded.secure_url! }));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not upload the image.'); }
    finally { setImageBusy(''); }
  };
  const deleteRestaurant = async (row: Restaurant) => {
    if (!window.confirm(`Archive ${row.name}? It will be unpublished and removed from this list.`)) return;
    setBusy(true); setError('');
    try { await api(`/admin/restaurants/${row.id}`, { method: 'DELETE' }); setNotice(`${row.name} archived.`); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not archive restaurant.'); }
    finally { setBusy(false); }
  };
  const saveExtra = async (event: FormEvent, restaurantId: string) => {
    event.preventDefault(); setBusy(true); setError('');
    try { const path = `/admin/restaurants/${restaurantId}/products/${extraDraft.productId}/extras`; await api(extraDraft.extraId ? `${path}/${extraDraft.extraId}` : path, { method: extraDraft.extraId ? 'PATCH' : 'POST', body: JSON.stringify({ name: extraDraft.name.trim(), priceMinor: Math.round(Number(extraDraft.price) * 100) }) }); setExtraDraft({ productId: '', extraId: '', name: '', price: '' }); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not add extra.'); }
    finally { setBusy(false); }
  };
  const removeExtra = async (restaurantId: string, productId: string, extraId: string) => {
    setBusy(true); setError('');
    try { await api(`/admin/restaurants/${restaurantId}/products/${productId}/extras/${extraId}`, { method: 'DELETE' }); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not remove extra.'); }
    finally { setBusy(false); }
  };
  const saveRestaurant = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await api(editingId ? `/admin/restaurants/${editingId}` : '/admin/restaurants', { method: editingId ? 'PATCH' : 'POST', body: JSON.stringify(restaurantPayload(draft)) });
      if (!editingId) { setDraft(blankRestaurant); setLocationConfirmed(false); setLocationSuggestions([]); }
      setNotice(editingId ? 'Restaurant details saved.' : 'Restaurant created. Add products, then publish when it is ready.'); await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save restaurant.'); }
    finally { setBusy(false); }
  };
  const setPublished = async (row: Restaurant) => {
    setBusy(true); setError('');
    try { await api(`/admin/restaurants/${row.id}`, { method: 'PATCH', body: JSON.stringify({ isOpen: !row.isOpen }) }); setNotice(row.isOpen ? 'Restaurant unpublished.' : 'Restaurant published to customers.'); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not change publication status.'); }
    finally { setBusy(false); }
  };
  const productPayload = (value: ProductDraft) => ({ name: value.name.trim(), category: value.category.trim(), description: value.description.trim(), priceMinor: Math.round(Number(value.price) * 100), imageUrl: value.imageUrl.trim() || null, available: true, stock: value.stock.trim() ? Number(value.stock) : null });
  const saveProduct = async (event: FormEvent, restaurantId: string) => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const target = editingProduct?.restaurantId === restaurantId ? editingProduct : null;
      await api(target ? `/admin/restaurants/${restaurantId}/products/${target.productId}` : `/admin/restaurants/${restaurantId}/products`, { method: target ? 'PATCH' : 'POST', body: JSON.stringify(productPayload(productDraft)) });
      setProductDraft(blankProduct); setProductFor(''); setEditingProduct(null); setNotice(target ? 'Product updated.' : 'Product added to restaurant.'); await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save product.'); }
    finally { setBusy(false); }
  };
  const startProductEdit = (restaurantId: string, item: Product) => {
    setProductFor(restaurantId); setEditingProduct({ restaurantId, productId: item.id });
    setProductDraft({ name: item.name, category: item.category, description: item.description, price: (item.priceMinor / 100).toFixed(2), imageUrl: item.imageUrl ?? '', stock: item.stock == null ? '' : String(item.stock) });
  };
  const toggleProduct = async (restaurantId: string, item: Product) => {
    setBusy(true); setError('');
    try { await api(`/admin/restaurants/${restaurantId}/products/${item.id}`, { method: 'PATCH', body: JSON.stringify({ available: !item.available }) }); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update product availability.'); }
    finally { setBusy(false); }
  };

  if (!ready) return <main className="boot-screen">Checking administrator session...</main>;
  return <><AdminSidebar view="restaurants" roles={['ADMIN']} userId="A" onLogout={() => void logout()}/><main className="main-panel"><div className="page-content">
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 18, marginBottom: 24 }}><div><p style={{ margin: '0 0 5px', color: '#16805d', fontSize: 11, fontWeight: 800, letterSpacing: '.12em' }}>CATALOG MANAGEMENT</p><h1 style={{ margin: 0, fontSize: 32 }}>Admin-managed restaurants</h1><p className="table-subtext" style={{ marginTop: 8 }}>Create restaurants and menus fulfilled as rider errands. The rider pays the vendor with the food order amount; the customer delivery code completes the order.</p></div><div style={{display:'flex',gap:10,alignItems:'center'}}><span className="status-badge">{rows.length} restaurants</span><Button onClick={() => { setEditingId(''); setDraft(blankRestaurant); setLocationConfirmed(false); setActiveView('create'); }}>Add restaurant</Button></div></div>
    {error && <p role="alert" style={{ padding: 12, borderRadius: 9, background: '#fff0ed', color: '#a33' }}>{error}</p>}
    {notice && <p role="status" style={{ padding: 12, borderRadius: 9, background: '#eaf7f1', color: '#176747' }}>{notice}</p>}
    <section style={{ minWidth: 0 }}>
    {activeView === 'create' && <div className="modal-backdrop restaurant-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setActiveView('restaurants'); }}><section className="modal-card restaurant-create-modal" role="dialog" aria-modal="true" aria-labelledby="restaurant-form-title"><form onSubmit={saveRestaurant} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 14, padding: 22 }}>
      <div style={{ gridColumn: '1/-1', display:'flex',justifyContent:'space-between' }}><div><h2 id="restaurant-form-title" style={{ margin: 0 }}>{editingId ? 'Edit vendor' : 'Add a vendor'}</h2><p className="table-subtext">Choose the business category, then add its details and verify the pickup location.</p></div><Button type="button" variant="outline" onClick={() => setActiveView('restaurants')}>Close</Button></div>
      <label style={labelStyle}>Business category<select required style={fieldStyle} value={draft.businessCategory} onChange={e => setDraft({ ...draft, businessCategory: e.target.value })}><option value="RESTAURANT">Restaurant</option><option value="SUPERMARKET">Supermarket</option><option value="GROCERY_STORE">Grocery store</option><option value="BAKERY">Bakery</option><option value="PHARMACY">Pharmacy</option></select></label>
      <label style={labelStyle}>Vendor name<input required style={fieldStyle} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
      <div className="restaurant-address-field">Restaurant pickup address<input required autoComplete="off" placeholder="Search a Nigerian address or business" style={fieldStyle} value={draft.address} onChange={e => { setDraft({ ...draft, address: e.target.value, latitude: '', longitude: '' }); setLocationConfirmed(false); setError(''); }} />{locationBusy && <small className="table-subtext">Searching for address...</small>}{locationConfirmed && <small className="location-confirmed">Address selected. Map coordinates saved.</small>}{locationSuggestions.length > 0 && <div role="listbox" aria-label="Address suggestions" className="restaurant-address-suggestions">{locationSuggestions.map(place => <button key={place.placeId} type="button" role="option" onClick={() => void selectLocation(place)}>{place.description}</button>)}</div>}</div>
      <label style={labelStyle}>Contact phone<input style={fieldStyle} value={draft.contactPhone} onChange={e => setDraft({ ...draft, contactPhone: e.target.value })} /></label>
      <label style={labelStyle}>Description<input style={fieldStyle} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} /></label>
      {(['logo', 'cover'] as const).map(kind => { const field = kind === 'logo' ? 'logoUrl' : 'coverImageUrl'; const value = draft[field]; const title = kind === 'logo' ? 'Restaurant logo' : 'Cover image'; return <label key={kind} className={`restaurant-image-picker ${kind === 'logo' ? 'restaurant-image-picker-logo' : 'restaurant-image-picker-cover'} ${value ? 'has-image' : ''}`} aria-label={`Upload ${title.toLowerCase()}`}><input type="file" accept="image/*" disabled={!!imageBusy} onChange={event => void uploadRestaurantImage(kind, event)} />{value ? <img src={value} alt={`${title} preview`} /> : <span className="restaurant-image-placeholder"><ImagePlus size={24}/><strong>{title}</strong><small>Click to upload an image</small></span>}{imageBusy === kind && <span className="restaurant-image-uploading">Uploading...</span>}{value && <span className="restaurant-image-replace"><ImagePlus size={16}/> Replace image</span>}</label>; })}
      <label style={labelStyle}>Opens<input type="time" style={fieldStyle} value={draft.openingTime} onChange={e => setDraft({ ...draft, openingTime: e.target.value })} /></label>
      <label style={labelStyle}>Closes<input type="time" style={fieldStyle} value={draft.closingTime} onChange={e => setDraft({ ...draft, closingTime: e.target.value })} /></label>
      <div style={{ gridColumn: '1/-1', display: 'flex', gap: 10 }}><Button disabled={busy || !!imageBusy || !locationConfirmed}>{busy ? 'Saving...' : editingId ? 'Save restaurant' : 'Create restaurant'}</Button>{editingId && <Button type="button" variant="outline" onClick={() => { setEditingId(''); setDraft(blankRestaurant); setLocationConfirmed(false); setLocationSuggestions([]); }}>Cancel edit</Button>}</div>
    </form></section></div>}
    {activeView === 'restaurants' && <Card className="panel data-panel"><div className="table-toolbar"><label className="search-field"><Search size={16}/><input value={restaurantSearch} onChange={event=>setRestaurantSearch(event.target.value)} placeholder="Search restaurants by name or address" aria-label="Search restaurants"/></label><span className="record-count">{filteredRows.length} of {rows.length} restaurants</span></div>{rows.length===0?<div className="empty-state"><div className="empty-icon"><Store size={20}/></div><strong>No restaurants yet</strong><p>Create a restaurant to start adding menu items.</p><Button onClick={()=>setActiveView('create')}>Add restaurant</Button></div>:filteredRows.length===0?<div className="empty-state"><div className="empty-icon"><Search size={20}/></div><strong>No matching restaurants</strong><p>Try another name or address.</p><Button variant="outline" onClick={()=>setRestaurantSearch('')}>Clear search</Button></div>:<div className="table-scroll"><table><thead><tr><th>RESTAURANT</th><th>ADDRESS</th><th>STATUS</th><th>PRODUCTS</th><th>ORDERS</th><th>ACTIONS</th></tr></thead><tbody>{filteredRows.map(row=><tr key={row.id}><td><strong>{row.name}</strong></td><td>{row.address}</td><td>{row.isOpen?'Published':'Unpublished'}</td><td>{row._count.products}</td><td>{row._count.orders}</td><td><div className="review-actions"><Button size="sm" variant="outline" onClick={()=>{startEdit(row);setActiveView('create');}}>Edit</Button><Button size="sm" variant="outline" disabled={busy} onClick={()=>void deleteRestaurant(row)}>Delete</Button><Button size="sm" variant="outline" disabled={busy} onClick={()=>void setPublished(row)}>{row.isOpen?'Unpublish':'Publish'}</Button><Button size="sm" onClick={()=>{setProductFor(row.id);setEditingProduct(null);setProductDraft(blankProduct);}}>Add product</Button></div></td></tr>)}</tbody></table></div>}</Card>}
    <div className="restaurant-legacy-details" style={{ display: activeView === 'restaurants' ? 'grid' : 'none', gap: 16 }}>{filteredRows.map(row => <section key={row.id} className="card restaurant-legacy-card" style={{ padding: 22 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 16, alignItems: 'start' }}><div><div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}><h2 style={{ margin: 0 }}>{row.name}</h2><span className="status-badge">{row.isOpen ? 'Published' : 'Unpublished'}</span><span className="status-badge">Admin-managed errand</span></div><p className="table-subtext">{row.address}  |  {row._count.orders} orders  |  {row._count.products} products</p><p className="table-subtext">{row.description || 'No description'}{row.contactPhone ? `  |  ${row.contactPhone}` : ''}</p></div><div style={{ display: 'flex', gap: 8 }}><Button variant="outline" onClick={() => startEdit(row)}>Edit details</Button><Button disabled={busy} variant={row.isOpen ? 'outline' : undefined} onClick={() => void setPublished(row)}>{row.isOpen ? 'Unpublish' : 'Publish'}</Button></div></div>
      {row.products.length === 0 ? <p className="table-subtext" style={{ margin: '18px 0 0' }}>No menu items yet. Add products before publishing.</p> : <div style={{ display: 'grid', gap: 8, marginTop: 16 }}>{row.products.map(item => <div key={item.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 14px', border: '1px solid #e7eeeb', borderRadius: 10 }}><div><strong>{item.name}</strong><span className="table-subtext">  |  {item.category}  |  {money(item.priceMinor)}  |  {item.stock == null ? 'Stock not tracked' : `${item.stock} in stock`}</span><div className="table-subtext">{item.description || 'No description'}  |  {item.available ? 'Available' : 'Unavailable'}</div></div><div style={{ display: 'flex', gap: 8 }}><Button size="sm" variant="outline" onClick={() => startProductEdit(row.id, item)}>Edit</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void toggleProduct(row.id, item)}>{item.available ? 'Mark unavailable' : 'Make available'}</Button></div></div>)}</div>}
      <Button variant="outline" style={{ marginTop: 14 }} onClick={() => { setProductFor(productFor === row.id ? '' : row.id); setEditingProduct(null); setProductDraft(blankProduct); }}>Add product</Button>
      {row.products.map(item => <div key={`extras-${item.id}`} style={{ marginTop: 10, padding: 12, background: '#f8fbf9', borderRadius: 9 }}><strong>{item.name} extras</strong>{item.addons.filter(extra => extra.available).map(extra => <div key={extra.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0' }}><span>{extra.name}  |  {money(extra.priceMinor)}</span><div style={{ display: 'flex', gap: 6 }}><Button size="sm" variant="outline" disabled={busy} onClick={() => setExtraDraft({ productId: item.id, extraId: extra.id, name: extra.name, price: (extra.priceMinor / 100).toFixed(2) })}>Edit</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void removeExtra(row.id, item.id, extra.id)}>Remove</Button></div></div>)}<Button size="sm" variant="outline" style={{ marginTop: 6 }} onClick={() => setExtraDraft({ productId: item.id, extraId: '', name: '', price: '' })}>Add extra</Button>{extraDraft.productId === item.id && <form onSubmit={event => void saveExtra(event, row.id)} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}><input required placeholder="Extra name" style={{ ...fieldStyle, flex: '1 1 160px' }} value={extraDraft.name} onChange={e => setExtraDraft({ ...extraDraft, name: e.target.value })} /><input required type="number" min="0.01" step="0.01" placeholder="Price (NGN)" style={{ ...fieldStyle, width: 150 }} value={extraDraft.price} onChange={e => setExtraDraft({ ...extraDraft, price: e.target.value })} /><Button disabled={busy}>Save extra</Button><Button type="button" variant="outline" onClick={() => setExtraDraft({ productId: '', extraId: '', name: '', price: '' })}>Cancel</Button></form>}</div>)}
      {productFor === row.id && <div className="modal-backdrop restaurant-modal-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setProductFor('');}}><section className="modal-card restaurant-create-modal" role="dialog" aria-modal="true" aria-labelledby="restaurant-product-title"><form onSubmit={event => void saveProduct(event, row.id)} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 10, padding: 20 }}><div style={{gridColumn:'1/-1',display:'flex',justifyContent:'space-between',alignItems:'start'}}><div><h3 id="restaurant-product-title" style={{ margin: 0 }}>{editingProduct ? 'Edit product' : `Add product to ${row.name}`}</h3><p className="table-subtext">Add item details, price, inventory, image and description.</p></div><Button type="button" variant="outline" onClick={()=>setProductFor('')}>Close</Button></div>
        <label style={labelStyle}>Product name<input required style={fieldStyle} value={productDraft.name} onChange={e => setProductDraft({ ...productDraft, name: e.target.value })} /></label><label style={labelStyle}>Category<input required style={fieldStyle} value={productDraft.category} onChange={e => setProductDraft({ ...productDraft, category: e.target.value })} /></label><label style={labelStyle}>Price (NGN)<input required type="number" min="0.01" step="0.01" style={fieldStyle} value={productDraft.price} onChange={e => setProductDraft({ ...productDraft, price: e.target.value })} /></label><label style={labelStyle}>Stock (optional)<input type="number" min="0" step="1" style={fieldStyle} value={productDraft.stock} onChange={e => setProductDraft({ ...productDraft, stock: e.target.value })} /></label><label className={`restaurant-image-picker restaurant-image-picker-logo ${productDraft.imageUrl ? 'has-image' : ''}`} aria-label="Upload product image"><input type="file" accept="image/*" disabled={!!imageBusy} onChange={event => void uploadRestaurantImage('product', event)} />{productDraft.imageUrl ? <img src={productDraft.imageUrl} alt="Product image preview" /> : <span className="restaurant-image-placeholder"><ImagePlus size={24}/><strong>Product image</strong><small>Click to upload an image</small></span>}{imageBusy === 'product' && <span className="restaurant-image-uploading">Uploading...</span>}{productDraft.imageUrl && <span className="restaurant-image-replace"><ImagePlus size={16}/> Replace image</span>}</label><label style={labelStyle}>Description<textarea style={fieldStyle} rows={3} value={productDraft.description} onChange={e => setProductDraft({ ...productDraft, description: e.target.value })} /></label><div style={{ gridColumn: '1/-1', display: 'flex', gap: 8 }}><Button disabled={busy || !!imageBusy || !Number.isFinite(Number(productDraft.price))}>{busy ? 'Saving...' : editingProduct ? 'Save product' : 'Add product'}</Button><Button type="button" variant="outline" onClick={() => { setProductFor(''); setEditingProduct(null); setProductDraft(blankProduct); }}>Cancel</Button></div>
      </form></section></div>}
    </section>)}</div></section>
  </div></main></>;
}
