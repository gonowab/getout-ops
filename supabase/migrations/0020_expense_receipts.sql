begin;

create table public.expense_receipts (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.expenses(id) on delete cascade,
  file_name text not null,
  content_type text not null check (content_type in ('application/pdf', 'image/jpeg')),
  content bytea not null check (octet_length(content) between 4 and 4000000),
  created_at timestamptz not null default now()
);

create index expense_receipts_expense_id_idx on public.expense_receipts (expense_id, created_at, id);
alter table public.expense_receipts enable row level security;
revoke all on public.expense_receipts from anon, authenticated;

insert into public.expense_receipts (expense_id, file_name, content_type, content)
select id,
  case when substring(receipt from 1 for 5) = convert_to('%PDF-', 'UTF8') then 'kvitto.pdf' else 'kvitto.jpg' end,
  case when substring(receipt from 1 for 5) = convert_to('%PDF-', 'UTF8') then 'application/pdf' else 'image/jpeg' end,
  receipt
from public.expenses;

alter table public.expenses drop column receipt;

commit;
