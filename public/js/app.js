const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const state = {
  conference: null,
  stats: null,
  speakers: [],
  chairs: [],
  sessions: [],
  events: [],
  alerts: [],
  papers: [],
  registrations: [],
  chairToken: sessionStorage.getItem('icast_chair_token') || '',
  adminTab: 'papers',
  schedDay: 'All',
  schedTrack: 'All',
  spkTrack: 'All',
  spkRole: 'All',
  spkDay: 'All',
  spkSort: 'featured',
  spkQuery: '',
  dirAxis: 'all',
  dirTopic: 'All',
  dirCity: 'All',
  dirMonth: 'All',
  dirQuery: '',
  paperStatusFilter: 'All'
};

const VIEWS = ['home', 'directory', 'conference', 'speakers', 'chair', 'call', 'mine', 'submit'];

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;'
  }[c]));
}

function initials(name) {
  return String(name || 'IC')
    .replace(/^(Dr\.|Prof\.|Er\.)\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

function toast(msg, isErr = false) {
  const stack = $('#toast-stack');
  const el = document.createElement('div');
  el.className = `toast${isErr ? ' err' : ''}`;
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateX(24px)';
    el.style.transition = 'all 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 3400);
}

async function api(path, opts = {}) {
  const headers = new Headers(opts.headers || {});
  if (state.chairToken) {
    headers.set('Authorization', `Bearer ${state.chairToken}`);
  }
  if (opts.json !== undefined) {
    headers.set('Content-Type', 'application/json');
    opts.body = JSON.stringify(opts.json);
    delete opts.json;
  }
  const res = await fetch(path, { ...opts, headers });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    if (res.status === 401 && state.chairToken) {
      state.chairToken = '';
      sessionStorage.removeItem('icast_chair_token');
      updateChairLockUI();
    }
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    err.details = data && data.details;
    throw err;
  }
  return data;
}

// Theme Toggle
(function initTheme() {
  const saved = localStorage.getItem('icast_theme');
  if (saved) document.documentElement.setAttribute('data-theme', saved);
  $('#theme-toggle').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('icast_theme', next);
    toast(`Switched to ${next} theme`);
  });
})();

// Scroll Progress & Reveal Animations
window.addEventListener('scroll', () => {
  const doc = document.documentElement;
  const max = doc.scrollHeight - doc.clientHeight;
  const pct = max > 0 ? (doc.scrollTop / max) * 100 : 0;
  $('#scroll-progress').style.width = `${Math.min(100, Math.max(0, pct))}%`;
}, { passive: true });

let revealObserver;
function observeReveals() {
  if (!('IntersectionObserver' in window)) {
    $$('.reveal').forEach((el) => el.classList.add('in'));
    return;
  }
  if (!revealObserver) {
    revealObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          revealObserver.unobserve(entry.target);
        }
      }
    }, { threshold: 0.1 });
  }
  $$('.reveal').forEach((el) => {
    if (!el.classList.contains('in')) revealObserver.observe(el);
  });
}

function animateCounter(el, target) {
  const end = Number(target) || 0;
  const start = 0;
  const duration = 550;
  const t0 = performance.now();
  function step(now) {
    const p = Math.min(1, (now - t0) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = Math.round(start + (end - start) * eased);
    if (p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

// Live Countdown
let countdownTimer;
function startCountdown(deadlineIso) {
  if (countdownTimer) clearInterval(countdownTimer);
  const targetMs = new Date(`${deadlineIso || '2027-03-15'}T23:59:00+05:30`).getTime();
  function tick() {
    const diff = Math.max(0, targetMs - Date.now());
    const d = Math.floor(diff / 864e5);
    const h = Math.floor((diff % 864e5) / 36e5);
    const m = Math.floor((diff % 36e5) / 6e4);
    const s = Math.floor((diff % 6e4) / 1e3);
    $('#cd-d').textContent = String(d);
    $('#cd-h').textContent = String(h).padStart(2, '0');
    $('#cd-m').textContent = String(m).padStart(2, '0');
    $('#cd-s').textContent = String(s).padStart(2, '0');
  }
  tick();
  countdownTimer = setInterval(tick, 1000);
}

// Routing
function route() {
  const hash = (location.hash || '#home').slice(1);
  const v = VIEWS.includes(hash) ? hash : 'home';
  $$('.view').forEach((el) => el.classList.toggle('show', el.id === `v-${v}`));
  $$('nav a[data-v]').forEach((a) => a.classList.toggle('on', a.dataset.v === v));
  $('#nv').classList.remove('open');
  $('#bg').setAttribute('aria-expanded', 'false');
  window.scrollTo(0, 0);

  if (v === 'home') renderHome();
  if (v === 'directory') renderDirectoryView();
  if (v === 'conference') renderConference();
  if (v === 'speakers') renderSpeakersView();
  if (v === 'mine') loadMyPapers();
  if (v === 'chair') renderChairView();
  observeReveals();
}

window.addEventListener('hashchange', route);
$('#bg').addEventListener('click', () => {
  const open = $('#nv').classList.toggle('open');
  $('#bg').setAttribute('aria-expanded', String(open));
});

// Subtle mouse parallax on Kakatiya Gate
const heroGate = $('#hero-gate');
if (heroGate && window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
  document.addEventListener('mousemove', (e) => {
    if (!$('#v-home').classList.contains('show')) return;
    const x = (e.clientX / window.innerWidth - 0.5) * 14;
    const y = (e.clientY / window.innerHeight - 0.5) * 10;
    heroGate.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }, { passive: true });
}

// Subtle pointer 3D tilt on cards
if (window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
  document.addEventListener('mousemove', (e) => {
    const card = e.target.closest('.dir-card, .person-card, .stat-card');
    $$('.dir-card.tilting, .person-card.tilting, .stat-card.tilting').forEach((el) => {
      if (el !== card) {
        el.style.transform = '';
        el.classList.remove('tilting');
      }
    });
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const rx = ((e.clientY - rect.top) / rect.height - 0.5) * -6;
    const ry = ((e.clientX - rect.left) / rect.width - 0.5) * 6;
    card.classList.add('tilting');
    card.style.transform = `perspective(700px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-4px)`;
  }, { passive: true });
}

// Data Loaders
async function loadBootstrapData() {
  const [conference, stats, speakers, chairs, sessions, events] = await Promise.all([
    api('/api/conference'),
    api('/api/stats'),
    api('/api/speakers'),
    api('/api/chairs'),
    api('/api/sessions'),
    api('/api/events')
  ]);
  state.conference = conference;
  state.stats = stats;
  state.speakers = speakers;
  state.chairs = chairs;
  state.sessions = sessions;
  state.events = events;
  applyConferenceBranding();
  populateHomeFinder();
}

function populateHomeFinder() {
  const cities = [...new Set(state.events.map((e) => e.city))].sort();
  const months = [...new Set(state.events.map((e) => e.month))];
  const citySel = $('#hf-city');
  const monthSel = $('#hf-month');
  if (citySel) {
    citySel.innerHTML = `<option value="All">All cities</option>${cities.map((c) => `<option>${esc(c)}</option>`).join('')}`;
  }
  if (monthSel) {
    monthSel.innerHTML = `<option value="All">All months</option>${months.map((m) => `<option>${esc(m)}</option>`).join('')}`;
  }
}

$('#home-finder')?.addEventListener('submit', (e) => {
  e.preventDefault();
  state.dirQuery = $('#hf-q').value.trim();
  state.dirTopic = $('#hf-topic').value;
  state.dirCity = $('#hf-city').value;
  state.dirMonth = $('#hf-month').value;
  state.dirAxis = 'all';
  if ($('#dir-search')) $('#dir-search').value = state.dirQuery;
  location.hash = '#directory';
});

function formatShortDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function applyConferenceBranding() {
  const c = state.conference;
  if (!c) return;
  $('#hero-badge').textContent = `${formatShortDate(c.start_date)}–${formatShortDate(c.end_date)} · ${c.city}`;
  $('#hero-title').textContent = c.subtitle;
  $('#hero-about').textContent = c.about;
  $('#home-email').textContent = c.contact_email;
  $('#footer-venue').textContent = c.venue;
  startCountdown(c.submission_deadline);

  const dateHtml = `
    <div><b>${esc(formatShortDate(c.submission_deadline))}</b><small>Papers due, 11:59 pm IST</small></div>
    <div><b>${esc(formatShortDate(c.decision_date))}</b><small>Decisions sent</small></div>
    <div><b>${esc(formatShortDate(c.final_date))}</b><small>Final version due</small></div>
    <div><b>${esc(formatShortDate(c.start_date))}</b><small>Conference begins</small></div>
  `;
  $('#home-dates').innerHTML = dateHtml;
  $('#call-dates').innerHTML = dateHtml;
}

// Card Builders
function speakerCardHtml(s, idx, compact = false) {
  const delay = (idx % 9) * 0.06;
  return `
    <article class="person-card" style="animation-delay:${delay}s">
      <div class="person-top">
        <div class="avatar" style="background:${esc(s.accent_color || '#a8381f')}">${esc(initials(s.name))}</div>
        <div>
          <span class="badge">${esc(s.role)}</span>
          <h3 style="margin:6px 0 2px;font-size:1.25rem">${esc(s.name)}</h3>
          <div class="person-meta">${esc(s.affiliation)}</div>
        </div>
      </div>
      <div class="talk-title">“${esc(s.talk_title)}”</div>
      ${compact ? '' : `<p style="margin:0;font-size:.94rem;color:var(--mut)">${esc(s.bio)}</p>`}
      <div class="card-foot">
        <span class="badge track">${esc(s.track)}</span>
        <span class="person-meta">${esc(s.session_day)} · ${esc(s.session_time)}</span>
      </div>
      <div class="acts" style="margin-top:4px">
        <button class="btn alt sm" type="button" data-view-speaker="${s.id}">Speaker details</button>
        ${state.chairToken && !compact ? `
          <button class="btn alt sm" type="button" data-edit-speaker="${s.id}">Edit</button>
          <button class="btn alt sm danger" type="button" data-del-speaker="${s.id}">Remove</button>
        ` : ''}
      </div>
    </article>
  `;
}

function chairCardHtml(c, idx, showAdminActions = true) {
  const delay = (idx % 9) * 0.06;
  return `
    <article class="person-card" style="animation-delay:${delay}s">
      <div class="person-top">
        <div class="avatar" style="background:#16215b">${esc(initials(c.name))}</div>
        <div>
          <span class="badge">${esc(c.title)}</span>
          <h3 style="margin:6px 0 2px;font-size:1.25rem">${esc(c.name)}</h3>
          <div class="person-meta">${esc(c.affiliation)}</div>
        </div>
      </div>
      <p style="margin:0;font-size:.94rem;color:var(--mut)">${esc(c.bio)}</p>
      <div class="card-foot">
        <span class="badge track">${esc(c.track)}</span>
        <span class="person-meta">${esc(c.email)}</span>
      </div>
      ${state.chairToken && showAdminActions ? `
        <div class="acts" style="margin-top:4px">
          <button class="btn alt sm" type="button" data-edit-chair="${c.id}">Edit</button>
          <button class="btn alt sm danger" type="button" data-del-chair="${c.id}">Remove</button>
        </div>
      ` : ''}
    </article>
  `;
}

// HOME RENDER
function renderHome() {
  if (state.stats) {
    const items = [
      ['Speakers', state.stats.speakers],
      ['Chairs', state.stats.chairs],
      ['Sessions', state.stats.sessions],
      ['Papers Submitted', state.stats.papers],
      ['Attendees Registered', state.stats.registrations]
    ];
    $('#home-stats').innerHTML = items.map(([label, val]) => `
      <div class="stat-card">
        <b data-count="${val}">0</b>
        <span>${esc(label)}</span>
      </div>
    `).join('');
    $$('#home-stats [data-count]').forEach((el) => animateCounter(el, el.dataset.count));
  }

  const featured = state.speakers.slice(0, 3);
  $('#home-speakers').innerHTML = featured.length
    ? featured.map((s, i) => speakerCardHtml(s, i, true)).join('')
    : '<div class="empty">No speakers added yet.</div>';

  const topChairs = state.chairs.slice(0, 3);
  $('#home-chairs').innerHTML = topChairs.length
    ? topChairs.map((c, i) => chairCardHtml(c, i, false)).join('')
    : '<div class="empty">No chairs added yet.</div>';
}

// CONFERENCE VIEW
function renderConference() {
  const c = state.conference;
  if (c) {
    $('#conf-banner').innerHTML = `
      <div>
        <span class="badge">${esc(c.slug.toUpperCase())}</span>
        <h2 style="margin:10px 0 6px">${esc(c.name)} · ${esc(c.city)}</h2>
        <p style="margin:0 0 12px">${esc(c.about)}</p>
        <div class="session-links">
          <span class="chip"><strong>Venue:</strong> ${esc(c.venue)}</span>
          <span class="chip"><strong>Dates:</strong> ${esc(formatShortDate(c.start_date))} – ${esc(formatShortDate(c.end_date))}</span>
          <span class="chip"><strong>Desk:</strong> ${esc(c.contact_email)}</span>
        </div>
      </div>
      <div style="display:grid;gap:10px;align-content:center;border-left:2px dashed var(--line);padding-left:20px">
        <div><strong style="font-size:1.5rem;font-family:'Yatra One',serif;color:var(--brick)">${state.sessions.length}</strong> Program Sessions</div>
        <div><strong style="font-size:1.5rem;font-family:'Yatra One',serif;color:var(--brick)">${state.speakers.length}</strong> Confirmed Speakers</div>
        <div><strong style="font-size:1.5rem;font-family:'Yatra One',serif;color:var(--brick)">${state.chairs.length}</strong> Program &amp; Track Chairs</div>
      </div>
    `;
  }

  const filtered = state.sessions.filter((s) => {
    const dayOk = state.schedDay === 'All' || s.day === state.schedDay;
    const trkOk = state.schedTrack === 'All' || s.track === state.schedTrack;
    return dayOk && trkOk;
  });

  $('#schedule-list').innerHTML = filtered.length
    ? filtered.map((s, idx) => `
      <article class="session-card" style="animation-delay:${(idx % 8) * 0.05}s">
        <div class="session-time">
          <b>${esc(s.day)}</b>
          <strong>${esc(s.time_slot)}</strong>
          <small>${esc(s.room)}</small>
        </div>
        <div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:6px">
            <span class="badge">${esc(s.session_type)}</span>
            <span class="badge track">${esc(s.track)}</span>
          </div>
          <h3 style="margin:0 0 6px">${esc(s.title)}</h3>
          <p style="margin:0;color:var(--mut);font-size:.95rem">${esc(s.description)}</p>
          <div class="session-links">
            ${s.speaker_name ? `<span class="chip"><strong>Speaker:</strong> ${esc(s.speaker_name)}</span>` : ''}
            ${s.chair_name ? `<span class="chip"><strong>Chair:</strong> ${esc(s.chair_name)} (${esc(s.chair_title)})</span>` : ''}
            ${state.chairToken ? `<button class="btn alt sm danger" type="button" data-del-session="${s.id}">Delete</button>` : ''}
          </div>
        </div>
      </article>
    `).join('')
    : '<div class="empty">No sessions match this filter. Try another day or add a session.</div>';
}

// Schedule Filters
$('#sched-days').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-day]');
  if (!btn) return;
  state.schedDay = btn.dataset.day;
  $$('#sched-days .pill').forEach((p) => p.classList.toggle('active', p === btn));
  renderConference();
});

$('#sched-tracks').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-track]');
  if (!btn) return;
  state.schedTrack = btn.dataset.track;
  $$('#sched-tracks .pill').forEach((p) => p.classList.toggle('active', p === btn));
  renderConference();
});

// Attendee Registration
$('#reg-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $$('[data-re]').forEach((el) => { el.textContent = ''; });
  const name = $('#reg-name').value.trim();
  const email = $('#reg-email').value.trim();
  const affiliation = $('#reg-aff').value.trim();
  let bad = false;
  if (name.length < 2) { $('[data-re="name"]').textContent = 'Enter your full name.'; bad = true; }
  if (!/^\S+@\S+\.\S+$/.test(email)) { $('[data-re="email"]').textContent = 'Enter a valid email.'; bad = true; }
  if (!affiliation) { $('[data-re="aff"]').textContent = 'Enter your organization.'; bad = true; }
  if (bad) return;

  try {
    const reg = await api('/api/registrations', {
      method: 'POST',
      json: {
        name,
        email,
        affiliation,
        ticket_type: $('#reg-ticket').value,
        track_interest: $('#reg-track').value
      }
    });
    $('#reg-form').reset();
    $('#reg-flash').innerHTML = `
      <div class="ok" role="status">
        Registration confirmed! Your Hyderabad badge ID is <strong>${esc(reg.id)}</strong> (${esc(reg.ticket_type)} pass).
      </div>
    `;
    toast(`Registered ${reg.name} (${reg.id})`);
    await loadBootstrapData();
    renderConference();
  } catch (err) {
    toast(err.message, true);
  }
});

// SPEAKERS VIEW (Featured Carousel + Multi-Row Filters + Sort + Roster Grid)
const TRACK_COLORS = {
  'Artificial intelligence': '#a8381f',
  'Smart agriculture': '#1d7a4a',
  'Green energy': '#16215b',
  'Smart cities': '#b87400'
};

function trackColor(track, fallback) {
  return TRACK_COLORS[track] || fallback || '#a8381f';
}

function renderFeaturedCarousel() {
  const featList = state.speakers.filter((s) => Number(s.featured) === 1);
  const items = featList.length ? featList : state.speakers.slice(0, 3);
  const section = $('#spk-feat-section');
  const trackEl = $('#featured-spk-track');
  if (!section || !trackEl) return;

  if (!items.length) {
    section.style.display = 'none';
    return;
  }
  section.style.display = 'block';
  $('#featured-spk-count').textContent = `${items.length} featured`;

  trackEl.innerHTML = items.map((s, idx) => {
    const color = trackColor(s.track, s.accent_color);
    return `
      <article class="spk-feat__card" style="border-top-color:${esc(color)};animation-delay:${(idx % 6) * 0.06}s">
        <button class="spk-feat__btn" type="button" data-view-speaker="${s.id}">
          <div class="spk-feat__portrait" style="background:${esc(color)}">
            <div class="spk-feat__pattern" aria-hidden="true"></div>
            <span class="spk-feat__monogram">${esc(initials(s.name))}</span>
          </div>
          <div class="spk-feat__body">
            <span class="spk-feat__name">${esc(s.name)}</span>
            <span class="spk-feat__role">${esc(s.role)} · ${esc(s.affiliation)}</span>
            <span class="spk-feat__tag">${esc(s.track)}</span>
          </div>
        </button>
      </article>
    `;
  }).join('');
}

$('#feat-prev')?.addEventListener('click', () => {
  const track = $('#featured-spk-track');
  if (track) track.scrollBy({ left: -300, behavior: 'smooth' });
});

$('#feat-next')?.addEventListener('click', () => {
  const track = $('#featured-spk-track');
  if (track) track.scrollBy({ left: 300, behavior: 'smooth' });
});

$('#featured-spk-track')?.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') { e.preventDefault(); e.currentTarget.scrollBy({ left: -300, behavior: 'smooth' }); }
  if (e.key === 'ArrowRight') { e.preventDefault(); e.currentTarget.scrollBy({ left: 300, behavior: 'smooth' }); }
});

function renderSpeakersView() {
  renderFeaturedCarousel();

  const q = state.spkQuery.toLowerCase();
  let list = state.speakers.filter((s) => {
    const tOk = state.spkTrack === 'All' || s.track === state.spkTrack;
    const rOk = state.spkRole === 'All' || s.role === state.spkRole;
    const dOk = state.spkDay === 'All' || s.session_day === state.spkDay;
    const qOk = !q || `${s.name} ${s.affiliation} ${s.talk_title} ${s.bio} ${s.track}`.toLowerCase().includes(q);
    return tOk && rOk && dOk && qOk;
  });

  if (state.spkSort === 'az') {
    list = [...list].sort((a, b) => a.name.localeCompare(b.name));
  } else if (state.spkSort === 'za') {
    list = [...list].sort((a, b) => b.name.localeCompare(a.name));
  }

  const hasFilters = state.spkTrack !== 'All' || state.spkRole !== 'All' || state.spkDay !== 'All' || Boolean(q);
  const countEl = $('#spk-count');
  if (countEl) {
    countEl.innerHTML = `Showing <strong>${list.length}</strong> of <strong>${state.speakers.length}</strong> speakers`;
  }
  const clearBtn = $('#spk-clear');
  if (clearBtn) clearBtn.style.display = hasFilters ? 'inline-block' : 'none';

  $('#speakers-grid').innerHTML = list.length
    ? list.map((s, i) => {
        const color = trackColor(s.track, s.accent_color);
        return `
          <article class="spk-grid-card" style="animation-delay:${(i % 9) * 0.05}s">
            <div class="spk-grid-photo" style="background:${esc(color)}" data-view-speaker="${s.id}" role="button" tabindex="0" aria-label="View profile for ${esc(s.name)}">
              <div class="spk-feat__pattern" aria-hidden="true"></div>
              <span class="badge spk-grid-badge">${esc(s.role)}</span>
              <span class="spk-feat__monogram">${esc(initials(s.name))}</span>
            </div>
            <div class="spk-grid-body">
              <h3>${esc(s.name)}</h3>
              <div class="person-meta">${esc(s.affiliation)}</div>
              <div class="talk-title" style="font-size:.96rem">“${esc(s.talk_title)}”</div>
              <div class="card-foot" style="margin-top:auto">
                <span class="badge track">${esc(s.track)}</span>
                <span class="person-meta">${esc(s.session_day)}</span>
              </div>
              <div class="acts" style="margin-top:6px">
                <button class="btn alt sm" type="button" data-view-speaker="${s.id}">View profile</button>
                ${state.chairToken ? `
                  <button class="btn alt sm" type="button" data-edit-speaker="${s.id}">Edit</button>
                  <button class="btn alt sm danger" type="button" data-del-speaker="${s.id}">Remove</button>
                ` : ''}
              </div>
            </div>
          </article>
        `;
      }).join('')
    : '<div class="empty">No speakers match these filters. Try clearing filters or add a new speaker!</div>';
}

$('#spk-tracks').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-track]');
  if (!btn) return;
  state.spkTrack = state.spkTrack === btn.dataset.track && btn.dataset.track !== 'All' ? 'All' : btn.dataset.track;
  $$('#spk-tracks .pill').forEach((p) => p.classList.toggle('active', p.dataset.track === state.spkTrack));
  renderSpeakersView();
});

$('#spk-roles').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-role]');
  if (!btn) return;
  state.spkRole = state.spkRole === btn.dataset.role && btn.dataset.role !== 'All' ? 'All' : btn.dataset.role;
  $$('#spk-roles .pill').forEach((p) => p.classList.toggle('active', p.dataset.role === state.spkRole));
  renderSpeakersView();
});

$('#spk-days')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-spk-day]');
  if (!btn) return;
  state.spkDay = state.spkDay === btn.dataset.spkDay && btn.dataset.spkDay !== 'All' ? 'All' : btn.dataset.spkDay;
  $$('#spk-days .pill').forEach((p) => p.classList.toggle('active', p.dataset.spkDay === state.spkDay));
  renderSpeakersView();
});

$('#spk-sort')?.addEventListener('change', (e) => {
  state.spkSort = e.target.value;
  renderSpeakersView();
});

$('#spk-clear')?.addEventListener('click', () => {
  state.spkTrack = 'All';
  state.spkRole = 'All';
  state.spkDay = 'All';
  state.spkQuery = '';
  $('#spk-search').value = '';
  $$('#spk-tracks .pill').forEach((p) => p.classList.toggle('active', p.dataset.track === 'All'));
  $$('#spk-roles .pill').forEach((p) => p.classList.toggle('active', p.dataset.role === 'All'));
  $$('#spk-days .pill').forEach((p) => p.classList.toggle('active', p.dataset.spkDay === 'All'));
  renderSpeakersView();
});

$('#spk-search').addEventListener('input', (e) => {
  state.spkQuery = e.target.value.trim();
  renderSpeakersView();
});

// PAPER SUBMISSION
$('#f').addEventListener('submit', async (e) => {
  e.preventDefault();
  $$('.err[data-e]').forEach((x) => { x.textContent = ''; });

  const title = $('#t').value.trim();
  const track = $('#tr').value;
  const email = $('#em').value.trim();
  const authors = $('#au').value.trim();
  const abstract = $('#ab').value.trim();
  const keywords = $('#kw').value.trim();
  const file = $('#fl').files[0];
  const agreed = $('#ag').checked;

  let bad = false;
  const er = (k, m) => { $(`[data-e="${k}"]`).textContent = m; bad = true; };
  if (title.length < 5) er('t', 'Type the full title of your paper.');
  if (!/^\S+@\S+\.\S+$/.test(email)) er('em', 'Use an email like name@college.edu.');
  if (!authors) er('au', 'Add at least one author and college.');
  if (abstract.split(/\s+/).filter(Boolean).length < 30) er('ab', 'Your abstract needs at least 30 words.');
  if (!file) er('fl', 'Attach your paper as a PDF.');
  else if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') er('fl', 'Only PDF files can be uploaded.');
  if (!agreed) er('ag', 'Tick the box to confirm the statement.');
  if (bad) {
    const firstErr = $('.err:not(:empty)');
    if (firstErr) firstErr.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }

  const fd = new FormData();
  fd.append('title', title);
  fd.append('track', track);
  fd.append('email', email);
  fd.append('authors', authors);
  fd.append('abstract', abstract);
  fd.append('keywords', keywords);
  fd.append('english_polish', String($('#polish').checked));
  fd.append('agreed', 'true');
  fd.append('file', file);

  const btn = $('#submit-btn');
  btn.disabled = true;
  btn.textContent = 'Uploading PDF...';

  try {
    const created = await api('/api/papers', { method: 'POST', body: fd });
    localStorage.setItem('icast_my_email', created.email);
    const savedIds = JSON.parse(localStorage.getItem('icast_my_ids') || '[]');
    if (!savedIds.includes(created.id)) savedIds.unshift(created.id);
    localStorage.setItem('icast_my_ids', JSON.stringify(savedIds));

    $('#f').reset();
    toast(`Paper ${created.id} submitted!`);
    await loadBootstrapData();
    location.hash = '#mine';
    $('#flash').innerHTML = `
      <div class="ok" role="status">
        Paper <strong>${esc(created.id)}</strong> received and stored in the conference database.
      </div>
    `;
  } catch (err) {
    if (err.details) {
      for (const [k, msg] of Object.entries(err.details)) {
        const el = $(`[data-e="${k}"]`);
        if (el) el.textContent = msg;
      }
    }
    toast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Send paper';
  }
});

// MY PAPERS
async function loadMyPapers() {
  const emailInput = $('#mine-email');
  const savedEmail = localStorage.getItem('icast_my_email') || '';
  if (!emailInput.value && savedEmail) emailInput.value = savedEmail;

  const lookupEmail = emailInput.value.trim();
  const savedIds = JSON.parse(localStorage.getItem('icast_my_ids') || '[]');

  let papers = [];
  try {
    if (lookupEmail) {
      papers = await api(`/api/papers?email=${encodeURIComponent(lookupEmail)}`);
    } else if (savedIds.length) {
      papers = await api(`/api/papers?ids=${encodeURIComponent(savedIds.join(','))}`);
    }
  } catch (err) {
    toast(err.message, true);
  }

  const el = $('#mine');
  if (!papers.length) {
    el.innerHTML = `
      <div class="empty">
        <p>No papers found for this browser/email yet. Submit a paper or search with your author email (try <code>ravi.demo@osmania.edu.in</code>).</p>
        <a class="btn" href="#submit">Send a paper</a>
      </div>
    `;
    return;
  }

  el.innerHTML = papers.map((p) => `
    <div class="item">
      <span class="st ${esc(p.status)}">${esc(p.status)}</span>
      <h3>${esc(p.id)} · ${esc(p.title)}</h3>
      <div class="m">${esc(p.track)} · ${esc(p.file_name)} · ${esc(p.email)}</div>
      ${p.reviewer_notes ? `<div class="reviewer-box"><strong>Chair / Reviewer Note:</strong> ${esc(p.reviewer_notes)}</div>` : ''}
      <div class="acts">
        ${p.has_pdf ? `<a class="btn alt sm" href="/api/papers/${encodeURIComponent(p.id)}/pdf" target="_blank" rel="noopener">View PDF</a>` : ''}
        ${(p.status === 'Received' || p.status === 'In review') ? `<button class="btn alt sm danger" type="button" data-withdraw="${esc(p.id)}" data-email="${esc(p.email)}">Withdraw paper</button>` : ''}
      </div>
    </div>
  `).join('');
}

$('#mine-lookup').addEventListener('submit', (e) => {
  e.preventDefault();
  localStorage.setItem('icast_my_email', $('#mine-email').value.trim());
  loadMyPapers();
});

// DIRECTORY VIEW & ALERT SUBSCRIPTIONS
function renderDirectoryView() {
  const axis = state.dirAxis;
  $$('#dir-axis-tabs .pill').forEach((p) => p.classList.toggle('active', p.dataset.axis === axis));

  const taxEl = $('#dir-taxonomy');
  if (axis === 'all') {
    taxEl.style.display = 'none';
  } else {
    taxEl.style.display = 'grid';
    const counts = new Map();
    for (const ev of state.events) {
      const key = axis === 'topic' ? ev.topic : (axis === 'city' ? ev.city : ev.month);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const entries = [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    const activeVal = axis === 'topic' ? state.dirTopic : (axis === 'city' ? state.dirCity : state.dirMonth);

    taxEl.innerHTML = entries.map(([name, cnt], idx) => `
      <button class="tax-tile${activeVal === name ? ' active' : ''}" type="button" data-tax-axis="${axis}" data-tax-val="${esc(name)}" style="animation-delay:${(idx % 8) * 0.04}s">
        <span>${esc(name)}</span>
        <span class="tax-count">${cnt}</span>
      </button>
    `).join('');
  }

  const chips = [];
  if (state.dirTopic !== 'All') chips.push(`Topic: ${state.dirTopic}`);
  if (state.dirCity !== 'All') chips.push(`City: ${state.dirCity}`);
  if (state.dirMonth !== 'All') chips.push(`Month: ${state.dirMonth}`);
  if (state.dirQuery) chips.push(`Search: "${state.dirQuery}"`);

  $('#dir-active-filters').innerHTML = chips.length
    ? `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
         ${chips.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}
         <button class="btn alt sm" type="button" id="dir-clear-filters">Clear filters</button>
       </div>`
    : '';

  const q = state.dirQuery.toLowerCase();
  const filtered = state.events.filter((ev) => {
    const tOk = state.dirTopic === 'All' || ev.topic === state.dirTopic;
    const cOk = state.dirCity === 'All' || ev.city === state.dirCity;
    const mOk = state.dirMonth === 'All' || ev.month === state.dirMonth;
    const qOk = !q || `${ev.title} ${ev.topic} ${ev.city} ${ev.country} ${ev.region} ${ev.organizer} ${ev.summary}`.toLowerCase().includes(q);
    return tOk && cOk && mOk && qOk;
  });

  $('#dir-events').innerHTML = filtered.length
    ? filtered.map((ev, idx) => `
      <article class="dir-card" style="animation-delay:${(idx % 9) * 0.05}s">
        <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center">
          <span class="badge">${esc(ev.topic)}</span>
          <span class="badge track">${esc(ev.month)} · ${esc(ev.city)}</span>
        </div>
        <h3 style="margin:6px 0 2px;font-size:1.25rem">${esc(ev.title)}</h3>
        <div class="person-meta">${esc(ev.organizer)} · ${esc(ev.format)}</div>
        <p style="margin:0;font-size:.94rem;color:var(--mut)">${esc(ev.summary)}</p>
        <div class="card-foot">
          <span class="person-meta"><strong>Event:</strong> ${esc(formatShortDate(ev.event_date))}</span>
          <span class="person-meta"><strong>CFP Due:</strong> ${esc(formatShortDate(ev.deadline_date))}</span>
        </div>
        ${state.chairToken ? `
          <div class="acts" style="margin-top:4px">
            <button class="btn alt sm danger" type="button" data-del-event="${ev.id}">Remove</button>
          </div>
        ` : ''}
      </article>
    `).join('')
    : '<div class="empty">No conference events match these filters. Clear filters or add a new event!</div>';
}

$('#dir-axis-tabs')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-axis]');
  if (!btn) return;
  state.dirAxis = btn.dataset.axis;
  renderDirectoryView();
});

$('#dir-search')?.addEventListener('input', (e) => {
  state.dirQuery = e.target.value.trim();
  renderDirectoryView();
});

async function handleAlertSubscribe(email, topic, city, frequency, flashSelector, formEl) {
  try {
    const created = await api('/api/alerts', {
      method: 'POST',
      json: { email, topic, city, frequency }
    });
    formEl.reset();
    $(flashSelector).innerHTML = `
      <div class="ok" role="status" style="margin-bottom:0">
        Alert active (<strong>${esc(created.id)}</strong>) for ${esc(created.topic)} · ${esc(created.city)} (${esc(created.frequency)}).
      </div>
    `;
    toast(`Alert ${created.id} subscribed!`);
    await loadBootstrapData();
  } catch (err) {
    toast(err.message, true);
  }
}

$('#home-alert-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  handleAlertSubscribe(
    $('#ha-email').value.trim(),
    $('#ha-topic').value,
    $('#ha-city').value.trim() || 'All Cities',
    'Weekly',
    '#home-alert-flash',
    e.target
  );
});

$('#dir-alert-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  handleAlertSubscribe(
    $('#da-email').value.trim(),
    $('#da-topic').value,
    $('#da-city').value.trim() || 'All Cities',
    $('#da-freq').value,
    '#dir-alert-flash',
    e.target
  );
});

// CHAIRS & ADMIN DESK
function updateChairLockUI() {
  const unlocked = Boolean(state.chairToken);
  $('#chair-locked').style.display = unlocked ? 'none' : 'block';
  $('#chair-unlocked').style.display = unlocked ? 'block' : 'none';
  $('#chair-logout').style.display = unlocked ? 'inline-flex' : 'none';
}

async function loginChair(passcode) {
  const res = await api('/api/auth/login', { method: 'POST', json: { passcode } });
  state.chairToken = res.token;
  sessionStorage.setItem('icast_chair_token', res.token);
  updateChairLockUI();
  toast('Organizer Desk unlocked');
}

$('#chair-login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await loginChair($('#chair-pass').value);
    await renderChairView();
  } catch (err) {
    toast(err.message, true);
  }
});

$('#demo-unlock-btn').addEventListener('click', async () => {
  try {
    await loginChair('icast2027-chair');
    await renderChairView();
  } catch (err) {
    toast(err.message, true);
  }
});

$('#chair-logout').addEventListener('click', () => {
  state.chairToken = '';
  sessionStorage.removeItem('icast_chair_token');
  updateChairLockUI();
  renderChairView();
  toast('Organizer Desk locked');
});

$('#admin-tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-tab]');
  if (!btn) return;
  state.adminTab = btn.dataset.tab;
  $$('#admin-tabs .pill').forEach((p) => p.classList.toggle('active', p === btn));
  renderAdminPanel();
});

async function renderChairView() {
  $('#chairs-grid').innerHTML = state.chairs.length
    ? state.chairs.map((c, i) => chairCardHtml(c, i, true)).join('')
    : '<div class="empty">No chairs added yet.</div>';

  updateChairLockUI();
  if (!state.chairToken) return;

  try {
    const [papers, registrations, stats, alerts] = await Promise.all([
      api('/api/papers'),
      api('/api/registrations'),
      api('/api/stats'),
      api('/api/alerts')
    ]);
    state.papers = papers;
    state.registrations = registrations;
    state.stats = stats;
    state.alerts = alerts;
  } catch (err) {
    toast(err.message, true);
    return;
  }

  const c = (st) => state.papers.filter((p) => p.status === st).length;
  $('#tot').innerHTML = [
    ['Total Papers', state.papers.length],
    ['Received', c('Received')],
    ['In Review', c('In review')],
    ['Accepted', c('Accepted')],
    ['Speakers', state.speakers.length],
    ['Chairs', state.chairs.length],
    ['Registrations', state.registrations.length]
  ].map(([label, val]) => `<div class="stat-card"><b>${val}</b><span>${esc(label)}</span></div>`).join('');

  renderAdminPanel();
}

function renderAdminPanel() {
  const panel = $('#admin-panel');
  const tab = state.adminTab;

  if (tab === 'papers') {
    const filtered = state.paperStatusFilter === 'All'
      ? state.papers
      : state.papers.filter((p) => p.status === state.paperStatusFilter);

    panel.innerHTML = `
      <div class="toolbar">
        <div class="pills" id="adm-paper-filter">
          ${['All', 'Received', 'In review', 'Accepted', 'Revision', 'Rejected'].map((st) =>
            `<button class="pill${state.paperStatusFilter === st ? ' active' : ''}" type="button" data-pstatus="${st}">${st}</button>`
          ).join('')}
        </div>
        <button class="btn alt sm" id="export-csv-btn" type="button">Download CSV</button>
      </div>
      ${filtered.length ? filtered.map((p) => `
        <div class="item">
          <span class="st ${esc(p.status)}">${esc(p.status)}</span>
          <h3>${esc(p.id)} · ${esc(p.title)}</h3>
          <div class="m">${esc(p.authors)} · ${esc(p.track)} · ${esc(p.email)} ${p.english_polish ? '· <strong>Requested English Polish</strong>' : ''}</div>
          <p style="margin:10px 0 6px;font-size:.93rem">${esc(p.abstract)}</p>
          <div style="margin-top:10px">
            <label style="font-size:.86rem">Reviewer / Chair Feedback</label>
            <textarea rows="2" data-note-for="${esc(p.id)}">${esc(p.reviewer_notes)}</textarea>
          </div>
          <div class="acts">
            ${['In review', 'Accepted', 'Revision', 'Rejected'].map((st) =>
              `<button class="btn alt sm" type="button" data-set-status="${esc(p.id)}|${st}">${st}</button>`
            ).join('')}
            <button class="btn sm" type="button" data-save-note="${esc(p.id)}">Save note</button>
            ${p.has_pdf ? `<a class="btn alt sm" href="/api/papers/${encodeURIComponent(p.id)}/pdf" target="_blank" rel="noopener">Open PDF</a>` : ''}
          </div>
        </div>
      `).join('') : '<div class="empty">No papers in this status bucket.</div>'}
    `;
  } else if (tab === 'speakers') {
    panel.innerHTML = `
      <div class="toolbar">
        <strong>${state.speakers.length} Speakers in Database</strong>
        <button class="btn sm" type="button" data-open-modal="speaker">+ Add Speaker</button>
      </div>
      <div class="card-grid">
        ${state.speakers.map((s, i) => speakerCardHtml(s, i, false)).join('')}
      </div>
    `;
  } else if (tab === 'chairs') {
    panel.innerHTML = `
      <div class="toolbar">
        <strong>${state.chairs.length} Chairs in Database</strong>
        <button class="btn sm" type="button" data-open-modal="chair">+ Add Chair</button>
      </div>
      <div class="card-grid">
        ${state.chairs.map((c, i) => chairCardHtml(c, i, true)).join('')}
      </div>
    `;
  } else if (tab === 'conference') {
    panel.innerHTML = `
      <div class="toolbar">
        <strong>Conference Program (${state.sessions.length} Sessions)</strong>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn alt sm" type="button" data-open-modal="conference">Edit Conference Info</button>
          <button class="btn sm" type="button" data-open-modal="session">+ Add Session</button>
        </div>
      </div>
      <div class="timeline">
        ${state.sessions.map((s) => `
          <div class="session-card">
            <div class="session-time"><b>${esc(s.day)}</b><strong>${esc(s.time_slot)}</strong><small>${esc(s.room)}</small></div>
            <div>
              <strong>${esc(s.title)}</strong>
              <div class="m">${esc(s.track)} · ${esc(s.session_type)} ${s.speaker_name ? `· Speaker: ${esc(s.speaker_name)}` : ''} ${s.chair_name ? `· Chair: ${esc(s.chair_name)}` : ''}</div>
              <div class="acts"><button class="btn alt sm danger" type="button" data-del-session="${s.id}">Delete session</button></div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  } else if (tab === 'directory') {
    panel.innerHTML = `
      <div class="toolbar">
        <strong>${state.events.length} Directory Events · ${state.alerts.length} Alert Subscribers</strong>
        <button class="btn sm" type="button" data-open-modal="event">+ Add Conference Event</button>
      </div>
      <div class="card-grid" style="margin-bottom:24px">
        ${state.events.map((ev) => `
          <div class="dir-card">
            <span class="badge">${esc(ev.topic)}</span>
            <h3 style="margin:4px 0">${esc(ev.title)}</h3>
            <div class="m">${esc(ev.city)}, ${esc(ev.country)} · ${esc(ev.month)}</div>
            <div class="acts"><button class="btn alt sm danger" type="button" data-del-event="${ev.id}">Remove event</button></div>
          </div>
        `).join('')}
      </div>
      <h3>Email Alert Subscribers (${state.alerts.length})</h3>
      ${state.alerts.length ? state.alerts.map((a) => `
        <div class="item">
          <span class="st Accepted">${esc(a.frequency)}</span>
          <h3>${esc(a.id)} · ${esc(a.email)}</h3>
          <div class="m">Topic: ${esc(a.topic)} · City: ${esc(a.city)}</div>
        </div>
      `).join('') : '<div class="empty">No email alert subscriptions yet.</div>'}
    `;
  } else if (tab === 'registrations') {
    panel.innerHTML = state.registrations.length
      ? state.registrations.map((r) => `
        <div class="item">
          <span class="st Accepted">${esc(r.ticket_type)}</span>
          <h3>${esc(r.id)} · ${esc(r.name)}</h3>
          <div class="m">${esc(r.affiliation)} · ${esc(r.email)} · Track: ${esc(r.track_interest)}</div>
        </div>
      `).join('')
      : '<div class="empty">No attendee registrations yet. Visitors can register on the Conference page.</div>';
  }
}

// MODALS (Speaker Spotlight, Add/Edit Speaker, Add/Edit Chair, Add Session, Edit Conference)
function openModal(title, html) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = html;
  $('#modal-backdrop').classList.add('open');
}

function closeModal() {
  $('#modal-backdrop').classList.remove('open');
}

$('#modal-close').addEventListener('click', closeModal);
$('#modal-backdrop').addEventListener('click', (e) => {
  if (e.target === $('#modal-backdrop')) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

function authGateBannerHtml() {
  if (state.chairToken) return '';
  return `
    <div class="ok" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px">
      <span>Organizer authorization is required to save changes.</span>
      <button class="btn sm" type="button" id="modal-quick-unlock">1-Click Unlock Organizer Mode</button>
    </div>
  `;
}

function openSpeakerFormModal(speaker = null) {
  const isEdit = Boolean(speaker);
  openModal(isEdit ? 'Edit Speaker' : 'Add a Speaker', `
    ${authGateBannerHtml()}
    <form class="styled-form" id="modal-speaker-form">
      <div class="two">
        <div><label>Full Name</label><input name="name" required value="${esc(speaker?.name || '')}" placeholder="Dr. Sita Ramakrishna"></div>
        <div><label>Role</label><select name="role">
          ${['Keynote', 'Invited', 'Workshop Lead', 'Panelist'].map((r) => `<option${speaker?.role === r ? ' selected' : ''}>${r}</option>`).join('')}
        </select></div>
      </div>
      <div class="two">
        <div><label>Affiliation</label><input name="affiliation" required value="${esc(speaker?.affiliation || '')}" placeholder="IIIT Hyderabad"></div>
        <div><label>Track</label><select name="track">
          ${['Artificial intelligence', 'Smart agriculture', 'Green energy', 'Smart cities'].map((t) => `<option${speaker?.track === t ? ' selected' : ''}>${t}</option>`).join('')}
        </select></div>
      </div>
      <div><label>Talk Title</label><input name="talk_title" required value="${esc(speaker?.talk_title || '')}" placeholder="Resilient Edge AI for Monsoon Forecasting"></div>
      <div class="two">
        <div><label>Day</label><select name="session_day">
          ${['Day 1 · 18 Jun', 'Day 2 · 19 Jun', 'Day 3 · 20 Jun'].map((d) => `<option${speaker?.session_day === d ? ' selected' : ''}>${d}</option>`).join('')}
        </select></div>
        <div><label>Time</label><input name="session_time" value="${esc(speaker?.session_time || '11:00 IST')}"></div>
      </div>
      <div><label>Speaker Bio</label><textarea name="bio" rows="3" placeholder="Short biography and research focus...">${esc(speaker?.bio || '')}</textarea></div>
      <div>
        <label class="ck">
          <input type="checkbox" name="featured" ${speaker?.featured ? 'checked' : ''}>
          <span>Highlight in Featured Speakers carousel</span>
        </label>
      </div>
      <div><button class="btn" type="submit">${isEdit ? 'Save Speaker' : 'Add Speaker to Site'}</button></div>
    </form>
  `);

  $('#modal-speaker-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = Object.fromEntries(fd.entries());
    payload.featured = fd.get('featured') === 'on';
    payload.accent_color = trackColor(payload.track);
    try {
      if (isEdit) {
        await api(`/api/speakers/${speaker.id}`, { method: 'PUT', json: payload });
        toast('Speaker updated');
      } else {
        await api('/api/speakers', { method: 'POST', json: payload });
        toast('Speaker added to conference');
      }
      closeModal();
      await loadBootstrapData();
      route();
    } catch (err) {
      toast(err.message, true);
    }
  });
}

function openChairFormModal(chair = null) {
  const isEdit = Boolean(chair);
  openModal(isEdit ? 'Edit Chair' : 'Add a Chair', `
    ${authGateBannerHtml()}
    <form class="styled-form" id="modal-chair-form">
      <div class="two">
        <div><label>Full Name</label><input name="name" required value="${esc(chair?.name || '')}" placeholder="Prof. Rajeshwari Rao"></div>
        <div><label>Chair Title</label><select name="title">
          ${['General Chair', 'Program Chair', 'Track Chair', 'Organizing Chair', 'Publication Chair'].map((t) => `<option${chair?.title === t ? ' selected' : ''}>${t}</option>`).join('')}
        </select></div>
      </div>
      <div class="two">
        <div><label>Track Overseen</label><select name="track">
          ${['All Tracks', 'Artificial intelligence', 'Smart agriculture', 'Green energy', 'Smart cities'].map((t) => `<option${chair?.track === t ? ' selected' : ''}>${t}</option>`).join('')}
        </select></div>
        <div><label>Affiliation</label><input name="affiliation" required value="${esc(chair?.affiliation || '')}" placeholder="IIT Hyderabad"></div>
      </div>
      <div><label>Contact Email</label><input name="email" type="email" value="${esc(chair?.email || '')}" placeholder="chair@icast2027.org"></div>
      <div><label>Bio / Responsibilities</label><textarea name="bio" rows="3" placeholder="Track review and session coordination...">${esc(chair?.bio || '')}</textarea></div>
      <div><button class="btn" type="submit">${isEdit ? 'Save Chair' : 'Add Chair to Site'}</button></div>
    </form>
  `);

  $('#modal-chair-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      if (isEdit) {
        await api(`/api/chairs/${chair.id}`, { method: 'PUT', json: payload });
        toast('Chair updated');
      } else {
        await api('/api/chairs', { method: 'POST', json: payload });
        toast('Chair added to committee');
      }
      closeModal();
      await loadBootstrapData();
      route();
    } catch (err) {
      toast(err.message, true);
    }
  });
}

function openSessionFormModal() {
  openModal('Add Conference Session', `
    ${authGateBannerHtml()}
    <form class="styled-form" id="modal-session-form">
      <div class="two">
        <div><label>Day</label><select name="day">
          <option>Day 1 · 18 Jun</option>
          <option>Day 2 · 19 Jun</option>
          <option>Day 3 · 20 Jun</option>
        </select></div>
        <div><label>Time Slot</label><input name="time_slot" required placeholder="16:00 – 17:15 IST"></div>
      </div>
      <div><label>Session Title</label><input name="title" required placeholder="Panel: Open Agricultural Datasets for Deccan Farmers"></div>
      <div class="two">
        <div><label>Track</label><select name="track">
          <option>Artificial intelligence</option>
          <option>Smart agriculture</option>
          <option>Green energy</option>
          <option>Smart cities</option>
        </select></div>
        <div><label>Session Type</label><select name="session_type">
          <option>Paper Session</option>
          <option>Keynote</option>
          <option>Panel</option>
          <option>Workshop</option>
        </select></div>
      </div>
      <div class="two">
        <div><label>Room / Hall</label><input name="room" value="Charminar Main Hall"></div>
        <div><label>Speaker</label><select name="speaker_id">
          <option value="">— Select speaker (optional) —</option>
          ${state.speakers.map((s) => `<option value="${s.id}">${esc(s.name)} (${esc(s.role)})</option>`).join('')}
        </select></div>
      </div>
      <div><label>Presiding Chair</label><select name="chair_id">
        <option value="">— Select chair (optional) —</option>
        ${state.chairs.map((c) => `<option value="${c.id}">${esc(c.name)} (${esc(c.title)})</option>`).join('')}
      </select></div>
      <div><label>Description</label><textarea name="description" rows="3" placeholder="Session overview..."></textarea></div>
      <div><button class="btn" type="submit">Add Session to Program</button></div>
    </form>
  `);

  $('#modal-session-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api('/api/sessions', { method: 'POST', json: payload });
      toast('Session added to conference schedule');
      closeModal();
      await loadBootstrapData();
      route();
    } catch (err) {
      toast(err.message, true);
    }
  });
}

function openConferenceEditModal() {
  const c = state.conference;
  openModal('Edit Conference Details', `
    ${authGateBannerHtml()}
    <form class="styled-form" id="modal-conf-form">
      <div class="two">
        <div><label>Conference Name</label><input name="name" required value="${esc(c.name)}"></div>
        <div><label>City</label><input name="city" required value="${esc(c.city)}"></div>
      </div>
      <div><label>Tagline / Headline</label><input name="subtitle" required value="${esc(c.subtitle)}"></div>
      <div><label>Venue</label><input name="venue" required value="${esc(c.venue)}"></div>
      <div class="two">
        <div><label>Submission Deadline</label><input name="submission_deadline" type="date" value="${esc(c.submission_deadline)}"></div>
        <div><label>Contact Email</label><input name="contact_email" type="email" value="${esc(c.contact_email)}"></div>
      </div>
      <div><label>About Conference</label><textarea name="about" rows="3">${esc(c.about)}</textarea></div>
      <div><button class="btn" type="submit">Save Conference Details</button></div>
    </form>
  `);

  $('#modal-conf-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api('/api/conference', { method: 'PUT', json: payload });
      toast('Conference details updated');
      closeModal();
      await loadBootstrapData();
      route();
    } catch (err) {
      toast(err.message, true);
    }
  });
}

function openEventFormModal() {
  openModal('Add Conference Event to Directory', `
    ${authGateBannerHtml()}
    <form class="styled-form" id="modal-event-form">
      <div><label>Conference / Symposium Title</label><input name="title" required placeholder="Telangana Smart Water & AI Forum 2027"></div>
      <div class="two">
        <div><label>Topic</label><select name="topic">
          <option>Artificial intelligence</option>
          <option>Smart agriculture</option>
          <option>Green energy</option>
          <option>Smart cities</option>
        </select></div>
        <div><label>Organizer</label><input name="organizer" required placeholder="IIIT Hyderabad & Civic Lab"></div>
      </div>
      <div class="two">
        <div><label>City</label><input name="city" required placeholder="Hyderabad"></div>
        <div><label>Country</label><input name="country" value="India"></div>
      </div>
      <div class="two">
        <div><label>Region</label><select name="region">
          <option>Asia</option><option>Europe</option><option>North America</option><option>Africa</option><option>Oceania</option>
        </select></div>
        <div><label>Month</label><select name="month">
          ${['January','February','March','April','May','June','July','August','September','October','November','December'].map((m) => `<option${m === 'June' ? ' selected' : ''}>${m}</option>`).join('')}
        </select></div>
      </div>
      <div class="two">
        <div><label>Event Date</label><input name="event_date" type="date" value="2027-06-25"></div>
        <div><label>CFP Deadline</label><input name="deadline_date" type="date" value="2027-04-15"></div>
      </div>
      <div><label>Format</label><input name="format" value="In-person & Hybrid"></div>
      <div><label>Summary</label><textarea name="summary" rows="3" placeholder="Brief description of scope and audience..."></textarea></div>
      <div><button class="btn" type="submit">Add Event to Directory</button></div>
    </form>
  `);

  $('#modal-event-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api('/api/events', { method: 'POST', json: payload });
      toast('Conference event added to directory');
      closeModal();
      await loadBootstrapData();
      route();
    } catch (err) {
      toast(err.message, true);
    }
  });
}

// Global Click Delegation
document.addEventListener('click', async (e) => {
  const openType = e.target.closest('[data-open-modal]')?.dataset.openModal;
  if (openType === 'speaker') return openSpeakerFormModal();
  if (openType === 'chair') return openChairFormModal();
  if (openType === 'session') return openSessionFormModal();
  if (openType === 'conference') return openConferenceEditModal();
  if (openType === 'event') return openEventFormModal();

  const taxBtn = e.target.closest('[data-tax-axis]');
  if (taxBtn) {
    const ax = taxBtn.dataset.taxAxis;
    const val = taxBtn.dataset.taxVal;
    if (ax === 'topic') state.dirTopic = state.dirTopic === val ? 'All' : val;
    if (ax === 'city') state.dirCity = state.dirCity === val ? 'All' : val;
    if (ax === 'month') state.dirMonth = state.dirMonth === val ? 'All' : val;
    renderDirectoryView();
    return;
  }

  if (e.target.id === 'dir-clear-filters') {
    state.dirTopic = 'All';
    state.dirCity = 'All';
    state.dirMonth = 'All';
    state.dirQuery = '';
    if ($('#dir-search')) $('#dir-search').value = '';
    renderDirectoryView();
    return;
  }

  const delEventId = e.target.closest('[data-del-event]')?.dataset.delEvent;
  if (delEventId) {
    try {
      await api(`/api/events/${delEventId}`, { method: 'DELETE' });
      toast('Conference event removed');
      await loadBootstrapData();
      route();
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }

  if (e.target.id === 'modal-quick-unlock') {
    try {
      await loginChair('icast2027-chair');
      e.target.closest('.ok').remove();
      if ($('#v-chair').classList.contains('show')) renderChairView();
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }

  const viewSpkId = e.target.closest('[data-view-speaker]')?.dataset.viewSpeaker;
  if (viewSpkId) {
    const s = state.speakers.find((x) => x.id === Number(viewSpkId));
    if (s) {
      const color = trackColor(s.track, s.accent_color);
      const linkedSessions = state.sessions.filter((sess) => Number(sess.speaker_id) === s.id);
      openModal(s.name, `
        <div class="spk-modal-grid">
          <div class="spk-grid-photo" style="background:${esc(color)};aspect-ratio:1/1;border:2px solid var(--ink);cursor:default">
            <div class="spk-feat__pattern" aria-hidden="true"></div>
            <span class="spk-feat__monogram">${esc(initials(s.name))}</span>
          </div>
          <div>
            <span class="badge">${esc(s.role)}</span>
            <span class="badge track" style="margin-left:6px">${esc(s.track)}</span>
            <div style="font-weight:600;margin-top:8px">${esc(s.affiliation)}</div>
            <div class="person-meta" style="margin-top:2px">${esc(s.session_day)} · ${esc(s.session_time)}</div>
            <h3 style="margin-top:10px">${esc(s.talk_title)}</h3>
          </div>
        </div>
        <p style="margin:0">${esc(s.bio)}</p>
        <div class="spk-modal-sessions">
          <strong style="font-size:.86rem;letter-spacing:.08em;text-transform:uppercase;color:var(--mut)">Sessions at ICAST 2027</strong>
          ${linkedSessions.length
            ? linkedSessions.map((sess) => `
              <div class="spk-modal-session-item">
                <strong>${esc(sess.title)}</strong>
                <div class="person-meta">${esc(sess.day)} · ${esc(sess.time_slot)} · ${esc(sess.room)}${sess.chair_name ? ` · Chair: ${esc(sess.chair_name)}` : ''}</div>
              </div>
            `).join('')
            : `<div class="spk-modal-session-item"><strong>${esc(s.talk_title)}</strong><div class="person-meta">${esc(s.session_day)} · ${esc(s.session_time)} · ${esc(s.track)}</div></div>`}
        </div>
      `);
    }
    return;
  }

  const editSpkId = e.target.closest('[data-edit-speaker]')?.dataset.editSpeaker;
  if (editSpkId) {
    const s = state.speakers.find((x) => x.id === Number(editSpkId));
    if (s) openSpeakerFormModal(s);
    return;
  }

  const delSpkId = e.target.closest('[data-del-speaker]')?.dataset.delSpeaker;
  if (delSpkId) {
    try {
      await api(`/api/speakers/${delSpkId}`, { method: 'DELETE' });
      toast('Speaker removed');
      await loadBootstrapData();
      route();
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }

  const editChairId = e.target.closest('[data-edit-chair]')?.dataset.editChair;
  if (editChairId) {
    const c = state.chairs.find((x) => x.id === Number(editChairId));
    if (c) openChairFormModal(c);
    return;
  }

  const delChairId = e.target.closest('[data-del-chair]')?.dataset.delChair;
  if (delChairId) {
    try {
      await api(`/api/chairs/${delChairId}`, { method: 'DELETE' });
      toast('Chair removed');
      await loadBootstrapData();
      route();
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }

  const delSessionId = e.target.closest('[data-del-session]')?.dataset.delSession;
  if (delSessionId) {
    try {
      await api(`/api/sessions/${delSessionId}`, { method: 'DELETE' });
      toast('Session deleted');
      await loadBootstrapData();
      route();
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }

  const withdrawBtn = e.target.closest('[data-withdraw]');
  if (withdrawBtn) {
    try {
      await api(`/api/papers/${encodeURIComponent(withdrawBtn.dataset.withdraw)}/withdraw`, {
        method: 'POST',
        json: { email: withdrawBtn.dataset.email }
      });
      toast('Paper withdrawn');
      await loadMyPapers();
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }

  const pFilter = e.target.closest('[data-pstatus]');
  if (pFilter) {
    state.paperStatusFilter = pFilter.dataset.pstatus;
    renderAdminPanel();
    return;
  }

  const setStatusBtn = e.target.closest('[data-set-status]');
  if (setStatusBtn) {
    const [paperId, nextStatus] = setStatusBtn.dataset.setStatus.split('|');
    const noteEl = document.querySelector(`[data-note-for="${paperId}"]`);
    try {
      await api(`/api/papers/${encodeURIComponent(paperId)}`, {
        method: 'PATCH',
        json: { status: nextStatus, reviewer_notes: noteEl ? noteEl.value : undefined }
      });
      toast(`${paperId} marked as ${nextStatus}`);
      await renderChairView();
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }

  const saveNoteBtn = e.target.closest('[data-save-note]');
  if (saveNoteBtn) {
    const paperId = saveNoteBtn.dataset.saveNote;
    const noteEl = document.querySelector(`[data-note-for="${paperId}"]`);
    try {
      await api(`/api/papers/${encodeURIComponent(paperId)}`, {
        method: 'PATCH',
        json: { reviewer_notes: noteEl ? noteEl.value : '' }
      });
      toast(`Saved reviewer note for ${paperId}`);
      await renderChairView();
    } catch (err) {
      toast(err.message, true);
    }
    return;
  }

  if (e.target.id === 'export-csv-btn') {
    try {
      const csvText = await api('/api/papers/export.csv');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csvText], { type: 'text/csv' }));
      a.download = 'icast2027-papers.csv';
      a.click();
      toast('CSV exported');
    } catch (err) {
      toast(err.message, true);
    }
  }
});

// Boot
(async function init() {
  try {
    await loadBootstrapData();
  } catch (err) {
    toast('Could not reach backend API. Make sure node server.js is running.', true);
  }
  route();
})();
