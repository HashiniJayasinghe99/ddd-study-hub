// Game layer: XP, levels, streaks, achievements and celebrations.
// Everything is derived from the progress store, so it syncs automatically with the student's scores.
import * as store from './store.js';
import { icon } from './icons.js';

export const XP = { perPoint: 10, perLesson: 50, perPerfect: 25 };

// XP needed to reach each level (index 0 = level 1).
const LEVELS = [
  [0, 'Newcomer'], [150, 'Data Explorer'], [350, 'Table Builder'], [600, 'Key Keeper'],
  [900, 'Schema Designer'], [1250, 'Query Crafter'], [1650, 'Join Master'], [2100, 'Normalisation Pro'],
  [2600, 'Database Engineer'], [3200, 'Data Architect'], [3900, 'DB Guru'], [4700, 'Legend'],
];

let course = null;
export function setCourse(c) { course = c; }

/* ---------- course helpers ---------- */
export function allActivities(lo) {
  const list = [];
  for (const s of lo.sessions || []) for (const a of s.activities || []) list.push({ ...a, session: s });
  for (const a of lo.final || []) list.push({ ...a, session: null });
  return list;
}
const availableLOs = () => course.los.filter((l) => l.available);
const everyActivity = () => availableLOs().flatMap(allActivities);
const everySession = () => availableLOs().flatMap((l) => l.sessions || []);

export function loProgress(lo) {
  const acts = allActivities(lo);
  const max = acts.reduce((s, a) => s + a.points, 0);
  const got = acts.reduce((s, a) => s + (store.getResult(a.id)?.best || 0), 0);
  const done = acts.filter((a) => store.getResult(a.id)).length;
  return { max, got, done, count: acts.length, pct: max ? Math.round((got / max) * 100) : 0 };
}

/* ---------- XP & levels ---------- */
export function xpBreakdown() {
  const acts = everyActivity();
  const points = acts.reduce((s, a) => s + Math.min(a.points, store.getResult(a.id)?.best || 0), 0);
  const perfect = acts.filter((a) => (store.getResult(a.id)?.best || 0) >= a.points).length;
  const lessons = everySession().filter((s) => store.isRead(s.id)).length;
  const parts = {
    points: points * XP.perPoint,
    lessons: lessons * XP.perLesson,
    perfect: perfect * XP.perPerfect,
  };
  return { ...parts, total: parts.points + parts.lessons + parts.perfect, counts: { points, perfect, lessons } };
}
export const totalXP = () => xpBreakdown().total;

export function levelFor(xp) {
  let i = 0;
  while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1][0]) i++;
  // Past the table: +900 XP per level, keep the top title.
  let level = i + 1;
  let floor = LEVELS[i][0];
  let next = LEVELS[i + 1]?.[0] ?? floor + 900;
  while (i === LEVELS.length - 1 && xp >= next) { level++; floor = next; next += 900; }
  return {
    level, title: LEVELS[Math.min(level, LEVELS.length) - 1][1], floor, next, xp,
    pct: Math.min(100, Math.round(((xp - floor) / (next - floor)) * 100)),
    toGo: next - xp,
  };
}
export const currentLevel = () => levelFor(totalXP());
export const LEVEL_TABLE = LEVELS;

/* ---------- streaks ---------- */
const dayNum = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
export function streak() {
  const days = [...new Set(store.activeDays())].sort().map(dayNum);
  const now = dayNum(store.today());
  let best = 0; let run = 0; let prev = null;
  for (const d of days) { run = prev !== null && d === prev + 1 ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  // Current streak counts if the last active day is today or yesterday.
  let current = 0;
  if (days.length && now - days[days.length - 1] <= 1) {
    current = 1;
    for (let i = days.length - 1; i > 0 && days[i] - days[i - 1] === 1; i--) current++;
  }
  const activeToday = days.includes(now);
  // Last 14 days for the mini calendar.
  const last14 = Array.from({ length: 14 }, (_, k) => {
    const n = now - 13 + k;
    return { n, on: days.includes(n), today: n === now, label: new Date(n * 86400000).toLocaleDateString(undefined, { weekday: 'narrow', timeZone: 'UTC' }) };
  });
  return { current, best, activeToday, total: days.length, last14 };
}

/* ---------- achievements ---------- */
function progressFor(b) {
  const results = store.allResults();
  const acts = everyActivity();
  const full = (id) => { const a = acts.find((x) => x.id === id); return !!a && (results[id]?.best || 0) >= a.points; };
  const lo = b.lo ? course.los.find((l) => l.id === b.lo) : null;
  switch (b.rule) {
    case 'activity-full': return { now: full(b.activity) ? 1 : 0, goal: 1 };
    case 'all-read': {
      const ss = lo?.available ? lo.sessions : [];
      return { now: ss.filter((s) => store.isRead(s.id)).length, goal: ss.length || 1 };
    }
    case 'lo-complete': return { now: lo?.available ? loProgress(lo).pct : 0, goal: b.threshold ?? 80, unit: '%' };
    case 'lessons': return { now: everySession().filter((s) => store.isRead(s.id)).length, goal: b.goal };
    case 'attempts': return { now: Object.values(results).reduce((s, r) => s + (r.attempts || 0), 0), goal: b.goal };
    case 'perfect': return { now: acts.filter((a) => full(a.id)).length, goal: b.goal };
    case 'type-done': return { now: acts.filter((a) => a.type === b.type && results[a.id]).length, goal: b.goal };
    case 'streak': return { now: streak().best, goal: b.goal, unit: ' days' };
    case 'level': return { now: currentLevel().level, goal: b.goal, prefix: 'Level ' };
    default: return { now: 0, goal: 1 };
  }
}

export function achievements() {
  return (course.achievements || []).map((b) => {
    const p = progressFor(b);
    const now = Math.min(p.now, p.goal);
    return { ...b, progress: { ...p, now }, earned: p.now >= p.goal, pct: Math.round((now / p.goal) * 100) };
  });
}

export function medal(b, size = '') {
  return `<span class="medal tier-${b.tier || 'bronze'} ${b.earned ? '' : 'is-locked'} ${size}" aria-hidden="true">
    ${icon(b.earned ? b.icon : 'lock')}</span>`;
}

/* ---------- celebrations ---------- */
export function snapshot() {
  const xp = totalXP();
  return { xp, level: levelFor(xp).level, earned: new Set(achievements().filter((a) => a.earned).map((a) => a.id)) };
}

/** Compare against a snapshot taken before an action and celebrate anything new. Returns XP gained. */
export function celebrate(before) {
  const after = snapshot();
  const gained = after.xp - before.xp;
  const unlocked = achievements().filter((a) => a.earned && !before.earned.has(a.id));
  let delay = 0;
  if (after.level > before.level) { showLevelUp(levelFor(after.xp)); delay = 400; }
  unlocked.forEach((a, i) => setTimeout(() => showUnlock(a), delay + i * 900));
  return { gained, unlocked, levelUp: after.level > before.level };
}

function layer() {
  let el = document.getElementById('fx-layer');
  if (!el) {
    el = document.createElement('div');
    el.id = 'fx-layer';
    el.className = 'fx-layer';
    document.body.appendChild(el);
  }
  return el;
}

export function confetti(n = 70) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = document.createElement('div');
  box.className = 'confetti';
  const colors = ['#5b5bf0', '#22b07d', '#f5a524', '#ef4f6b', '#2fb8e6', '#a259ff'];
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i');
    s.style.left = `${Math.random() * 100}%`;
    s.style.background = colors[i % colors.length];
    s.style.animationDelay = `${Math.random() * 0.4}s`;
    s.style.animationDuration = `${1.6 + Math.random() * 1.4}s`;
    s.style.setProperty('--drift', `${(Math.random() - 0.5) * 240}px`);
    s.style.setProperty('--spin', `${(Math.random() - 0.5) * 1080}deg`);
    box.appendChild(s);
  }
  layer().appendChild(box);
  setTimeout(() => box.remove(), 3400);
}

function showLevelUp(lv) {
  confetti(90);
  const wrap = document.createElement('div');
  wrap.className = 'levelup-backdrop';
  wrap.innerHTML = `<div class="levelup" role="dialog" aria-modal="true" aria-labelledby="lvl-title">
      <div class="levelup-ring"><span>${lv.level}</span></div>
      <p class="eyebrow">Level up!</p>
      <h2 id="lvl-title">You reached level ${lv.level}</h2>
      <p class="levelup-title">${lv.title}</p>
      <p class="muted">${lv.toGo} XP to level ${lv.level + 1}. Keep going!</p>
      <button class="btn btn-primary" type="button" data-close>Continue</button>
    </div>`;
  const close = () => { wrap.classList.add('out'); setTimeout(() => wrap.remove(), 200); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', onKey);
  layer().appendChild(wrap);
  wrap.querySelector('[data-close]').focus();
}

function showUnlock(a) {
  const card = document.createElement('div');
  card.className = 'unlock';
  card.setAttribute('role', 'status');
  card.innerHTML = `${medal(a)}<div><p class="eyebrow">Achievement unlocked</p><strong>${a.name}</strong><small>${a.desc}</small></div>`;
  layer().appendChild(card);
  if (!document.querySelector('.levelup-backdrop')) confetti(36);
  setTimeout(() => card.classList.add('out'), 4200);
  setTimeout(() => card.remove(), 4600);
}

/* ---------- ring helper ---------- */
export function ring(pct, label = '', size = 56, stroke = 6) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${pct}% complete">
    <circle class="ring-track" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}"/>
    <circle class="ring-bar" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}"
      stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct / 100)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    <text x="50%" y="50%" dy=".35em" text-anchor="middle">${label || `${pct}%`}</text></svg>`;
}
