-- Migration 019: পেমেন্ট সুরক্ষা — একই TrxID দুইবার ব্যবহার ঠেকানো + TrxID-এর ধরন যাচাই (সার্ভারে)
-- নতুন পেমেন্ট সেভ হওয়ার আগে: স্পেস বাদ ও বড় হাতের অক্ষর করে নেয়; ৬–৩০ অক্ষর/অঙ্ক না হলে 'invalid trx'; অন্য কোনো (পেন্ডিং/যাচাইকৃত) পেমেন্টে একই TrxID থাকলে 'duplicate trx'।
-- বাতিল (rejected) পেমেন্টের TrxID আবার ব্যবহার করা যায়। পুরোনো ডেটা বদলায় না। Safe to run more than once.
create index if not exists payments_trx_upper_idx on public.payments (upper(trx_id));

create or replace function public.payments_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(new.trx_id), '') <> '' then
    new.trx_id := upper(regexp_replace(new.trx_id, '\s', '', 'g'));
    if new.trx_id !~ '^[A-Z0-9_-]{6,30}$' then raise exception 'invalid trx'; end if;
    perform pg_advisory_xact_lock(hashtext('trx:' || new.trx_id));   -- two simultaneous orders with the same id cannot both pass
    if exists (select 1 from public.payments p
               where upper(p.trx_id) = new.trx_id and p.status in ('pending','verified') and p.id is distinct from new.id) then
      raise exception 'duplicate trx';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists payments_guard_trg on public.payments;
create trigger payments_guard_trg before insert on public.payments
  for each row execute function public.payments_guard();
