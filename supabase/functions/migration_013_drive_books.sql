-- =====================================================================
-- Classical Academy — migration 013: books/products can live in Google Drive (private, served only via the
-- book-proxy Cloudflare Worker). Run in Supabase SQL Editor after 012. Safe to run again.
--  * books.drive_file_id / products.drive_file_id
--  * books.file_path becomes optional (a book may have EITHER a stored file OR a Drive file)
--  * book_drive_id(kind, id): returns the Drive file id ONLY if the caller may read that book
--    (free published book, a paid product they bought, or staff). Anyone else gets NULL.
-- =====================================================================
alter table public.books add column if not exists drive_file_id text;
alter table public.products add column if not exists drive_file_id text;
alter table public.books alter column file_path drop not null;

create or replace function public.book_drive_id(p_kind text, p_id uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare d text;
begin
  if auth.uid() is null then return null; end if;
  if p_kind = 'book' then
    select b.drive_file_id into d from public.books b
     where b.id = p_id and b.drive_file_id is not null and (b.is_published or public.is_staff());
  elsif p_kind = 'product' then
    select p.drive_file_id into d from public.products p
     where p.id = p_id and p.drive_file_id is not null and (
       public.is_staff()
       or exists (select 1 from public.order_items oi join public.orders o on o.id = oi.order_id
                  where oi.product_id = p.id and o.user_id = auth.uid()
                    and o.status in ('paid','processing','shipped','delivered')));
  end if;
  return d;
end $$;
revoke execute on function public.book_drive_id(text, uuid) from public, anon;
grant execute on function public.book_drive_id(text, uuid) to authenticated;
