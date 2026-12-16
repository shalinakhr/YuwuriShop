-- YUWURI SHOP — profil customer + buku alamat
-- Jalankan sekali di Supabase → SQL Editor → New query → Run.
-- Aman diulang (idempotent).

-- 1. Profil customer (semua user yang daftar lewat login.html, bukan cuma admin)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- Admin boleh melihat semua profil (dipakai admin.html kalau nanti dibutuhkan)
drop policy if exists "profiles_select_admin" on public.profiles;
create policy "profiles_select_admin" on public.profiles
  for select using (
    exists (select 1 from public.admin_users a where a.user_id = auth.uid())
  );

-- 2. Buku alamat (satu user bisa punya banyak alamat pengiriman)
create table if not exists public.user_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null default 'Rumah',
  recipient_name text not null,
  phone text not null,
  province text not null,
  city text not null,
  subdistrict text not null,
  postal_code text not null,
  full_address text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_addresses_user_idx on public.user_addresses(user_id);

alter table public.user_addresses enable row level security;

drop policy if exists "addresses_select_own" on public.user_addresses;
create policy "addresses_select_own" on public.user_addresses
  for select using (auth.uid() = user_id);

drop policy if exists "addresses_insert_own" on public.user_addresses;
create policy "addresses_insert_own" on public.user_addresses
  for insert with check (auth.uid() = user_id);

drop policy if exists "addresses_update_own" on public.user_addresses;
create policy "addresses_update_own" on public.user_addresses
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "addresses_delete_own" on public.user_addresses;
create policy "addresses_delete_own" on public.user_addresses
  for delete using (auth.uid() = user_id);

-- 3. Otomatis buat baris profil setiap ada user baru di auth.users
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
