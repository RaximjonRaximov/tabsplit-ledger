# 🧾 TabSplit: shared expense splitter

**Split the bill, not the friendship.** TabSplit is a self-hosted app for sharing costs on trips, in flats and in teams. Splits are exact to the cent, groups can mix currencies, and the settle-up plan uses as few transfers as possible. Anyone viewing a group sees changes live. You don't need an account: you share a link.

![frontend](https://img.shields.io/badge/frontend-vanilla%20JS%20%2B%20Canvas-ff6a3d) ![backend](https://img.shields.io/badge/backend-Node.js%20%2F%20Express-2b2350) ![tests](https://img.shields.io/badge/tests-12%20passing-17a673)

## Features

- **Four split modes:** equal, exact amounts, percentages and shares (for example, 2 shares for the person in the single room).
- **Cent-perfect math.** Money is stored as integers in minor units (tiyin or cents). Leftover cents go out by the largest-remainder method, so a split *always* adds up to the total. The browser previews a split with the same code the server uses to check it (`public/ledger.js`).
- **Multi-currency.** Each group has a base currency (UZS, USD, EUR, RUB, KZT, TRY or GBP) and its own exchange rates. Expenses in other currencies are converted, and a rate can't be removed while entries still use it.
- **Smart settle-up.** An exact bitmask DP finds the largest number of separate zero-sum subgroups (each needs only k−1 transfers) for groups of up to 12 people with open balances. Larger groups fall back to greedy matching. The app shows how many transfers this saves compared with paying each debt separately. Tap **Mark paid** to record a transfer exactly.
- **Live sync.** Server-Sent Events push every change to everyone looking at the group.
- **Edit links and read-only links.** The group id gives read-only access. Writes need a secret edit key, sent in the `X-Edit-Key` header and compared in constant time. When you open an edit link, the key is saved locally and removed from the address bar.
- **Insights:** a category donut, paid-vs-share bars per person and a spending timeline, all on HTML5 Canvas with animation. There is also an animated graph of the transfers.
- Search and filters, an activity log, member management (people still in expenses can't be removed), CSV export and a one-click demo group.

## Tech stack

| Layer | Details |
| --- | --- |
| Frontend | Vanilla JS SPA, HTML5 Canvas charts (`public/charts.js`), EventSource |
| Shared core | `public/ledger.js` (UMD): money parsing and formatting, apportioning, split modes, currency conversion, balances, debt simplification, stats |
| Backend | Node.js 20+, Express 4, SSE, JSON file storage with atomic writes |
| Tooling | `node:test` (12 tests), Dockerfile with healthcheck, GitHub Actions (Node 20/22 + Docker build) |

## Run locally

```bash
git clone https://github.com/RaximjonRaximov/tabsplit-ledger.git
cd tabsplit-ledger
npm install
npm start        # http://localhost:3000
npm test
```

With Docker:

```bash
docker build -t tabsplit .
docker run -p 3000:3000 -v tabsplit-data:/data tabsplit
```

Environment variables: `PORT` (default `3000`) and `DATA_FILE` (default `./data/db.json`).

## API

Requests marked ✎ need the `X-Edit-Key` header.

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/health` | Health check |
| GET | `/api/meta` | Currencies, categories and split modes |
| POST | `/api/groups` | Create a group `{ name, emoji, currency, members: [names], rates }`. Returns `editKey` |
| GET | `/api/groups/:id` | Group, expenses, payments, activity and `summary` |
| PATCH ✎ | `/api/groups/:id` | Update `name`, `emoji` or `rates` |
| POST / PATCH / DELETE ✎ | `/api/groups/:id/members[/:mid]` | Add, rename or remove a person |
| POST ✎ | `/api/groups/:id/expenses` | `{ title, amount, currency, paidBy, date, category, note, split: { mode, members, values } }` |
| PUT / DELETE ✎ | `/api/groups/:id/expenses/:eid` | Edit (partial) or delete an expense |
| POST / DELETE ✎ | `/api/groups/:id/settlements[/:sid]` | Record a payment `{ from, to, amount \| amountMinor, currency }` |
| GET | `/api/groups/:id/summary` | Balances, settle-up plan, pairwise debts and stats |
| GET | `/api/groups/:id/export.csv` | CSV with one share column per person |
| GET | `/api/groups/:id/events` | SSE stream (`change` events) |

## Project structure

```
public/  ledger.js · charts.js · app.js · index.html · style.css
src/     store.js (JSON persistence)
server.js  Express app (createApp is exported for tests)
test/    ledger.test.js · api.test.js
```

## License

MIT
