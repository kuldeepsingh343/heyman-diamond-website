-- Migration: Add stock_quantity tracking to diamonds_inventory
alter table public.diamonds_inventory
  add column if not exists stock_quantity integer not null default 1;

alter table public.diamonds_inventory
  drop constraint if exists chk_diamonds_inventory_stock_quantity,
  add constraint chk_diamonds_inventory_stock_quantity check (stock_quantity >= 0);
