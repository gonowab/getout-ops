begin;

alter table public.expenses
  drop constraint if exists expenses_status_check,
  add constraint expenses_status_check
    check (status in ('pending', 'booked_unpaid', 'paid', 'rejected'));

commit;
