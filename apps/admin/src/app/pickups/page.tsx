'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, getToken, setToken } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { AdminSidebar } from '@/app/admin-sidebar';

type Pickup={id:string;displayNumber:number;status:string;itemDescription:string;imageUrl:string|null;pickupContactName:string;pickupContactPhone:string;deliveryContactName:string;deliveryContactPhone:string;pickupAddress:string;deliveryAddress:string;distanceMeters:number;deliveryFeeMinor:number;createdAt:string;customer:{name:string;publicId:string};assignedRider:{id:string;publicId:string;user:{name:string}}|null};
type PageResult<T>={data:T[];total:number};
type Rider={id:string;publicId:string;user:{name:string}};
const money=(minor:number)=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:0}).format(minor/100);

export default function PickupManagementPage(){
  const router=useRouter();const client=useQueryClient();const [user,setUser]=useState<{userId:string;roles:string[]}|null>(null);
  useEffect(()=>{if(!getToken()){router.replace('/login');return;}api<{userId:string;roles:string[]}>('/auth/me').then(setUser).catch(()=>{setToken(null);router.replace('/login');});},[router]);
  const pickups=useQuery({queryKey:['pickup-requests'],queryFn:()=>api<PageResult<Pickup>>('/admin/pickups?limit=100'),refetchInterval:15000,enabled:!!user});
  const riders=useQuery({queryKey:['pickup-assignable-riders'],queryFn:()=>api<PageResult<Rider>>('/admin/riders?status=APPROVED&limit=100'),enabled:!!user});
  const update=useMutation({mutationFn:({id,status,riderId}:{id:string;status?:string;riderId?:string|null})=>api(`/admin/pickups/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status,riderId})}),onSuccess:()=>client.invalidateQueries({queryKey:['pickup-requests']})});
  return <div className="app-shell"><AdminSidebar view="pickups" roles={user?.roles??[]} userId={user?.userId??''} onLogout={()=>{setToken(null);client.clear();router.replace('/login');}}/><main className="main-content" style={{padding:32,maxWidth:1280,margin:'0 auto',width:'100%'}}><p style={{fontSize:11,fontWeight:900,letterSpacing:2,color:'#1E5B3A'}}>CUSTOMER SERVICES</p><h1>Pickup requests</h1><p style={{color:'#68736B'}}>Review item details, confirm contacts, assign an approved rider, and follow each handoff.</p>
    {pickups.isLoading?<p>Loading pickup requests…</p>:pickups.error?<p role="alert">{pickups.error.message}</p>:!pickups.data?.data.length?<p>No pickup requests yet.</p>:<div style={{display:'grid',gap:16,marginTop:24}}>{pickups.data.data.map(row=><article key={row.id} style={{padding:20,border:'1px solid #DDE5DE',borderRadius:16,background:'#fff',display:'grid',gap:14}}><header style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><div><strong>Pickup #{String(row.displayNumber).padStart(8,'0')}</strong><div style={{fontSize:12,color:'#66736A',marginTop:4}}>{row.customer.name} · {row.customer.publicId} · {new Date(row.createdAt).toLocaleString('en-NG')}</div></div><strong>{row.status.replaceAll('_',' ')}</strong></header><p style={{margin:0,fontWeight:700}}>{row.itemDescription}</p>{row.imageUrl&&<a href={row.imageUrl} target="_blank" rel="noreferrer"><img src={row.imageUrl} alt="Pickup item" style={{width:180,height:135,objectFit:'cover',borderRadius:10}}/></a>}<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(240px,1fr))',gap:12}}><section><b>Pickup contact</b><p>{row.pickupContactName} · {row.pickupContactPhone}<br/>{row.pickupAddress}</p></section><section><b>Delivery contact</b><p>{row.deliveryContactName} · {row.deliveryContactPhone}<br/>{row.deliveryAddress}</p></section></div><footer style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap'}}><strong>{(row.distanceMeters/1000).toFixed(1)} km · {money(row.deliveryFeeMinor)}</strong><select aria-label="Assign rider" value={row.assignedRider?.id??''} onChange={event=>update.mutate({id:row.id,riderId:event.target.value||null})}><option value="">Unassigned</option>{riders.data?.data.map(rider=><option key={rider.id} value={rider.id}>{rider.user.name} · {rider.publicId}</option>)}</select><select aria-label="Pickup status" value={row.status} onChange={event=>update.mutate({id:row.id,status:event.target.value})}>{['REQUESTED','ACCEPTED','RIDER_ASSIGNED','CANCELLED'].map(status=><option key={status}>{status}</option>)}</select>{update.isPending&&<span>Saving…</span>}</footer></article>)}</div>}
    <Button variant="outline" onClick={()=>void pickups.refetch()} style={{marginTop:18}}>Refresh</Button></main></div>;
}
