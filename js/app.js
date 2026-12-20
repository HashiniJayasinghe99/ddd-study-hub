// App shell: hash router + views (home, LO, lesson, activity, dashboard).
import * as store from './store.js';
import * as fb from './firebase.js';
import { renderActivity, TYPE_INFO, esc, mountPlaygrounds } from './activities.js';

const view = document.getElementById('view');
let course = null;
const cache = new Map();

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
function allActivities(lo) {
  const list = [];
  for (const s of lo.sessions || []) for (const a of s.activities || []) list.push({ ...a, session: s });
  for (const a of lo.final || []) list.push({ ...a, session: null });
  return list;
}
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
function loProgress(lo) {
  const acts = allActivities(lo);
  const max = acts.reduce((s, a) => s + a.points, 0);
  const got = acts.reduce((s, a) => s + (store.getResult(a.id)?.best || 0), 0);
  const done = acts.filter((a) => store.getResult(a.id)).length;
  return { max, got, done, count: acts.length, pct: max ? Math.round((got / max) * 100) : 0 };
}
function statusChip(a) {
  const r = store.getResult(a.id);
  if (!r) return `<span class="status">${a.points} pts</span>`;
  const full = r.best >= a.points;
  return `<span class="status ${full ? 'done' : 'partial'}">${full ? '✔ ' : ''}${r.best}/${a.points}</span>`;
}
function progressBar(p, label = true) {
  return `${label ? `<div class="progress-label"><span>${p.done}/${p.count} activities</span><span>${p.got}/${p.max} pts</span></div>` : ''}
    <div class="progress" role="progressbar" aria-valuenow="${p.pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${p.pct}%"></span></div>`;
}
const crumbs = (parts) => `<nav class="crumbs" aria-label="Breadcrumb">${parts.map(([t, h]) => (h ? `<a href="${h}">${esc(t)}</a>` : `<strong>${esc(t)}</strong>`)).join('<span>›</span>')}</nav>`;

/* ---------- views ---------- */
function homeView() {
  const total = store.totalScore();
  const max = course.los.filter((l) => l.available).reduce((s, l) => s + loProgress(l).max, 0);
  return `
    <section class="hero">
      <div>
        <h1>${esc(course.title)}</h1>
        <p>${esc(course.tagline)}</p>
      </div>
      <div class="hero-stat"><strong>${total}</strong><span>of ${max} points earned</span></div>
    </section>
    ${!fb.enabled ? `<div class="notice"><strong>Offline mode.</strong> Your progress is saved in this browser only. Sign-in and cloud scores will be switched on soon.</div>` : ''}
    ${fb.enabled && fb.isReady() && !fb.currentUser() ? `<div class="notice"><strong>Sign in to save your scores.</strong> You can read and practise without signing in, but your points are only kept in this browser. <button class="btn btn-small btn-primary" type="button" data-signin>Sign in with Google</button></div>` : ''}
    <h2>Learning outcomes</h2>
    <div class="grid">
      ${course.los.map((lo) => {
        if (!lo.available) {
          return `<div class="card locked"><span class="lo-tag">${esc(lo.code)}</span><h3>${esc(lo.title)}</h3><p>${esc(lo.summary)}</p>
            <div class="card-foot"><span class="status">Coming soon</span></div></div>`;
        }
        const p = loProgress(lo);
        return `<a class="card" href="#/lo/${lo.id}"><span class="lo-tag">${esc(lo.code)}</span><h3>${esc(lo.title)}</h3><p>${esc(lo.summary)}</p>
          <div style="margin-top:auto">${progressBar(p)}</div></a>`;
      }).join('')}
    </div>`;
}

function loView(id) {
  const lo = findLO(id);
  if (!lo || !lo.available) return notFound();
  const p = loProgress(lo);
  const actItem = (a) => {
    const t = TYPE_INFO[a.type] || { icon: '•', label: a.type };
    return `<li><a href="#/activity/${a.id}"><span class="act-icon" aria-hidden="true">${t.icon}</span>
      <span class="act-title">${esc(a.title)}<small>${esc(t.label)}</small></span>${statusChip(a)}</a></li>`;
  };
  return `
    ${crumbs([['Modules', '#/'], [lo.code, null]])}
    <h1>${esc(lo.code)}: ${esc(lo.title)}</h1>
    <p class="lead" style="color:var(--muted)">${esc(lo.summary)}</p>
    <div style="max-width:420px;margin-bottom:1.6rem">${progressBar(p)}</div>
    ${lo.sessions.map((s, i) => `
      <section class="session">
        <div class="session-head">
          <div class="session-num">${i + 1}</div>
          <div class="grow"><h2>${esc(s.title)}</h2><p>${esc(s.summary)}</p></div>
          <a class="btn ${store.isRead(s.id) ? '' : 'btn-primary'}" href="#/lesson/${s.id}">${store.isRead(s.id) ? '✔ Read again' : '📖 Read lesson'}</a>
        </div>
        <ul class="act-list">${s.activities.map(actItem).join('')}</ul>
      </section>`).join('')}
    ${(lo.upcoming || []).map((u, i) => `
      <section class="session locked-session">
        <div class="session-head">
          <div class="session-num">${lo.sessions.length + i + 1}</div>
          <div class="grow"><h2>${esc(u.title)}</h2><p>${esc(u.summary)}</p></div>
          <span class="status">Coming soon</span>
        </div>
      </section>`).join('')}
    ${lo.final?.length ? `<section class="session">
        <div class="session-head"><div class="session-num">★</div>
          <div class="grow"><h2>Final check</h2><p>Test yourself on everything in ${esc(lo.code)}.</p></div></div>
        <ul class="act-list">${lo.final.map(actItem).join('')}</ul>
      </section>` : ''}`;
}

async function lessonView(id) {
  const found = findSession(id);
  if (!found) return notFound();
  const { lo, s, index } = found;
  const body = await getText(s.file);
  const prev = lo.sessions[index - 1];
  const next = lo.sessions[index + 1];
  return `
    ${crumbs([['Modules', '#/'], [lo.code, `#/lo/${lo.id}`], [`Session ${index + 1}`, null]])}
    <div class="lesson-layout">
      <aside class="toc" id="toc"></aside>
      <article class="prose" id="lesson">
        ${body}
        <div class="lesson-end">
          <h2 style="border:none">Practise what you learned</h2>
          <ul class="act-list session" style="padding:0">
            ${s.activities.map((a) => `<li><a href="#/activity/${a.id}"><span class="act-icon">${(TYPE_INFO[a.type] || {}).icon || '•'}</span>
              <span class="act-title">${esc(a.title)}<small>${esc((TYPE_INFO[a.type] || {}).label || '')}</small></span>${statusChip(a)}</a></li>`).join('')}
          </ul>
          <div class="pager">
            ${prev ? `<a class="btn" href="#/lesson/${prev.id}">← ${esc(prev.title)}</a>` : `<a class="btn" href="#/lo/${lo.id}">← ${esc(lo.code)} overview</a>`}
            ${next ? `<a class="btn" href="#/lesson/${next.id}">${esc(next.title)} →</a>` : ''}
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

  // Mark as read once the end of the lesson scrolls into view.
  const end = art.querySelector('.lesson-end');
  const checkRead = () => {
    if (end.getBoundingClientRect().top < window.innerHeight) {
      if (!store.isRead(id)) { store.markRead(id); toast('Lesson marked as read ✔'); }
      window.removeEventListener('scroll', checkRead);
    }
  };
  window.addEventListener('scroll', checkRead, { passive: true });
  cleanup = () => { spy.disconnect(); window.removeEventListener('scroll', checkRead); };
}

async function activityView(id) {
  const found = findActivity(id);
  if (!found) return notFound();
  const { lo, a, list, index } = found;
  const def = await getJSON(a.file);
  const r = store.getResult(id);
  const t = TYPE_INFO[a.type] || { icon: '•', label: a.type };
  const next = list[index + 1];
  setTimeout(() => mountActivity(def, a, next, lo), 0);
  return `
    ${crumbs([['Modules', '#/'], [lo.code, `#/lo/${lo.id}`], [a.session ? a.session.title : 'Final check', a.session ? `#/lesson/${a.session.id}` : null], [a.title, null]])}
    <div class="act-head">
      <div class="grow">
        <h1>${t.icon} ${esc(a.title)}</h1>
        <div class="act-meta"><span class="status">${esc(t.label)}</span><span class="status">${a.points} pts</span>
          ${r ? `<span class="status ${r.best >= a.points ? 'done' : 'partial'}">Best: ${r.best}/${a.points} · ${r.attempts} attempt${r.attempts === 1 ? '' : 's'}</span>` : ''}</div>
      </div>
      ${a.session ? `<a class="btn btn-small" href="#/lesson/${a.session.id}">📖 Review lesson</a>` : ''}
    </div>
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
        const score = Math.round((a.points * correct) / total);
        const res = await store.saveResult(a.id, score, a.points);
        const pct = Math.round((correct / total) * 100);
        const msg = pct === 100 ? 'Perfect! 🎉' : pct >= 70 ? 'Well done!' : pct >= 40 ? 'Good effort. Review the feedback and try again.' : 'Keep practising: read the feedback, revisit the lesson, then retry.';
        const extra = res.prevBest === null ? 'First attempt recorded.'
          : res.improved ? `New best! (previous best ${res.prevBest}/${a.points})` : `Your best stays at ${res.rec.best}/${a.points}.`;
        slot.innerHTML = `<div class="result">
          <div class="result-score">${score}<small>/${a.points} pts</small></div>
          <div class="grow"><p><strong>${msg}</strong> You got ${correct} of ${total} right.</p><p class="hint" style="color:var(--muted)">${extra}${fb.enabled && !fb.currentUser() ? ' Sign in to save your score to the cloud.' : ''}</p></div>
          <div class="btn-row">
            <button class="btn" type="button" data-retry>↻ Try again</button>
            ${next ? `<a class="btn btn-primary" href="#/activity/${next.id}">Next: ${esc(next.title)} →</a>` : `<a class="btn btn-primary" href="#/lo/${lo.id}">Back to ${esc(lo.code)}</a>`}
          </div>
        </div>`;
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
  const readCount = avail.flatMap((l) => l.sessions).filter((s) => store.isRead(s.id)).length;
  const sessionCount = avail.flatMap((l) => l.sessions).length;
  const user = fb.currentUser();

  const badges = course.badges.map((b) => {
    const lo = findLO(b.lo);
    let earned = false;
    if (lo && lo.available) {
      if (b.rule === 'lo-complete') earned = loProgress(lo).pct >= (b.threshold ?? 80);
      if (b.rule === 'activity-full') earned = (store.getResult(b.activity)?.best || 0) >= (allActivities(lo).find((x) => x.id === b.activity)?.points || Infinity);
      if (b.rule === 'all-read') earned = lo.sessions.every((s) => store.isRead(s.id));
    }
    return `<div class="badge ${earned ? '' : 'off'}" title="${esc(b.desc)}"><span class="medal">${b.icon}</span><span>${esc(b.name)}<br><small style="color:var(--muted);font-weight:500">${esc(b.desc)}</small></span></div>`;
  }).join('');

  let profileBlock = '';
  const prof = fb.currentProfile();
  if (fb.enabled && user && prof?.classCode) {
    const className = await fb.getClassName(prof.classCode);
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
      try { await fb.saveProfile({ fullName: String(f.get('fullName')), regNo: String(f.get('regNo')) }); toast('Profile saved ✔'); }
      catch (err) { console.warn(err); toast('Could not save. Please try again.'); }
    });
  }, 0);

  return `
    ${crumbs([['Modules', '#/'], ['My progress', null]])}
    <h1>My progress</h1>
    ${fb.enabled && !user ? `<div class="notice">You are not signed in. Scores are saved in this browser only. <button class="btn btn-small btn-primary" type="button" data-signin>Sign in with Google</button></div>` : ''}
    <div class="stat-row">
      <div class="stat"><strong>${total}</strong><span>points of ${max}</span></div>
      <div class="stat"><strong>${max ? Math.round((total / max) * 100) : 0}%</strong><span>overall score</span></div>
      <div class="stat"><strong>${readCount}/${sessionCount}</strong><span>lessons read</span></div>
      <div class="stat"><strong>${attempts}</strong><span>attempts made</span></div>
    </div>
    <h2>Badges</h2>
    <div class="badges">${badges}</div>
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
        toast(`Enrolled in ${className} 🎉`);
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
      <h1>Enrol in your class</h1>
      <p style="color:var(--muted)">One last step. Enter the <strong>class code</strong> your lecturer gave you, plus your details. You only do this once.</p>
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
    const si = a.lo.sessions.indexOf(a.session) + 1;
    return `S${si}.${a.session.activities.findIndex((x) => x.id === a.id) + 1}`;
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
    ${crumbs([['Modules', '#/'], ['Lecturer', null]])}
    <h1>Lecturer page</h1>
    ${fb.emulator ? '<div class="notice">Emulator mode: this is local test data, not your live project.</div>' : ''}
    <h2>Class codes</h2>
    <form id="class-form" class="form-card form-inline">
      <label class="field">New class code<input name="code" required placeholder="DDD-2026-JAN" style="text-transform:uppercase"></label>
      <label class="field">Class name<input name="name" required maxlength="80" placeholder="BSc SE – January 2026 intake"></label>
      <div><button class="btn btn-primary" type="submit">Create code</button></div>
    </form>
    <div class="table-wrap" style="margin-bottom:1.6rem"><table class="data-table">
      <thead><tr><th>Code</th><th>Class</th><th>Students</th><th>Enrolment</th></tr></thead>
      <tbody>${classes.length ? classes.map((c) => `<tr>
        <td><code>${esc(c.code)}</code> <button class="btn btn-small" type="button" data-copy="${esc(c.code)}">Copy</button></td>
        <td>${esc(c.name)}</td><td>${counts[c.code] || 0}</td>
        <td><button class="btn btn-small" type="button" data-toggle-class="${esc(c.code)}" data-active="${c.active}">${c.active ? '🟢 Open: click to close' : '🔴 Closed: click to open'}</button></td>
      </tr>`).join('') : '<tr><td colspan="4">No class codes yet. Create one above and share it with your students.</td></tr>'}</tbody>
    </table></div>

    <h2>Students (${rows.length})</h2>
    <div class="btn-row" style="margin-bottom:.8rem">
      <select id="cls-filter" class="input">
        <option value="all">All classes</option>
        ${classes.map((c) => `<option value="${esc(c.code)}" ${filter === c.code ? 'selected' : ''}>${esc(c.name)} (${esc(c.code)})</option>`).join('')}
      </select>
      <input id="stu-search" class="input" type="search" placeholder="Search name, reg. no or email" value="${esc(adminState.q)}">
      <button class="btn" type="button" id="csv-btn">⬇ Download CSV</button>
      <button class="btn" type="button" id="refresh-btn">↻ Refresh</button>
    </div>
    <div class="table-wrap"><table class="data-table admin-table">
      <thead><tr><th>Reg. no</th><th>Name</th><th>Class</th><th>Total</th><th>%</th>
        ${acts.map((a) => `<th title="${esc(a.title)} (${a.points} pts)">${esc(label(a))}</th>`).join('')}
        <th>Last active</th><th></th></tr></thead>
      <tbody>${rows.length ? rows.map(({ s, total, last }) => `<tr>
        <td>${esc(s.regNo || '')}</td>
        <td>${esc(s.fullName || s.name || '')}<br><small style="color:var(--muted)">${esc(s.email || '')}</small></td>
        <td><code>${esc(s.classCode)}</code></td>
        <td><strong>${total}</strong>/${maxTotal}</td>
        <td>${maxTotal ? Math.round((total / maxTotal) * 100) : 0}%</td>
        ${acts.map((a) => { const p = s.progress[a.id]; return `<td title="${esc(a.title)}${p ? ` · ${p.attempts} attempt(s)` : ''}">${p ? `${p.best}/${a.points}` : '–'}</td>`; }).join('')}
        <td>${last ? new Date(last).toLocaleDateString() : '–'}</td>
        <td><button class="btn btn-small" type="button" data-remove="${esc(s.uid)}" data-name="${esc(s.fullName || s.email || '')}">Remove</button></td>
      </tr>`).join('') : `<tr><td colspan="${acts.length + 7}">No enrolled students yet.</td></tr>`}</tbody>
    </table></div>
    <p style="color:var(--muted);font-size:.85rem;margin-top:.6rem">Column key: S1.2 = Session 1, activity 2; F = final quiz. Hover a header for the activity name.</p>`;
}

const adminState = { cls: 'all', q: '' };
let adminCache = null;

function bindAdmin() {
  document.getElementById('class-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try { await fb.createClass(String(f.get('code')), String(f.get('name'))); toast('Class code created ✔'); route(); }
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
  return `<h1>Page not found</h1><p>That page doesn’t exist (yet). <a href="#/">Back to modules</a></p>`;
}

/* ---------- router ---------- */
let cleanup = null;
async function route() {
  cleanup?.(); cleanup = null;
  let [, name = '', id] = (location.hash || '#/').split('/');
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === (['dashboard', 'admin'].includes(name) ? name : 'home')));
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
    else out = notFound();
    view.innerHTML = out;
    if (name === 'lesson') afterLesson(id);
    const titleEl = view.querySelector('h1');
    document.title = `${titleEl ? `${titleEl.textContent.trim()} · ` : ''}DDD Study Hub`;
    window.scrollTo(0, 0);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<h1>Something went wrong</h1><p>${esc(e.message)}</p><p>If you opened this file directly, run it through a local web server (see README).</p>`;
  }
}

/* ---------- chrome: score pill, theme, auth, toast ---------- */
function updateScore() { document.getElementById('score-pill').textContent = `${store.totalScore()} pts`; }

function initTheme() {
  const root = document.documentElement;
  if (!root.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches) root.dataset.theme = 'dark';
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const t = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = t;
    localStorage.setItem('ddd-theme', t);
  });
}

function renderAuth(user) {
  const slot = document.getElementById('auth-slot');
  const nav = document.querySelector('.topnav');
  nav.querySelector('[data-nav="admin"]')?.remove();
  if (fb.isAdmin()) nav.insertAdjacentHTML('beforeend', '<a href="#/admin" data-nav="admin">Lecturer</a>');
  if (!fb.enabled) { slot.innerHTML = ''; return; }
  slot.innerHTML = user
    ? `<div class="user-chip">${user.photoURL ? `<img src="${esc(user.photoURL)}" alt="" referrerpolicy="no-referrer">` : ''}<button class="btn btn-small" type="button" data-signout>Sign out</button></div>`
    : `<button class="btn btn-small btn-primary" type="button" data-signin>Sign in</button>`;
}

document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-signin]')) {
    try { await fb.signIn(); toast('Signed in, progress synced ✔'); } catch (err) { console.warn(err); toast('Sign-in was cancelled or failed.'); }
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

/* ---------- boot ---------- */
async function boot() {
  initTheme();
  try {
    course = await getJSON('content/course.json');
  } catch (e) {
    view.innerHTML = `<h1>Could not load the course</h1><p>${esc(e.message)}</p><p>Open the site through a web server (GitHub Pages, or <code>python -m http.server</code> locally), not by double-clicking index.html.</p>`;
    return;
  }
  store.onChange(updateScore);
  updateScore();
  fb.onUser((u) => {
    renderAuth(u);
    updateScore();
    if (fb.isReady()) route();
  });
  window.addEventListener('hashchange', route);
  await route();
  fb.init();
}
boot();
