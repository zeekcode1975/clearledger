# ClearLedger v2.0.0

A fast, zero-dependency personal finance web application for tracking **Salary & Payslips**, **Semi-Monthly Cutoff Expenses**, and **Monthly Cash Flow** — built with vanilla ES modules, Node.js + SQLite for local hosting, and Cloudflare Workers + D1 for edge deployment.

---

## What's New in v2.0.0 (Build 2)

- **Redesigned Editorial Dashboard** — Replaced generic KPI cards with a unified Financial Snapshot Banner featuring an Income Allocation Runway bar (spent vs. saved + goal marker), tabular `IBM Plex Mono` financial typography, ranked category spending bars, and a custom `‹ Month ›` popover picker.
- **Appearance Engine (12 Themes + Live Glass Controls)** — Added Light/Dark mode, 12 curated 60-30-10 color themes, a toggleable architectural workspace backdrop, and real-time **Panel Opacity (`20%–100%`)** and **Glass Blur (`0px–28px`)** sliders across the sidebar, topbar, and cards.
- **10 Default Collectible PFP Avatars** — Every new account is automatically assigned a random clean PFP-style cartoon character (*Kong, Shiba, Pudgy, Kitsune, Mochi, Kuma, Unit-07, Milo, Sora, Astro*), customizable anytime in **Profile** with one-click randomization.
- **Universal Cross-Browser Pickers** — Replaced all native OS `<select>`, `<input type="date">`, and `<input type="month">` controls with frosted-glass custom dropdowns, calendars, and month pickers that work consistently across Chrome, Edge, Firefox, and Safari.
- **Upgraded Auth, Profile & Settings** — Added a theme-reactive 3D isometric ClearLedger hero on Sign In / Create Account, live password strength & match indicators, Show/Hide password toggles, editable email, **Sign Out Other Devices**, **JSON backup export**, **Savings Goal slider**, and password-confirmed data reset / account deletion.
- **Streamlined Architecture** — Removed unused modules to focus strictly on Salary, Monthly Expenses, Cash Flow Analytics, and clean 3-sheet Excel (`.xlsx`) exports; added dynamic theme-matched SVG browser favicon and frosted toast notifications.

---

## Core Features

| Area | Capabilities |
| :--- | :--- |
| **Dashboard** | Unified Remaining Cash Flow snapshot, Income Allocation runway vs. savings goal, 6-month Cash Flow bar chart, Ranked Category Breakdown, Recent Ledger feed, and custom Month Picker |
| **Salary & Basic Pay** | Semi-monthly / monthly / bi-weekly payslip register, interactive Attendance calendar (weekdays, absences, weekend duty), automatic gross/deductions/net math, printable Payslip preview, bulk Copy/Paste/Delete, and per-user remembered form defaults |
| **Monthly Expenses** | 1st–15th & 16th–end cutoff comparison against net pay, live search & category/month filters, recurring expense tags, sortable columns, and bulk Copy/Paste/Delete |
| **Profile & Security** | Isolated multi-user accounts (`scrypt` / `PBKDF2` password hashing + `HttpOnly` session cookies), 10 cartoon shape avatars, editable name/email, password strength meter, and remote session revocation |
| **Settings & Export** | 12 color themes, Light/Dark mode, Panel Opacity & Glass Blur sliders, currency selector (`PHP`, `USD`, `EUR`, `GBP`, `SGD`, `AUD`, `CAD`, `JPY`), Savings Goal slider, 3-sheet `.xlsx` export, and `.json` backup |

---

## Project Structure

```text
ClearLedger/
├── public/
│   ├── favicon.svg           # Theme-synced ClearLedger browser icon
│   ├── index.html            # Auth screen, frosted app shell & architectural backdrop
│   ├── css/styles.css        # 60-30-10 design tokens, glass surfaces & responsive layout
│   └── js/
│       ├── api.js            # Fetch wrapper, session expiry handling & formatters
│       ├── app.js            # Views, modals, forms & keyboard shortcuts
│       ├── avatars.js        # 10 minimalist cartoon shape vector avatars
│       ├── charts.js         # 6-month cash flow chart & ranked category bars
│       ├── pickers.js        # Universal custom select, date & month pickers
│       ├── table.js          # Column sorting & bulk copy/paste/delete controller
│       └── theme.js          # 12 themes, opacity/blur sliders & dynamic favicon
├── src/
│   ├── auth.js               # Node scrypt hashing & HttpOnly cookie sessions
│   ├── db.js                 # Node built-in SQLite schema, migrations & demo seeder
│   ├── server.js             # Local Node.js HTTP server & REST API
│   ├── worker.js             # Cloudflare Worker + D1 REST API & static asset handler
│   ├── xlsx.js               # Zero-dependency 3-sheet Excel generator (Node)
│   └── xlsx-worker.js        # Zero-dependency 3-sheet Excel generator (Cloudflare)
├── package.json
└── wrangler.jsonc            # Cloudflare Workers + D1 configuration
```

---

## Quick Start (Local — Node.js 22+)

Zero `npm install` required — ClearLedger runs on Node.js built-in modules (`node:http`, `node:sqlite`, `node:crypto`, `node:zlib`).

```bash
node src/server.js
```

Open **http://127.0.0.1:3850** in your browser.

To expose on your local network (Wi-Fi / LAN):

```powershell
$env:HOST="0.0.0.0"
$env:PORT="3850"
node src/server.js
```

### Cloudflare Workers + D1 Deployment

ClearLedger is pre-configured in `wrangler.jsonc` to serve `./public` as static assets and route `/api/*` to `src/worker.js` backed by Cloudflare D1:

```bash
npx wrangler deploy
```

> Automatic safe schema migrations (including the `users.avatar` column) run automatically on startup / first request without affecting existing records.

---

## Demo Account & Keyboard Shortcuts

- **Demo Account**: Click **Explore Demo Account** on the sign-in screen (or use `demo@clearledger.app` / `Demo1234!`) to preview 6 months of sample payroll and expense data.
- **Shortcuts**: Press **`1`** (Dashboard), **`2`** (Salary & Basic Pay), **`3`** (Monthly Expenses), **`Esc`** (close active popover or modal), and **`Ctrl+V`** (paste copied rows in bulk copy mode).
