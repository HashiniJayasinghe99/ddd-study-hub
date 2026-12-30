// Progress store.
// Always saves to localStorage so the site works with no login.
// When a student signs in (Firebase configured), results are also synced to Firestore.

const KEY = 'ddd-progress-v1';
const MAX_DAYS = 120; // how many active days we remember (for streaks)
const listeners = new Set();
let remote = null; // set by firebase.js when a user is signed in

let state = load();

function blank() { return { results: {}, read: {}, owner: null, days: [] }; }

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.results) {
      return { results: s.results, read: s.read || {}, owner: s.owner || null, days: s.days || [] };
    }
  } catch { /* ignore corrupt data */ }
  return blank();
}

/** uid of the signed-in student whose progress this browser holds (null = anonymous practice). */
export function getOwner() { return state.owner; }
export function setOwner(uid) { state.owner = uid; persist(); }

function persist() {
  localStorage.setItem(KEY, JSON.stringify(state));
  listeners.forEach((fn) => fn());
}

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function getResult(id) { return state.results[id] || null; }
export function allResults() { return { ...state.results }; }
export function isRead(sessionId) { return !!state.read[sessionId]; }

/* ---------- activity days (streaks) ---------- */
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function activeDays() { return [...state.days]; }

function touchDay() {
  const t = today();
  if (state.days.includes(t)) return false;
  state.days = [...state.days, t].sort().slice(-MAX_DAYS);
  remote?.saveDays(state.days).catch((e) => console.warn('Sync failed', e));
  return true;
}

export function markRead(sessionId) {
  if (state.read[sessionId]) return;
  state.read[sessionId] = true;
  touchDay();
  persist();
  remote?.markRead(sessionId).catch((e) => console.warn('Sync failed', e));
}

export function totalScore() {
  return Object.values(state.results).reduce((sum, r) => sum + (r.best || 0), 0);
}

/** Record an attempt. Keeps the best score. Returns info for the result banner. */
export async function saveResult(id, score, max) {
  const prev = state.results[id];
  const rec = {
    best: Math.max(score, prev?.best ?? 0),
    max,
    attempts: (prev?.attempts ?? 0) + 1,
    last: Date.now(),
  };
  state.results[id] = rec;
  touchDay();
  persist();
  let synced = false;
  if (remote) {
    try { await remote.saveResult(id, rec, totalScore()); synced = true; }
    catch (e) { console.warn('Sync failed', e); }
  }
  return { improved: !prev || score > prev.best, prevBest: prev?.best ?? null, rec, synced };
}

/** Merge results downloaded from the cloud: keep the better of each. */
export function mergeFrom(results = {}, read = {}, days = []) {
  for (const [id, r] of Object.entries(results)) {
    const mine = state.results[id];
    if (!mine) { state.results[id] = r; continue; }
    state.results[id] = {
      best: Math.max(mine.best, r.best),
      max: r.max ?? mine.max,
      attempts: Math.max(mine.attempts, r.attempts || 0),
      last: Math.max(mine.last || 0, r.last || 0),
    };
  }
  Object.assign(state.read, read);
  state.days = [...new Set([...state.days, ...(days || [])])].sort().slice(-MAX_DAYS);
  persist();
}

export function attachRemote(r) { remote = r; }

export function resetLocal() {
  state = blank();
  persist();
}
