// Firebase layer: Google sign-in, class-code enrolment, Firestore score sync, lecturer queries.
// Loaded only when js/firebase-config.js has a config (or ?emulator=1 on localhost),
// so the site still works in offline mode without it.

import { firebaseConfig } from './firebase-config.js';
import * as store from './store.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2';

// Local testing against the Firebase emulators: http://localhost:8080/?emulator=1
const useEmulator = ['localhost', '127.0.0.1'].includes(location.hostname)
  && new URLSearchParams(location.search).has('emulator');
const config = useEmulator
  ? { apiKey: 'demo-key', authDomain: 'demo-ddd.firebaseapp.com', projectId: 'demo-ddd' }
  : firebaseConfig;

export const enabled = !!(config && config.apiKey);
export const emulator = useEmulator;

let fa, fs, auth, db;
let user = null;
let profile = null;   // users/{uid} document data
let admin = false;
let ready = false;
let board = null;     // this student's leaderboard/{uid} entry, or null when not joined
const listeners = new Set();

export const currentUser = () => user;
export const currentProfile = () => profile;
export const isAdmin = () => admin;
export const isReady = () => ready;
/** Signed in, not a lecturer, and has no class yet → must enrol before saving scores. */
export const needsEnrolment = () => !!(user && !admin && !profile?.classCode);

export function onUser(fn) { listeners.add(fn); fn(user); return () => listeners.delete(fn); }
function emit() { listeners.forEach((fn) => fn(user)); }

export async function init() {
  if (!enabled) { ready = true; return; }
  try {
    const appMod = await import(`${SDK}/firebase-app.js`);
    fa = await import(`${SDK}/firebase-auth.js`);
    fs = await import(`${SDK}/firebase-firestore.js`);
    const app = appMod.initializeApp(config);
    auth = fa.getAuth(app);
    db = fs.getFirestore(app);
    if (useEmulator) {
      fa.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      fs.connectFirestoreEmulator(db, '127.0.0.1', 8081);
      // Emulator-only test hook (never present on the live site).
      window.__dddEmu = { auth, fa };
    }
    fa.onAuthStateChanged(auth, async (u) => {
      ready = false;
      user = u;
      profile = null;
      admin = false;
      board = null;
      store.attachRemote(null);
      // Shared computers: never let one student's saved progress leak into another account.
      // Progress that belongs to an account is cleared on sign-out (it is safe in the cloud).
      if (store.getOwner() && store.getOwner() !== u?.uid) store.resetLocal();
      if (u) {
        try {
          admin = (await fs.getDoc(fs.doc(db, 'admins', u.uid))).exists();
          const snap = await fs.getDoc(userDoc());
          profile = snap.exists() ? snap.data() : null;
          if (profile?.classCode) {
            await startSync();
            board = await loadBoardEntry();
          }
        } catch (e) { console.warn('Could not load profile', e); }
      }
      ready = true;
      emit();
    });
  } catch (e) {
    console.warn('Firebase could not load; staying in offline mode.', e);
    ready = true;
    emit();
  }
}

export async function signIn() {
  return fa.signInWithPopup(auth, new fa.GoogleAuthProvider());
}
export async function signOut() {
  await fa.signOut(auth);
}

const userDoc = () => fs.doc(db, 'users', user.uid);
const progressDoc = (id) => fs.doc(db, 'users', user.uid, 'progress', id);

const remote = {
  async saveResult(id, rec, total) {
    await fs.setDoc(progressDoc(id), {
      best: rec.best, max: rec.max, attempts: rec.attempts, last: fs.serverTimestamp(),
    });
    await fs.setDoc(userDoc(), { totalScore: total, updatedAt: fs.serverTimestamp() }, { merge: true });
  },
  async markRead(sessionId) {
    await fs.setDoc(userDoc(), { read: { [sessionId]: true }, updatedAt: fs.serverTimestamp() }, { merge: true });
  },
  async saveDays(days) {
    await fs.setDoc(userDoc(), { activeDays: days, updatedAt: fs.serverTimestamp() }, { merge: true });
  },
};

// Pull cloud progress, merge with this browser's, then push anything better that only exists locally.
async function startSync() {
  const snap = await fs.getDocs(fs.collection(db, 'users', user.uid, 'progress'));
  const cloud = {};
  snap.forEach((d) => {
    const x = d.data();
    cloud[d.id] = { best: x.best, max: x.max, attempts: x.attempts || 0, last: x.last?.toMillis?.() || 0 };
  });
  const cloudDays = Array.isArray(profile?.activeDays) ? profile.activeDays : [];
  store.mergeFrom(cloud, profile?.read || {}, cloudDays);
  store.setOwner(user.uid);
  store.attachRemote(remote);
  const days = store.activeDays();
  if (days.length !== cloudDays.length || days.some((d) => !cloudDays.includes(d))) await remote.saveDays(days);
  for (const [id, r] of Object.entries(store.allResults())) {
    if (!cloud[id] || cloud[id].best < r.best || cloud[id].attempts < r.attempts) {
      await remote.saveResult(id, r, store.totalScore());
    }
  }
}

export const normaliseCode = (c) => String(c || '').trim().toUpperCase().replace(/\s+/g, '-');

/** Enrol the signed-in student into a class. Throws Error with a friendly message. */
export async function enrol({ code, fullName, regNo }) {
  code = normaliseCode(code);
  if (!code) throw new Error('Enter the class code your lecturer gave you.');
  if (code.includes('/')) throw new Error('That class code is not valid.');
  let cls;
  try { cls = await fs.getDoc(fs.doc(db, 'classes', code)); } catch { cls = null; }
  if (!cls || !cls.exists()) throw new Error('Class code not found. Check it with your lecturer.');
  if (cls.data().active !== true) throw new Error('Enrolment for this class is closed. Contact your lecturer.');
  const data = {
    name: user.displayName || '',
    email: user.email || '',
    fullName: fullName.trim(),
    regNo: regNo.trim(),
    classCode: code,
    enrolledAt: fs.serverTimestamp(),
    totalScore: store.totalScore(),
    updatedAt: fs.serverTimestamp(),
  };
  await fs.setDoc(userDoc(), data, { merge: true });
  profile = { ...(profile || {}), ...data, className: cls.data().name };
  await startSync();
  emit();
  return cls.data().name;
}

export async function getClassName(code) {
  try {
    const d = await fs.getDoc(fs.doc(db, 'classes', code));
    return d.exists() ? d.data().name : code;
  } catch { return code; }
}

export async function saveProfile({ fullName, regNo }) {
  const data = { fullName: fullName.trim(), regNo: regNo.trim(), updatedAt: fs.serverTimestamp() };
  await fs.setDoc(userDoc(), data, { merge: true });
  profile = { ...profile, ...data };
}

/* ---------- Lecturer (admin) ---------- */
export async function listClasses() {
  const snap = await fs.getDocs(fs.collection(db, 'classes'));
  return snap.docs.map((d) => ({ code: d.id, ...d.data() }))
    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
}

export async function createClass(code, name) {
  code = normaliseCode(code);
  if (!/^[A-Z0-9-]{3,40}$/.test(code)) throw new Error('Use 3–40 letters, numbers or dashes for the code.');
  const ref = fs.doc(db, 'classes', code);
  if ((await fs.getDoc(ref)).exists()) throw new Error('That code already exists.');
  await fs.setDoc(ref, { name: name.trim(), active: true, createdAt: fs.serverTimestamp() });
}

export async function setClassActive(code, active) {
  await fs.updateDoc(fs.doc(db, 'classes', code), { active });
}

/** All students + all their progress, for the lecturer table. */
export async function loadClassData() {
  const [users, progress] = await Promise.all([
    fs.getDocs(fs.collection(db, 'users')),
    fs.getDocs(fs.collectionGroup(db, 'progress')),
  ]);
  const students = new Map();
  users.forEach((d) => students.set(d.id, { uid: d.id, ...d.data(), progress: {} }));
  progress.forEach((d) => {
    const uid = d.ref.parent.parent.id;
    const s = students.get(uid);
    if (s) s.progress[d.id] = { ...d.data(), last: d.data().last?.toMillis?.() || 0 };
  });
  return [...students.values()];
}

export async function removeStudent(uid) {
  const prog = await fs.getDocs(fs.collection(db, 'users', uid, 'progress'));
  await Promise.all(prog.docs.map((d) => fs.deleteDoc(d.ref)));
  await fs.deleteDoc(fs.doc(db, 'leaderboard', uid)).catch(() => {});
  await fs.deleteDoc(fs.doc(db, 'users', uid));
}

/* ---------- Class leaderboard (opt-in) ---------- */
// leaderboard/{uid} = { classCode, displayName, xp, level, updatedAt }.
// Only classmates (same classCode) can read it, and only students who joined appear on it.
const boardDoc = () => fs.doc(db, 'leaderboard', user.uid);

async function loadBoardEntry() {
  try {
    const d = await fs.getDoc(boardDoc());
    return d.exists() ? d.data() : null;
  } catch { return null; }
}

export const boardEntry = () => board;
export const canUseBoard = () => !!(enabled && user && profile?.classCode);

export function defaultDisplayName() {
  const full = String(profile?.fullName || user?.displayName || '').trim().split(/\s+/).filter(Boolean);
  if (!full.length) return 'Student';
  return full.length > 1 ? `${full[0]} ${full[full.length - 1][0]}.` : full[0];
}

export async function joinBoard(displayName, xp, level) {
  const name = String(displayName || '').trim().slice(0, 40);
  if (!name) throw new Error('Choose a display name.');
  const data = { classCode: profile.classCode, displayName: name, xp, level, updatedAt: fs.serverTimestamp() };
  await fs.setDoc(boardDoc(), data);
  board = data;
}

export async function leaveBoard() {
  await fs.deleteDoc(boardDoc());
  board = null;
}

/** Keep the student's leaderboard XP current (no-op if they have not joined). */
export async function updateBoard(xp, level) {
  if (!board || !canUseBoard() || (board.xp === xp && board.level === level)) return;
  board = { ...board, xp, level };
  await fs.setDoc(boardDoc(), { classCode: profile.classCode, displayName: board.displayName, xp, level, updatedAt: fs.serverTimestamp() });
}

export async function listBoard() {
  const q = fs.query(fs.collection(db, 'leaderboard'), fs.where('classCode', '==', profile.classCode));
  const snap = await fs.getDocs(q);
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() })).sort((a, b) => b.xp - a.xp || a.displayName.localeCompare(b.displayName));
}
