-- FACEAFRICA: private contact requests, conversations, messages and event notifications.
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','active','declined','blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);
create table if not exists public.conversation_participants (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_read_at timestamptz,
  primary key (conversation_id,user_id)
);
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists messages_conversation_created_idx on public.messages(conversation_id,created_at desc);
create index if not exists conversations_last_message_idx on public.conversations(last_message_at desc);
alter table public.conversations enable row level security;
alter table public.conversation_participants enable row level security;
alter table public.messages enable row level security;
create or replace function public.is_conversation_participant(p_conversation_id uuid,p_user_id uuid)
returns boolean language sql stable security definer set search_path=public,auth
as $$ select exists(select 1 from public.conversation_participants p where p.conversation_id=p_conversation_id and p.user_id=p_user_id); $;
revoke all on function public.is_conversation_participant(uuid,uuid) from public;
grant execute on function public.is_conversation_participant(uuid,uuid) to authenticated;
drop policy if exists "participants read conversations" on public.conversations;
create policy "participants read conversations" on public.conversations for select to authenticated
using (public.is_conversation_participant(id,auth.uid()));
drop policy if exists "participants read participant list" on public.conversation_participants;
create policy "participants read participant list" on public.conversation_participants for select to authenticated
using (public.is_conversation_participant(conversation_id,auth.uid()));
drop policy if exists "participants update own read marker" on public.conversation_participants;
create policy "participants update own read marker" on public.conversation_participants for update to authenticated
using (user_id=auth.uid()) with check (user_id=auth.uid());
drop policy if exists "participants read messages" on public.messages;
create policy "participants read messages" on public.messages for select to authenticated
using (public.is_conversation_participant(messages.conversation_id,auth.uid()));
drop policy if exists "active participants send messages" on public.messages;
create policy "active participants send messages" on public.messages for insert to authenticated
with check (sender_user_id=auth.uid() and exists (
  select 1 from public.conversations c join public.conversation_participants p on p.conversation_id=c.id
  where c.id=messages.conversation_id and c.status='active' and p.user_id=auth.uid()
));
create or replace function public.get_conversation_contacts(p_conversation_ids uuid[])
returns table(conversation_id uuid,user_id uuid,first_name text,last_name text,role text)
language sql stable security definer set search_path=public,auth
as $$
  select p.conversation_id,u.id,u.first_name,u.last_name,u.role::text
  from public.conversation_participants p
  join public.user_profiles u on u.id=p.user_id
  where p.conversation_id=any(p_conversation_ids)
    and p.user_id<>auth.uid()
    and public.is_conversation_participant(p.conversation_id,auth.uid());
$$;
revoke all on function public.get_conversation_contacts(uuid[]) from public;
grant execute on function public.get_conversation_contacts(uuid[]) to authenticated;
create or replace function public.create_contact_request(p_recipient_user_id uuid,p_message text)
returns uuid language plpgsql security definer set search_path=public,auth
as $$
declare v_conversation_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_recipient_user_id is null or p_recipient_user_id=auth.uid() then raise exception 'Invalid recipient'; end if;
  if length(trim(coalesce(p_message,''))) not between 1 and 4000 then raise exception 'Message must contain 1 to 4000 characters'; end if;
  if not exists(select 1 from public.user_profiles where id=p_recipient_user_id) then raise exception 'Recipient not found'; end if;
  if exists (
    select 1 from public.conversation_participants a
    join public.conversation_participants b on b.conversation_id=a.conversation_id
    join public.conversations c on c.id=a.conversation_id
    where a.user_id=auth.uid() and b.user_id=p_recipient_user_id and c.status in ('pending','active')
  ) then raise exception 'An existing conversation already exists'; end if;
  insert into public.conversations(created_by,status) values(auth.uid(),'pending') returning id into v_conversation_id;
  insert into public.conversation_participants(conversation_id,user_id) values
    (v_conversation_id,auth.uid()),(v_conversation_id,p_recipient_user_id);
  insert into public.messages(conversation_id,sender_user_id,body)
    values(v_conversation_id,auth.uid(),trim(p_message));
  return v_conversation_id;
end; $$;
revoke all on function public.create_contact_request(uuid,text) from public;
grant execute on function public.create_contact_request(uuid,text) to authenticated;
create or replace function public.create_contact_request_for_model(p_model_profile_id uuid,p_message text)
returns uuid language plpgsql security definer set search_path=public,auth
as $$
declare v_recipient uuid; v_conversation_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if length(trim(coalesce(p_message,''))) not between 1 and 4000 then raise exception 'Message must contain 1 to 4000 characters'; end if;
  select user_id into v_recipient from public.model_profiles where id=p_model_profile_id and status='published';
  if v_recipient is null then raise exception 'This model profile is not available for contact'; end if;
  if v_recipient=auth.uid() then raise exception 'You cannot contact your own profile'; end if;
  if exists (
    select 1 from public.conversation_participants a
    join public.conversation_participants b on b.conversation_id=a.conversation_id
    join public.conversations c on c.id=a.conversation_id
    where a.user_id=auth.uid() and b.user_id=v_recipient and c.status in ('pending','active')
  ) then raise exception 'An existing conversation already exists'; end if;
  insert into public.conversations(created_by,status) values(auth.uid(),'pending') returning id into v_conversation_id;
  insert into public.conversation_participants(conversation_id,user_id) values
    (v_conversation_id,auth.uid()),(v_conversation_id,v_recipient);
  insert into public.messages(conversation_id,sender_user_id,body)
    values(v_conversation_id,auth.uid(),trim(p_message));
  return v_conversation_id;
end; $;
revoke all on function public.create_contact_request_for_model(uuid,text) from public;
grant execute on function public.create_contact_request_for_model(uuid,text) to authenticated;
create or replace function public.respond_to_contact_request(p_conversation_id uuid,p_accept boolean)
returns void language plpgsql security definer set search_path=public,auth
as $$
declare v_creator uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select c.created_by into v_creator from public.conversations c
  join public.conversation_participants p on p.conversation_id=c.id
  where c.id=p_conversation_id and p.user_id=auth.uid() and c.status='pending';
  if v_creator is null or v_creator=auth.uid() then raise exception 'Request cannot be answered by this account'; end if;
  update public.conversations set status=case when p_accept then 'active' else 'declined' end,updated_at=now()
  where id=p_conversation_id;
end; $$;
revoke all on function public.respond_to_contact_request(uuid,boolean) from public;
grant execute on function public.respond_to_contact_request(uuid,boolean) to authenticated;
create or replace function public.update_casting_application_status(p_application_id uuid,p_status public.application_status,p_note text default null)
returns void language plpgsql security definer set search_path=public,auth
as $$
declare v_allowed boolean;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_status not in ('under_review','shortlisted','selected','rejected') then raise exception 'Invalid application status'; end if;
  select (public.is_app_admin() or exists(
    select 1 from public.casting_applications ca
    join public.castings c on c.id=ca.casting_id
    join public.advertisers a on a.id=c.advertiser_id
    where ca.id=p_application_id and a.user_id=auth.uid()
  )) into v_allowed;
  if not coalesce(v_allowed,false) then raise exception 'Not allowed to update this application'; end if;
  update public.casting_applications set status=p_status,note=nullif(trim(coalesce(p_note,'')),'')
  where id=p_application_id;
  if not found then raise exception 'Application not found'; end if;
end; $$;
revoke all on function public.update_casting_application_status(uuid,public.application_status,text) from public;
grant execute on function public.update_casting_application_status(uuid,public.application_status,text) to authenticated;
create or replace function public.notify_message_recipient()
returns trigger language plpgsql security definer set search_path=public,auth
as $$
declare v_recipient uuid;
begin
  update public.conversations set last_message_at=new.created_at,updated_at=now() where id=new.conversation_id;
  select p.user_id into v_recipient from public.conversation_participants p
  where p.conversation_id=new.conversation_id and p.user_id<>new.sender_user_id limit 1;
  if v_recipient is not null then
    insert into public.notifications(recipient_user_id,notification_type,title,body,metadata)
    values(v_recipient,'new_message','Nouveau message','Vous avez reçu un nouveau message sur FACEAFRICA.',jsonb_build_object('conversation_id',new.conversation_id,'message_id',new.id));
  end if;
  return new;
end; $$;
drop trigger if exists messages_notify_recipient on public.messages;
create trigger messages_notify_recipient after insert on public.messages for each row execute function public.notify_message_recipient();
create or replace function public.notify_contact_request_response()
returns trigger language plpgsql security definer set search_path=public,auth
as $$
begin
  if old.status='pending' and new.status in ('active','declined') then
    insert into public.notifications(recipient_user_id,notification_type,title,body,metadata)
    values(new.created_by,'contact_response',
      case when new.status='active' then 'Demande de contact acceptée' else 'Demande de contact refusée' end,
      case when new.status='active' then 'Votre demande de contact a été acceptée.' else 'Votre demande de contact n’a pas été acceptée.' end,
      jsonb_build_object('conversation_id',new.id,'status',new.status));
  end if;
  return new;
end; $$;
drop trigger if exists conversations_notify_response on public.conversations;
create trigger conversations_notify_response after update of status on public.conversations for each row execute function public.notify_contact_request_response();
create or replace function public.notify_application_status_change()
returns trigger language plpgsql security definer set search_path=public,auth
as $$
declare v_model_user uuid; v_title text; v_body text;
begin
  if old.status is distinct from new.status then
    select user_id into v_model_user from public.model_profiles where id=new.model_profile_id;
    v_title := case new.status::text
      when 'under_review' then 'Candidature en cours d’étude'
      when 'shortlisted' then 'Vous êtes présélectionné(e)'
      when 'selected' then 'Vous êtes sélectionné(e) !'
      when 'rejected' then 'Mise à jour de votre candidature'
      else 'Mise à jour de votre candidature' end;
    v_body := case new.status::text
      when 'under_review' then 'Votre candidature est en cours d’étude.'
      when 'shortlisted' then 'Votre profil a été présélectionné pour ce casting.'
      when 'selected' then 'Félicitations, vous avez été sélectionné(e) pour ce casting.'
      when 'rejected' then 'Votre candidature n’a pas été retenue pour ce casting.'
      else 'Le statut de votre candidature a été mis à jour.' end;
    if v_model_user is not null then
      insert into public.notifications(recipient_user_id,notification_type,title,body,metadata)
      values(v_model_user,'application_status',v_title,v_body,jsonb_build_object('application_id',new.id,'casting_id',new.casting_id,'status',new.status::text));
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists casting_application_status_notify on public.casting_applications;
create trigger casting_application_status_notify after update of status on public.casting_applications
for each row execute function public.notify_application_status_change();

-- Enable Supabase Realtime for inbox updates and notification badges.
do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='messages') then
      alter publication supabase_realtime add table public.messages;
    end if;
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notifications') then
      alter publication supabase_realtime add table public.notifications;
    end if;
  end if;
end $$;
