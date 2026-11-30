'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { createSupabaseBrowserClient } from '@/lib/supabase-browser';

type Notice={id:string;notification_type:string;title:string;body:string;read_at:string|null;metadata:Record<string,unknown>;created_at:string};
export default function NotificationsPage(){
 const client=createSupabaseBrowserClient();
 const [items,setItems]=useState<Notice[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [uid,setUid]=useState('');
 const unread=items.filter(item=>!item.read_at).length;
 const load=useCallback(async()=>{
  if(!client){setError('Notifications indisponibles.');setLoading(false);return;}
  const {data:{user}}=await client.auth.getUser();
  if(!user){window.location.assign('/connexion?next=%2Fnotifications');return;}
  setUid(user.id);
  const {data,error:queryError}=await client.from('notifications').select('id,notification_type,title,body,read_at,metadata,created_at').eq('recipient_user_id',user.id).order('created_at',{ascending:false}).limit(100);
  if(queryError){setError('Impossible de charger vos notifications.');setLoading(false);return;}
  setItems((data||[]) as Notice[]);setLoading(false);
 },[client]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{
  if(!client||!uid)return;
  const channel=client.channel('faceafrica-notifications-'+uid).on('postgres_changes',{event:'INSERT',schema:'public',table:'notifications',filter:'recipient_user_id=eq.'+uid},payload=>{
   const notice=payload.new as Notice;setItems(old=>old.some(item=>item.id===notice.id)?old:[notice,...old]);
  }).subscribe();
  return()=>{void client.removeChannel(channel);};
 },[client,uid]);
 async function markRead(id:string){
  if(!client)return;
  const now=new Date().toISOString();
  const {error:updateError}=await client.from('notifications').update({read_at:now}).eq('id',id).eq('recipient_user_id',uid);
  if(updateError){setError('Cette notification ne peut pas être marquée comme lue.');return;}
  setItems(old=>old.map(item=>item.id===id?{...item,read_at:now}:item));
 }
 async function markAllRead(){
  if(!client||!unread)return;
  const now=new Date().toISOString();
  const {error:updateError}=await client.from('notifications').update({read_at:now}).eq('recipient_user_id',uid).is('read_at',null);
  if(updateError){setError('Impossible de tout marquer comme lu.');return;}
  setItems(old=>old.map(item=>({...item,read_at:item.read_at||now})));
 }
 function destination(item:Notice){
  if(item.notification_type==='new_message'||item.notification_type==='contact_response')return '/messages'+(item.metadata?.conversation_id?'?conversation='+encodeURIComponent(String(item.metadata.conversation_id)):'');
  if(item.notification_type==='application_status')return '/espace?tab=castings';
  return '/messages';
 }
 return <main className="wrap fa-notifications-page" id="contenu-principal">
  <div className="fa-messages-heading"><div><span className="eyebrow">VOTRE ACTIVITÉ · FACEAFRICA</span><h1>Notifications</h1><p className="muted">{unread?unread+' notification(s) non lue(s)':'Vous êtes à jour.'}</p></div><div className="fa-notification-actions"><Link className="button" href="/messages">Messages</Link><Link className="button" href="/espace">Mon espace</Link></div></div>
  {error&&<p className="fa-message-alert" role="alert">{error}</p>}
  {unread>0&&<button type="button" className="fa-mark-all" onClick={()=>void markAllRead()}>Tout marquer comme lu</button>}
  <section className="fa-notification-list">
   {loading?<p className="muted">Chargement de vos notifications…</p>:items.length===0?<div className="fa-notification-empty"><span>♧</span><h2>Aucune notification pour le moment</h2><p>Les nouveaux messages, demandes de contact et réponses aux castings apparaîtront ici.</p></div>:items.map(item=><article key={item.id} className={'fa-notification-item '+(!item.read_at?'is-unread':'')}><span className="fa-notification-symbol">{item.notification_type==='new_message'?'✉':item.notification_type==='application_status'?'✦':item.notification_type==='contact_response'?'↗':'•'}</span><div className="fa-notification-copy"><strong>{item.title}</strong><p>{item.body}</p><time>{new Date(item.created_at).toLocaleString('fr-FR',{dateStyle:'medium',timeStyle:'short'})}</time></div><div className="fa-notification-controls"><Link className="fa-notification-open" href={destination(item)} onClick={()=>{if(!item.read_at)void markRead(item.id);}}>Ouvrir ↗</Link>{!item.read_at&&<button type="button" onClick={()=>void markRead(item.id)}>Marquer comme lu</button>}</div></article>)}
  </section>
 </main>;
}
