'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api, getToken } from '@/lib/api';
import { Button } from '@/components/ui/button';

type Product = { id: string; name: string; category: string; priceMinor: number; available: boolean; description: string; imageUrl: string | null; stock: number | null };
type Restaurant = { id: string; name: string; slug: string; address: string; description: string; contactPhone: string | null; openingTime: string; closingTime: string; logoUrl: string | null; coverImageUrl: string | null; latitude: number | null; longitude: number | null; isOpen: boolean; status: string; products: Product[]; _count: { orders: number; products: number } };
type RestaurantDraft = { name: string; slug: string; description: string; address: string; contactPhone: string; openingTime: string; closingTime: string; logoUrl: string; coverImageUrl: string; latitude: string; longitude: string };
type ProductDraft = { name: string; category: string; description: string; price: string; imageUrl: string; stock: string };
const blankRestaurant: RestaurantDraft = { name: '', slug: '', description: '', address: '', contactPhone: '', openingTime: '09:00', closingTime: '21:00', logoUrl: '', coverImageUrl: '', latitude: '', longitude: '' };
const blankProduct: ProductDraft = { name: '', category: '', description: '', price: '', imageUrl: '', stock: '' };
const fieldStyle: React.CSSProperties = { width: '100%', minWidth: 0, padding: '11px 12px', border: '1px solid #d9e2e8', borderRadius: 9, background: 'white', color: '#18312b', font: 'inherit' };
const labelStyle: React.CSSProperties = { display: 'grid', gap: 6, color: '#52645e', fontSize: 13, fontWeight: 600 };
const money = (minor: number) => `₦${(minor / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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

  const load = async () => {
    setError('');
    try { setRows(await api<Restaurant[]>('/admin/restaurants')); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load restaurants.'); }
  };
  useEffect(() => { if (!getToken()) { location.assign('/login'); return; } setReady(true); void load(); }, []);

  const restaurantPayload = (value: RestaurantDraft) => ({
    name: value.name.trim(), slug: value.slug.trim() || undefined, description: value.description.trim(), address: value.address.trim(),
    contactPhone: value.contactPhone.trim() || null, openingTime: value.openingTime, closingTime: value.closingTime,
    logoUrl: value.logoUrl.trim() || null, coverImageUrl: value.coverImageUrl.trim() || null,
    latitude: value.latitude.trim() ? Number(value.latitude) : null, longitude: value.longitude.trim() ? Number(value.longitude) : null,
  });
  const startEdit = (row: Restaurant) => {
    setEditingId(row.id); setDraft({ name: row.name, slug: row.slug, description: row.description, address: row.address, contactPhone: row.contactPhone ?? '', openingTime: row.openingTime, closingTime: row.closingTime, logoUrl: row.logoUrl ?? '', coverImageUrl: row.coverImageUrl ?? '', latitude: row.latitude == null ? '' : String(row.latitude), longitude: row.longitude == null ? '' : String(row.longitude) });
  };
  const saveRestaurant = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await api(editingId ? `/admin/restaurants/${editingId}` : '/admin/restaurants', { method: editingId ? 'PATCH' : 'POST', body: JSON.stringify(restaurantPayload(draft)) });
      setDraft(blankRestaurant); setEditingId(''); setNotice(editingId ? 'Restaurant details saved.' : 'Restaurant created. Add products, then publish when it is ready.'); await load();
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

  if (!ready) return <main className="boot-screen">Checking administrator session…</main>;
  return <main className="main-panel" style={{ minHeight: '100vh', padding: '28px clamp(18px, 4vw, 48px)', maxWidth: 1220, margin: 'auto' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 18, marginBottom: 24 }}><div><Link href="/" className="table-subtext">← Admin dashboard</Link><p style={{ margin: '18px 0 5px', color: '#16805d', fontSize: 11, fontWeight: 800, letterSpacing: '.12em' }}>CATALOG MANAGEMENT</p><h1 style={{ margin: 0, fontSize: 32 }}>Admin-managed restaurants</h1><p className="table-subtext" style={{ marginTop: 8 }}>Create restaurants and menus fulfilled as rider errands. The rider pays the vendor with the food order amount; the customer delivery code completes the order.</p></div><span className="status-badge">{rows.length} restaurants</span></div>
    {error && <p role="alert" style={{ padding: 12, borderRadius: 9, background: '#fff0ed', color: '#a33' }}>{error}</p>}
    {notice && <p role="status" style={{ padding: 12, borderRadius: 9, background: '#eaf7f1', color: '#176747' }}>{notice}</p>}
    <form onSubmit={saveRestaurant} className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 14, padding: 22, marginBottom: 24 }}>
      <div style={{ gridColumn: '1/-1' }}><h2 style={{ margin: 0 }}>{editingId ? 'Edit restaurant' : 'Create a restaurant'}</h2><p className="table-subtext">Restaurants start unpublished. Add products and verify the pickup location before publishing.</p></div>
      <label style={labelStyle}>Restaurant name<input required style={fieldStyle} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
      <label style={labelStyle}>URL slug<input style={fieldStyle} placeholder="Generated from name if blank" value={draft.slug} onChange={e => setDraft({ ...draft, slug: e.target.value })} /></label>
      <label style={labelStyle}>Street address<input required style={fieldStyle} value={draft.address} onChange={e => setDraft({ ...draft, address: e.target.value })} /></label>
      <label style={labelStyle}>Contact phone<input style={fieldStyle} value={draft.contactPhone} onChange={e => setDraft({ ...draft, contactPhone: e.target.value })} /></label>
      <label style={labelStyle}>Description<input style={fieldStyle} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} /></label>
      <label style={labelStyle}>Logo image URL<input type="url" style={fieldStyle} value={draft.logoUrl} onChange={e => setDraft({ ...draft, logoUrl: e.target.value })} /></label>
      <label style={labelStyle}>Cover image URL<input type="url" style={fieldStyle} value={draft.coverImageUrl} onChange={e => setDraft({ ...draft, coverImageUrl: e.target.value })} /></label>
      <label style={labelStyle}>Latitude<input type="number" step="any" min="-90" max="90" style={fieldStyle} value={draft.latitude} onChange={e => setDraft({ ...draft, latitude: e.target.value })} /></label>
      <label style={labelStyle}>Longitude<input type="number" step="any" min="-180" max="180" style={fieldStyle} value={draft.longitude} onChange={e => setDraft({ ...draft, longitude: e.target.value })} /></label>
      <label style={labelStyle}>Opens<input type="time" style={fieldStyle} value={draft.openingTime} onChange={e => setDraft({ ...draft, openingTime: e.target.value })} /></label>
      <label style={labelStyle}>Closes<input type="time" style={fieldStyle} value={draft.closingTime} onChange={e => setDraft({ ...draft, closingTime: e.target.value })} /></label>
      <div style={{ gridColumn: '1/-1', display: 'flex', gap: 10 }}><Button disabled={busy}>{busy ? 'Saving…' : editingId ? 'Save restaurant' : 'Create restaurant'}</Button>{editingId && <Button type="button" variant="outline" onClick={() => { setEditingId(''); setDraft(blankRestaurant); }}>Cancel edit</Button>}</div>
    </form>
    <div style={{ display: 'grid', gap: 16 }}>{rows.map(row => <section key={row.id} className="card" style={{ padding: 22 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 16, alignItems: 'start' }}><div><div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}><h2 style={{ margin: 0 }}>{row.name}</h2><span className="status-badge">{row.isOpen ? 'Published' : 'Unpublished'}</span><span className="status-badge">Admin-managed errand</span></div><p className="table-subtext">{row.address} · {row._count.orders} orders · {row._count.products} products</p><p className="table-subtext">{row.description || 'No description'}{row.contactPhone ? ` · ${row.contactPhone}` : ''}</p></div><div style={{ display: 'flex', gap: 8 }}><Button variant="outline" onClick={() => startEdit(row)}>Edit details</Button><Button disabled={busy} variant={row.isOpen ? 'outline' : undefined} onClick={() => void setPublished(row)}>{row.isOpen ? 'Unpublish' : 'Publish'}</Button></div></div>
      {row.products.length === 0 ? <p className="table-subtext" style={{ margin: '18px 0 0' }}>No menu items yet. Add products before publishing.</p> : <div style={{ display: 'grid', gap: 8, marginTop: 16 }}>{row.products.map(item => <div key={item.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 14px', border: '1px solid #e7eeeb', borderRadius: 10 }}><div><strong>{item.name}</strong><span className="table-subtext"> · {item.category} · {money(item.priceMinor)} · {item.stock == null ? 'Stock not tracked' : `${item.stock} in stock`}</span><div className="table-subtext">{item.description || 'No description'} · {item.available ? 'Available' : 'Unavailable'}</div></div><div style={{ display: 'flex', gap: 8 }}><Button size="sm" variant="outline" onClick={() => startProductEdit(row.id, item)}>Edit</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void toggleProduct(row.id, item)}>{item.available ? 'Mark unavailable' : 'Make available'}</Button></div></div>)}</div>}
      <Button variant="outline" style={{ marginTop: 14 }} onClick={() => { setProductFor(productFor === row.id ? '' : row.id); setEditingProduct(null); setProductDraft(blankProduct); }}>Add product</Button>
      {productFor === row.id && <form onSubmit={event => void saveProduct(event, row.id)} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 10, padding: 16, marginTop: 12, borderRadius: 10, background: '#f6faf8' }}><h3 style={{ gridColumn: '1/-1', margin: 0 }}>{editingProduct ? 'Edit product' : `Add product to ${row.name}`}</h3>
        <label style={labelStyle}>Product name<input required style={fieldStyle} value={productDraft.name} onChange={e => setProductDraft({ ...productDraft, name: e.target.value })} /></label><label style={labelStyle}>Category<input required style={fieldStyle} value={productDraft.category} onChange={e => setProductDraft({ ...productDraft, category: e.target.value })} /></label><label style={labelStyle}>Price (₦)<input required type="number" min="0.01" step="0.01" style={fieldStyle} value={productDraft.price} onChange={e => setProductDraft({ ...productDraft, price: e.target.value })} /></label><label style={labelStyle}>Stock (optional)<input type="number" min="0" step="1" style={fieldStyle} value={productDraft.stock} onChange={e => setProductDraft({ ...productDraft, stock: e.target.value })} /></label><label style={labelStyle}>Image URL<input type="url" style={fieldStyle} value={productDraft.imageUrl} onChange={e => setProductDraft({ ...productDraft, imageUrl: e.target.value })} /></label><label style={labelStyle}>Description<input style={fieldStyle} value={productDraft.description} onChange={e => setProductDraft({ ...productDraft, description: e.target.value })} /></label><div style={{ gridColumn: '1/-1', display: 'flex', gap: 8 }}><Button disabled={busy || !Number.isFinite(Number(productDraft.price))}>{busy ? 'Saving…' : editingProduct ? 'Save product' : 'Add product'}</Button><Button type="button" variant="outline" onClick={() => { setProductFor(''); setEditingProduct(null); setProductDraft(blankProduct); }}>Cancel</Button></div>
      </form>}
    </section>)}</div>
  </main>;
}
