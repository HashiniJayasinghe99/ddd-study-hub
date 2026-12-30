// Activity engines. Each activity JSON has a "type" that picks an engine below.
// Every engine calls ctx.submit(correct, total) once the student checks their answers.
//
// Types: mcq · bucket · match · order · spot · selfcheck

export const TYPE_INFO = {
  mcq: { icon: 'quiz', label: 'Quiz' },
  bucket: { icon: 'sort', label: 'Sort into groups' },
  match: { icon: 'link', label: 'Matching' },
  order: { icon: 'order', label: 'Put in order' },
  spot: { icon: 'search', label: 'Spot the attributes' },
  selfcheck: { icon: 'pen', label: 'Practice + self-check' },
  sql: { icon: 'terminal', label: 'SQL practice' },
};

export function renderActivity(root, def, ctx) {
  const engine = ENGINES[def.type];
  if (!engine) {
    root.innerHTML = `<p class="notice">Unknown activity type: ${esc(def.type)}</p>`;
    return;
  }
  root.innerHTML = '';
  engine(root, def, ctx);
}

/* ---------- helpers ---------- */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function html(str) {
  const t = document.createElement('template');
  t.innerHTML = str.trim();
  return t.content;
}

function checkBar(label = 'Check answers') {
  return html(`<div class="check-bar">
    <button class="btn btn-primary" type="button" data-check>${label}</button>
    <span class="hint" data-hint></span>
  </div>`).firstElementChild;
}

function finish(root, bar, correct, total, ctx) {
  root.classList.add('locked-ui');
  bar.remove();
  ctx.submit(correct, total);
}

/* ---------- MCQ ---------- */
// { questions: [{ q, options: [..], answer: index, explain }], shuffle?: bool, pick?: n }
function mcq(root, def, ctx) {
  let qs = def.shuffle ? shuffle(def.questions) : def.questions;
  if (def.pick) qs = qs.slice(0, def.pick);
  // Shuffle answer options too (unless a question sets keepOrder), remapping the answer index.
  qs = qs.map((q) => {
    if (q.keepOrder || def.keepOptionOrder) return q;
    const opts = shuffle(q.options.map((o, j) => ({ o, j })));
    return { ...q, options: opts.map((x) => x.o), answer: opts.findIndex((x) => x.j === q.answer) };
  });

  qs.forEach((q, i) => {
    const fs = html(`<fieldset class="q">
      <legend><span class="qnum">${i + 1}</span>${q.q}</legend>
      ${q.options.map((o, j) => `<label class="opt"><input type="radio" name="q${i}" value="${j}"><span>${o}</span></label>`).join('')}
      <div class="feedback" hidden></div>
    </fieldset>`).firstElementChild;
    root.append(fs);
  });

  const bar = checkBar();
  root.append(bar);
  bar.querySelector('[data-check]').addEventListener('click', () => {
    const sets = [...root.querySelectorAll('fieldset.q')];
    const missing = sets.filter((f) => !f.querySelector('input:checked')).length;
    if (missing) {
      bar.querySelector('[data-hint]').textContent = `Answer all questions first (${missing} left).`;
      return;
    }
    let correct = 0;
    sets.forEach((f, i) => {
      const q = qs[i];
      const chosen = Number(f.querySelector('input:checked').value);
      const opts = f.querySelectorAll('.opt');
      opts[q.answer].classList.add('is-answer');
      const ok = chosen === q.answer;
      if (ok) correct++; else opts[chosen].classList.add('is-wrong');
      f.querySelectorAll('input').forEach((inp) => { inp.disabled = true; });
      const fb = f.querySelector('.feedback');
      fb.hidden = false;
      fb.className = `feedback ${ok ? 'good' : 'bad'}`;
      fb.innerHTML = `<strong>${ok ? 'Correct.' : 'Not quite.'}</strong> ${q.explain || ''}`;
    });
    finish(root, bar, correct, qs.length, ctx);
  });
}

/* ---------- Bucket (sort into groups) ---------- */
// { buckets: [names], items: [{ text, bucket, explain }] }
function bucket(root, def, ctx) {
  const items = shuffle(def.items.map((it, i) => ({ ...it, i })));
  const place = new Map(items.map((it) => [it.i, null])); // item index -> bucket name | null
  let selected = null;

  const wrap = html(`<div>
    <div class="zone-label">Items <small>Drag, or tap an item then tap a group</small></div>
    <div class="pool" data-zone=""></div>
    <div class="buckets">
      ${def.buckets.map((b) => `<div><div class="zone-label">${esc(b)}</div><div class="bucket" data-zone="${esc(b)}" role="button" tabindex="0" aria-label="Group: ${esc(b)}"></div></div>`).join('')}
    </div>
  </div>`).firstElementChild;
  root.append(wrap);

  const chips = new Map();
  items.forEach((it) => {
    const c = html(`<button type="button" class="chip" draggable="true" data-i="${it.i}">${it.text}</button>`).firstElementChild;
    chips.set(it.i, c);
    c.addEventListener('click', (e) => {
      e.stopPropagation();
      selected = selected === it.i ? null : it.i;
      refreshSel();
    });
    c.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', String(it.i)); selected = it.i; refreshSel(); });
  });

  const zones = [...wrap.querySelectorAll('[data-zone]')];
  zones.forEach((z) => {
    const target = z.dataset.zone || null;
    const move = (i) => { place.set(i, target); selected = null; draw(); };
    z.addEventListener('click', () => { if (selected !== null) move(selected); });
    z.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && selected !== null) { e.preventDefault(); move(selected); } });
    z.addEventListener('dragover', (e) => { e.preventDefault(); z.classList.add('over'); });
    z.addEventListener('dragleave', () => z.classList.remove('over'));
    z.addEventListener('drop', (e) => { e.preventDefault(); z.classList.remove('over'); move(Number(e.dataTransfer.getData('text/plain'))); });
  });

  function refreshSel() {
    chips.forEach((c, i) => c.classList.toggle('selected', i === selected));
    zones.forEach((z) => z.classList.toggle('target', selected !== null));
  }
  function draw() {
    items.forEach((it) => {
      const zoneName = place.get(it.i) ?? '';
      wrap.querySelector(`[data-zone="${CSS.escape(zoneName)}"]`).append(chips.get(it.i));
    });
    refreshSel();
  }
  draw();

  const bar = checkBar();
  root.append(bar);
  bar.querySelector('[data-check]').addEventListener('click', () => {
    const left = [...place.values()].filter((v) => v === null).length;
    if (left) { bar.querySelector('[data-hint]').textContent = `Place every item first (${left} left).`; return; }
    let correct = 0;
    const fb = document.createElement('ul');
    fb.className = 'fb-list';
    def.items.forEach((it, i) => {
      const ok = place.get(i) === it.bucket;
      if (ok) correct++;
      chips.get(i).classList.add(ok ? 'ok' : 'no');
      chips.get(i).draggable = false;
      const li = document.createElement('li');
      li.className = ok ? 'good' : 'bad';
      li.innerHTML = `${ok ? '✔' : '✘'} <strong>${it.text}</strong> → ${esc(it.bucket)}${ok ? '' : ` <em>(you chose ${esc(place.get(i))})</em>`}. ${it.explain || ''}`;
      fb.append(li);
    });
    wrap.append(fb);
    selected = null; refreshSel();
    finish(root, bar, correct, def.items.length, ctx);
  });
}

/* ---------- Match ---------- */
// { pairs: [{ left, right, explain }], choices?: [..] }
function match(root, def, ctx) {
  const choices = def.choices || shuffle([...new Set(def.pairs.map((p) => p.right))]);
  const pairs = def.shuffle === false ? def.pairs : shuffle(def.pairs);
  pairs.forEach((p, i) => {
    root.append(html(`<div class="match-row" data-i="${i}">
      <div>${p.left}</div>
      <select aria-label="Answer for item ${i + 1}">
        <option value="">— choose —</option>
        ${choices.map((c) => `<option>${esc(c)}</option>`).join('')}
      </select>
      <div class="feedback" hidden></div>
    </div>`));
  });
  const bar = checkBar();
  root.append(bar);
  bar.querySelector('[data-check]').addEventListener('click', () => {
    const rows = [...root.querySelectorAll('.match-row')];
    const missing = rows.filter((r) => !r.querySelector('select').value).length;
    if (missing) { bar.querySelector('[data-hint]').textContent = `Answer every row first (${missing} left).`; return; }
    let correct = 0;
    rows.forEach((r, i) => {
      const sel = r.querySelector('select');
      const ok = sel.value === pairs[i].right;
      if (ok) correct++;
      r.classList.add(ok ? 'ok' : 'no');
      sel.disabled = true;
      const fb = r.querySelector('.feedback');
      fb.hidden = false;
      fb.innerHTML = `${ok ? '✔' : `✘ Answer: <strong>${esc(pairs[i].right)}</strong>.`} ${pairs[i].explain || ''}`;
    });
    finish(root, bar, correct, rows.length, ctx);
  });
}

/* ---------- Order ---------- */
// { items: [in correct order], explain? }
function order(root, def, ctx) {
  let current = shuffle(def.items.map((t, i) => ({ t, i })));
  while (def.items.length > 1 && current.every((x, k) => x.i === k)) current = shuffle(current);

  const list = document.createElement('ol');
  list.className = 'order-list';
  root.append(list);
  let dragFrom = null;

  function draw() {
    list.innerHTML = '';
    current.forEach((x, k) => {
      const li = html(`<li class="order-item" draggable="true">
        <span class="txt">${x.t}</span>
        <button type="button" aria-label="Move up" data-up ${k === 0 ? 'disabled' : ''}>▲</button>
        <button type="button" aria-label="Move down" data-down ${k === current.length - 1 ? 'disabled' : ''}>▼</button>
      </li>`).firstElementChild;
      li.querySelector('[data-up]').addEventListener('click', () => swap(k, k - 1));
      li.querySelector('[data-down]').addEventListener('click', () => swap(k, k + 1));
      li.addEventListener('dragstart', () => { dragFrom = k; li.classList.add('dragging'); });
      li.addEventListener('dragend', () => li.classList.remove('dragging'));
      li.addEventListener('dragover', (e) => e.preventDefault());
      li.addEventListener('drop', (e) => {
        e.preventDefault();
        if (dragFrom === null || dragFrom === k) return;
        const [m] = current.splice(dragFrom, 1);
        current.splice(k, 0, m);
        dragFrom = null;
        draw();
      });
      list.append(li);
    });
  }
  function swap(a, b) {
    [current[a], current[b]] = [current[b], current[a]];
    draw();
    list.children[b]?.querySelector(b < a ? '[data-up]' : '[data-down]')?.focus();
  }
  draw();

  const bar = checkBar('Check order');
  root.append(bar);
  bar.querySelector('[data-check]').addEventListener('click', () => {
    let correct = 0;
    [...list.children].forEach((li, k) => {
      const ok = current[k].i === k;
      if (ok) correct++;
      li.classList.add(ok ? 'ok' : 'no');
      li.draggable = false;
      li.querySelectorAll('button').forEach((b) => b.remove());
    });
    const fb = html(`<div class="feedback ${correct === def.items.length ? 'good' : 'bad'}">
      <strong>Correct order:</strong><ol>${def.items.map((t) => `<li>${t}</li>`).join('')}</ol>${def.explain || ''}
    </div>`);
    root.insertBefore(fb, bar);
    finish(root, bar, correct, def.items.length, ctx);
  });
}

/* ---------- Spot (click the attributes that…) ---------- */
// { tasks: [{ text, relation, attributes: [{ name, key?, pick? }], explain }] }
function spot(root, def, ctx) {
  def.tasks.forEach((t, ti) => {
    const box = html(`<div class="spot-task" data-t="${ti}">
      <p><span class="qnum">${ti + 1}</span>${t.text}</p>
      <div class="relation"><span class="rel-name">${esc(t.relation)}(</span>
        ${t.attributes.map((a, ai) => `<button type="button" class="chip${a.key ? ' key' : ''}" aria-pressed="false" data-a="${ai}">${esc(a.name)}</button>`).join('')}
        <span class="rel-name">)</span></div>
      <div class="feedback" hidden></div>
    </div>`).firstElementChild;
    box.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => {
      const on = c.getAttribute('aria-pressed') !== 'true';
      c.setAttribute('aria-pressed', String(on));
      c.classList.toggle('selected', on);
    }));
    root.append(box);
  });
  const bar = checkBar();
  root.append(bar);
  bar.querySelector('[data-check]').addEventListener('click', () => {
    let correct = 0;
    root.querySelectorAll('.spot-task').forEach((box, ti) => {
      const t = def.tasks[ti];
      let allOk = true;
      box.querySelectorAll('.chip').forEach((c, ai) => {
        const picked = c.getAttribute('aria-pressed') === 'true';
        const should = !!t.attributes[ai].pick;
        if (picked !== should) allOk = false;
        c.classList.remove('selected');
        if (should) c.classList.add(picked ? 'ok' : 'no');
        else if (picked) c.classList.add('no');
      });
      if (allOk) correct++;
      const fb = box.querySelector('.feedback');
      fb.hidden = false;
      fb.className = `feedback ${allOk ? 'good' : 'bad'}`;
      const ans = t.attributes.filter((a) => a.pick).map((a) => a.name).join(', ') || 'none';
      fb.innerHTML = `<strong>${allOk ? 'Correct.' : `Answer: ${esc(ans)}.`}</strong> ${t.explain || ''}`;
    });
    finish(root, bar, correct, def.tasks.length, ctx);
  });
}

/* ---------- Self-check ---------- */
// { scenario (html), hint?, model (html), checklist: [..] }
function selfcheck(root, def, ctx) {
  root.append(html(`<div>
    <div class="scenario"><h3>Scenario</h3>${def.scenario}</div>
    ${def.hint ? `<details class="instructions"><summary><strong>Need a hint?</strong></summary>${def.hint}</details>` : ''}
    <label for="attempt"><strong>Your answer</strong> <span class="hint">(scratch space; draw on paper or in draw.io if you prefer. This is not saved.)</span></label>
    <textarea id="attempt" class="attempt" placeholder="e.g. STUDENT(Student_ID, Name, ...)"></textarea>
  </div>`));
  const bar = checkBar('Reveal model answer');
  root.append(bar);
  bar.querySelector('[data-check]').addEventListener('click', () => {
    bar.remove();
    const model = html(`<div>
      <div class="model"><h3>Model answer</h3>${def.model}</div>
      <h3>Mark your own work</h3>
      <p class="hint">Tick every point your answer got right. Be honest: this is for your learning.</p>
      <ul class="checklist">${def.checklist.map((c, i) => `<li><label><input type="checkbox" data-c="${i}"><span>${c}</span></label></li>`).join('')}</ul>
    </div>`);
    root.append(model);
    const bar2 = checkBar('Submit self-assessment');
    root.append(bar2);
    bar2.querySelector('[data-check]').addEventListener('click', () => {
      const boxes = [...root.querySelectorAll('.checklist input')];
      const ticked = boxes.filter((b) => b.checked).length;
      boxes.forEach((b) => { b.disabled = true; });
      finish(root, bar2, ticked, boxes.length, ctx);
    });
    root.querySelector('.model').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

/* ---------- SQL practice ---------- */
// { tasks: [{ prompt, dataset?, db?, starter?, hint?, solution,
//             ordered?, shape?, log?: bool, verify?: [sql], verifyIn?, verifyMsg?,
//             require?: [{re,msg}], forbid?: [{re,msg}] }] }
// dataset = key in content/datasets.json ({ db, sql }) that is loaded before the student's SQL.

let datasetsPromise = null;
function getDatasets() {
  if (!datasetsPromise) datasetsPromise = fetch('content/datasets.json').then((r) => r.json()).catch(() => ({}));
  return datasetsPromise;
}
async function simOptions(spec) {
  const ds = spec.dataset ? (await getDatasets())[spec.dataset] : null;
  return { setup: ds?.sql || '', db: spec.db ?? ds?.db ?? null };
}

function renderOutput(box, out) {
  box.hidden = false;
  box.innerHTML = out.map((o) => {
    if (o.type === 'error') return `<div class="sql-msg sql-err">✘ ${esc(o.text)}</div>`;
    if (o.type === 'msg') return `<div class="sql-msg">${esc(o.text)}</div>`;
    const shown = o.rows.slice(0, 50);
    return `<div class="sql-result"><table class="data-table"><thead><tr>${o.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${shown.map((r) => `<tr>${r.map((v) => `<td>${v === null ? '<em>NULL</em>' : esc(v)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${o.columns.length || 1}"><em>(0 rows)</em></td></tr>`}</tbody></table>
      <div class="sql-msg">(${o.rows.length} row${o.rows.length === 1 ? '' : 's'} affected)${o.rows.length > 50 ? ' · first 50 shown' : ''}</div></div>`;
  }).join('');
}

/** An SQL editor with a Run button. Used inside SQL activities and as "Try it" boxes in lessons. */
export function sqlEditor(spec) {
  const el = html(`<div class="sql-editor">
    <div class="sql-bar"><span>SQL Query <small>· current database: <code>…</code></small></span>
      <span class="btn-row"><button type="button" class="btn btn-small" data-reset title="Restore the starting code">Reset</button>
      <button type="button" class="btn btn-small btn-primary" data-run title="Ctrl+Enter">▶ Execute</button></span></div>
    <textarea spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="SQL code"></textarea>
    <div class="sql-out" aria-live="polite" hidden></div>
  </div>`).firstElementChild;
  const ta = el.querySelector('textarea');
  const outBox = el.querySelector('.sql-out');
  const start = spec.starter ?? '';
  ta.value = start;
  const fit = () => { ta.style.height = 'auto'; ta.style.height = `${Math.max(120, ta.scrollHeight + 4)}px`; };
  ta.addEventListener('input', fit);
  setTimeout(fit, 0);
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      const s = ta.selectionStart;
      ta.setRangeText('  ', s, ta.selectionEnd, 'end');
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault(); run();
    }
  });
  async function run() {
    outBox.hidden = false;
    outBox.innerHTML = '<div class="sql-msg">Running…</div>';
    try {
      const { loadSQL, Sim } = await import('./sqlsim.js');
      const SQL = await loadSQL();
      const sim = new Sim(SQL, await simOptions(spec));
      renderOutput(outBox, sim.run(ta.value));
      sim.close();
    } catch (e) {
      renderOutput(outBox, [{ type: 'error', text: e.message }]);
    }
  }
  el.querySelector('[data-run]').addEventListener('click', run);
  el.querySelector('[data-reset]').addEventListener('click', () => { ta.value = start; fit(); outBox.hidden = true; });
  // Show the database name once the dataset is known.
  simOptions(spec).then((o) => { const c = el.querySelector('.sql-bar code'); if (c) c.textContent = o.db || 'master'; });
  return { el, getCode: () => ta.value, outBox };
}

/** Mount "Try it" boxes in a lesson: <div class="sql-try" data-dataset="students"><pre>SQL</pre></div> */
export function mountPlaygrounds(root) {
  root.querySelectorAll('.sql-try').forEach((box) => {
    const starter = box.querySelector('pre')?.textContent.trim() || '';
    const ed = sqlEditor({ dataset: box.dataset.dataset, db: box.dataset.db, starter, dbLabel: ' ' });
    box.innerHTML = '<div class="sql-try-label">🧪 Try it: edit the SQL and press Execute</div>';
    box.append(ed.el);
  });
}

async function checkSqlTask(task, code) {
  const { loadSQL, Sim, compareTables, lastTable } = await import('./sqlsim.js');
  const SQL = await loadSQL();
  const opts = await simOptions(task);
  const mine = new Sim(SQL, opts);
  const model = new Sim(SQL, opts);
  try {
    const outMine = mine.run(code);
    const outModel = model.run(task.solution);
    const err = outMine.find((o) => o.type === 'error');
    if (err) return `Your SQL gave an error: ${err.text}`;
    for (const r of task.require || []) if (!new RegExp(r.re, 'i').test(code)) return r.msg;
    for (const r of task.forbid || []) if (new RegExp(r.re, 'i').test(code)) return r.msg;
    if (task.log) {
      const got = mine.log.map((x) => x.toLowerCase()).join(' → ');
      const want = model.log.map((x) => x.toLowerCase()).join(' → ');
      if (got !== want) {
        return `Your database steps don't match. Expected: ${model.log.join(' → ') || '(none)'}. Yours: ${mine.log.join(' → ') || '(none)'}.`;
      }
    }
    if (task.verify) {
      for (const q of task.verify) {
        const a = mine.query(q, task.verifyIn);
        const b = model.query(q, task.verifyIn);
        if (a.error) return task.verifyMsg ? `${task.verifyMsg} (${a.error})` : a.error;
        const why = compareTables(a, b, { ordered: true });
        if (why) return task.verifyMsg || why;
      }
    }
    if (!task.verify && !task.log) {
      return compareTables(lastTable(outMine), lastTable(outModel), { ordered: !!task.ordered, shape: !!task.shape });
    }
    return null;
  } finally {
    mine.close(); model.close();
  }
}

function sql(root, def, ctx) {
  const cards = def.tasks.map((t, i) => {
    const card = html(`<div class="sql-task">
      <p class="sql-prompt"><span class="qnum">${i + 1}</span>${t.prompt}</p>
      ${t.hint ? `<details class="sql-hint"><summary>Hint</summary>${t.hint}</details>` : ''}
      <div data-ed></div>
      <div class="feedback" hidden></div>
    </div>`).firstElementChild;
    const ed = sqlEditor({ ...t, starter: t.starter ?? '-- Write your SQL here\n', dbLabel: ' ' });
    card.querySelector('[data-ed]').append(ed.el);
    root.append(card);
    return { card, ed, t };
  });
  const bar = checkBar('Check all answers');
  root.append(bar);
  bar.querySelector('[data-check]').addEventListener('click', async () => {
    const hint = bar.querySelector('[data-hint]');
    const blank = cards.filter(({ ed }) => !stripSql(ed.getCode())).length;
    if (blank) { hint.textContent = `Write SQL for every task first (${blank} empty).`; return; }
    const btn = bar.querySelector('[data-check]');
    btn.disabled = true; btn.textContent = 'Checking…';
    let correct = 0;
    try {
      for (const { card, ed, t } of cards) {
        const why = await checkSqlTask(t, ed.getCode());
        if (!why) correct++;
        card.classList.add(why ? 'no' : 'ok');
        const fb = card.querySelector('.feedback');
        fb.hidden = false;
        fb.className = `feedback ${why ? 'bad' : 'good'}`;
        fb.innerHTML = `<strong>${why ? 'Not yet.' : 'Correct.'}</strong> ${why ? esc(why) : (t.explain || '')}
          <details><summary>Show a model answer</summary><pre><code>${esc(t.solution.trim())}</code></pre>${why && t.explain ? t.explain : ''}</details>`;
      }
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Check all answers';
      hint.textContent = e.message;
      return;
    }
    bar.remove();
    ctx.submit(correct, cards.length);
  });
}
const stripSql = (s) => s.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '').trim();

const ENGINES = { mcq, bucket, match, order, spot, selfcheck, sql };
