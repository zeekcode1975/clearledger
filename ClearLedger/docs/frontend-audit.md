# ClearLedger Frontend Audit

**Date:** 2026-12-12  
**Scope:** `public/` (vanilla ES modules, 5 CSS files, no build step)  
**Goal:** one visual language, shared primitives, one store, one data layer, one motion config — without changing existing behavior or the established design direction.

---

## Executive summary

The app already has a strong visual direction and a partial design system (`--bg-*`, `--text-*`, `--accent`, `.btn`, `.card`, `.ledger-table`). The inconsistencies are mostly **surface-level duplication and drift**, not a missing design direction:

1. **Row actions are inconsistent.** Salary/Expense tables use the intended hover-revealed `.row-actions` pattern; the Timer's Session History uses a permanently visible, heavy `btn-outline` "Edit" button and no visible ACTIONS header.
2. **No complete token layer.** Colors/radii/shadows exist, but there are no spacing, type-scale, motion, or breakpoint tokens.
3. **Components are re-implemented per module.** Buttons, inputs, modals, toasts, empty/skeleton/error states all have module-specific variants.
4. **State is split.** `app.js` owns a global `state` object, but chat/timer/theme/calculator each own private state and storage.
5. **Data fetching is ad hoc.** 54 direct `apiRequest()` calls; every caller hand-rolls loading, error, retry, abort, and skeleton UI.
6. **Motion is not standardized.** 80 transitions using 0.10s–0.32s and several different easings; reduced-motion coverage exists but is partial and inconsistent.
7. **Chat has no bulk delete.** Messages can only be unsent one at a time from the per-message hover toolbar.

No production behavior needs to change. The refactor can be done incrementally, starting with the two visible UX fixes.

---

## A. Visual inconsistency: row actions (the "weird Edit button")

### Current behavior

| Location | Pattern | Problem |
|---|---|---|
| `public/js/app.js:1244-1249` (Salary) | `.row-actions` + `.btn btn-ghost btn-sm` ("Payslip", "Edit"), faint until hover/focus | Intended pattern; matches image 2 |
| `public/js/app.js:1843-1848` (Expenses) | Same `.row-actions` + ghost buttons | Consistent |
| `public/js/timer.js:946` (Session History) | `btn btn-sm btn-outline` "Edit" in every row | Always full-weight, bordered, visually loud; no ACTIONS header (`<th><span class="sr-only">Actions</span></th>` at line 932) |
| `public/css/styles.css:1759-1768` | `.row-actions { opacity: .3 }`, `tr:hover/:focus-within .row-actions { opacity: 1 }` | Good target behavior |

### Why it looks wrong next to image 2

Image 2 uses a **right-aligned ACTIONS column** with **text-style actions** that sit quietly at low opacity and become fully legible on row hover. The Timer row instead renders a **boxed secondary button** at full emphasis on every row, so the eye is pulled to the button rather than the session data.

### Fix (Phase 1)

- Add `<th class="num">Actions</th>` to the Timer history table (loading and loaded states).
- Replace the button with:
  ```html
  <td class="num">
    <div class="row-actions">
      <button type="button" class="btn btn-ghost btn-sm" data-edit="…">Edit</button>
    </div>
  </td>
  ```
- Keep the same click handler and `data-edit` attribute. Keep bulk mode behavior (action cell empty).
- Use `aria-label="Edit session: <label>"` for screen readers if the visible label alone is ambiguous.
- No new CSS should be required; this reuses the existing pattern exactly.

**Result:** Timer history matches the Salary register: quiet text actions, hover/focus reveal, one shared row-action primitive.

---

## B. Token audit

### What exists (`public/css/styles.css:26-124`)

- Color tokens: `--bg-*`, `--border*`, `--text-*`, `--primary*`, `--accent*`, semantic `--emerald/--crimson/--amber`, glass tokens.
- Radii: `--radius-sm: 6px`, `--radius-md: 10px`, `--radius-lg: 12px`.
- Shadows: `--shadow-xs/sm/md/lg`.
- Layout: `--sidebar-width`, `--topbar-height`.

### What is missing

- **Spacing scale** — no `--space-*`; 1,552 raw `px` values across CSS.
- **Type scale** — no `--text-size-*` or line-height/weight tokens; hundreds of `0.7rem`–`2.5rem` values.
- **Motion tokens** — no `--duration-*` or `--ease-*`; 80 transitions, 130 `ease` keywords, 0.10s–0.32s durations.
- **Breakpoints** — 10 different max-widths: `480, 520, 560, 680, 720, 760, 820, 900, 1100, 1120` (CSS vars cannot be used in media queries, so these will be documented as a scale, not tokenized).
- **Z-index scale** — scattered values (`50`, `20`, etc.) with no shared ladder.
- **Semantic alias gaps** — Timer uses `var(--danger, #dc2626)` (`public/css/timer.css:61,66`) while the rest of the app uses `--crimson`.

### Rough counts (regex estimate)

| Metric | Count |
|---|---:|
| Raw hex colors | 160 |
| `rgb()/rgba()` colors | 129 |
| Raw `px` values | 1,552 |
| `rem` values | 136 |
| `transition:` declarations | 80 |
| `@media` blocks | 23 |
| `@keyframes` blocks | 20 |
| `border-radius:` declarations | 189 |
| `box-shadow:` declarations | 67 |

### Proposed token shape (Phase 2)

```css
:root {
  /* Spacing — 4px base */
  --space-0: 0;
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --space-8: 32px;
  --space-10: 40px;
  --space-12: 48px;

  /* Type scale */
  --text-2xs: 0.68rem;
  --text-xs: 0.72rem;
  --text-sm: 0.78rem;
  --text-base: 0.86rem;
  --text-md: 0.98rem;
  --text-lg: 1.15rem;
  --text-xl: 1.35rem;
  --text-2xl: 1.75rem;
  --text-3xl: 2.5rem;

  /* Radii */
  --radius-xs: 4px;
  --radius-pill: 999px;

  /* Motion */
  --motion-micro: 150ms;
  --motion-page: 250ms;
  --ease-standard: cubic-bezier(0.2, 0, 0, 1);

  /* Breakpoints (documented; use literals in media queries) */
  --bp-sm: 480px;
  --bp-md: 680px;
  --bp-lg: 900px;
  --bp-xl: 1120px;
}
```

Existing tokens stay as aliases during migration to avoid a flag-day rewrite. New `--space-*`, `--text-*`, `--motion-*`, `--ease-*` replace values incrementally.

---

## C. Component duplication audit

### Buttons

Shared: `.btn`, `.btn-primary`, `.btn-emerald`, `.btn-danger`, `.btn-outline`, `.btn-ghost`, `.btn-link-danger`, `.btn-sm/lg/block` (`styles.css:292-352`).

Bespoke duplicates:

| Component | File | Notes |
|---|---|---|
| `.icon-btn` | `styles.css:361` | Shared-ish, but separate sizing rules |
| `.btn-google` | `styles.css:736` | One-off auth button |
| `.btn-inline-link`, `.btn-inline-nav`, `.btn-clear-left` | `styles.css:822,1638,2785` | Link/utility variants |
| `.chat-pill` | `chat.css:126` | Pill button (send/add/accept) |
| `.chat-icon-btn` | `chat.css:117` | Circular header icon button |
| `.chat-tool`, `.chat-send` | `chat.css` | Composer-specific buttons |
| `.msg-edit-btn` | `chat.css` | Save/Cancel in message editor |
| `.msg-tools button` | `chat.css:472` | Icon-only action toolbar |
| `.timer-mode button` | `timer.css:22` | Segmented control (`.ap-seg` variant) |
| `.cl-confirm-actions .btn` | `dialog.js` + `styles.css` | Reuses `.btn` (good) |
| `.toast-close` | `styles.css:2492` | One-off icon button |
| `.month-step-btn` | `styles.css:1354` | One-off icon button |
| `.ap-seg button` | `styles.css:2113` | Segmented control |

**Recommendation:** introduce `ui/button.js` with `button({ label, variant, size, icon, loading, danger, attrs })`, and CSS variants on `.btn` only. Keep module classes as thin aliases initially.

### Inputs

Shared input styles live in `styles.css:400-420` and `.form-group`, `.input-icon-wrap`, `.cl-picker-*`. Bespoke inputs:

- `.chat-input`, `.chat-search input`, `.msg-edit-input`, `.timer-custom input`, `.toolbar-filters input/select`, `.attendance-*`.
- Padding/font-size/radius values differ (e.g., `padding: 10px 13px` vs `6px 10px` vs `7px 11px`).
- No shared `Field` wrapper for label + hint + error + required state.

**Recommendation:** `ui/field.js` (`field({ label, hint, error, control, required })`) and one `.input` base class; wrappers keep their layout-only CSS.

### Cards / surfaces

- `.card` + `.card-header/body/title/subtitle` (`styles.css:1660-1682`) is the shared primitive.
- But `.timer-stat` adds `.card` and overrides padding; `.chat-*` panels, `.auth-card`, `.profile-hero`, `.setting-row`, `.cl-confirm-box`, `.modal-box`, `.dropdown-menu`, `.profile-menu`, `.month-popover`, `.cl-picker-pop`, `.chat-popover` each define their own radius/shadow/border/padding.
- Some use `--card-glass`, some use `--bg-surface`, some use `--menu-glass`; blur/saturation inconsistently applied.

**Recommendation:** define surface variants (`surface`, `surface-raised`, `surface-overlay`, `surface-sunken`) and map existing classes to them. Migrate highest-traffic surfaces first (cards, menus, modal, popovers).

### Modals

Three implementations:

1. Global app modal: `index.html` + `app.js:390-430` (`#modal-overlay`, `#modal-box`).
2. Confirm dialog: `dialog.js` + `.cl-confirm-*` (`styles.css`).
3. Chat confirm overlay: `chat.js` (`chat-confirm-overlay`) for friend/message confirmations.

Each has its own focus trap, close animation, ESC handling, and backdrop. This is the highest-risk duplication.

**Recommendation:** one `ui/modal.js` / `openModal()` primitive with size + danger variants; make `dialog.js` a thin wrapper; migrate chat confirm to it.

### Toasts

- One implementation in `app.js:212-363`; visual style in `styles.css:2331-2535`.
- Timer/chat/table call `onToast`/`toast` callbacks (good), but `quickchat.js` and `notifications.js` have their own notification plumbing.
- Toast motion is bespoke (JS `280ms`, `220ms`, `0.2s` inline), not tokenized.

**Recommendation:** `ui/toast.js` exporting `toast.success/error/info`, keep the current markup/animations, swap magic numbers for motion tokens.

### Loading / error / empty states

| Pattern | Location |
|---|---|
| `.empty-state` | `styles.css:2538`; used inline in `app.js:1060,1266,1853`, chat `emptyHTML`, timer empty |
| `errorCardHTML` | `chat.js:294` (only chat) |
| `messagesSkeletonHTML` / `threadsSkeletonHTML` | `chat.js:302,315` |
| `.timer-skel*` | `timer.css:68-95` |
| `.cl-skel-*` | `styles.css:3034-3105` |
| `.is-refreshing` | `styles.css:3015` |
| Auth/loader skeletons | `loader.js` |

**Recommendation:** `ui/states.js` with `emptyState({ title, description, action })`, `errorState({ title, detail, retryAttr })`, `skeleton({ variant, rows })`; standardize shimmer on one keyframe and one reduced-motion rule.

---

## D. State audit

Current state ownership:

- `public/js/app.js:129-145` — `state` (user, view, month, dashboard, salaries, expenses, filters, bulk copy/delete, clipboard).
- `public/js/chat.js:443-488` — closure `chat` per mount + `memoryFor(user.id)` module cache (`threads/friends/incoming/outgoing/lastPartner`).
- `public/js/timer.js` — `ui` module state (running session, items, selected, bulkMode).
- `public/js/theme.js` — appearance/theme module state + localStorage.
- `public/js/calculator.js`, `quickchat.js`, `notifications.js` — own local state.
- Storage keys are scattered: `cl_sidebar_collapsed`, `cl_remember_email`, avatar cache, appearance, theme, chat partner hints, quick reactions, calculator size/corner/history, quickchat corner, recent emoji/GIFs.

**Recommendation:** one small store (`public/js/store.js`) with `get/set/subscribe/select` for **shared cross-view state only**:

- session/user, currency, theme/appearance, active view, selected month
- notifications/unread counts
- bulk selection state (tables + chat)
- global UI state (modal stack, toast queue)

Keep high-frequency local state (composer draft, timer tick, scroll position) local. Migrating every field would add risk without benefit.

---

## E. Data fetching audit

- `public/js/api.js` is a solid transport layer: JSON, timeout, abort, 401 hook, error message.
- 54 direct `apiRequest()` call sites: app 20, chat 20, timer 7, notifications 3, table 2, quickchat 1.
- No shared:
  - request dedupe/cache
  - retry policy
  - loading/error state machine
  - standardized skeleton/error rendering
  - consistent stale-data behavior
- Chat has its own abort controller (`msgAbort`) and sequence guards; timer has its own `loadSeq`; app has per-view reload functions.

**Recommendation:** add `public/js/data.js`:

```js
createResource({ key, fetcher, cache, staleTime })
// -> { data, status: 'idle'|'loading'|'refreshing'|'success'|'error', error, load(), invalidate() }
```

Wrap `apiRequest` rather than replacing it. Migrate one view at a time (salary → expenses → dashboard → chat → timer). All consumers render from the same `status` → skeleton/error/empty mapping.

---

## F. Motion audit

### Current values

- 80 `transition:` declarations.
- Most common durations: `0.14s` (52), `0.12s` (28), `0.15s` (14), `0.2s` (11), `0.26s` (7), `0.22s` (6), `0.16s` (5), `0.18s` (4).
- Easing: `ease` (130), `cubic-bezier(0.4,0,0.2,1)` (5), `linear` (3), `cubic-bezier(0.22,0.9,0.3,1)` (2), `cubic-bezier(0.4,0,1,1)` (1).
- JS animations: toast `280ms`, dismiss `220ms`, confirm dialog remove `170ms`, copy feedback `1400ms`, etc.
- Reduced motion: 7 blocks (`styles.css` ×3, `chat.css`, `timer.css`, `calculator.css`, `image-viewer.css`), but not every animation is covered (e.g., some JS `element.animate` calls, toast ring, chat presence).

### Target

- `--motion-micro: 150ms` for hover/focus/color/border/opacity.
- `--motion-page: 250ms` for modal, toast, drawer, view/panel transitions.
- `--ease-standard: cubic-bezier(0.2, 0, 0, 1)` for all of the above.
- Exceptions: continuous/progress animations (timer ring, shimmer, toast countdown) keep `linear`; celebratory/bounce effects may keep a spring curve but must be documented.
- All non-essential motion disabled under `prefers-reduced-motion: reduce`; JS checks `matchMedia('(prefers-reduced-motion: reduce)')`.

---

## G. Accessibility & responsive audit

- `.row-actions` reveals on `:focus-within` (good) and is forced visible under 900px (`styles.css:2869`) (good).
- Timer action button is always visible, so keyboard access is fine; moving it into `.row-actions` keeps focus reveal.
- Chat `msg-tools` only reveals on hover/active; mobile requires tapping the bubble first. Bulk selection must not depend on hover.
- Breakpoints are inconsistent across modules: timer uses `1100/560`; chat uses `820/480/520`; styles uses `1120/900/680`; calculator/image viewer have their own.
- `prefers-reduced-motion` is present in all five CSS files (7 blocks), but coverage varies.
- Focus-visible rings: `.btn` has a shared ring; bespoke icon buttons sometimes lack one.
- Checkbox columns: `.col-check` styling exists; timer bulk mode reuses the ledger table.

---

## H. Chat delete / bulk selection audit

Current delete path:

- Per-message toolbar: `public/js/chat.js:907-913` (`data-act="unsend"`).
- Handler: `public/js/chat.js:2174` → `unsend()` at `1640-1653`.
- Confirm: `openConfirmDialog` (chat's own overlay).
- API: `POST /api/chat/delete` with `{ id }`; soft-deletes own message, clears reactions (`src/server.js:1374`, `src/worker.js:1180`).
- No batch endpoint. For a small selection, sequential `Promise.all`/loop is acceptable; a batch endpoint can be added later if needed.

Missing before this pass:

- No selection mode or conversation-level delete; only single-message unsend.
- No selected-row styling for messages.

Chosen interaction (final, after review):

- **Per-message delete:** own messages keep the trash button in the hover/active toolbar (`data-act="unsend"`). The confirm reads "Delete message?" and the bubble becomes "Message removed" for both sides.
- **Conversation delete:** the conversation overflow menu (`#chat-more`) gets a **Delete chat** item. It asks for confirmation, calls `POST /api/chat/clear` with `{ with }`, deletes every message between the pair plus their reactions, resets the open conversation, and refreshes the thread list. The thread disappears until someone messages again.
- The earlier header Select toggle / checkbox bulk mode was rejected as visually noisy and removed.

---

## I. Risks / functionality to preserve

- 12 themes, light/dark, glass opacity/blur sliders, and theme-reactive favicon.
- Custom pickers (select/date/month) and native-control replacement.
- Chat: reactions, replies, edits, unsend, attachments, GIFs, in-conversation search, typing/seen, unread badges, popup/quick chat.
- Timer: running sessions, pause/resume, laps, discard, bulk copy/delete, edit dialog.
- Calculator and image viewer overlays.
- Keyboard shortcuts and focus-return behavior.
- Auth flows (password + Google OAuth), modals, toasts.
- `.xlsx` export and JSON backup (frontend triggers; no visual change).

Every phase must end with a regression pass over these paths.

---

## J. Proposed phases

### Phase 1 — Visible UX fixes (low risk)
- Timer Session History actions → `.row-actions` + ghost Edit + ACTIONS header (match image 2).
- Chat delete: trash button on each own message (existing hover toolbar, now labelled "Delete message") plus a **Delete chat** item in the conversation overflow menu that clears the whole thread via `POST /api/chat/clear`.
- No token/component refactor yet; reuse existing `.btn`, `.row-actions`, `.empty-state`.

### Phase 2 — Tokens & motion foundation
- Add spacing/type/radius/shadow/motion/z-index tokens; alias existing vars.
- Replace shared primitives (`styles.css` buttons, cards, inputs, tables, modal, toast) with tokens.
- Add `motion` constants module + a single reduced-motion strategy.
- Standardize breakpoints to `480 / 680 / 900 / 1120` and document exceptions.

### Phase 3 — Shared components
- `ui/` modules: button, field, card/surface, modal, toast, states (empty/error/skeleton), icons.
- Migrate `dialog.js` and app modal/toast first; then chats, timer, calculator, image viewer.
- Keep existing class names as aliases where useful to reduce churn.

### Phase 4 — Store
- Add `store.js` for shared state; migrate user/theme/currency/view/notifications/bulk.
- Remove duplicated storage reads where safe; keep a single storage helper.

### Phase 5 — Data layer
- Add `data.js` resource wrapper over `apiRequest`; standardize loading/error/refreshing states and skeletons.
- Migrate salary → expenses → dashboard → timer → chat; verify cache/invalidations and chat sequencing.

### Phase 6 — Cleanup & verification
- Remove dead CSS/duplicate selectors; align all five stylesheets.
- Run visual regression across themes/modes, mobile/desktop, reduced motion; keyboard pass.
- Update README/architecture notes.

---

## K. Decisions needed before coding

1. **Chat delete pattern:** per-message trash plus a **Delete chat** item in the conversation overflow menu (chosen). Checkbox bulk selection is intentionally out.
2. **Refactor depth:** foundation + high-impact migration (recommended), or full migration of every module in one pass?
3. **Store scope:** shared cross-view store with local view state (recommended), or migrate all module state into one store?
4. **Build tooling:** keep the zero-build vanilla setup (recommended), or introduce a bundler/CSS build step?

Answers to 1–3 unblock Phase 1 and the token foundation. Phase 1 can ship independently of 2–4.

---

## L. Implementation status

### Phase 1 - Complete
- Timer Session History now has an ACTIONS column and a quiet ghost "Edit" action inside `.row-actions`, revealed on row hover/focus, matching the Salary register.
- Chat deletes are handled without checkboxes: each own message has a trash button in its hover/active toolbar ("Delete message" → soft-delete to "Message removed"), and the conversation overflow menu has **Delete chat**, which confirms and calls `POST /api/chat/clear` to remove the whole thread and its reactions.
- Selecting a conversation no longer has any selection state to reset, so switching partners, back, and reload keep a single simple conversation model.

### Phase 2 - Foundation complete
- Added `public/css/tokens.css` (spacing, type, weights, tracking, semantic color aliases, radii, motion, z-index; breakpoints documented).
- Added `public/js/motion.js` (`MOTION.micro = 150`, `MOTION.page = 250`, standard ease, reduced-motion helpers).
- Replaced common transition/animation durations across all five stylesheets with `--transition-micro` / `--transition-page`; page overlays/modals use the 250ms curve.
- Added a global reduced-motion transition safety net and `scrollBehavior()` for chat smooth scrolls.
- Pill/circle radii now use `--radius-pill` / `--radius-circle`; core card/toolbar padding and gaps use `--space-*`.
- Modal close timing and toast flip timing use `motionMs()`.

### Phase 3 - Shared components (high-impact paths)
- Added `public/js/ui.js` with `button`, `field`, `badge`, `card`, `emptyState`, `errorState`, `skeleton`; existing class names preserved.
- Migrated: timer history empty state and Edit action; chat empty/error states and selection bar buttons; dashboard/salary/expense empty states through `emptyState`.

### Phase 4 - Store
- Added `public/js/store.js` and moved `app.js` shared state onto `appStore.state` (single source for user, view, month, data collections, filters, bulk state, theme, badges).
- Notifications badges mirror counts into the store. View-local state (drafts, timer ticks, scroll) stays local.

### Phase 5 - Data layer
- Added `public/js/data.js` (`createResource`) with idle/loading/refreshing/success/error, cache key, staleness and invalidation.
- `refreshAllData()` now loads dashboard/salaries/expenses through resources while preserving the existing sequence guard.

### Remaining follow-ups
- Migrate the remaining direct `apiRequest` calls (salary/expense/timer/chat mutations) onto the data layer where caching helps; leave one-off mutations as thin helpers.
- Continue component migration for modal/toast markup and custom pickers.
- Visual regression pass across 12 themes, light/dark, mobile/desktop, keyboard, and reduced motion.
