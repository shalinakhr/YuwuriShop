/**
 * YUWURI — sesi customer & sapaan personal.
 * ------------------------------------------------------------------
 * Dipakai di semua halaman toko. Membaca sesi Supabase, mengambil profil
 * dari tabel `profiles`, lalu menaruh "Halo, <nama depan>" + menu akun
 * di header (desktop & mobile).
 *
 * Data terakhir juga disimpan di localStorage `yuwuri_user` supaya
 * checkout bisa mengisi data diri sebelum query selesai.
 */
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const SUPABASE_URL = 'https://jrsooxmoljjqtgjmkumz.supabase.co';
const SUPABASE_KEY = 'sb_publishable_scpzlZ7fozc6EogEkZTTYA_rsB5cF4M';
const CACHE_KEY = 'yuwuri_user';

const client = createClient(SUPABASE_URL, SUPABASE_KEY);

let sessionUser = null;
let profile = null;
let isAdmin = false;
let readyPromise = null;

const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function firstNameOf(name) {
  const n = String(name || '').trim();
  if (!n) return '';
  return n.split(/\s+/)[0];
}

function readCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    return raw && typeof raw === 'object' ? raw : null;
  } catch (e) {
    return null;
  }
}

function writeCache(data) {
  try {
    if (data) localStorage.setItem(CACHE_KEY, JSON.stringify(data));
    else localStorage.removeItem(CACHE_KEY);
  } catch (e) {}
}

function emit() {
  window.dispatchEvent(new CustomEvent('yuwuri:user', { detail: { user: sessionUser, profile } }));
}

function setAvatar(el) {
  if (!el) return;
  const name = (profile && profile.full_name) || (sessionUser && sessionUser.email) || '';
  el.textContent = (firstNameOf(name) || 'Y').charAt(0).toUpperCase();
}

async function loadProfile(user) {
  let row = null;
  try {
    const { data, error } = await client
      .from('profiles')
      .select('id, email, full_name, phone')
      .eq('id', user.id)
      .maybeSingle();
    if (!error && data) row = data;
  } catch (e) {}
  const meta = (user.user_metadata || {});
  const merged = {
    id: user.id,
    email: (row && row.email) || user.email || '',
    full_name: (row && row.full_name) || meta.full_name || '',
    phone: (row && row.phone) || meta.phone || ''
  };
  try {
    const { data: adm } = await client.from('admin_users').select('user_id').eq('user_id', user.id).maybeSingle();
    isAdmin = !!adm;
  } catch (e) { isAdmin = false; }

  // Kalau baris profil belum ada (SQL belum dijalankan), coba buat sendiri.
  if (!row) {
    try {
      await client.from('profiles').insert([{ id: user.id, email: merged.email, full_name: merged.full_name }]);
    } catch (e) {}
  }
  return merged;
}

function menuMarkup() {
  if (!sessionUser) {
    return '<a class="yw-account__btn" href="login.html"><i class="fa-regular fa-user"></i> Masuk</a>';
  }
  const name = firstNameOf(profile && profile.full_name) || 'Kak';
  return `
    <button type="button" class="yw-account__btn" aria-haspopup="true" aria-expanded="false">
      <span class="yw-account__avatar" data-avatar></span>
      <span class="yw-account__hello">Halo, ${esc(name)}</span>
      <i class="fa-solid fa-chevron-down yw-account__caret"></i>
    </button>
    <div class="yw-account__menu" role="menu">
      <p class="yw-account__email">${esc((profile && profile.email) || sessionUser.email || '')}</p>
      <a href="account.html" role="menuitem"><i class="fa-regular fa-address-book"></i> Alamat &amp; Profil</a>
      <a href="cart.html" role="menuitem"><i class="fa-solid fa-bag-shopping"></i> Keranjang</a>
      ${isAdmin ? '<a href="admin.html" role="menuitem"><i class="fa-solid fa-gauge-high"></i> CMS Admin</a>' : ''}
      <button type="button" data-logout role="menuitem"><i class="fa-solid fa-arrow-right-from-bracket"></i> Keluar</button>
    </div>`;
}

function render() {
  // Header desktop
  const actions = document.querySelector('.yw-actions');
  if (actions) {
    let box = actions.querySelector('.yw-account');
    if (!box) {
      const oldIcon = actions.querySelector('a.yw-icon-btn[href="admin.html"]');
      if (oldIcon) oldIcon.remove();
      box = document.createElement('div');
      box.className = 'yw-account';
      actions.insertBefore(box, actions.querySelector('.yw-cart-link') || null);
    }
    box.innerHTML = menuMarkup();
    setAvatar(box.querySelector('[data-avatar]'));

    const btn = box.querySelector('.yw-account__btn');
    const menu = box.querySelector('.yw-account__menu');
    if (btn && menu) {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = box.classList.toggle('is-open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      document.addEventListener('click', () => {
        box.classList.remove('is-open');
        btn.setAttribute('aria-expanded', 'false');
      });
    }
  }

  // Menu mobile
  const mobileNav = document.querySelector('.yw-mobile__nav');
  if (mobileNav) {
    mobileNav.querySelectorAll('a[href="admin.html"]').forEach((a) => a.remove());
  }
  if (mobileNav && !mobileNav.querySelector('[data-account-link]')) {
    const frag = document.createElement('div');
    frag.className = 'yw-mobile__account';
    if (sessionUser) {
      const name = firstNameOf(profile && profile.full_name) || 'Kak';
      frag.innerHTML = `
        <p class="yw-mobile__hello">Halo, ${esc(name)}</p>
        <a href="account.html" data-account-link>Alamat &amp; Profil</a>
        <a href="login.html" data-logout>Keluar</a>`;
    } else {
      frag.innerHTML = '<a href="login.html" data-account-link>Masuk / Daftar</a>';
    }
    mobileNav.appendChild(frag);
  }

  document.querySelectorAll('[data-logout]').forEach((el) => {
    el.addEventListener('click', async (e) => {
      e.preventDefault();
      try { await client.auth.signOut(); } catch (err) {}
      writeCache(null);
      location.href = 'index.html';
    });
  });
}

async function init() {
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    try {
      const { data: { session } } = await client.auth.getSession();
      sessionUser = session ? session.user : null;
    } catch (e) {
      sessionUser = null;
    }
    if (sessionUser) {
      profile = await loadProfile(sessionUser);
      writeCache({
        id: profile.id,
        email: profile.email,
        full_name: profile.full_name,
        phone: profile.phone,
        first_name: firstNameOf(profile.full_name)
      });
    } else {
      profile = null;
      writeCache(null);
    }
    render();
    emit();
    return { user: sessionUser, profile };
  })();
  return readyPromise;
}

client.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') {
    sessionUser = null;
    profile = null;
    writeCache(null);
    readyPromise = null;
    render();
    emit();
  } else if (event === 'SIGNED_IN') {
    readyPromise = null;
    init();
  }
});

window.YuwuriUser = {
  client,
  ready: init,
  getUser: () => sessionUser,
  getProfile: () => profile,
  getCached: readCache,
  firstName: () => firstNameOf(profile && profile.full_name),
  reload: async () => { readyPromise = null; return init(); }
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
