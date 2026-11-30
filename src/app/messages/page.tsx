'use client';

import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { createSupabaseBrowserClient } from '@/lib/supabase-browser';

type Conversation = { id:string; status:'pending'|'active'|'declined'|'blocked'; created_by:string; last_message_at:string; other_id:string; other_name:string; other_role:string };
type Message = { id:string; conversation_id:string; sender_user_id:string; body:string; created_at:string };
type ParticipantConversation = { id:string; status:'pending'|'active'|'declined'|'blocked'; created_by:string; last_message_at:string };
type ParticipantRow = { conversation_id:string; conversations:ParticipantConversation|ParticipantConversation[]|null };
type ContactRow = { conversation_id:string; user_id:string; first_name:string|null; last_name:string|null; role:string|null };

export default function MessagesPage(){
 const client=createSupabaseBrowserClient();
 const [uid,setUid]=useState('');
 const [items,setItems]=useState<Conversation[]>([]);
 const [selected,setSelected]=useState('');
 const [messages,setMessages]=useState<Message[]>([]);
 const [draft,setDraft]=useState('');
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [modelTarget,setModelTarget]=useState('');
 const [requestText,setRequestText]=useState('Bonjour, je souhaite échanger avec vous au sujet d’un projet professionnel.');
 const active=items.find(item=>item.id===selected)||null;
 const pendingIncoming=useMemo(()=>items.filter(item=>item.status==='pending'&&item.created_by!==uid).length,[items,uid]);

 const load=useCallback(async()=>{
  if(!client){setError('Service de messagerie indisponible.');setLoading(false);return;}
  const {data:{user}}=await client.auth.getUser();
  if(!user){window.location.assign('/connexion?next=%2Fmessages');return;}
  setUid(user.id);
  const {data:links,error:linkError}=await client.from('conversation_participants').select('conversation_id,conversations(id,status,created_by,last_message_at)').eq('user_id',user.id);
  if(linkError){setError('La messagerie est en cours de configuration. Réessayez après son activation.');setLoading(false);return;}
  const participantRows=(links||[]) as ParticipantRow[];
  const ids=participantRows.map(row=>row.conversation_id);
  if(!ids.length){setItems([]);setLoading(false);return;}
  const {data:contacts}=await client.rpc('get_conversation_contacts',{p_conversation_ids:ids});
  const contactRows=(contacts||[]) as ContactRow[];
  const next=participantRows.map(row=>{
   const other=contactRows.find(person=>person.conversation_id===row.conversation_id);
   const conversation=Array.isArray(row.conversations)?row.conversations[0]:row.conversations;
   return conversation?{...conversation,other_id:other?.user_id||'',other_name:[other?.first_name,other?.last_name].filter((name):name is string=>Boolean(name)).join(' ')||'Membre FACEAFRICA',other_role:other?.role||'professional'}:null;
  }).filter((item):item is Conversation=>item!==null);
  next.sort((a,b)=>new Date(b.last_message_at).getTime()-new Date(a.last_message_at).getTime());
  setItems(next);
  const requested=new URLSearchParams(window.location.search).get('conversation');
  if(requested&&next.some(c=>c.id===requested))setSelected(requested);
  else if(!selected&&next.length)setSelected(next[0].id);
  setLoading(false);
 },[client,selected]);

 const loadMessages=useCallback(async(id:string)=>{
  if(!client||!id)return;
  const {data,error:messageError}=await client.from('messages').select('id,conversation_id,sender_user_id,body,created_at').eq('conversation_id',id).order('created_at',{ascending:true}).limit(200);
  if(messageError){setError('Impossible de charger cette conversation.');return;}
  setMessages((data||[]) as Message[]);
  await client.from('conversation_participants').update({last_read_at:new Date().toISOString()}).eq('conversation_id',id).eq('user_id',uid);
 },[client,uid]);

 useEffect(()=>{setModelTarget(new URLSearchParams(window.location.search).get('model')||'');void load();},[load]);
 useEffect(()=>{if(selected)void loadMessages(selected);else setMessages([]);},[selected,loadMessages]);
 useEffect(()=>{
  if(!client||!selected)return;
  const channel=client.channel('faceafrica-messages-'+selected).on('postgres_changes',{event:'INSERT',schema:'public',table:'messages',filter:'conversation_id=eq.'+selected},payload=>{
   const incoming=payload.new as Message;
   setMessages(old=>old.some(m=>m.id===incoming.id)?old:[...old,incoming]);
   if(incoming.sender_user_id!==uid)void client.from('conversation_participants').update({last_read_at:new Date().toISOString()}).eq('conversation_id',selected).eq('user_id',uid);
  }).subscribe();
  return()=>{void client.removeChannel(channel);};
 },[client,selected,uid]);

 async function startContact(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!client||!modelTarget||!requestText.trim())return;setBusy(true);setError('');
  const {data,error:startError}=await client.rpc('create_contact_request_for_model',{p_model_profile_id:modelTarget,p_message:requestText.trim()});
  setBusy(false);if(startError){setError(startError.message.includes('existing conversation')?'Une conversation existe déjà avec ce mannequin. Consultez votre boîte de réception.':'Impossible d’envoyer la demande. Connectez-vous et réessayez.');return;}
  window.location.assign('/messages?conversation='+encodeURIComponent(data));
 }
 async function send(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!client||!active||!draft.trim())return;
  if(active.status!=='active'){setError('Acceptez la demande de contact avant de répondre.');return;}
  setBusy(true);setError('');
  const {data:{user}}=await client.auth.getUser();
  const {data,error:sendError}=await client.from('messages').insert({conversation_id:active.id,sender_user_id:user?.id,body:draft.trim()}).select('id,conversation_id,sender_user_id,body,created_at').single();
  setBusy(false);
  if(sendError){setError('Message non envoyé. Vérifiez votre connexion et réessayez.');return;}
  setMessages(old=>[...old,data as Message]);setDraft('');
 }
 async function respond(accept:boolean){
  if(!client||!active)return;setBusy(true);setError('');
  const {error:responseError}=await client.rpc('respond_to_contact_request',{p_conversation_id:active.id,p_accept:accept});
  setBusy(false);if(responseError){setError('Impossible de traiter cette demande.');return;}
  setNotice(accept?'Demande acceptée. Vous pouvez maintenant échanger.':'Demande refusée.');await load();
 }
 return <main className="wrap fa-messages-page" id="contenu-principal">
  <div className="fa-messages-heading"><div><span className="eyebrow">ESPACE PRIVÉ · FACEAFRICA</span><h1>Messages</h1><p className="muted">Vos échanges professionnels, au même endroit.</p></div><div className="fa-notification-actions"><Link className="button" href="/notifications">Notifications ↗</Link><Link className="button" href="/espace">Mon espace</Link></div></div>
  {error&&<p className="fa-message-alert" role="alert">{error}</p>}{notice&&<p className="fa-message-notice" role="status">{notice}</p>}
  {modelTarget&&<form className="fa-new-contact" onSubmit={startContact}><span className="eyebrow">NOUVELLE DEMANDE PROFESSIONNELLE</span><h2>Contacter ce mannequin</h2><p>Présentez-vous et expliquez brièvement votre projet. Le mannequin pourra accepter ou refuser la demande avant le début de la conversation.</p><textarea value={requestText} onChange={e=>setRequestText(e.target.value)} rows={4} maxLength={4000} required aria-label="Votre message de contact"/><button className="button primary" disabled={busy||!requestText.trim()}>{busy?'Envoi…':'Envoyer une demande de contact'}</button></form>}
  <section className="fa-messenger">
   <aside className="fa-inbox"><div className="fa-inbox-title"><h2>Boîte de réception</h2>{pendingIncoming>0&&<span className="fa-unread-count">{pendingIncoming}</span>}</div>
    {loading?<p className="muted">Chargement des conversations…</p>:items.length===0?<div className="fa-empty-inbox"><span>✉</span><strong>Votre boîte est prête</strong><p>Les demandes de contact des photographes, marques et professionnels apparaîtront ici.</p></div>:items.map(item=><button key={item.id} type="button" className={'fa-conversation-item '+(selected===item.id?'is-selected':'')} onClick={()=>setSelected(item.id)}><span className="fa-conversation-avatar">{item.other_name.slice(0,1).toUpperCase()}</span><span className="fa-conversation-meta"><strong>{item.other_name}</strong><small>{item.other_role==='model'?'Mannequin':item.other_role==='photographer'?'Photographe':'Professionnel'}</small><small>{item.status==='pending'?(item.created_by===uid?'Demande envoyée':'Nouvelle demande de contact'):item.status==='active'?'Conversation active':item.status==='declined'?'Demande refusée':'Conversation indisponible'}</small></span><span className="fa-conversation-time">{new Date(item.last_message_at).toLocaleDateString('fr-FR',{day:'2-digit',month:'short'})}</span></button>)}
   </aside>
   <section className="fa-chat-panel">
    {!active?<div className="fa-chat-empty"><span>✦</span><h2>Faites grandir vos collaborations</h2><p>Sélectionnez une conversation pour commencer.</p></div>:<>
     <header className="fa-chat-header"><span className="fa-conversation-avatar">{active.other_name.slice(0,1).toUpperCase()}</span><div><strong>{active.other_name}</strong><small>{active.status==='active'?'Échange privé FACEAFRICA':active.created_by===uid?'Demande en attente de réponse':'Vous a contacté(e)'}</small></div></header>
     {active.status==='pending'&&active.created_by!==uid&&<div className="fa-contact-request"><strong>Cette personne souhaite entrer en contact avec vous.</strong><p>Vous pouvez accepter la demande pour poursuivre la conversation, ou la refuser.</p><div><button className="button primary" disabled={busy} onClick={()=>void respond(true)}>Accepter la demande</button><button className="button" disabled={busy} onClick={()=>void respond(false)}>Refuser</button></div></div>}
     <div className="fa-chat-messages">{messages.map(message=><article key={message.id} className={'fa-chat-bubble '+(message.sender_user_id===uid?'is-mine':'')}><p>{message.body}</p><time>{new Date(message.created_at).toLocaleString('fr-FR',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})}</time></article>)}</div>
     {active.status==='active'?<form className="fa-chat-compose" onSubmit={send}><textarea value={draft} onChange={e=>setDraft(e.target.value)} maxLength={4000} rows={2} placeholder="Écrire un message professionnel…" aria-label="Votre message" required/><button className="button primary" disabled={busy||!draft.trim()}>{busy?'Envoi…':'Envoyer'}</button></form>:<p className="fa-chat-footnote">{active.status==='pending'?'La conversation sera ouverte après acceptation de la demande.':active.status==='declined'?'Cette demande a été refusée.':'Cette conversation n’est pas disponible.'}</p>}
    </>}
   </section>
  </section>
 </main>;
}
