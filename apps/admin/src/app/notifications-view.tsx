'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { BellRing, CircleAlert, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { api } from '@/lib/api';

type Audience = 'CUSTOMERS' | 'VENDORS' | 'RIDERS' | 'ALL';
type BroadcastResult = {
  recipientCount: number;
  push: { attempted: number; accepted: number; failed: number; error?: string };
};
const audienceNames: Record<Audience, string> = {
  CUSTOMERS: 'Customers', VENDORS: 'Vendors', RIDERS: 'Riders', ALL: 'All customers, vendors, and riders',
};

export function NotificationsView() {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<Audience>('CUSTOMERS');
  const [result, setResult] = useState<BroadcastResult | null>(null);
  const send = useMutation({
    mutationFn: () => api<BroadcastResult>('/admin/notifications', {
      method: 'POST',
      body: JSON.stringify({ title: title.trim(), body: body.trim(), audience }),
    }),
    onSuccess: response => { setResult(response); setTitle(''); setBody(''); },
  });
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!window.confirm(`Send “${title.trim()}” to ${audienceNames[audience].toLowerCase()}? This will add it to their in-app inboxes and attempt push delivery.`)) return;
    setResult(null);
    send.mutate();
  };

  return <>
    <div className="page-heading"><div><p className="eyebrow">CUSTOMER COMMUNICATION</p><h1>Push notifications</h1><p className="page-description">Compose a broadcast for registered non-demo accounts. Each recipient gets an in-app message, with push delivery attempted when enabled.</p></div></div>
    <div className="notification-layout">
      <Card className="panel notification-composer">
        <div className="panel-heading"><div><p className="eyebrow">NEW BROADCAST</p><h2>Compose notification</h2></div><BellRing size={19} className="muted-icon"/></div>
        <form className="notification-form" onSubmit={submit}>
          <label>Recipient group<select value={audience} onChange={event => setAudience(event.target.value as Audience)}><option value="CUSTOMERS">Customers</option><option value="VENDORS">Vendors</option><option value="RIDERS">Riders</option><option value="ALL">All customers, vendors, and riders</option></select></label>
          <label>Title <span>{title.length}/80</span><input value={title} onChange={event => setTitle(event.target.value)} maxLength={80} required minLength={2} placeholder="e.g. Your weekend offer is here"/></label>
          <label>Message <span>{body.length}/240</span><textarea value={body} onChange={event => setBody(event.target.value)} maxLength={240} required minLength={2} rows={5} placeholder="Write a short, useful message for this group."/></label>
          <p className="definition-note">This broadcast is saved in each recipient’s in-app inbox. Push delivery is best-effort and requires an installed app with notifications enabled. Demo accounts are excluded.</p>
          <Button type="submit" disabled={send.isPending||title.trim().length<2||body.trim().length<2}>{send.isPending?'Sending…':'Send notification'}</Button>
        </form>
        {send.error&&<div className="error-state" role="alert"><CircleAlert size={18}/><span>{send.error.message}</span></div>}
        {result&&<div className="notification-result" role="status">
          <strong>Saved for {result.recipientCount} recipient{result.recipientCount===1?'':'s'}.</strong>
          <span>Push accepted by Expo: {result.push.accepted}/{result.push.attempted} devices; {result.push.failed} failed.</span>
          {result.push.error&&<span className="notification-warning">{result.push.error}</span>}
          {!result.recipientCount&&<span>No accounts currently match this audience.</span>}
        </div>}
      </Card>
      <Card className="panel notification-preview-panel">
        <div className="panel-heading"><div><p className="eyebrow">LIVE PREVIEW</p><h2>Recipient view</h2></div><Users size={18} className="muted-icon"/></div>
        <div className="notification-preview-label">AUDIENCE<strong>{audienceNames[audience]}</strong></div>
        <div className="notification-preview">
          <div className="notification-preview-icon"><BellRing size={16}/></div>
          <div className="notification-preview-copy"><div><strong>Smile</strong><time>now</time></div><b>{title.trim()||'Your notification title'}</b><p>{body.trim()||'Your message will appear here as you write it.'}</p></div>
        </div>
        <p className="definition-note">The preview shows the notification content. Device appearance can vary across operating systems.</p>
      </Card>
    </div>
  </>;
}
