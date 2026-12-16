-- YUWURI SHOP — pembuatan order + penguncian stok atomik (anti race condition)
-- Jalankan di Supabase SQL Editor.
--
-- Masalah: dua pembeli bisa checkout produk terakhir (stok 1) di waktu yang sama.
-- Solusi: stok dikurangi DI DALAM satu transaksi database saat order dibuat.
-- Baris produk dikunci (UPDATE ... WHERE stock >= qty), jadi pembeli kedua
-- mendapat error "Stok habis" dan tidak ada order/uang ganda untuk stok yang sama.

create or replace function public.create_order_atomic(p_order jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_id bigint;
  v_qty integer;
  v_updated integer;
  v_name text;
begin
  if p_order is null
     or p_order->'items' is null
     or jsonb_typeof(p_order->'items') <> 'array'
     or jsonb_array_length(p_order->'items') = 0 then
    raise exception 'Keranjang kosong.' using errcode = 'P0001';
  end if;

  -- Kunci & kurangi stok tiap produk secara atomik.
  -- Jika salah satu produk stoknya kurang, seluruh transaksi dibatalkan.
  for v_item in select value from jsonb_array_elements(p_order->'items') loop
    v_id := nullif(v_item->>'id', '')::bigint;
    v_qty := greatest(1, coalesce(nullif(v_item->>'quantity', '')::int, 1));
    if v_id is null then
      continue;
    end if;

    update public.products
       set stock = stock - v_qty
     where id = v_id
       and stock >= v_qty;

    get diagnostics v_updated = row_count;

    if v_updated = 0 then
      select name into v_name from public.products where id = v_id;
      raise exception 'Stok habis untuk produk "%". Silakan kurangi jumlahnya atau pilih produk lain.',
        coalesce(v_name, 'produk')
        using errcode = 'P0001';
    end if;
  end loop;

  insert into public.orders (
    order_code, buyer_name, buyer_phone, buyer_email,
    shipping_address, shipping_method, shipping_cost, notes,
    items, subtotal, total_amount, payment_method, status, resi
  ) values (
    p_order->>'order_code',
    p_order->>'buyer_name',
    p_order->>'buyer_phone',
    p_order->>'buyer_email',
    p_order->>'shipping_address',
    p_order->>'shipping_method',
    nullif(p_order->>'shipping_cost', '')::numeric,
    p_order->>'notes',
    p_order->'items',
    p_order->>'subtotal',
    p_order->>'total_amount',
    coalesce(p_order->>'payment_method', 'qris'),
    coalesce(p_order->>'status', 'Menunggu Pembayaran'),
    coalesce(p_order->>'resi', '')
  );

  return jsonb_build_object('status', 'ok', 'order_code', p_order->>'order_code');
end;
$$;

revoke all on function public.create_order_atomic(jsonb) from public;
grant execute on function public.create_order_atomic(jsonb) to anon, authenticated;
