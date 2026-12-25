import { createClient } from 'https://jsdelivr.net';
import { haptic, openSheet, closeSheet } from './ui.js';

const SUPABASE_URL = 'https://yubwryodyittwkqavifn.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_1-z_gZgabBasI0MchYPdvg_DrxDaLu4';
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentUser = null;
let currentFilter = 'for_you';
let currentSearch = '';
let loadedIds = [];
let activeProfileId = null;

// Register Service Worker for GitHub Pages / TWA
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(console.error);
}

// 1. Initialize Session & Realtime Activity Heart
async function init() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    const email = prompt('Sign in to preview — enter your email for a login link:');
    if (email) {
      await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: window.location.href }
      });
      alert('Check your email for the login link!');
    }
    return;
  }

  currentUser = session.user;
  await supabase.rpc('touch_active');
  await loadFeed(true);
  await loadEntitlements();
  subscribeActivityHeart();
}

// 2. Discover Feed (Compact 2-Column Grid)
async function loadFeed(reset = false) {
  const feedEl = document.getElementById('feed');
  if (reset) {
    loadedIds = [];
    feedEl.innerHTML = '<div class="card skeleton"></div>'.repeat(4);
  }

  const { data, error } = await supabase.rpc('get_discover_feed', {
    p_filter: currentFilter,
    p_search: currentSearch || null,
    p_exclude: loadedIds,
    p_limit: 18
  });

  if (error) {
    console.error(error);
    feedEl.innerHTML = `<p style="padding:1rem;color:#6E6A63">Complete your profile setup to see matches.</p>`;
    return;
  }

  if (reset) feedEl.innerHTML = '';
  if (!data || data.length === 0) {
    if (reset) feedEl.innerHTML = `<p style="padding:1rem;color:#6E6A63">No more profiles right now—check back soon!</p>`;
    return;
  }

  data.forEach((p) => {
    loadedIds.push(p.id);
    const card = document.createElement('article');
    card.className = 'card';
    card.dataset.userId = p.id;
    card.innerHTML = `
      <img src="${p.thumb_url}" alt="${p.name}" loading="lazy">
      <button class="round heart-quick" data-quick-like="${p.id}" aria-label="Like ${p.name}">
        <svg class="i"><use href="#i-heart"/></svg>
      </button>
      <div class="card-meta">
        <div class="card-title">
          ${p.is_online ? '<span class="online-dot"></span>' : ''}
          <span>${p.name}, ${p.age ?? ''}</span>
          ${p.is_verified ? '<svg class="i verified"><use href="#i-check"/></svg>' : ''}
        </div>
        <small>${p.city ?? ''}${p.distance_km ? ` • ${p.distance_km} km` : ''}</small>
      </div>
    `;
    feedEl.appendChild(card);
  });
}

// 3. Expanded Full-Screen Profile View (Tinder + Hinge Hybrid)
async function openProfile(userId) {
  activeProfileId = userId;
  const body = document.getElementById('profile-body');
  body.innerHTML = '<div class="card skeleton" style="height:60vh"></div>';
  openSheet('profile-sheet');

  supabase.rpc('record_view', { target: userId });

  const [{ data: profile }, { data: photos }, { data: prompts }] = await Promise.all([
    supabase.from('profiles').select('id,name,age,city,bio,interests,is_verified').eq('id', userId).single(),
    supabase.from('photos').select('id,url,position').eq('user_id', userId).order('position'),
    supabase.from('prompts').select('id,question,answer,position').eq('user_id', userId).order('position')
  ]);

  if (!profile) return;

  let html = `
    <div class="expanded-hero">
      <img src="${photos?.[0]?.url || ''}" alt="${profile.name}">
      <h2>${profile.name}, ${profile.age ?? ''} ${profile.is_verified ? '<svg class="i verified"><use href="#i-check"/></svg>' : ''}</h2>
      <p>${profile.city ?? ''}</p>
    </div>
  `;

  if (profile.bio) html += `<p class="bio">${profile.bio}</p>`;

  const maxItems = Math.max(prompts?.length || 0, (photos?.length || 1) - 1);
  for (let i = 0; i < maxItems; i++) {
    if (prompts?.[i]) {
      html += `
        <div class="prompt-card">
          <small>${prompts[i].question}</small>
          <h3>${prompts[i].answer}</h3>
          <button class="round" data-prompt-like="${prompts[i].id}" aria-label="Like prompt">
            <svg class="i"><use href="#i-heart"/></svg>
          </button>
        </div>
      `;
    }
    if (photos?.[i + 1]) {
      html += `<img class="extra-photo" src="${photos[i + 1].url}" loading="lazy" alt="">`;
    }
  }

  body.innerHTML = html;
}

// 4. Likes, Passes & Match Overlay
async function sendLike(targetId, { kind = 'like', photoId = null, promptId = null } = {}) {
  haptic();
  const { error } = await supabase.from('likes').insert({
    liker_id: currentUser.id,
    liked_id: targetId,
    kind,
    photo_id: photoId,
    prompt_id: promptId
  });

  if (error) {
    alert(error.message);
    return;
  }

  document.querySelector(`.card[data-user-id="${targetId}"]`)?.remove();
  if (activeProfileId === targetId) closeSheet(document.getElementById('profile-sheet'));

  const [a, b] = [currentUser.id, targetId].sort();
  const { data: match } = await supabase.from('matches').select('id').eq('user_a', a).eq('user_b', b).maybeSingle();
  if (match) {
    document.getElementById('match-text').textContent = 'You both liked each other!';
    document.getElementById('match-overlay').hidden = false;
  }
}

async function sendPass(targetId) {
  haptic();
  await supabase.from('passes').insert({ user_id: currentUser.id, passed_id: targetId });
  document.querySelector(`.card[data-user-id="${targetId}"]`)?.remove();
  if (activeProfileId === targetId) closeSheet(document.getElementById('profile-sheet'));
}

// 5. Silent Instagram-Style Activity Heart (Realtime)
function subscribeActivityHeart() {
  const dot = document.getElementById('activity-dot');

  const checkUnread = async () => {
    const { count } = await supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', currentUser.id)
      .is('read_at', null);
    dot.hidden = !count || count === 0;
  };

  checkUnread();

  supabase
    .channel('activity-heart')
    .on('postgres_changes', {
      event: 'INSERT',
      schema: 'public',
      table: 'notifications',
      filter: `user_id=eq.${currentUser.id}`
    }, () => {
      dot.hidden = false;
    })
    .subscribe();
}

async function loadActivityList() {
  const list = document.getElementById('activity-list');
  const { data } = await supabase
    .from('notifications')
    .select('id,type,created_at')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: false })
    .limit(20);

  list.innerHTML = (data || []).map((n) => `
    <li>
      ${n.type === 'like' ? 'Someone liked your profile' : n.type === 'view' ? 'Someone viewed your profile' : 'New mutual match!'}
      <small>${new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
    </li>
  `).join('') || '<li>No recent activity yet.</li>';

  await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', currentUser.id).is('read_at', null);
  document.getElementById('activity-dot').hidden = true;
}

// 6. Likes Preview & Entitlements
async function loadEntitlements() {
  const { data } = await supabase.from('entitlements').select('roses,boosts').eq('user_id', currentUser.id).single();
  if (data) {
    document.getElementById('roses').textContent = data.roses;
    document.getElementById('boosts').textContent = data.boosts;
  }
}

async function loadLikesPreview() {
  const grid = document.getElementById('likes-grid');
  const { data } = await supabase.rpc('get_likes_preview');
  grid.innerHTML = (data || []).map((item) => `
    <article class="card blurred">
      <img src="${item.blur_data || ''}" alt="">
      <div class="card-meta"><span>${item.age ?? '?'} ${item.is_rose ? '🌹' : ''}</span></div>
    </article>
  `).join('') || '<p style="padding:1rem;color:#6E6A63">No pending likes yet.</p>';
}

// 7. Wire UI Events
document.getElementById('pills').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-filter]');
  if (!btn) return;
  document.querySelectorAll('#pills button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  btn.setAttribute('aria-pressed', 'true');
  currentFilter = btn.dataset.filter;
  loadFeed(true);
});

let searchTimer;
document.getElementById('search').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    currentSearch = e.target.value;
    loadFeed(true);
  }, 350);
});

document.getElementById('feed').addEventListener('click', (e) => {
  const quickLike = e.target.closest('[data-quick-like]');
  if (quickLike) {
    e.stopPropagation();
    sendLike(quickLike.dataset.quickLike);
    return;
  }
  const card = e.target.closest('.card[data-user-id]');
  if (card) openProfile(card.dataset.userId);
});

document.getElementById('like-btn').addEventListener('click', () => activeProfileId && sendLike(activeProfileId));
document.getElementById('pass-btn').addEventListener('click', () => activeProfileId && sendPass(activeProfileId));
document.getElementById('activity-btn').addEventListener('click', loadActivityList);
document.querySelector('[data-tab="likes"]').addEventListener('click', loadLikesPreview);

document.getElementById('boost-btn').addEventListener('click', async () => {
  const { data, error } = await supabase.rpc('activate_boost');
  if (error) return alert(error.message);
  document.getElementById('boost-label').textContent = 'Boost Active!';
  loadEntitlements();
});

document.getElementById('match-chat').addEventListener('click', () => {
  document.getElementById('match-overlay').hidden = true;
document.querySelector('[data-tab="matches"]').click();
});
init();
