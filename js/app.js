// App shell: hash router + views (home, LO, lesson, activity, progress, leaderboard, lecturer).
import * as store from './store.js';
import * as fb from './firebase.js';
import * as game from './game.js';
import { icon } from './icons.js';
import { renderActivity, TYPE_INFO, esc, mountPlaygrounds } from './activities.js';

const view = document.getElementById('view');
let course = null;
const cache = new Map();
const { allActivities, loProgress } = game;

/* ---------- data loading ---------- */
async function fetchCached(url, kind) {
  if (!cache.has(url)) {
    cache.set(url, fetch(url).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`);
      return kind === 'json' ? r.json() : r.text();
    }).catch((e) => { cache.delete(url); throw e; }));
  }
  return cache.get(url);
}
const getJSON = (u) => fetchCached(u, 'json');
const getText = (u) => fetchCached(u, 'text');

/* ---------- course helpers ---------- */
function findLO(id) { return course.los.find((l) => l.id === id); }
function findSession(id) {
  for (const lo of course.los) {
    const i = (lo.sessions || []).findIndex((s) => s.id === id);
    if (i >= 0) return { lo, s: lo.sessions[i], index: i };
  }
  return null;
}
function findActivity(id) {
  for (const lo of course.los) {
    const list = allActivities(lo);
    const i = list.findIndex((a) => a.id === id);
    if (i >= 0) return { lo, a: list[i], list, index: i };
  }
  return null;
}
/** Setup sessions are not numbered; the rest are Session 1, 2, 3… */
function sessionLabel(lo, s) {
  if (s.kind === 'setup') return { long: 'Setup guide', short: 'S0', node: icon('wrench') };
  const n = lo.sessions.filter((x) => x.kind !== 'setup').indexOf(s) + 1;
  return { long: `Session ${n}`, short: `S${n}`, node: String(n) };
}
function sessionDone(s) {
  return store.isRead(s.id) && s.activities.every((a) => (store.getResult(a.id)?.best || 0) >= a.points);
}
function sessionXP(s) {
  return game.XP.perLesson + s.activities.reduce((t, a) => t + a.points * game.XP.perPoint + game.XP.perPerfect, 0);
}
const actXP = (a) => a.points * game.XP.perPoint + game.XP.perPerfect;
const fmt = (n) => n.toLocaleString();

/** The single best thing for this student to do next. */
function nextUp() {
  for (const lo of course.los.filter((l) => l.available)) {
    for (const s of lo.sessions) {
      if (!store.isRead(s.id)) return { kind: 'lesson', lo, s, href: `#/lesson/${s.id}`, title: s.title, sub: `${lo.code} · ${sessionLabel(lo, s).long}`, cta: 'Start lesson' };
      const a = s.activities.find((x) => !store.getResult(x.id));
      if (a) return { kind: 'activity', lo, a, href: `#/activity/${a.id}`, title: a.title, sub: `${lo.code} · ${sessionLabel(lo, s).long} · ${TYPE_INFO[a.type]?.label || ''}`, cta: 'Start activity' };
    }
    const f = (lo.final || []).find((x) => !store.getResult(x.id));
    if (f) return { kind: 'activity', lo, a: f, href: `#/activity/${f.id}`, title: f.title, sub: `${lo.code} · Final check`, cta: 'Take the final check' };
  }
  for (const lo of course.los.filter((l) => l.available)) {
    const a = allActivities(lo).find((x) => (store.getResult(x.id)?.best || 0) < x.points);
    if (a) return { kind: 'retry', lo, a, href: `#/activity/${a.id}`, title: a.title, sub: `Best so far ${store.getResult(a.id).best}/${a.points} · go for full marks`, cta: 'Improve your score' };
  }
  return null;
}

/* ---------- small UI pieces ---------- */
function statusChip(a) {
  const r = store.getResult(a.id);
  if (!r) return `<span class="chip-xp">+${actXP(a)} XP</span>`;
  const full = r.best >= a.points;
  return `<span class="status ${full ? 'done' : 'partial'}">${full ? icon('check') : ''}${r.best}/${a.points}</span>`;
}
function progressBar(p, label = true) {
  return `${label ? `<div class="progress-label"><span>${p.done}/${p.count} activities</span><span>${p.got}/${p.max} pts</span></div>` : ''}
    <div class="progress" role="progressbar" aria-valuenow="${p.pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${p.pct}%"></span></div>`;
}
function xpBar(lv, cls = '') {
  return `<div class="xpbar ${cls}" role="progressbar" aria-label="Progress to level ${lv.level + 1}" aria-valuenow="${lv.pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${lv.pct}%"></span></div>`;
}
const crumbs = (parts) => `<nav class="crumbs" aria-label="Breadcrumb">${parts.map(([t, h]) => (h ? `<a href="${h}">${esc(t)}</a>` : `<strong>${esc(t)}</strong>`)).join('<span aria-hidden="true">/</span>')}</nav>`;
function actRow(a) {
  const t = TYPE_INFO[a.type] || { icon: 'star', label: a.type };
  const r = store.getResult(a.id);
  const state = !r ? '' : r.best >= a.points ? 'is-done' : 'is-partial';
  return `<li><a class="act-row ${state}" href="#/activity/${a.id}"><span class="act-icon t-${a.type}">${icon(t.icon)}</span>
    <span class="act-title">${esc(a.title)}<small>${esc(t.label)} · ${a.points} pts</small></span>${statusChip(a)}<span class="act-go">${icon('arrow-right')}</span></a></li>`;
}
function signInNotice(text) {
  return `<div class="notice">${icon('info')}<div>${text}</div><button class="btn btn-small btn-primary" type="button" data-signin>Sign in with Google</button></div>`;
}
function firstName() {
  const n = fb.currentProfile()?.fullName || fb.currentUser()?.displayName || '';
  return n.trim().split(/\s+/)[0] || '';
}

/* ---------- views ---------- */
function homeView() {
  const lv = game.currentLevel();
  const st = game.streak();
  const ach = game.achievements();
  const earned = ach.filter((a) => a.earned).length;
  const total = store.totalScore();
  const next = nextUp();
  const name = firstName();
  const soon = ach.filter((a) => !a.earned).sort((a, b) => b.pct - a.pct).slice(0, 3);

  return `
    <section class="hero">
      <div class="hero-main">
        <p class="eyebrow">${esc(course.title)}</p>
        <h1>${name ? `Welcome back, ${esc(name)}` : 'Learn databases by doing'}</h1>
        <p class="hero-lead">${esc(course.tagline)}</p>
        <div class="player">
          <div class="player-level"><span>${lv.level}</span></div>
          <div class="player-info">
            <div class="player-row"><strong>Level ${lv.level} · ${esc(lv.title)}</strong><span>${fmt(lv.xp)} XP</span></div>
            ${xpBar(lv, 'on-dark')}
            <small>${fmt(lv.toGo)} XP to level ${lv.level + 1}</small>
          </div>
        </div>
        <div class="hero-stats">
          <span>${icon('flame')}<strong>${st.current}</strong> day streak</span>
          <span>${icon('medal')}<strong>${earned}/${ach.length}</strong> achievements</span>
          <span>${icon('target')}<strong>${total}</strong> points</span>
        </div>
      </div>
      <div class="hero-next">
        ${next ? `<p class="eyebrow">${next.kind === 'retry' ? 'Go for full marks' : 'Up next'}</p>
          <div class="next-card">
            <span class="next-icon">${icon(next.kind === 'lesson' ? 'book' : (TYPE_INFO[next.a?.type]?.icon || 'play'))}</span>
            <div><strong>${esc(next.title)}</strong><small>${esc(next.sub)}</small></div>
          </div>
          <a class="btn btn-light btn-block" href="${next.href}">${icon('play')} ${esc(next.cta)}</a>`
        : `<p class="eyebrow">All done</p><div class="next-card"><span class="next-icon">${icon('trophy')}</span><div><strong>You have completed everything available.</strong><small>New sessions are added during the module.</small></div></div>`}
      </div>
    </section>
    ${!fb.enabled ? `<div class="notice">${icon('info')}<div><strong>Offline mode.</strong> Your progress is saved in this browser only.</div></div>` : ''}
    ${fb.enabled && fb.isReady() && !fb.currentUser() ? signInNotice('<strong>Sign in to save your progress.</strong> You can read and practise without signing in, but your XP and scores are only kept in this browser.') : ''}

    <div class="section-head"><h2>Your learning path</h2><a href="#/dashboard" class="link-more">View progress ${icon('arrow-right')}</a></div>
    <div class="lo-grid">
      ${course.los.map((lo) => {
        if (!lo.available) {
          return `<div class="lo-card is-locked"><div class="lo-card-top"><span class="lo-icon">${icon(lo.icon || 'lock')}</span><span class="lo-tag">${esc(lo.code)}</span><span class="pill">${icon('lock')} Coming soon</span></div>
            <h3>${esc(lo.title)}</h3><p>${esc(lo.summary)}</p></div>`;
        }
        const p = loProgress(lo);
        return `<a class="lo-card" href="#/lo/${lo.id}"><div class="lo-card-top"><span class="lo-icon">${icon(lo.icon || 'book')}</span><span class="lo-tag">${esc(lo.code)}</span>${game.ring(p.pct, '', 48, 5)}</div>
          <h3>${esc(lo.title)}</h3><p>${esc(lo.summary)}</p>
          <div class="lo-card-foot"><span>${lo.sessions.length} session${lo.sessions.length === 1 ? '' : 's'} · ${p.count} activities</span><span>${p.got}/${p.max} pts</span></div></a>`;
      }).join('')}
    </div>

    ${soon.length ? `<div class="section-head"><h2>Next achievements</h2><a href="#/dashboard#achievements" class="link-more">See all ${icon('arrow-right')}</a></div>
    <div class="ach-grid compact">${soon.map(achCard).join('')}</div>` : ''}`;
}

function achCard(a) {
  const p = a.progress;
  return `<div class="ach ${a.earned ? 'is-earned' : ''}">
    ${game.medal(a)}
    <div class="ach-body"><strong>${esc(a.name)}</strong><small>${esc(a.desc)}</small>
      ${a.earned ? `<span class="ach-state">${icon('check')} Unlocked</span>`
        : `<div class="mini-bar"><span style="width:${a.pct}%"></span></div><span class="ach-state">${p.prefix || ''}${p.now}${p.unit || ''} / ${p.prefix || ''}${p.goal}${p.unit || ''}</span>`}
    </div></div>`;
}

function loView(id) {
  const lo = findLO(id);
  if (!lo || !lo.available) return notFound();
  const p = loProgress(lo);
  const sessionsHtml = lo.sessions.map((s) => {
    const lab = sessionLabel(lo, s);
    const read = store.isRead(s.id);
    const done = sessionDone(s);
    const started = read || s.activities.some((a) => store.getResult(a.id));
    return `
      <section class="path-step ${done ? 'is-done' : started ? 'is-active' : ''} ${s.kind === 'setup' ? 'is-setup' : ''}">
        <div class="path-node" aria-hidden="true">${done ? icon('check') : lab.node}</div>
        <div class="session">
          <div class="session-head">
            <div class="grow"><p class="eyebrow">${esc(lab.long)} · up to ${fmt(sessionXP(s))} XP</p><h2>${esc(s.title)}</h2><p>${esc(s.summary)}</p></div>
            <a class="btn ${read ? '' : 'btn-primary'}" href="#/lesson/${s.id}">${icon(read ? 'check' : 'book')} ${read ? 'Read again' : s.kind === 'setup' ? 'Open the guide' : 'Read lesson'}</a>
          </div>
          <ul class="act-list">${s.activities.map(actRow).join('')}</ul>
        </div>
      </section>`;
  }).join('');
  const nonSetup = lo.sessions.filter((s) => s.kind !== 'setup').length;
  return `
    ${crumbs([['Learning path', '#/'], [lo.code, null]])}
    <header class="page-head">
      <span class="lo-icon big">${icon(lo.icon || 'book')}</span>
      <div class="grow"><p class="eyebrow">${esc(lo.code)}</p><h1>${esc(lo.title)}</h1><p class="muted">${esc(lo.summary)}</p></div>
      <div class="page-head-stat">${game.ring(p.pct, '', 84, 8)}<small>${p.got}/${p.max} pts</small></div>
    </header>
    <div class="path">
      ${sessionsHtml}
      ${(lo.upcoming || []).map((u, i) => `
        <section class="path-step is-locked">
          <div class="path-node" aria-hidden="true">${icon('lock')}</div>
          <div class="session"><div class="session-head"><div class="grow"><p class="eyebrow">Session ${nonSetup + i + 1} · coming soon</p><h2>${esc(u.title)}</h2><p>${esc(u.summary)}</p></div></div></div>
        </section>`).join('')}
      ${lo.final?.length ? `<section class="path-step is-final">
          <div class="path-node" aria-hidden="true">${icon('trophy')}</div>
          <div class="session"><div class="session-head"><div class="grow"><p class="eyebrow">Boss level</p><h2>Final check</h2><p>Test yourself on everything in ${esc(lo.code)}.</p></div></div>
          <ul class="act-list">${lo.final.map(actRow).join('')}</ul></div>
        </section>` : ''}
    </div>`;
}

async function lessonView(id) {
  const found = findSession(id);
  if (!found) return notFound();
  const { lo, s, index } = found;
  const body = await getText(s.file);
  const prev = lo.sessions[index - 1];
  const next = lo.sessions[index + 1];
  const read = store.isRead(s.id);
  return `
    <div class="read-progress" aria-hidden="true"><span id="read-bar"></span></div>
    ${crumbs([['Learning path', '#/'], [lo.code, `#/lo/${lo.id}`], [sessionLabel(lo, s).long, null]])}
    <div class="lesson-layout">
      <aside class="toc" id="toc"></aside>
      <article class="prose" id="lesson">
        ${body}
        <div class="lesson-end">
          <div class="lesson-done ${read ? 'is-done' : ''}" id="lesson-done">
            <span>${icon(read ? 'check-circle' : 'book')}</span>
            <div><strong>${read ? 'Lesson complete' : `Reach this point to earn +${game.XP.perLesson} XP`}</strong>
            <small>${read ? 'You earned XP for reading this lesson.' : 'Scroll all the way through the lesson.'}</small></div>
          </div>
          <h2 style="border:none">Practise what you learned</h2>
          <ul class="act-list boxed">${s.activities.map(actRow).join('')}</ul>
          <div class="pager">
            ${prev ? `<a class="btn" href="#/lesson/${prev.id}">${icon('arrow-left')} ${esc(prev.title)}</a>` : `<a class="btn" href="#/lo/${lo.id}">${icon('arrow-left')} ${esc(lo.code)} overview</a>`}
            ${next ? `<a class="btn" href="#/lesson/${next.id}">${esc(next.title)} ${icon('arrow-right')}</a>` : ''}
          </div>
        </div>
      </article>
    </div>`;
}

function afterLesson(id) {
  // Build table of contents from h2s; mark as read when the end is reached.
  const art = document.getElementById('lesson');
  const toc = document.getElementById('toc');
  if (!art || !toc) return;
  mountPlaygrounds(art);
  art.querySelectorAll('[data-copy-code]').forEach((b) => b.addEventListener('click', async () => {
    const code = b.closest('.cmd')?.querySelector('code')?.textContent || '';
    try { await navigator.clipboard.writeText(code); toast('Copied to clipboard'); } catch { toast(code); }
  }));
  // In-page links (href="#section") must scroll, not change the hash route.
  art.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || a.getAttribute('href').startsWith('#/')) return;
    e.preventDefault();
    document.getElementById(a.getAttribute('href').slice(1))?.scrollIntoView({ behavior: 'smooth' });
  });
  const heads = [...art.querySelectorAll('h2')].filter((h) => !h.closest('.lesson-end'));
  heads.forEach((h, i) => { if (!h.id) h.id = `sec-${i + 1}`; });
  toc.innerHTML = `<h4>On this page</h4><ol>${heads.map((h) => `<li><a href="#${h.id}" data-target="${h.id}">${esc(h.textContent)}</a></li>`).join('')}</ol>`;
  toc.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-target]');
    if (!a) return;
    e.preventDefault(); // keep the hash route intact
    document.getElementById(a.dataset.target).scrollIntoView({ behavior: 'smooth' });
  });
  const links = [...toc.querySelectorAll('a')];
  const spy = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) links.forEach((l) => l.classList.toggle('active', l.dataset.target === en.target.id));
    });
  }, { rootMargin: '-80px 0px -70% 0px' });
  heads.forEach((h) => spy.observe(h));

  const bar = document.getElementById('read-bar');
  const end = art.querySelector('.lesson-end');
  const onScroll = () => {
    const rect = art.getBoundingClientRect();
    const pct = Math.max(0, Math.min(100, ((window.innerHeight - rect.top) / rect.height) * 100));
    if (bar) bar.style.width = `${pct}%`;
    if (!store.isRead(id) && end.getBoundingClientRect().top < window.innerHeight) {
      const before = game.snapshot();
      store.markRead(id);
      const box = document.getElementById('lesson-done');
      if (box) {
        box.classList.add('is-done');
        box.innerHTML = `<span>${icon('check-circle')}</span><div><strong>Lesson complete · +${game.XP.perLesson} XP</strong><small>Now try the activities below.</small></div>`;
      }
      const res = game.celebrate(before);
      if (!res.levelUp && !res.unlocked.length) xpToast(res.gained, 'Lesson complete');
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  cleanup = () => { spy.disconnect(); window.removeEventListener('scroll', onScroll); };
}

async function activityView(id) {
  const found = findActivity(id);
  if (!found) return notFound();
  const { lo, a, list, index } = found;
  const def = await getJSON(a.file);
  const r = store.getResult(id);
  const t = TYPE_INFO[a.type] || { icon: 'star', label: a.type };
  const next = list[index + 1];
  setTimeout(() => mountActivity(def, a, next, lo), 0);
  const where = a.session ? sessionLabel(lo, a.session).long : 'Final check';
  return `
    ${crumbs([['Learning path', '#/'], [lo.code, `#/lo/${lo.id}`], [where, a.session ? `#/lesson/${a.session.id}` : null], [a.title, null]])}
    <header class="act-head">
      <span class="act-icon big t-${a.type}">${icon(t.icon)}</span>
      <div class="grow">
        <p class="eyebrow">${esc(t.label)}</p>
        <h1>${esc(a.title)}</h1>
        <div class="act-meta"><span class="pill">${icon('target')} ${a.points} pts</span><span class="pill pill-xp">${icon('zap')} up to ${actXP(a)} XP</span>
          ${r ? `<span class="status ${r.best >= a.points ? 'done' : 'partial'}">Best ${r.best}/${a.points} · ${r.attempts} attempt${r.attempts === 1 ? '' : 's'}</span>` : ''}</div>
      </div>
      ${a.session ? `<a class="btn btn-small" href="#/lesson/${a.session.id}">${icon('book')} Review lesson</a>` : ''}
    </header>
    ${def.instructions ? `<div class="instructions">${def.instructions}</div>` : ''}
    <div id="result-slot"></div>
    <div class="act-body" id="act-body"></div>`;
}

function mountActivity(def, a, next, lo) {
  const body = document.getElementById('act-body');
  const slot = document.getElementById('result-slot');
  if (!body) return;
  const start = () => {
    slot.innerHTML = '';
    body.classList.remove('locked-ui');
    renderActivity(body, def, {
      submit: async (correct, total) => {
        const before = game.snapshot();
        const score = Math.round((a.points * correct) / total);
        const res = await store.saveResult(a.id, score, a.points);
        const fx = game.celebrate(before);
        const pct = Math.round((correct / total) * 100);
        const msg = pct === 100 ? 'Perfect score!' : pct >= 70 ? 'Well done!' : pct >= 40 ? 'Good effort. Review the feedback and try again.' : 'Keep practising: read the feedback, revisit the lesson, then retry.';
        const extra = res.prevBest === null ? 'First attempt recorded.'
          : res.improved ? `New best! (previous best ${res.prevBest}/${a.points})` : `Your best stays at ${res.rec.best}/${a.points}. Only your best attempt counts.`;
        const stars = pct === 100 ? 3 : pct >= 70 ? 2 : pct >= 40 ? 1 : 0;
        slot.innerHTML = `<div class="result ${pct === 100 ? 'is-perfect' : ''}">
          <div class="result-score">
            <div class="stars" aria-label="${stars} of 3 stars">${[1, 2, 3].map((k) => `<span class="${k <= stars ? 'on' : ''}" style="animation-delay:${k * 0.15}s">${icon('star')}</span>`).join('')}</div>
            <strong>${score}<small>/${a.points}</small></strong>
          </div>
          <div class="grow"><p><strong>${msg}</strong> You got ${correct} of ${total} right.</p>
            <p class="muted">${extra}${fb.enabled && !fb.currentUser() ? ' Sign in to save your progress to the cloud.' : ''}</p>
            ${fx.gained > 0 ? `<span class="xp-gain">${icon('zap')} +${fx.gained} XP</span>` : ''}
          </div>
          <div class="btn-row">
            <button class="btn" type="button" data-retry>${icon('refresh')} Try again</button>
            ${next ? `<a class="btn btn-primary" href="#/activity/${next.id}">Next activity ${icon('arrow-right')}</a>` : `<a class="btn btn-primary" href="#/lo/${lo.id}">Back to ${esc(lo.code)}</a>`}
          </div>
        </div>`;
        if (pct === 100 && !fx.levelUp && !fx.unlocked.length) game.confetti(40);
        slot.querySelector('[data-retry]').addEventListener('click', () => { start(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
        slot.scrollIntoView({ behavior: 'smooth', block: 'center' });
      },
    });
  };
  start();
}

async function dashboardView() {
  const avail = course.los.filter((l) => l.available);
  const total = store.totalScore();
  const max = avail.reduce((s, l) => s + loProgress(l).max, 0);
  const results = store.allResults();
  const attempts = Object.values(results).reduce((s, r) => s + r.attempts, 0);
  const lv = game.currentLevel();
  const xb = game.xpBreakdown();
  const st = game.streak();
  const ach = game.achievements();
  const user = fb.currentUser();
  const prof = fb.currentProfile();
  const name = prof?.fullName || user?.displayName || 'Guest learner';
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || 'G';

  let profileBlock = '';
  let className = '';
  if (fb.enabled && user && prof?.classCode) {
    className = await fb.getClassName(prof.classCode);
    profileBlock = `<h2>My profile</h2>
      <form id="profile-form" class="form-card">
        <div class="form-row"><span class="form-label">Google account</span><span>${esc(user.email || '')}</span></div>
        <div class="form-row"><span class="form-label">Class</span><span>${esc(className)} <code>${esc(prof.classCode)}</code></span></div>
        <label class="field">Full name<input name="fullName" required maxlength="80" value="${esc(prof.fullName || '')}"></label>
        <label class="field">Registration number<input name="regNo" required maxlength="30" value="${esc(prof.regNo || '')}"></label>
        <div><button class="btn btn-primary" type="submit">Save profile</button></div>
      </form>`;
  }

  setTimeout(() => {
    document.getElementById('reset-btn')?.addEventListener('click', () => {
      if (confirm('Clear all progress saved in this browser? (Cloud scores, if you are signed in, are not deleted.)')) {
        store.resetLocal(); toast('Local progress cleared'); route();
      }
    });
    document.getElementById('profile-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try { await fb.saveProfile({ fullName: String(f.get('fullName')), regNo: String(f.get('regNo')) }); toast('Profile saved'); }
      catch (err) { console.warn(err); toast('Could not save. Please try again.'); }
    });
    if (location.hash.endsWith('#achievements')) document.getElementById('achievements')?.scrollIntoView();
  }, 0);

  return `
    ${crumbs([['Learning path', '#/'], ['My progress', null]])}
    ${fb.enabled && !user ? signInNotice('You are not signed in. Your progress is saved in this browser only.') : ''}
    <section class="profile-card">
      <div class="avatar">${user?.photoURL ? `<img src="${esc(user.photoURL)}" alt="" referrerpolicy="no-referrer">` : esc(initials)}<span class="avatar-level">${lv.level}</span></div>
      <div class="grow">
        <h1>${esc(name)}</h1>
        <p class="muted">${className ? `${esc(className)} · ` : ''}Level ${lv.level} · ${esc(lv.title)}</p>
        ${xpBar(lv)}
        <div class="xp-row"><span><strong>${fmt(lv.xp)}</strong> XP</span><span>${fmt(lv.toGo)} XP to level ${lv.level + 1}</span></div>
      </div>
    </section>

    <div class="stat-row">
      <div class="stat"><span class="stat-icon s-xp">${icon('zap')}</span><div><strong>${fmt(lv.xp)}</strong><span>total XP</span></div></div>
      <div class="stat"><span class="stat-icon s-streak">${icon('flame')}</span><div><strong>${st.current}</strong><span>day streak · best ${st.best}</span></div></div>
      <div class="stat"><span class="stat-icon s-pts">${icon('target')}</span><div><strong>${total}<small>/${max}</small></strong><span>points (${max ? Math.round((total / max) * 100) : 0}%)</span></div></div>
      <div class="stat"><span class="stat-icon s-ach">${icon('medal')}</span><div><strong>${ach.filter((a) => a.earned).length}<small>/${ach.length}</small></strong><span>achievements</span></div></div>
    </div>

    <div class="two-col">
      <section class="panel">
        <h3>How you earned your XP</h3>
        <ul class="xp-list">
          <li><span>${icon('target')} Activity points <small>${xb.counts.points} pts × ${game.XP.perPoint}</small></span><strong>${fmt(xb.points)}</strong></li>
          <li><span>${icon('book')} Lessons read <small>${xb.counts.lessons} × ${game.XP.perLesson}</small></span><strong>${fmt(xb.lessons)}</strong></li>
          <li><span>${icon('star')} Full-marks bonus <small>${xb.counts.perfect} × ${game.XP.perPerfect}</small></span><strong>${fmt(xb.perfect)}</strong></li>
          <li class="total"><span>Total</span><strong>${fmt(xb.total)} XP</strong></li>
        </ul>
        <p class="muted small">Only your <strong>best</strong> attempt at each activity counts, so retrying can only raise your XP.</p>
      </section>
      <section class="panel">
        <h3>Study streak</h3>
        <div class="streak-cal">${st.last14.map((d) => `<span class="${d.on ? 'on' : ''} ${d.today ? 'today' : ''}" title="${d.on ? 'Studied' : 'No activity'}"><i></i><small>${d.label}</small></span>`).join('')}</div>
        <p class="muted small">${st.activeToday ? `${icon('flame')} You studied today. Come back tomorrow to keep your ${st.current}-day streak.` : st.current ? `Do one activity or lesson today to keep your ${st.current}-day streak alive.` : 'Read a lesson or finish an activity to start a streak.'} Studied on ${st.total} day${st.total === 1 ? '' : 's'} in total, ${attempts} attempts made.</p>
      </section>
    </div>

    <h2 id="achievements">Achievements</h2>
    <div class="ach-grid">${ach.map(achCard).join('')}</div>

    ${avail.map((lo) => `
      <h2>${esc(lo.code)}: ${esc(lo.title)}</h2>
      <div class="table-wrap"><table class="data-table">
        <thead><tr><th>Activity</th><th>Best</th><th>Attempts</th><th>Last attempt</th></tr></thead>
        <tbody>${allActivities(lo).map((a) => {
          const r = results[a.id];
          return `<tr><td><a href="#/activity/${a.id}">${esc(a.title)}</a></td><td>${statusChip(a)}</td><td>${r ? r.attempts : '–'}</td><td>${r?.last ? new Date(r.last).toLocaleString() : '–'}</td></tr>`;
        }).join('')}</tbody>
      </table></div>`).join('')}
    ${profileBlock}
    <p style="margin-top:2rem"><button class="btn btn-small" id="reset-btn" type="button">Clear progress in this browser</button></p>`;
}

/* ---------- class leaderboard (opt-in) ---------- */
async function leaderboardView() {
  const head = `${crumbs([['Learning path', '#/'], ['Leaderboard', null]])}
    <header class="page-head"><span class="lo-icon big">${icon('trophy')}</span>
      <div class="grow"><p class="eyebrow">Class leaderboard</p><h1>Leaderboard</h1><p class="muted">See how your XP compares with classmates. It is opt-in: only students who join appear, under the display name they choose.</p></div></header>`;
  if (!fb.enabled) return `${head}<div class="notice">${icon('info')}<div>The leaderboard needs sign-in, which is not switched on.</div></div>`;
  if (!fb.currentUser()) return `${head}${signInNotice('Sign in and enrol in your class to see the class leaderboard.')}`;
  if (fb.isAdmin() && !fb.canUseBoard()) return `${head}<div class="notice">${icon('info')}<div>Lecturer accounts are not on a class leaderboard. Each student only sees their own class. You can see every student's scores on the <a href="#/admin">Lecturer page</a>.</div></div>`;
  if (!fb.canUseBoard()) return `${head}<p>Enrol in your class first.</p>`;

  const lv = game.currentLevel();
  const mine = fb.boardEntry();
  setTimeout(() => {
    document.getElementById('board-join')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type=submit]');
      btn.disabled = true;
      try { await fb.joinBoard(String(new FormData(e.target).get('displayName')), lv.xp, lv.level); toast('You joined the leaderboard'); route(); }
      catch (ex) { console.warn(ex); toast(ex.message?.startsWith('Missing or insufficient') ? 'Could not join. Please try again.' : ex.message); btn.disabled = false; }
    });
    document.getElementById('board-leave')?.addEventListener('click', async () => {
      if (!confirm('Leave the leaderboard? Your entry is removed. Your scores and XP are not affected.')) return;
      try { await fb.leaveBoard(); toast('You left the leaderboard'); route(); } catch (ex) { toast(ex.message); }
    });
  }, 0);

  if (!mine) {
    return `${head}
      <form id="board-join" class="form-card join-card">
        <h3>${icon('users')} Join your class leaderboard</h3>
        <p class="muted">Your <strong>display name, level and XP</strong> become visible to classmates in your class only. Your registration number, email and individual scores stay private. You can leave at any time.</p>
        <label class="field">Display name<input name="displayName" required maxlength="40" value="${esc(fb.defaultDisplayName())}"></label>
        <div><button class="btn btn-primary" type="submit">${icon('trophy')} Join leaderboard</button></div>
      </form>`;
  }

  let rows = [];
  try { rows = await fb.listBoard(); } catch (e) { console.warn(e); return `${head}<p>Could not load the leaderboard. Please try again later.</p>`; }
  const me = fb.currentUser().uid;
  const rank = rows.findIndex((r) => r.uid === me) + 1;
  const podium = rows.slice(0, 3);
  const order = [1, 0, 2].filter((i) => podium[i]);
  return `${head}
    <div class="board-me"><span>${icon('medal')} You are <strong>#${rank || '–'}</strong> of ${rows.length} as <strong>${esc(mine.displayName)}</strong></span>
      <button class="btn btn-small" id="board-leave" type="button">${icon('eye-off')} Leave leaderboard</button></div>
    ${podium.length ? `<div class="podium">${order.map((i) => `<div class="podium-col p${i + 1} ${podium[i].uid === me ? 'is-me' : ''}">
        <span class="podium-avatar">${esc((podium[i].displayName || '?')[0].toUpperCase())}</span>
        <strong>${esc(podium[i].displayName)}</strong><small>Level ${podium[i].level} · ${fmt(podium[i].xp)} XP</small>
        <div class="podium-block">${i === 0 ? icon('crown') : ''}<span>${i + 1}</span></div></div>`).join('')}</div>` : ''}
    <div class="table-wrap"><table class="data-table board-table">
      <thead><tr><th>Rank</th><th>Student</th><th>Level</th><th>XP</th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr class="${r.uid === me ? 'is-me' : ''}"><td><span class="rank r${i + 1}">${i + 1}</span></td><td>${esc(r.displayName)}${r.uid === me ? ' <span class="pill">You</span>' : ''}</td>
        <td>${r.level} · ${esc(game.levelFor(r.xp).title)}</td><td><strong>${fmt(r.xp)}</strong></td></tr>`).join('')}</tbody>
    </table></div>
    <p class="muted small">Rankings update when students make progress. XP comes from activity points, lessons read and full-marks bonuses.</p>`;
}

/* ---------- enrolment (signed in, no class yet) ---------- */
function enrolView() {
  const user = fb.currentUser();
  setTimeout(() => {
    const form = document.getElementById('enrol-form');
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const err = document.getElementById('enrol-error');
      const btn = form.querySelector('button[type=submit]');
      err.hidden = true;
      btn.disabled = true;
      btn.textContent = 'Checking…';
      try {
        const className = await fb.enrol({ code: f.get('code'), fullName: String(f.get('fullName')), regNo: String(f.get('regNo')) });
        toast(`Enrolled in ${className}`);
        game.confetti(60);
        location.hash = '#/';
        route();
      } catch (ex) {
        console.warn(ex);
        err.textContent = ex.message?.startsWith('Missing or insufficient') ? 'Could not enrol. Check the class code with your lecturer.' : ex.message;
        err.hidden = false;
        btn.disabled = false;
        btn.textContent = 'Enrol';
      }
    });
  }, 0);
  return `
    <div class="enrol-wrap">
      <span class="lo-icon big">${icon('graduation')}</span>
      <h1>Enrol in your class</h1>
      <p class="muted">One last step. Enter the <strong>class code</strong> your lecturer gave you, plus your details. You only do this once.</p>
      <form id="enrol-form" class="form-card">
        <div class="form-row"><span class="form-label">Signed in as</span><span>${esc(user?.email || '')} <button type="button" class="linklike" data-signout>(not you?)</button></span></div>
        <label class="field">Class code<input name="code" required autocomplete="off" placeholder="e.g. DDD-2026-JAN" style="text-transform:uppercase"></label>
        <label class="field">Full name<input name="fullName" required maxlength="80" value="${esc(user?.displayName || '')}"></label>
        <label class="field">Registration number<input name="regNo" required maxlength="30" placeholder="Your college registration number"></label>
        <p class="form-error" id="enrol-error" role="alert" hidden></p>
        <div><button class="btn btn-primary" type="submit">Enrol</button></div>
      </form>
    </div>`;
}

/* ---------- lecturer page ---------- */
async function adminView() {
  if (!fb.enabled) return `<h1>Lecturer page</h1><p>Connect Firebase first (see README).</p>`;
  if (!fb.currentUser()) return `<h1>Lecturer page</h1><p>Please <button class="btn btn-small btn-primary" type="button" data-signin>sign in</button> with your lecturer account.</p>`;
  if (!fb.isAdmin()) return `<h1>Lecturer page</h1><p>This page is for lecturers only.</p>`;

  const [classes, students] = await Promise.all([fb.listClasses(), fb.loadClassData()]);
  const acts = course.los.filter((l) => l.available).flatMap((lo) => allActivities(lo).map((a) => ({ ...a, lo })));
  const maxTotal = acts.reduce((s, a) => s + a.points, 0);
  const label = (a) => {
    if (!a.session) return `${a.lo.code} F`;
    return `${a.lo.code === 'LO1' ? '' : `${a.lo.code} `}${sessionLabel(a.lo, a.session).short}.${a.session.activities.findIndex((x) => x.id === a.id) + 1}`;
  };
  const counts = {};
  students.forEach((s) => { if (s.classCode) counts[s.classCode] = (counts[s.classCode] || 0) + 1; });
  const filter = adminState.cls;
  const q = adminState.q.toLowerCase();
  const rows = students
    .filter((s) => s.classCode && (filter === 'all' || s.classCode === filter))
    .filter((s) => !q || `${s.fullName} ${s.regNo} ${s.email}`.toLowerCase().includes(q))
    .map((s) => {
      const total = acts.reduce((sum, a) => sum + (s.progress[a.id]?.best || 0), 0);
      const last = Math.max(0, ...Object.values(s.progress).map((p) => p.last || 0));
      return { s, total, last };
    })
    .sort((a, b) => String(a.s.regNo).localeCompare(String(b.s.regNo), undefined, { numeric: true }));

  adminCache = { rows, acts, maxTotal, label };

  setTimeout(bindAdmin, 0);
  return `
    ${crumbs([['Learning path', '#/'], ['Lecturer', null]])}
    <h1>Lecturer page</h1>
    ${fb.emulator ? `<div class="notice">${icon('info')}<div>Emulator mode: this is local test data, not your live project.</div></div>` : ''}
    <h2>Class codes</h2>
    <form id="class-form" class="form-card form-inline">
      <label class="field">New class code<input name="code" required placeholder="DDD-2026-JAN" style="text-transform:uppercase"></label>
      <label class="field">Class name<input name="name" required maxlength="80" placeholder="BSc SE – January 2026 intake"></label>
      <div><button class="btn btn-primary" type="submit">Create code</button></div>
    </form>
    <div class="table-wrap" style="margin-bottom:1.6rem"><table class="data-table">
      <thead><tr><th>Code</th><th>Class</th><th>Students</th><th>Enrolment</th></tr></thead>
      <tbody>${classes.length ? classes.map((c) => `<tr>
        <td><code>${esc(c.code)}</code> <button class="btn btn-small" type="button" data-copy="${esc(c.code)}">${icon('copy')} Copy</button></td>
        <td>${esc(c.name)}</td><td>${counts[c.code] || 0}</td>
        <td><button class="btn btn-small" type="button" data-toggle-class="${esc(c.code)}" data-active="${c.active}"><span class="dot ${c.active ? 'on' : ''}"></span>${c.active ? 'Open: click to close' : 'Closed: click to open'}</button></td>
      </tr>`).join('') : '<tr><td colspan="4">No class codes yet. Create one above and share it with your students.</td></tr>'}</tbody>
    </table></div>

    <h2>Students (${rows.length})</h2>
    <div class="btn-row" style="margin-bottom:.8rem">
      <select id="cls-filter" class="input">
        <option value="all">All classes</option>
        ${classes.map((c) => `<option value="${esc(c.code)}" ${filter === c.code ? 'selected' : ''}>${esc(c.name)} (${esc(c.code)})</option>`).join('')}
      </select>
      <input id="stu-search" class="input" type="search" placeholder="Search name, reg. no or email" value="${esc(adminState.q)}">
      <button class="btn" type="button" id="csv-btn">${icon('download')} Download CSV</button>
      <button class="btn" type="button" id="refresh-btn">${icon('refresh')} Refresh</button>
    </div>
    <div class="table-wrap"><table class="data-table admin-table">
      <thead><tr><th>Reg. no</th><th>Name</th><th>Class</th><th>Total</th><th>%</th>
        ${acts.map((a) => `<th title="${esc(a.title)} (${a.points} pts)">${esc(label(a))}</th>`).join('')}
        <th>Last active</th><th></th></tr></thead>
      <tbody>${rows.length ? rows.map(({ s, total, last }) => `<tr>
        <td>${esc(s.regNo || '')}</td>
        <td>${esc(s.fullName || s.name || '')}<br><small class="muted">${esc(s.email || '')}</small></td>
        <td><code>${esc(s.classCode)}</code></td>
        <td><strong>${total}</strong>/${maxTotal}</td>
        <td>${maxTotal ? Math.round((total / maxTotal) * 100) : 0}%</td>
        ${acts.map((a) => { const p = s.progress[a.id]; return `<td title="${esc(a.title)}${p ? ` · ${p.attempts} attempt(s)` : ''}">${p ? `${p.best}/${a.points}` : '–'}</td>`; }).join('')}
        <td>${last ? new Date(last).toLocaleDateString() : '–'}</td>
        <td><button class="btn btn-small" type="button" data-remove="${esc(s.uid)}" data-name="${esc(s.fullName || s.email || '')}">Remove</button></td>
      </tr>`).join('') : `<tr><td colspan="${acts.length + 7}">No enrolled students yet.</td></tr>`}</tbody>
    </table></div>
    <p class="muted small" style="margin-top:.6rem">Column key: S0 = setup guide, S1.2 = Session 1 activity 2 (LO2 columns start with "LO2"), F = final quiz. Hover a header for the activity name.</p>`;
}

const adminState = { cls: 'all', q: '' };
let adminCache = null;

function bindAdmin() {
  document.getElementById('class-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try { await fb.createClass(String(f.get('code')), String(f.get('name'))); toast('Class code created'); route(); }
    catch (ex) { toast(ex.message); }
  });
  document.querySelectorAll('[data-toggle-class]').forEach((b) => b.addEventListener('click', async () => {
    try { await fb.setClassActive(b.dataset.toggleClass, b.dataset.active !== 'true'); route(); } catch (ex) { toast(ex.message); }
  }));
  document.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); toast('Code copied'); } catch { toast(b.dataset.copy); }
  }));
  document.getElementById('cls-filter')?.addEventListener('change', (e) => { adminState.cls = e.target.value; route(); });
  let t;
  document.getElementById('stu-search')?.addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(async () => {
      adminState.q = e.target.value;
      await route();
      const box = document.getElementById('stu-search');
      box?.focus(); box?.setSelectionRange(box.value.length, box.value.length);
    }, 350);
  });
  document.getElementById('refresh-btn')?.addEventListener('click', () => route());
  document.getElementById('csv-btn')?.addEventListener('click', downloadCSV);
  document.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm(`Remove ${b.dataset.name} and delete all their scores? This cannot be undone. They can enrol again with a class code.`)) return;
    try { await fb.removeStudent(b.dataset.remove); toast('Student removed'); route(); } catch (ex) { toast(ex.message); }
  }));
}

function downloadCSV() {
  if (!adminCache) return;
  const { rows, acts, maxTotal } = adminCache;
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = ['Registration number', 'Full name', 'Email', 'Class code', 'Total', `Out of`, 'Percent',
    ...acts.map((a) => `${a.title} (/${a.points})`), 'Last active'];
  const lines = rows.map(({ s, total, last }) => [
    s.regNo, s.fullName || s.name, s.email, s.classCode, total, maxTotal, maxTotal ? Math.round((total / maxTotal) * 100) : 0,
    ...acts.map((a) => s.progress[a.id]?.best ?? ''), last ? new Date(last).toISOString().slice(0, 10) : '',
  ]);
  const csv = [header, ...lines].map((r) => r.map(cell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
  a.download = `ddd-scores-${adminState.cls}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function notFound() {
  return `<div class="empty">${icon('search')}<h1>Page not found</h1><p>That page doesn’t exist (yet). <a href="#/">Back to the learning path</a></p></div>`;
}

/* ---------- router ---------- */
let cleanup = null;
async function route() {
  cleanup?.(); cleanup = null;
  let [, name = '', id] = (location.hash || '#/').split('/');
  name = name.split('#')[0];
  id = id?.split('#')[0];
  const navKey = ['dashboard', 'admin', 'leaderboard'].includes(name) ? name : 'home';
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === navKey));
  // Signed-in students without a class must enrol before using the site.
  if (fb.needsEnrolment() && fb.isReady()) name = 'enrol';
  try {
    let out;
    if (name === 'enrol') out = fb.needsEnrolment() ? enrolView() : homeView();
    else if (name === 'admin') out = await adminView();
    else if (!name) out = homeView();
    else if (name === 'lo') out = loView(id);
    else if (name === 'lesson') out = await lessonView(id);
    else if (name === 'activity') out = await activityView(id);
    else if (name === 'dashboard') out = await dashboardView();
    else if (name === 'leaderboard') out = await leaderboardView();
    else out = notFound();
    view.innerHTML = out;
    view.classList.remove('enter'); void view.offsetWidth; view.classList.add('enter');
    if (name === 'lesson') afterLesson(id);
    const titleEl = view.querySelector('h1');
    document.title = `${titleEl ? `${titleEl.textContent.trim()} · ` : ''}DDD Study Hub`;
    if (!location.hash.includes('#achievements')) window.scrollTo(0, 0);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<h1>Something went wrong</h1><p>${esc(e.message)}</p><p>If you opened this file directly, run it through a local web server (see README).</p>`;
  }
}

/* ---------- chrome: player chip, theme, auth, toast ---------- */
let boardTimer;
function updateChrome() {
  const lv = game.currentLevel();
  const st = game.streak();
  const chip = document.getElementById('player-chip');
  chip.innerHTML = `
    <span class="streak-chip ${st.activeToday ? 'is-on' : ''}" title="${st.current}-day study streak">${icon('flame')}${st.current}</span>
    <a class="level-chip" href="#/dashboard" title="Level ${lv.level} · ${esc(lv.title)}: ${lv.xp} XP, ${lv.toGo} XP to next level">
      <span class="level-num">${lv.level}</span>
      <span class="level-meta"><strong>${fmt(lv.xp)} XP</strong>${xpBar(lv, 'tiny')}</span>
    </a>`;
  // Keep the leaderboard entry (if the student joined) in step with their XP.
  clearTimeout(boardTimer);
  boardTimer = setTimeout(() => fb.updateBoard?.(lv.xp, lv.level).catch((e) => console.warn('Leaderboard sync failed', e)), 1500);
}

function initTheme() {
  const root = document.documentElement;
  if (!root.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches) root.dataset.theme = 'dark';
  const btn = document.getElementById('theme-toggle');
  const paint = () => { btn.innerHTML = icon(root.dataset.theme === 'dark' ? 'sun' : 'moon'); };
  paint();
  btn.addEventListener('click', () => {
    const t = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = t;
    localStorage.setItem('ddd-theme', t);
    paint();
  });
}

function renderAuth(user) {
  const slot = document.getElementById('auth-slot');
  const nav = document.querySelector('.topnav');
  nav.querySelector('[data-nav="admin"]')?.remove();
  if (fb.isAdmin()) nav.insertAdjacentHTML('beforeend', `<a href="#/admin" data-nav="admin">${icon('users')}<span>Lecturer</span></a>`);
  if (!fb.enabled) { slot.innerHTML = ''; return; }
  slot.innerHTML = user
    ? `<div class="user-chip">${user.photoURL ? `<img src="${esc(user.photoURL)}" alt="" referrerpolicy="no-referrer">` : ''}<button class="icon-btn" type="button" data-signout title="Sign out" aria-label="Sign out">${icon('logout')}</button></div>`
    : `<button class="btn btn-small btn-primary" type="button" data-signin>Sign in</button>`;
}

document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-signin]')) {
    try { await fb.signIn(); toast('Signed in, progress synced'); } catch (err) { console.warn(err); toast('Sign-in was cancelled or failed.'); }
  } else if (e.target.closest('[data-signout]')) {
    await fb.signOut(); toast('Signed out');
  }
});

let toastTimer;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}
function xpToast(n, label) {
  if (n <= 0) return;
  const t = document.getElementById('toast');
  t.innerHTML = `${icon('zap')} ${esc(label)} · +${n} XP`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

/* ---------- boot ---------- */
async function boot() {
  initTheme();
  try {
    course = await getJSON('content/course.json');
  } catch (e) {
    view.innerHTML = `<h1>Could not load the course</h1><p>${esc(e.message)}</p><p>Open the site through a web server (GitHub Pages, or <code>python -m http.server</code> locally), not by double-clicking index.html.</p>`;
    return;
  }
  game.setCourse(course);
  store.onChange(updateChrome);
  updateChrome();
  fb.onUser((u) => {
    renderAuth(u);
    updateChrome();
    if (fb.isReady()) route();
  });
  window.addEventListener('hashchange', route);
  await route();
  fb.init();
}
boot();
