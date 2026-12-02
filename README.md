# ClearLedger (v1.0.0)

A web-based personal financial ledger and reporting suite for managing payroll, expenses, loans, contributions, penalties, and financial summaries.

## Core Modules
* **Executive Dashboard:** 6-month cash flow visualization, category expense breakdown, budget progress tracking, and recent activity feed.
* **Salary & Payslips:** Cutoff period and pay-date utilities, interactive cutoff attendance calendar, per-day rate calculations, and printable payslip views.
* **Expenses & Budgets:** Expense search and filtering, monthly net-pay deduction view, spending analytics, and monthly category budget limits.
* **Loans & Amortization:** Borrowed and lent loan tracking, multi-field sorting and filtering, amortization schedules, payment recording, and late penalty workflows.
* **Contributions:** Personal and employer share tracking, status and category filtering, payment status updates, and fund goal progress.
* **Penalties & Interest:** Charge tracking across loans and other sources with filtering and `Paid` / `Waived` settlement actions.
* **Reports & Deck:** Multi-sheet Excel (`.xlsx`) export link, print/PDF and Word (`.doc`) statements, and a 5-slide presentation deck.
* **Settings & Appearance:** Currency, pay frequency, and savings goal settings, password management, sample data seeding, Light/Dark mode with color-theory palettes and scrollbar choices, and persistent table sorting.

## Project Files
* `app.js` — View rendering, state management, modals, theming, and table sorting
* `api.js` — API client and formatting utilities
* `charts.js` — Cash flow and expense chart components
