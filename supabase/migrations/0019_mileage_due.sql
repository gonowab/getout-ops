begin;
set local lock_timeout = '5s';

alter table public.mileage_claims
  drop constraint if exists mileage_claims_status_check,
  add constraint mileage_claims_status_check
    check (status in ('pending', 'due', 'paid', 'rejected'));

commit;
