# ClearLedger — Personal & Multi-User Financial Suite

A full-stack, zero-dependency Node.js + SQLite web application designed with executive fintech color theory to track **Loans, Contributions, Penalties & Interest, Salary & Basic Pay, and Monthly Expenses & Budgets** — complete with multi-user login and **Excel (`.xlsx`), Word (`.doc`), and Presentation Deck** exports.

## Quick Start

### Option 1: One-Click Launcher (Windows)
Double-click **`start.bat`** inside `D:\AGY\ClearLedger`. It launches the local server and opens `http://localhost:3850` in your browser.

### Option 2: Terminal
```powershell
cd D:\AGY\ClearLedger
node src/server.js
```
Then open **http://localhost:3850**.

### Sharing on Your Local Network (Wi-Fi / Office)
To let other people on your network create their own isolated accounts and log in:
```powershell
$env:HOST="0.0.0.0"
$env:PORT="3850"
node src/server.js
```
Others on the same network can open `http://<your-local-ip>:3850`.

## Demo Account
Click **"Explore Demo Account"** on the login screen (or sign in with `demo@clearledger.app` / `Demo1234!`) to preview 6 months of realistic financial data. Any new account you register has completely isolated private storage in `data/clearledger.sqlite`.
