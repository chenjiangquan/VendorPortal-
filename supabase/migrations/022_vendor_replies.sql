create table public.vendor_replies (
  vendor_id uuid primary key references public.vendors(id) on delete cascade,
  templates jsonb not null default '[]' check (jsonb_typeof(templates) = 'array' and jsonb_array_length(templates) <= 15),
  enabled boolean not null default false,
  message text not null default '' check (length(message) <= 1000 and (not enabled or length(trim(message)) > 0))
);
alter table public.vendor_replies enable row level security;
revoke all on public.vendor_replies from public, anon, authenticated;
grant select, insert, update on public.vendor_replies to service_role;

alter table public.inbox_threads add column last_auto_reply_at timestamptz;

create function public.reply_to_enquiry() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  reply text;
begin
  -- Claim the rolling window atomically without advancing either read cursor.
  update public.inbox_threads t set last_auto_reply_at = now()
    from public.vendor_replies r
    where t.id = new.thread_id and t.vendor_id = r.vendor_id and r.enabled
      and (t.last_auto_reply_at is null or t.last_auto_reply_at <= now() - interval '24 hours')
    returning r.message into reply;
  if found then
    insert into public.inbox_messages(thread_id, sender, body)
      values (new.thread_id, 'vendor', '[Auto-reply] ' || reply);
  end if;
  return new;
end $$;
revoke all on function public.reply_to_enquiry() from public, anon, authenticated;
create trigger inbox_auto_reply after insert on public.inbox_messages
  for each row when (new.sender = 'buyer') execute function public.reply_to_enquiry();
