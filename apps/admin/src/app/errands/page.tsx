'use client';

import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { api, getToken, setToken } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { AdminSidebar } from '@/app/admin-sidebar';

type Purchase = {
  orderId: string; amountMinor: number; status: string; issuedAt: string | null;
  settledAt: string | null; recoveredAt: string | null; recoveryNote: string | null;
  order: { displayNumber: number; status: string; subtotalMinor: number; customer: { name: string }; vendor: { name: string; address: string } };
  rider: { publicId: string; user: { name: string } } | null;
};
type AdminUser = { userId: string; roles: string[] };
const money = (minor: number) => `NGN ${(minor / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const orderLabel = (number: number) => `ORD-${String(number).padStart(8, '0')}`;

export default function ErrandsPage() {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [rows, setRows] = useState<Purchase[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const load = async () => {
    setError('');
    try { setRows(await api<Purchase[]>('/admin/errand-purchases')); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load errand purchases.'); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    if (!getToken()) { location.assign('/login'); return; }
    api<AdminUser>('/auth/me').then(setUser).catch(() => { setToken(null); location.assign('/login'); });
    void load();
  }, []);
  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter(row => [orderLabel(row.order.displayNumber), row.status, row.order.status, row.order.customer.name,
      row.order.vendor.name, row.order.vendor.address, row.rider?.user.name, row.rider?.publicId, row.recoveryNote]
      .some(value => value?.toLowerCase().includes(query)));
  }, [rows, search]);
  const logout = async () => { try { await api('/auth/logout', { method: 'POST' }); } catch {} setToken(null); location.assign('/login'); };
  const recover = async (row: Purchase) => {
    const reason = window.prompt('Confirm the purchase money was recovered. Enter the reconciliation reference or details (at least 5 characters):');
    if (!reason || reason.trim().length < 5) return;
    setBusy(row.orderId); setError(''); setNotice('');
    try {
      await api(`/admin/errand-purchases/${row.orderId}/recover`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
      setNotice(`Purchase funds for ${orderLabel(row.order.displayNumber)} were recorded as recovered.`);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not record recovery.'); }
    finally { setBusy(''); }
  };
  if (!user) return <main className="boot-screen">Loading administrator session...</main>;
  return <><AdminSidebar view="errands" roles={user.roles} userId={user.userId} onLogout={() => void logout()} /><main className="main-panel"><div className="page-content">
    <div style={{ marginBottom: 22 }}><p style={{ margin: '0 0 5px', color: '#16805d', fontSize: 11, fontWeight: 800, letterSpacing: '.12em' }}>ERRAND OPERATIONS</p><h1 style={{ margin: 0, fontSize: 32 }}>Restaurant purchase funds</h1><p className="table-subtext" style={{ marginTop: 8 }}>Track rider purchase float and record reconciled recovery.</p></div>
    {error && <p role="alert" style={{ padding: 12, borderRadius: 9, background: '#fff0ed', color: '#a33' }}>{error}</p>}
    {notice && <p role="status" style={{ padding: 12, borderRadius: 9, background: '#eaf7f1', color: '#176747' }}>{notice}</p>}
    <Card className="panel data-panel"><div className="table-toolbar"><label className="search-field"><Search size={16}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search order, customer, restaurant or rider" aria-label="Search errand funds" /></label><span className="record-count">{filteredRows.length} of {rows.length} purchases</span></div>
      {loading ? <div className="loading-rows" aria-label="Loading purchases"><span/><span/><span/></div> : error && rows.length === 0 ? null : rows.length === 0 ? <div className="empty-state"><div className="empty-icon">—</div><strong>No errand purchases yet</strong><p>Restaurant purchase transfers will appear here.</p></div> : filteredRows.length === 0 ? <div className="empty-state"><div className="empty-icon"><Search size={20}/></div><strong>No matching purchases</strong><p>Try another order, customer, restaurant or rider.</p><Button variant="outline" onClick={() => setSearch('')}>Clear search</Button></div> : <div className="table-scroll"><table><thead><tr><th>ORDER</th><th>RESTAURANT</th><th>CUSTOMER / RIDER</th><th>AMOUNT</th><th>STATUS</th><th>ISSUED</th><th>ACTION</th></tr></thead><tbody>{filteredRows.map(row => <tr key={row.orderId}>
        <td><strong>{orderLabel(row.order.displayNumber)}</strong><small className="table-subtext">Order {row.order.status.replaceAll('_', ' ')}</small></td>
        <td><strong>{row.order.vendor.name}</strong><small className="table-subtext">{row.order.vendor.address}</small></td>
        <td>{row.order.customer.name}<small className="table-subtext">Rider: {row.rider?.user.name ?? 'Not assigned'}{row.rider?.publicId ? ` (${row.rider.publicId})` : ''}</small></td>
        <td>{money(row.amountMinor)}</td><td><span className="status-badge">{row.status.replaceAll('_', ' ')}</span>{row.recoveredAt && <small className="table-subtext">Recovered {new Date(row.recoveredAt).toLocaleDateString()}</small>}{row.recoveryNote && <small className="table-subtext">{row.recoveryNote}</small>}</td>
        <td>{row.issuedAt ? new Date(row.issuedAt).toLocaleString() : '—'}</td><td>{row.status === 'RECOVERY_REQUIRED' ? <Button size="sm" disabled={busy === row.orderId} onClick={() => void recover(row)}>{busy === row.orderId ? 'Saving...' : 'Record recovery'}</Button> : '—'}</td>
      </tr>)}</tbody></table></div>}
    </Card>
  </div></main></>;
}
