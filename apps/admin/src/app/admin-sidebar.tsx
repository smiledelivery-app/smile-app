'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Bike, BellRing, ClipboardList, CreditCard, LayoutDashboard, LogOut, MessageSquareWarning, PackageCheck, Search, ShieldCheck, SlidersHorizontal, Star, Store, UserCog, Users } from 'lucide-react';
import type { ComponentType } from 'react';

type NavItem = { id: string; label: string; icon: ComponentType<{ size?: number; strokeWidth?: number }> };
type Props = { view: string; roles: string[]; userId: string; onLogout: () => void; visibleNav?: NavItem[] };

const defaultNav: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard }, { id: 'orders', label: 'Orders', icon: ClipboardList },
  { id: 'customers', label: 'Customers', icon: Users }, { id: 'vendors', label: 'Vendors', icon: Store },
  { id: 'pickups', label: 'Pickup requests', icon: PackageCheck },
  { id: 'riders', label: 'Riders', icon: Bike }, { id: 'reviews', label: 'Order reviews', icon: Star },
  { id: 'accounts', label: 'Accounts', icon: UserCog }, { id: 'transactions', label: 'Transactions', icon: CreditCard },
  { id: 'payment-settings', label: 'Payment settings', icon: SlidersHorizontal }, { id: 'disputes', label: 'Disputes & resolution', icon: MessageSquareWarning },
  { id: 'audit', label: 'Audit log', icon: ShieldCheck }, { id: 'access', label: 'Access & sessions', icon: UserCog },
  { id: 'notifications', label: 'Push notifications', icon: BellRing },
];
const routes: Record<string, string> = { overview: '/', orders: '/orders', customers: '/customers', vendors: '/vendors', pickups:'/pickups', riders: '/riders', reviews: '/reviews', accounts: '/accounts', transactions: '/transactions', 'payment-settings': '/payment-settings', disputes: '/disputes', audit: '/audit', access: '/access', notifications: '/notifications' };

export function AdminSidebar({ view, roles, userId, onLogout, visibleNav = defaultNav }: Props) {
  return <aside className="sidebar">
    <Link className="brand-lockup" href="/" aria-label="Smile admin home"><Image className="brand-mark-image" src="/smile-logo.png" width={32} height={32} alt="" priority /><span>smile<span className="brand-period">.</span></span></Link>
    <div className="workspace-label">PLATFORM</div>
    <nav className="side-nav" aria-label="Admin navigation">
      {visibleNav.map(item => { const Icon = item.icon; return <Link key={item.id} aria-label={item.label} title={item.label} href={routes[item.id] ?? '/'} className={`nav-item ${view === item.id ? 'active' : ''}`}><Icon size={17} strokeWidth={1.8} /><span>{item.label}</span>{item.id === 'orders' && <span className="nav-live-dot" />}</Link>; })}
      {roles.some(role => ['ADMIN', 'SUPER_ADMIN', 'OPERATIONS_MANAGER'].includes(role)) && <Link href="/restaurants" className={`nav-item ${view === 'restaurants' ? 'active' : ''}`}><Store size={17} strokeWidth={1.8}/><span>Restaurants</span></Link>}
      {roles.some(role => ['ADMIN', 'SUPER_ADMIN', 'OPERATIONS_MANAGER'].includes(role)) && <Link href="/pickups" className={`nav-item ${view === 'pickups' ? 'active' : ''}`}><PackageCheck size={17} strokeWidth={1.8}/><span>Pickup requests</span></Link>}
      {roles.some(role => ['ADMIN', 'SUPER_ADMIN', 'FINANCE_ADMIN'].includes(role)) && <Link href="/errands" className={`nav-item ${view === 'errands' ? 'active' : ''}`}><Store size={17} strokeWidth={1.8}/><span>Errand funds</span></Link>}
    </nav>
    <div className="sidebar-bottom"><div className="sidebar-status"><span className="status-dot"/><span>Connected to API</span></div><div className="profile-chip"><span className="avatar">{(userId || 'A').slice(0, 1).toUpperCase()}</span><div className="profile-name"><strong>Administrator</strong><small>{roles[0]?.replaceAll('_', ' ')}</small></div><button title="Sign out" className="icon-button" onClick={onLogout}><LogOut size={16}/></button></div></div>
  </aside>;
}
