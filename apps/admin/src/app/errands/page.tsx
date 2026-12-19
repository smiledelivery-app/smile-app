'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, getToken } from '@/lib/api';
import { Button } from '@/components/ui/button';

type Purchase = {
  orderId: string; amountMinor: number; status: string; issuedAt: string | null;
  settledAt: string | null; recoveredAt: string | null; recoveryNote: string | null;
  order: { displayNumber: number; status: string; subtotalMinor: number; customer: { name: string }; vendor: { name: string; address: string } };
  rider: { publicId: string; user: { name: string } } | null;
};
const money = (minor: number) => `₦${(minor / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 })}`;

export default function ErrandsPage() {
  const [rows, setRows] = useState<Purchase[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const load = async () => {
    setError('');
    try { setRows(await api<Purchase[]>('/admin/errand-purchases')); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load errand purchases.'); }
  };
  useEffect(() => { if (!getToken()) { location.assign('/login'); return; } void load(); }, []);
  const recover = async (row: Purchase) => {
    const reason = window.prompt('Confirm the purchase money was recovered. Enter the reconciliation reference or details (at least 5 characters):');
    if (!reason || reason.trim().length < 5) return;
    setBusy(row.orderId); setError(''); setNotice('');
    try {
      await api(`/admin/errand-purchases/${row.orderId}/recover`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
      setNotice(`Purchase funds for order ${row.order.displayNumber} were recorded as recovered.`);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not record recovery.'); }
    finally { setBusy(''); }
  };
  return <main className="main-panel" style={{ minHeight: '100vh', padding: '28px clamp(18px, 4vw, 48px)', maxWidth: 1220, margin: 'auto' }}>
    <Link href="/" className="table-subtext">← Admin dashboard</Link>
    <p style={{ margin: '18px 0 5px', color: '#16805d', fontSize: 11, fontWeight: 800, letterSpacing: '.12em' }}>ERRAND OPERATIONS</p>
    <h1 style={{ margin: 0, fontSize: 32 }}>Restaurant purchase funds</h1>
    <p className="table-subtext" style={{ marginTop: 8 }}>Purchase float is separate from rider earnings. Record recovery only after the funds have been reconciled.</p>
    {error && <p role="alert" style={{ padding: 12, borderRadius: 9, background: '#fff0ed', color: '#a33' }}>{error}</p>}
    {notice && <p role="status" style={{ padding: 12, borderRadius: 9, background: '#eaf7f1', color: '#176747' }}>{notice}</p>}
    <div style={{ display: 'grid', gap: 12, marginTop: 20 }}>
      {rows.map(row => <section key={row.orderId} className="card" style={{ padding: 18, display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 14, alignItems: 'center' }}>
        <div>
          <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap', alignItems: 'center' }}><strong>Order {String(row.order.displayNumber).padStart(9, '0')}</strong><span className="status-badge">{row.status.replaceAll('_', ' ')}</span><span className="status-badge">Order {row.order.status.replaceAll('_', ' ')}</span></div>
          <p className="table-subtext">{row.order.vendor.name} · {row.order.vendor.address}</p>
          <p className="table-subtext">Customer: {row.order.customer.name} · Rider: {row.rider?.user.name ?? 'Not assigned'} · Food amount: {money(row.amountMinor)}</p>
          {row.recoveryNote && <p className="table-subtext">Recovery note: {row.recoveryNote}</p>}
        </div>
        {row.status === 'RECOVERY_REQUIRED' && <Button disabled={busy === row.orderId} onClick={() => void recover(row)}>{busy === row.orderId ? 'Saving…' : 'Record recovered funds'}</Button>}
      </section>)}
      {rows.length === 0 && !error && <div className="card" style={{ padding: 24 }}><p className="table-subtext">No restaurant purchase transfers are recorded yet.</p></div>}
    </div>
  </main>;
}
