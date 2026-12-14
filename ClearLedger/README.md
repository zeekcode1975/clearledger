# ClearLedger v2.0.0

A fast, zero-dependency personal finance web application for tracking **Salary & Payslips**, **Semi-Monthly Cutoff Expenses**, and **Monthly Cash Flow** — powered by vanilla ES modules, Node.js + SQLite for local hosting, and Cloudflare Workers + D1 for live edge deployment.

**Live App:** [https://www.trackledger.workers.dev](https://www.trackledger.workers.dev)

---

## Design Reboot — "Obsidian Studio"
- **New landing page** replacing the split auth screen: floating pill nav, 3D pillar hero, ranked-bar insights panel, feature carousel, how-it-works, dashboard mockup, then the real Sign In / Create Account forms (all IDs and handlers unchanged).
- **App reskin** via `public/css/reboot.css` (loaded last): true-black canvas, hairline borders, Manrope light typography, pill buttons, floating pill topbar, grid + horizon-glow backdrop.
- **Theme engine**: new default `Obsidian Studio` preset (dark by default). The 12 existing themes, Light/Dark toggle, opacity/blur sliders and every feature are untouched.
- New files: `public/css/landing.css`, `public/css/reboot.css`, `public/js/landing.js`.

---

## Changelog: v2.0.0 vs. v1.0.0

### v2.0.0 — Build 2 (Current Release)
- **Continue with Google (OAuth 2.0)** — Added server-side Google OAuth 2.0 sign-in with CSRF state validation for both Node.js and Cloudflare Workers + D1, automatic account linking by verified email, random PFP avatar assignment on signup, and a **Google Connected** profile badge.
- **Redesigned Editorial Dashboard** — Replaced v1's uniform KPI cards with a unified Financial Snapshot Banner featuring an Income Allocation Runway bar (spent vs. saved + goal tick), tabular `IBM Plex Mono` financial numerals, ranked category spending bars, hover-revealed table row actions, and a custom `‹ Month ›` popover picker.
- **Appearance Engine (12 Themes + Live Glass Sliders)** — Added Light/Dark mode, 12 curated 60-30-10 color themes, a toggleable architectural workspace backdrop, and real-time **Panel Opacity (`20%–100%`)** and **Glass Blur (`0px–28px`)** sliders across the sidebar, topbar, and cards.
- **10 Collectible Cartoon PFP Avatars** — Every user gets a random collectible PFP-style avatar (*Kong, Shiba, Pudgy, Kitsune, Mochi, Kuma, Unit-07, Milo, Sora, Astro*) with a one-click picker and Randomize button in **Profile**.
- **Universal Cross-Browser Pickers** — Replaced all native browser `<select>`, `<input type="date">`, and `<input type="month">` controls with frosted-glass custom dropdowns, calendars, and month pickers that work consistently across Chrome, Edge, Firefox, and Safari.
- **Upgraded Auth, Profile & Settings** — Added a theme-reactive 3D isometric ClearLedger sculpture on the Auth screen, Show/Hide password toggles, live password strength & confirm-match meters, top-right profile menu, editable email, **Sign Out Other Devices**, **Savings Goal slider**, **JSON backup export**, and password-confirmed data reset / account deletion.
- **Streamlined Focus & Polish** — Removed unused v1 modules (*Loans, Contributions, Penalties & Interest, Budgets modal, Word/Deck exports*) to focus on Salary, Monthly Expenses, and clean 3-sheet `.xlsx` exports; added a dynamic theme-reactive SVG browser favicon and frosted toast notifications.

### v1.0.0 — Initial Build
- Initial Node.js + SQLite and Cloudflare Workers + D1 multi-user release with email/password authentication, Loans, Contributions, Penalties & Interest, Salary & Basic Pay, Monthly Expenses, and Excel/Word/Deck exports.

---

## Core Features

| Area | Capabilities |
| :--- | :--- |
| **Dashboard** | Unified Remaining Cash Flow snapshot, Income Allocation runway vs. savings goal, 6-month Cash Flow bar chart, Ranked Category Breakdown, Recent Ledger feed, and custom Month Picker |
| **Salary & Basic Pay** | Semi-monthly / monthly / bi-weekly payslip register, interactive Attendance calendar (weekdays, absences, weekend duty), automatic gross/deductions/net math, printable Payslip preview, bulk Copy/Paste/Delete, and remembered form defaults |
| **Monthly Expenses** | 1st–15th & 16th–end cutoff comparison against net pay, live search & category/month filters, recurring expense tags, sortable columns, and bulk Copy/Paste/Delete |
| **Auth, Profile & Security** | Email/password (`scrypt` / `PBKDF2` + `HttpOnly` sessions) and **Continue with Google (OAuth 2.0)**, 10 collectible PFP avatars, editable name/email, password strength meter, and **Sign Out Other Devices** |
| **Settings & Export** | 12 color themes, Light/Dark mode, live Panel Opacity & Glass Blur sliders, currency selector (`PHP`, `USD`, `EUR`, `GBP`, `SGD`, `AUD`, `CAD`, `JPY`), Savings Goal slider, 3-sheet `.xlsx` export, and `.json` backup |

---

## Project Structure

```text
ClearLedger/
├── public/
│   ├── favicon.svg           # Theme-synced ClearLedger browser tab logo
│   ├── index.html            # Auth screen, frosted app shell & architectural backdrop
│   ├── css/styles.css        # 60-30-10 design tokens, glass surfaces & responsive layout
│   └── js/
│       ├── api.js            # Fetch wrapper, session expiry handling & formatters
│       ├── app.js            # Views, modals, forms, OAuth UI & keyboard shortcuts
│       ├── avatars.js        # 10 collectible cartoon PFP vector avatars
│       ├── charts.js         # 6-month cash flow chart & ranked category bars
│       ├── notifications.js  # Sidebar badge & toasts for new messages / friend requests
│       ├── pickers.js        # Universal custom select, date & month pickers
│       ├── table.js          # Column sorting & bulk copy/paste/delete controller
│       └── theme.js          # 12 themes, opacity/blur sliders & dynamic favicon
├── src/
│   ├── auth.js               # Node scrypt hashing & HttpOnly cookie sessions
│   ├── db.js                 # Node built-in SQLite schema, migrations & demo seeder
│   ├── server.js             # Local Node.js HTTP server, REST API & Google OAuth
│   ├── worker.js             # Cloudflare Worker + D1 REST API, Google OAuth & assets
│   ├── xlsx.js               # Zero-dependency 3-sheet Excel generator (Node)
│   └── xlsx-worker.js        # Zero-dependency 3-sheet Excel generator (Cloudflare)
├── package.json
└── wrangler.jsonc            # Cloudflare Workers + D1 configuration
```

---

## Quick Start

### Local (Node.js 22+)
Zero `npm install` required — runs purely on Node.js built-in modules (`node:http`, `node:sqlite`, `node:crypto`, `node:zlib`):

```bash
node src/server.js
```

Open **http://127.0.0.1:3850** in your browser.

To enable **Continue with Google** locally (optional):

```powershell
$env:GOOGLE_CLIENT_ID="your-client-id.apps.googleusercontent.com"
$env:GOOGLE_CLIENT_SECRET="GOCSPX-your-client-secret"
node src/server.js
```

### Cloudflare Workers + D1 Deployment
Pre-configured via `wrangler.jsonc` (`./public` static assets + `src/worker.js` + D1 binding `DB`):

1. Confirm the D1 database named `clearledger` exists and its ID matches `wrangler.jsonc`.
2. Store `GOOGLE_CLIENT_SECRET` as a Cloudflare Secret (never put the secret in `wrangler.jsonc` or source code):
   ```bash
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```
   The Google client ID is a regular non-secret variable already present in `wrangler.jsonc`.
3. Add `https://<your-domain>/api/auth/google/callback` to **Authorized redirect URIs** in Google Cloud Console.
4. Deploy with:
   ```bash
   npx wrangler login
   npx wrangler deploy
   ```

> **Security:** If a Google OAuth client secret was previously committed, shared, or included in a project ZIP, rotate it in Google Cloud Console and save the replacement with `wrangler secret put GOOGLE_CLIENT_SECRET`.

### Ledger Chat: Friends and Online Status

- Search for a registered account by name or exact email.
- Send a friend request, accept or decline incoming requests, or cancel a request you sent.
- Open the **Friends** tab to see accepted friends and remove a friend.
- Start a conversation by selecting an accepted friend. Messaging, attachments, reactions, replies, and message history are available only between accepted friends.
- A green dot means **Online**. A gray dot means **Offline**.
- The website sends a presence heartbeat about every 25 seconds while the signed-in page is visible. A user is considered offline when the server has not received a heartbeat for 75 seconds.

The `chat_friend_requests` and `chat_presence` tables are created automatically the first time a signed-in user opens Ledger Chat. Existing chat messages remain stored, but users must become friends before those old conversations can be opened again.

> Safe automatic migrations add missing chat columns and create the social-chat tables without deleting existing financial records.

---

## Demo Account & Keyboard Shortcuts

- **Demo Account**: Click **Explore Demo** on the sign-in screen (or use `demo@clearledger.app` / `Demo1234!`) to preview 6 months of sample payroll and expense data.
- **Shortcuts**: Press **`1`** (Dashboard), **`2`** (Salary & Basic Pay), **`3`** (Monthly Expenses), **`Esc`** (close active popover or modal), and **`Ctrl+V`** (paste copied rows in bulk copy mode).
