-- Optional reporting layer only. Firebase remains the system of record.
-- Run once in the authorized Supabase SQL editor; do not apply to production automatically.
begin;
create table if not exists public.flora_daily_sales (
  report_date date primary key,
  orders_created integer not null check (orders_created >= 0),
  completed_paid_orders integer not null check (completed_paid_orders >= 0 and completed_paid_orders <= orders_created),
  cancelled_orders integer not null check (cancelled_orders >= 0 and cancelled_orders <= orders_created),
  refunded_orders integer not null check (refunded_orders >= 0 and refunded_orders <= orders_created),
  gross_paid_sar numeric(16,2) not null check (gross_paid_sar >= 0),
  updated_at timestamptz not null,
  check (completed_paid_orders + cancelled_orders + refunded_orders <= orders_created)
);
alter table public.flora_daily_sales enable row level security;
revoke all on table public.flora_daily_sales from public, anon, authenticated;
grant select, insert, update on table public.flora_daily_sales to service_role;
-- Deliberately no anonymous/authenticated RLS policies or customer-level records.
commit;
