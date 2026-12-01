-- FACEAFRICA: private administrative conversations, separate from model/pro messaging.
create table if not exists public.admin_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.user_profiles(id) on delete cascade,
  created_by_admin_id uuid not null references public.user_profiles(id),
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);

create table if not exists public.admin_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.admin_conversations(id) on delete cascade,
  sender_user_id uuid not null references public.user_profiles(id),
  body text not null check (char_length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists admin_conversations_last_message_idx
  on public.admin_conversations(last_message_at desc);
create index if not exists admin_messages_conversation_created_idx
  on public.admin_messages(conversation_id, created_at);
create index if not exists admin_messages_unread_idx
  on public.admin_messages(conversation_id, read_at) where read_at is null;

alter table public.admin_conversations enable row level security;
alter table public.admin_messages enable row level security;

revoke all on public.admin_conversations, public.admin_messages from public, anon, authenticated;
grant select, insert on public.admin_conversations to authenticated;
grant select, insert on public.admin_messages to authenticated;
grant update (read_at) on public.admin_messages to authenticated;

drop policy if exists "Admins and owners read admin conversations" on public.admin_conversations;
create policy "Admins and owners read admin conversations"
on public.admin_conversations for select to authenticated
using (public.is_app_admin() or user_id = auth.uid());

drop policy if exists "Admins create admin conversations" on public.admin_conversations;
create policy "Admins create admin conversations"
on public.admin_conversations for insert to authenticated
with check (public.is_app_admin() and created_by_admin_id = auth.uid());

drop policy if exists "Admins update admin conversations" on public.admin_conversations;
create policy "Admins update admin conversations"
on public.admin_conversations for update to authenticated
using (public.is_app_admin())
with check (public.is_app_admin());

drop policy if exists "Admins and owners read admin messages" on public.admin_messages;
create policy "Admins and owners read admin messages"
on public.admin_messages for select to authenticated
using (
  public.is_app_admin()
  or exists (
    select 1 from public.admin_conversations c
    where c.id = conversation_id and c.user_id = auth.uid()
  )
);

drop policy if exists "Admins and owners send admin messages" on public.admin_messages;
create policy "Admins and owners send admin messages"
on public.admin_messages for insert to authenticated
with check (
  sender_user_id = auth.uid()
  and (
    public.is_app_admin()
    or exists (
      select 1 from public.admin_conversations c
      where c.id = conversation_id and c.user_id = auth.uid()
    )
  )
);

drop policy if exists "Admins and owners mark received messages read" on public.admin_messages;
create policy "Admins and owners mark received messages read"
on public.admin_messages for update to authenticated
using (
  public.is_app_admin()
  or exists (
    select 1 from public.admin_conversations c
    where c.id = conversation_id and c.user_id = auth.uid()
  )
)
with check (
  public.is_app_admin()
  or exists (
    select 1 from public.admin_conversations c
    where c.id = conversation_id and c.user_id = auth.uid()
  )
);

-- Admins may search the public account directory; ordinary members retain existing access rules.
drop policy if exists "Admins can search user profiles" on public.user_profiles;
create policy "Admins can search user profiles"
on public.user_profiles for select to authenticated
using (public.is_app_admin());

create or replace function public.touch_admin_conversation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.admin_conversations
  set last_message_at = new.created_at
  where id = new.conversation_id;

  if new.sender_user_id <> (
    select c.user_id from public.admin_conversations c where c.id = new.conversation_id
  ) then
    insert into public.notifications(recipient_user_id, notification_type, title, body, metadata)
    select c.user_id, 'new_message', 'Nouveau message de FACEAFRICA',
      left(new.body, 180), jsonb_build_object('conversation_id', new.conversation_id)
    from public.admin_conversations c
    where c.id = new.conversation_id;
  end if;

  return new;
end;
$$;

drop trigger if exists admin_messages_after_insert on public.admin_messages;
create trigger admin_messages_after_insert
after insert on public.admin_messages
for each row execute function public.touch_admin_conversation();

revoke all on function public.touch_admin_conversation() from public, anon, authenticated;

