'use client';

import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { createSupabaseBrowserClient } from '@/lib/supabase-browser';
import '../admin.css';

type UserRow = { id:string; role:string|null; first_name:string|null; last_name:string|null; email:string|null };
type ConversationRow = { id:string; user_id:string; created_by_admin_id:string; created_at:string; last_message_at:string };
type MessageRow = { id:string; conversation_id:string; sender_user_id:string; body:string; created_at:string; read_at:string|null };
type InboxItem = ConversationRow & { user_name:string; user_email:string; user_role:string; unread:number };

export default function AdminMessagesPage(){
 const client=createSupabaseBrowserClient();
 const [adminId,setAdminId]=useState('');
 const [allowed,setAllowed]=useState(false);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [items,setItems]=useState<InboxItem[]>([]);
 const [members,setMembers]=useState<UserRow[]>([]);
 const [selected,setSelected]=useState('');
 const [messages,setMessages]=useState<MessageRow[]>([]);
 const [draft,setDraft]=useState('');
 const [query,setQuery]=useState('');
 const [results,setResults]=useState<UserRow[]>([]);
 const [searching,setSearching]=useState(false);
 const active=items.find(item=>item.id===selected)||null;
 const totalUnread=useMemo(()=>items.reduce((sum,item)=>sum+item.unread,0),[items]);

 const load=useCallback(async()=>{
  if(!client){setError('Service de messagerie indisponible.');setLoading(false);return;}
  const {data:{user}}=await client.auth.getUser();
  if(!user){window.location.assign('/connexion?next=%2Fadmin%2Fmessages');return;}
  const {data:profile,error:profileError}=await client.from('user_profiles').select('role').eq('id',user.id).maybeSingle();
  if(profileError||profile?.role!=='admin'){setAllowed(false);setLoading(false);return;}
  setAdminId(user.id);setAllowed(true);
  const {data:memberRows,error:membersError}=await client.from('user_profiles').select('id,role,first_name,last_name,email').order('created_at',{ascending:false}).limit(500);
  if(membersError){setError('Impossible de charger les membres. Vérifiez les autorisations administrateur.');setLoading(false);return;}
  setMembers((memberRows||[]) as UserRow[]);
  const {data:conversations,error:conversationError}=await client.from('admin_conversations').select('id,user_id,created_by_admin_id,created_at,last_message_at').order('last_message_at',{ascending:false}).limit(200);
  if(conversationError){setError('La liste des membres est disponible. Les conversations seront activées après la configuration de la messagerie dans Supabase.');setItems([]);setLoading(false);return;}
  const rows=(conversations||[]) as ConversationRow[];
  if(!rows.length){setItems([]);setLoading(false);return;}
  const ids=rows.map(row=>row.user_id);
  const [{data:users},{data:allMessages}]=await Promise.all([
   client.from('user_profiles').select('id,role,first_name,last_name,email').in('id',ids),
   client.from('admin_messages').select('id,conversation_id,sender_user_id,body,created_at,read_at').in('conversation_id',rows.map(row=>row.id)).order('created_at',{ascending:false}).limit(2000)
  ]);
  const userRows=(users||[]) as UserRow[];
  const messageRows=(allMessages||[]) as MessageRow[];
  const next=rows.map(row=>{
   const person=userRows.find(item=>item.id===row.user_id);
   const name=[person?.first_name,person?.last_name].filter(Boolean).join(' ')||'Utilisateur FACEAFRICA';
   const unread=messageRows.filter(message=>message.conversation_id===row.id&&message.sender_user_id!==adminId&&!message.read_at).length;
   return {...row,user_name:name,user_email:person?.email||'',user_role:person?.role||'member',unread};
  });
  next.sort((a,b)=>new Date(b.last_message_at).getTime()-new Date(a.last_message_at).getTime());
  setItems(next);
  if(selected&&!next.some(row=>row.id===selected))setSelected('');
  setLoading(false);
 },[client,adminId,selected]);

 const loadMessages=useCallback(async(id:string)=>{
  if(!client||!id)return;
  const {data,error:messageError}=await client.from('admin_messages').select('id,conversation_id,sender_user_id,body,created_at,read_at').eq('conversation_id',id).order('created_at',{ascending:true}).limit(500);
  if(messageError){setError('Impossible de charger cet échange.');return;}
  const rows=(data||[]) as MessageRow[];
  setMessages(rows);
  const unreadIds=rows.filter(row=>row.sender_user_id!==adminId&&!row.read_at).map(row=>row.id);
  if(unreadIds.length){
   const now=new Date().toISOString();
   await client.from('admin_messages').update({read_at:now}).in('id',unreadIds);
   setMessages(old=>old.map(row=>unreadIds.includes(row.id)?{...row,read_at:now}:row));
   setItems(old=>old.map(item=>item.id===id?{...item,unread:0}:item));
  }
 },[client,adminId]);

 useEffect(()=>{void load();},[load]);
 useEffect(()=>{if(selected)void loadMessages(selected);else setMessages([]);},[selected,loadMessages]);

 async function searchUsers(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!client||!query.trim())return;
  setSearching(true);setError('');setResults([]);
  const term=query.trim().replace(/[,%()]/g,' ');
  const {data,error:searchError}=await client.from('user_profiles').select('id,role,first_name,last_name,email').or('first_name.ilike.%'+term+'%,last_name.ilike.%'+term+'%,email.ilike.%'+term+'%').limit(20);
  setSearching(false);
  if(searchError){setError('Recherche indisponible. Vérifiez les droits administrateur sur les comptes.');return;}
  setResults((data||[]) as UserRow[]);
  if(!(data||[]).length)setNotice('Aucun compte trouvé pour cette recherche.');
 }
 async function openConversation(person:UserRow){
  if(!client)return;setBusy(true);setError('');setNotice('');
  const {data:existing,error:findError}=await client.from('admin_conversations').select('id,user_id,created_by_admin_id,created_at,last_message_at').eq('user_id',person.id).maybeSingle();
  if(findError){setBusy(false);setError('Impossible de vérifier les échanges existants.');return;}
  let conversation=existing as ConversationRow|null;
  if(!conversation){
   const {data:{user}}=await client.auth.getUser();
   const {data:created,error:createError}=await client.from('admin_conversations').insert({user_id:person.id,created_by_admin_id:user?.id}).select('id,user_id,created_by_admin_id,created_at,last_message_at').single();
   if(createError){setBusy(false);setError('Impossible de créer la conversation. Réessayez.');return;}
   conversation=created as ConversationRow;
  }
  setBusy(false);setResults([]);setQuery('');await load();setSelected(conversation.id);setNotice('Conversation FACEAFRICA ouverte.');
 }
 async function send(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!client||!active||!draft.trim())return;
  setBusy(true);setError('');
  const {data:{user}}=await client.auth.getUser();
  const {data,error:sendError}=await client.from('admin_messages').insert({conversation_id:active.id,sender_user_id:user?.id,body:draft.trim()}).select('id,conversation_id,sender_user_id,body,created_at,read_at').single();
  setBusy(false);
  if(sendError){setError('Message non envoyé. Vérifiez les autorisations et réessayez.');return;}
  setMessages(old=>[...old,data as MessageRow]);setDraft('');
  setItems(old=>old.map(item=>item.id===active.id?{...item,last_message_at:data.created_at}:item).sort((a,b)=>new Date(b.last_message_at).getTime()-new Date(a.last_message_at).getTime()));
 }
 if(loading)return <main className="fa-admin fa-main"><h1 className="fa-title">Messagerie administrative</h1><p>Vérification des autorisations…</p></main>;
 if(!allowed)return <main className="fa-admin fa-main"><Link href="/admin">← Administration</Link><h1 className="fa-title">Accès non autorisé</h1><p>Cette messagerie est réservée aux administrateurs FACEAFRICA.</p></main>;

 return <div className="fa-admin"><div className="fa-app">
  <aside className="fa-sidebar"><Link className="fa-logo" href="/admin"><span className="fa-logo-mark">F</span>FACEAFRICA</Link><Link className="fa-nav-link" href="/admin">Tableau de bord</Link><div className="fa-nav-label">Modération</div><Link className="fa-nav-link" href="/admin/moderation">Profils mannequins</Link><Link className="fa-nav-link" href="/admin/comptes">Gestion des comptes</Link><Link className="fa-nav-link" href="/admin/moderation?tab=photos">Photos</Link><Link className="fa-nav-link" href="/admin/moderation?tab=castings">Annonces</Link><Link className="fa-nav-link" href="/admin/articles">Articles</Link><div className="fa-nav-label">Activités</div><Link className="fa-nav-link" href="/admin/shootings">Shootings & partenaires</Link><Link className="fa-nav-link" aria-current="page" href="/admin/messages">Messagerie administrative {totalUnread>0&&<i className="fa-count">{totalUnread}</i>}</Link><div className="fa-nav-label">Academy</div><Link className="fa-nav-link" href="/admin/academy?tab=formations">Formation</Link><Link className="fa-nav-link" href="/admin/academy?tab=videos">Bibliothèque vidéo</Link><Link className="fa-nav-link" href="/admin/academy?tab=ateliers">Ateliers & master class</Link></aside>
  <main className="fa-main fa-admin-messages">
   <div className="fa-top"><div><span className="fa-welcome-kicker" style={{color:'#9b5b3e'}}>SERVICE & RELATION MEMBRES</span><h1 className="fa-title">Messagerie administrative</h1><p className="fa-muted">Échanges directs entre l’équipe FACEAFRICA et les membres de la plateforme.</p></div><Link className="fa-button" href="/admin">Tableau de bord</Link></div>
   {error&&<p className="fa-notice" role="alert">{error}</p>}{notice&&<p className="fa-notice" role="status">{notice}</p>}
   <section className="fa-card fa-admin-search"><form onSubmit={searchUsers}><div className="fa-field"><label htmlFor="admin-user-search">Démarrer ou retrouver une conversation</label><div className="fa-admin-search-row"><input id="admin-user-search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Nom, prénom ou adresse e-mail…" maxLength={120}/><button className="fa-button fa-primary" disabled={searching||!query.trim()}>{searching?'Recherche…':'Rechercher un membre'}</button></div></div></form>
    {results.length>0&&<div className="fa-admin-search-results">{results.map(person=><div key={person.id} className="fa-admin-user-result"><div><strong>{[person.first_name,person.last_name].filter(Boolean).join(' ')||'Membre FACEAFRICA'}</strong><small>{person.email||'E-mail non renseigné'} · {person.role||'Membre'}</small></div><button className="fa-button" disabled={busy} onClick={()=>void openConversation(person)}>Ouvrir l’échange</button></div>)}</div>}
   </section>
   <section className="fa-card fa-admin-members"><div className="fa-top"><div><h2 className="fa-subtitle">Tous les membres</h2><p className="fa-muted">Comptes inscrits sur FACEAFRICA</p></div><span className="fa-pill">{members.length} membres</span></div>
    {members.length===0?<div className="fa-empty">Aucun membre à afficher.</div>:<div className="fa-admin-search-results">{members.filter(person=>person.id!==adminId).map(person=><div key={person.id} className="fa-admin-user-result"><div><strong>{[person.first_name,person.last_name].filter(Boolean).join(' ')||'Membre FACEAFRICA'}</strong><small>{person.email||'E-mail non renseigné'} · {person.role==='model'?'Mannequin':person.role==='advertiser'?'Professionnel':person.role==='admin'?'Administrateur':'Membre'}</small></div><button className="fa-button" type="button" disabled title="La création des conversations sera disponible après activation de la messagerie Supabase">Contacter bientôt</button></div>)}</div>}
   </section>
   <section className="fa-admin-messenger">
    <aside className="fa-card fa-admin-inbox"><div className="fa-top"><h2 className="fa-subtitle">Conversations</h2><span className="fa-pill">{items.length}</span></div>
     {loading?<p className="fa-muted">Chargement…</p>:items.length===0?<div className="fa-empty">Aucun échange administratif pour le moment.</div>:items.map(item=><button key={item.id} className={'fa-admin-thread '+(selected===item.id?'is-selected':'')} onClick={()=>setSelected(item.id)} type="button"><span className="fa-admin-avatar">{item.user_name.slice(0,1).toUpperCase()}</span><span className="fa-admin-thread-copy"><strong>{item.user_name}</strong><small>{item.user_email||item.user_role}</small><small>{new Date(item.last_message_at).toLocaleDateString('fr-FR',{day:'2-digit',month:'short'})}</small></span>{item.unread>0&&<i className="fa-count">{item.unread}</i>}</button>)}
    </aside>
    <section className="fa-card fa-admin-chat">{!active?<div className="fa-chat-empty"><span>✉</span><h2>Un échange direct et confidentiel</h2><p>Recherchez un membre ou sélectionnez une conversation pour écrire au nom de FACEAFRICA.</p></div>:<>
      <header className="fa-admin-chat-header"><div className="fa-admin-avatar">{active.user_name.slice(0,1).toUpperCase()}</div><div><strong>{active.user_name}</strong><small>{active.user_email} · {active.user_role}</small></div></header>
      <div className="fa-admin-chat-messages">{messages.map(message=><article key={message.id} className={'fa-admin-bubble '+(message.sender_user_id===adminId?'is-admin':'')}><p>{message.body}</p><time>{new Date(message.created_at).toLocaleString('fr-FR',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})}</time></article>)}</div>
      <form className="fa-admin-compose" onSubmit={send}><textarea value={draft} onChange={e=>setDraft(e.target.value)} rows={2} maxLength={4000} placeholder="Écrire un message au membre…" aria-label="Votre message" required/><button className="fa-button fa-primary" disabled={busy||!draft.trim()}>{busy?'Envoi…':'Envoyer le message'}</button></form>
     </>}</section>
   </section>
  </main>
 </div></div>;
}
