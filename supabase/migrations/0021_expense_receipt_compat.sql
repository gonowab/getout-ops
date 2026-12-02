begin;

-- Keep the legacy column available while deployments may still run the older app.
alter table public.expenses add column if not exists receipt bytea;

-- Restore the first attachment for existing code paths that still read expenses.receipt.
update public.expenses e
set receipt = (
  select r.content
  from public.expense_receipts r
  where r.expense_id = e.id
  order by r.created_at, r.id
  limit 1
)
where e.receipt is null
  and exists (select 1 from public.expense_receipts r where r.expense_id = e.id);

commit;
