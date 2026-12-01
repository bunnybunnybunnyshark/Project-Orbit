# ORBIT — Market Intelligence & Research Terminal
*Research. Intelligence. Performance.*

A local, private web app for NQ/ES research, economic events, news, historical analysis and a full trading journal.
**No charts of any kind. No brokerage or live market-data connections.**

## Start

```bash
cd orbit
npm install          # first time only (installs express + better-sqlite3)
npm start            # http://localhost:3000  (falls back to 3001, 3002… if the port is busy)
```
Stop with `Ctrl+C`, or from another terminal: `npm run stop`.
Run the automated tests any time with `npm test` (uses a temporary database; never touches your data).

Needs Node 20+. `better-sqlite3` is pinned to 12.9.0. ORBIT listens on `127.0.0.1` only.

## Folder structure
| Folder | Purpose |
|---|---|
| `frontend/` | UI: `index.html`, `css/`, `js/components/` (shared components), `js/pages/` (one file per section) |
| `backend/routes/` | REST API routes |
| `backend/services/` | Business logic (stats, sync, feeds, backups…) |
| `backend/utils/` | Helpers (CSV, Eastern Time, sessions) |
| `database/` | SQLite layer with versioned migrations; `orbit.db` is created here on first start |
| `uploads/screenshots/` | Trade screenshots |
| `backups/` | JSON backups and SQLite snapshots |
| `config/` | `default.json` (version, port, upload limits) |
| `test/` | Integration tests |

## Where data comes from (nothing is fabricated)
* **News**: RSS feeds from the Federal Reserve and BLS are built in. Add BEA, Treasury or any permitted feed under News → Sources. Unreachable sources are shown as unavailable, with the error.
* **Economic calendar**: manual entry, CSV import, and a one-click load of the official 2026 FOMC schedule. Actual, forecast and previous values appear only when you enter them; otherwise "unavailable". Release explanations are general descriptions and are labelled as such.
* **FRED indicators (optional)**: add a free API key in Settings → Economic data sources for CPI, PCE, Fed funds, Treasury yields and employment series.
* **Historical numbers**: ORBIT never buys, downloads or connects to any market-data provider (no paid datasets, no CME DataMine, no paid APIs). Historical NQ/ES numbers exist only if you import your own CSV files (Historical Intelligence → Market data); until then those statistics show as “not imported”. CSV columns: `symbol, datetime|date, open, high, low, close, volume`. Volatility, correlation, session statistics and event reactions are computed from that data and always show their sample size.
* **Dashboard assessment**: a transparent rules-based tally of recent releases vs. forecast, with evidence for and against. It shows "Unavailable" until enough data exists and is never a prediction.

## Obsidian
Obsidian Integration → Select vault folder. ORBIT writes into a sub-folder you choose (default `ORBIT/`) so your existing notes stay untouched. Notes edited in Obsidian are detected and never overwritten; conflicts need your explicit decision (the old file is backed up first). Deleting something in ORBIT never deletes vault files. ORBIT works fully without a vault.

## Safety
* State-changing API calls need a custom header and same-origin requests; other hostnames are rejected.
* Screenshot uploads are validated by content, not just file extension.
* Deleting trades, restoring backups and overwriting vault notes all require confirmation; restores take a safety backup first.
