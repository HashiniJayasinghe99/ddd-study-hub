# DDD Study Hub

An interactive study site for **Database Design & Development**. Students read lessons, do activities and earn points.
It is plain HTML, CSS and JavaScript with no build step. It is hosted on **GitHub Pages**, with optional **Firebase** (free Spark plan) for sign-in and cloud scores.

## Run it locally

Pages load content with `fetch`, so they must be served over HTTP (double-clicking `index.html` won't work):

```powershell
python -m http.server 8080 --directory ddd-site
```

Then open <http://localhost:8080>.

## Folder layout

```
ddd-site/
├── index.html                 single page app (hash routes: #/lo/lo1, #/lesson/lo1-s1, #/activity/…, #/dashboard, #/leaderboard, #/admin)
├── css/style.css              all styles (light + dark theme)
├── js/
│   ├── app.js                 router and views
│   ├── activities.js          activity engines (mcq, bucket, match, order, spot, selfcheck, sql)
│   ├── game.js                XP, levels, streaks, achievements, celebrations
│   ├── icons.js               inline SVG icon set
│   ├── sqlsim.js              in-browser SQL Server practice engine
│   ├── store.js               progress (localStorage, synced to Firestore when signed in)
│   ├── firebase.js            Google sign-in + Firestore sync
│   └── firebase-config.js     ← paste your Firebase config here
├── content/
│   ├── course.json            LOs, sessions, activities, points, achievements
│   ├── datasets.json          starting tables for SQL activities
│   ├── lo1/                   s1–s3 lessons + activities/*.json
│   └── lo2/                   setup.html (SQL Server setup guide), s1.html + activities/*.json
└── firestore.rules            security rules to paste into Firebase
```

## Adding content

1. **New lesson:** add an HTML fragment in `content/loX/`, then list it as a session in `content/course.json`.
2. **New activity:** add a JSON file in `content/loX/activities/`, then add `{ id, title, type, points, file }` to the session's `activities` array.
3. **Unlock an LO:** set `"available": true` and give it `sessions`.

Points per activity must be **≤ 100** (enforced by the Firestore rules).

### Activity types (JSON shapes)

| type | fields |
|---|---|
| `mcq` | `questions: [{ q, options[], answer (index), explain }]`, optional `shuffle`, `pick` (random subset). Answer options are shuffled automatically; set `keepOrder: true` on a question to stop that. |
| `bucket` | `buckets: [names]`, `items: [{ text, bucket, explain }]` |
| `match` | `pairs: [{ left, right, explain }]`, optional `choices: [..]` |
| `order` | `items: [in correct order]`, optional `explain` |
| `spot` | `tasks: [{ text, relation, attributes: [{ name, key?, pick? }], explain }]` |
| `selfcheck` | `scenario`, `hint?`, `model`, `checklist: [..]`. The student reveals the model answer and ticks what they got right. |

| `sql` | `tasks: [{ prompt, solution, dataset?, db?, starter?, hint?, explain?, ordered?, shape?, log?, verify?: [sql], verifyIn?, verifyMsg?, require?/forbid?: [{ re, msg }] }]`. The student's SQL and the model `solution` both run on a fresh copy of `dataset` (from `content/datasets.json`). By default the last result tables are compared. `ordered` checks row order, `shape` checks only rows × columns, `log` compares the CREATE/RENAME/DROP DATABASE steps, and `verify` runs queries afterwards (in `verifyIn`) and compares their results. |

All activities can have an `instructions` HTML string. Score = `round(points × correct ÷ total)`, and the best attempt is kept.

### SQL practice editor

`js/sqlsim.js` runs SQL in the browser with SQLite (sql.js, loaded from cdnjs) and translates the T-SQL taught in LO2: `CREATE/DROP DATABASE`, `ALTER DATABASE … MODIFY NAME`, `USE`, `GO`, `SELECT TOP n [PERCENT]`, `sys.databases`, `sys.tables` and `N'…'` strings, with SSMS-style messages. Statements can be separated by `;` or simply put on new lines. Not supported: `WITH TIES`, and `ALTER TABLE … ALTER COLUMN` (SQLite limitation).

Add a "Try it" box to any lesson with:

```html
<div class="sql-try" data-dataset="students4"><pre>SELECT * FROM Students;</pre></div>
```

## Gamification

Everything is calculated from the student's progress, so it syncs with their scores automatically.

- **XP:** 10 XP per activity point (best attempt), 50 XP per lesson read to the end, and a 25 XP bonus for full marks on an activity. The values are in `XP` at the top of `js/game.js`.
- **Levels:** 12 named levels (Newcomer → Legend) in `LEVELS` in `js/game.js`; after the last one, every 900 XP adds a level.
- **Streaks:** a day counts when the student reads a lesson or submits an activity. The dates are saved as `activeDays` on their user document.
- **Achievements:** listed in `course.json → achievements`. Each one has `{ id, name, desc, icon, tier: bronze|silver|gold, rule, … }`. Rules: `activity-full` (`activity`), `all-read` (`lo`), `lo-complete` (`lo`, `threshold` %), `lessons`/`attempts`/`perfect` (`goal`), `type-done` (`type`, `goal`), `streak` (`goal` days), `level` (`goal`). Icon names are the keys in `js/icons.js`.
- **Leaderboard:** opt-in and off by default. A student who joins chooses a display name. Classmates in the **same class code** can see that name, level and XP, but never registration numbers, emails or per-activity scores. Students can leave at any time. Entries live in `leaderboard/{uid}`.

Sessions with `"kind": "setup"` (the SQL Server setup guide) are shown as an unnumbered "Setup guide" before Session 1. On the Lecturer page their columns are labelled `S0.n`.

## Publish on GitHub Pages

1. Create a repository (e.g. `ddd-study-hub`) and push the **contents** of `ddd-site/` to the `main` branch root.
2. On GitHub, go to **Settings → Pages → Build and deployment → Deploy from a branch → `main` / root**.
3. The site goes live at `https://<your-username>.github.io/ddd-study-hub/`.

## Turn on Firebase (sign-in + cloud scores)

Until this is done the site runs in **offline mode**: scores are kept in each student's browser only.

1. Go to <https://console.firebase.google.com> → **Add project** (Google Analytics is not needed).
2. **Build → Authentication → Get started → Sign-in method → Google → Enable.**
3. **Authentication → Settings → Authorized domains → Add domain:** `<your-username>.github.io`.
4. **Build → Firestore Database → Create database** (production mode, nearest region).
5. **Firestore → Rules:** paste the contents of `firestore.rules` and click **Publish**.
6. **Project settings → Your apps → Web (</>) → Register app**, then copy the `firebaseConfig` object into `js/firebase-config.js`.
7. Push the change. A **Sign in** button now appears.
8. **Make yourself a lecturer:** sign in to the site once with your Google account. In the Firebase console, go to **Authentication → Users** and copy your **User UID**. Then go to **Firestore → Start collection** and enter collection ID `admins`, document ID = your UID, and one field `role` = `lecturer`. Reload the site and a **Lecturer** link appears.

## Enrolling students (class codes)

**Lecturer:**
1. Open **Lecturer** → *Class codes*. Enter a code (e.g. `DDD-2026-JAN`) and a class name, then click **Create code**.
2. Share the site link and the code with the class (on Moodle, WhatsApp or in the lecture).
3. When everyone has joined, click **Open: click to close**. Students already enrolled keep working; new sign-ups with that code are refused.
4. The **Students** table shows registration number, name, class, total, % and the score for every activity (hover a column header for the activity name). Filter by class, search, **Download CSV** (opens in Excel), or **Remove** a student who enrolled in the wrong class (they can then enrol again).

**Student:**
1. Open the link, then click **Sign in** and choose their Google account.
2. On the **Enrol in your class** screen, enter the class code, their full name and their registration number. This is a one-time step.
3. Their name and registration number can be edited later under **My progress → My profile**.
4. Scores save to their account and follow them to any device. Points earned before signing in on that browser are carried over.

**What the security rules enforce:** students can only see and write their own data (plus the opt-in leaderboard entries of their own class). They cannot list class codes, cannot join a closed or non-existent class, cannot save scores until enrolled, and cannot save more than an activity's maximum. On shared lab PCs, a student's progress is wiped from the browser when they sign out.

## Testing locally with the Firebase emulators (optional)

You can try sign-in, enrolment and the lecturer page without touching your live project. This needs Node.js, Java and the Firebase CLI (`npm i -g firebase-tools`). From the folder that contains `firebase.json`:

```powershell
firebase emulators:start --only auth,firestore --project demo-ddd
```

If the Firestore emulator stops straight away with exit code `3221225786`, start it directly with Java in one window, and start the auth emulator with `firebase emulators:start --only auth --project demo-ddd` in another:

```powershell
java -jar $env:USERPROFILE\.cache\firebase\emulators\cloud-firestore-emulator-v1.22.0.jar --host 127.0.0.1 --port 8081 --rules ddd-site\firestore.rules
```

Then open <http://localhost:8080/?emulator=1>. The emulator shows a fake Google sign-in where you can type any name and email. To make a test account a lecturer, add `admins/<uid>` in the emulator UI at <http://127.0.0.1:4000/firestore>. Emulator data disappears when you stop it.

> After you push an update, GitHub Pages can serve old cached files for up to about 10 minutes. If something looks broken right after an update, wait a few minutes or press Ctrl+F5.

The free tier gives 50k reads and 20k writes per day, which is plenty for a class.

> **Note:** with no Cloud Functions on the free plan, scores are calculated in the browser. The rules stop students from editing anyone else's data and cap each score at its maximum, but a determined student could still inflate their own score. Treat scores as formative, not as graded assessment.
