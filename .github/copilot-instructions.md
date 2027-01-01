# Houdboek repository instructions

## Stack and commands

- This is a Vue 3 single-page demo built with Vite 8, Tailwind CSS 4, and `@lucide/vue`.
- Install dependencies with `npm ci` (use `npm install` only when intentionally changing dependencies).
- Start the web app and API together with `npm run dev`; this runs Vite on `5173` and the Express API on `3001`.
- Start only the Vite app with `npm run dev:web`; start only the API with `npm run dev:api`.
- Seed or verify the MariaDB ledger accounts with `npm run db:seed`.
- Preview Jota2026 non-bank journal imports with `npm run db:import-jota`; pass `-- --apply` only after reviewing the dry-run. Matching invoice lines and groups containing `BANK` are excluded; linked invoice postings receive their source D-code. The single D?? row in this export is treated as D17; bank transactions are not changed.
- Create a production build with `npm run build`.
- Preview the built app with `npm run preview`.
- There is currently no test runner, lint script, or type-check script in `package.json`; do not invent a test command. A focused verification is `npm run build`, since package scripts do not expose a single-test option.

## Architecture

- `src/main.js` mounts `App.vue` and installs the Vue Router instance from `src/router/index.js`; `index.html` provides the `#app` mount point and Dutch page metadata.
- `server/index.js` is the Express/MariaDB API; `server/db.js` owns the `mysql2/promise` pool and reads credentials from `.env`.
- API database settings use `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, and `API_PORT`. Copy `.env.example` to `.env` for local configuration; never commit `.env`.
- Vite proxies `/api` to the Express API. The shared in-memory app state remains the fallback/demo state and can also load and write existing `houdboek` records through `/api/startgegevens`, `/api/externen`, `/api/facturen`, and `/api/journaalposten`.
- MariaDB tables and columns used by the API are Dutch: `grootboekrekeningen`, `externen`, `facturen`, `factuurregels`, `journaalposten`, and `journaalregels`.
- For an existing database, run `server/migrations/001_nederlandse_tabel_en_kolomnamen.sql` once after backing it up; it assumes the table `externen` has already been renamed.
- Run `server/migrations/020_grootboek_standaard_btw.sql` on existing databases before using ledger-account VAT defaults. The nullable default is only a suggestion for new invoice lines; it does not change existing postings or override a selected product's VAT rate.
- Run `server/migrations/021_factuurregels_negatieve_bedragen.sql` on existing databases to allow negative sales-invoice line amounts.
- Run `server/migrations/022_reisbureau_platformboekingen.sql` after migration 021 to enable internal platform-tour bookings and commission defaults. Each booking creates its internal DEBI/TOUR invoice, tour-cost postings, and margin revenue/VAT posting in one transaction; costs can be paid by creditor, cash, or an imported bank transaction. Deleting an unpaid, unallocated platform booking removes all its postings atomically and preserves any linked imported bank rows by resetting them to new.
- Run `server/migrations/023_factuurbetalingen.sql` and then `server/migrations/024_verdeelde_factuurbetalingen.sql` on existing databases after making a backup. Migration 024 enables one booked bank receipt to settle multiple full sales invoices from the same debtor; differences up to € 0.10 require explicit confirmation and are posted to VSCH. Partial payments are not supported.
- Run `server/migrations/025_factuurjournaal_afboekingen.sql` after migration 024. It enables partial and multiple journal-posting settlements for sales and purchase invoices, including cash and credit-note entries; settlement lines must use the invoice's debtor/creditor account and external party.
- Run `server/migrations/026_btwv_naar_btwx.sql` after migration 025 and after making a backup. It moves BTWV lines in sales postings to BTWX, preserves bank-linked VAT payments, X01, X2, X3 quarter-close entries, and non-sales postings, and moves the 2026-08-21 C37 Ziggo Zakelijk €1.62 VAT line to BTWX.
- Run `server/migrations/027_btwx_jota_refund.sql` after migration 026 and after making a backup. It moves the BTWV line of the 2026-07-29 B07 posting with source sequence 48 and VAT amount €25.46 to BTWX.
- A supplier credit note is a purchase invoice with only negative lines; its posting is mirrored. Offset it from the other invoice's settlements (against the credit note's posting), or link a refund posting from the credit note itself; its `betaaldatum` follows both.
- "Jaarverslag definitief maken" (settings view) posts `JAAR-<year>` on 31-12, moving all W&V balances and the private balance to the equity account (line 1) and refreshing next year's opening balances. It does not lock the year and can be undone; W&V figures in reports must exclude the `JAAR-` posting.
- The Reports view rounds quarterly turnover and VAT figures to whole euros and shows total rounding differences. Its close action clears BTWX through X, transfers the rounded net to BTWV, and posts the difference to VSCH; it blocks closure if the unrounded BTWX reconciliation differs by more than €0.10. Later bank settlement is booked against BTWV.
- A `BTW-Qn-YYYY` posting locks its quarter: `server/vatPeriodLock.js` wraps every pooled transaction and rejects commits that change VAT lines or the closing posting in a closed quarter, so journal writes must use a transaction. Any BTWX remainder of closed quarters is settled once in the next open quarter's report and closing.
- Run `server/migrations/030_btw_aangiften.sql` once after a backup; it marks existing VAT closings as filed. Only the latest closed quarter that is not marked filed can be reopened (`DELETE /api/btw-afsluitingen/:number`); filing is irreversible in the app.
- `src/App.vue` is the application shell and the main state/business-logic module. It owns modals, invoices, third parties, bank state, journal entries, and derived totals.
- `src/router/index.js` defines Dutch URL paths and maps them to the feature views. `App.vue` renders the matched route with `<RouterView />`; route metadata supplies the active Dutch page label.
- To add or change a page link, add the route and update the `navigate` label-to-path map in `src/App.vue`. Use `navigate(...)` from the `"bookkeeping"` provider instead of mutating `activePage`.
- `src/views/*.vue` are feature views (`Overview`, `Invoices`, `Transactions`, `Bank`, `Externals`, and `Placeholder`). They consume shared application state and actions through Vue's `provide`/`inject` API using the `"bookkeeping"` key.
- Shared state is kept in memory in `src/App.vue`, while supported bookkeeping records are persisted through the API; there is no Pinia store.
- Bank transactions and invoices are the sources for their linked journal entries. Create, update, and delete an invoice and its posting together in a database transaction; edit bank-linked postings through the bank source and preserve imported bank data.
- A sales invoice number can be changed only while its stored status is `draft`; update its linked posting atomically and reject conflicting invoice numbers, journal numbers, or references.
- Reconstructed sales invoices may have non-financial details corrected without changing their original D-booking. Financial edits must update the linked posting atomically and retain its identity; block them for paid invoices or other postings referencing the invoice. Protect invoice-referenced and allocated bank postings and reject changes or deletions that could invalidate payment status.
- Run the source-booking integration test with `HOUDBOEK_DB_INTEGRATION=1 node --test server/sourceBookings.integration.test.cjs`; it needs database creation privileges and clones the configured schema into a temporary test database without copying its data.
- The Tailwind Vite plugin is enabled in `vite.config.mjs`; Tailwind utilities are used in templates, while shared custom classes and responsive overrides live in `src/style.css`.

## State and conventions

- Keep shared reactive state and cross-view actions in `src/App.vue`, and expose them in the `"bookkeeping"` provider object. Add to that object whenever a view needs a new ref, computed value, or function.
- Feature views normally use `<script setup>`, import icons from `@lucide/vue`, and destructure only their required shared values from `inject("bookkeeping")`.
- Navigation labels, customer-facing text, status values, date formats, and currency formatting are Dutch. Preserve this language and use `nl-NL` formatting conventions.
- Use the existing formatting helpers rather than introducing parallel formatters: `money` for EUR and `shortDate` for Dutch dates.
- Demo actions should remain local and use `notify(...)` for feedback. The bank connection and CSV export are browser-only simulations; no real banking or mail service is implemented.
- Invoice and ledger totals are computed in `src/App.vue`. VAT and gross amounts are derived with existing cent-rounded calculations; preserve those calculations when changing invoice or journal behavior.
- Ledger entries use debits and credits with account codes and optional external-party IDs. The Transactions view flattens entries into ledger rows, while balance views derive totals from the same `ledgerEntries` source.
- `server/accounts.js` contains the default ledger-account list. The API and `npm run db:seed` seed these defaults only when `grootboekrekeningen` is empty, preserving accounts that have been manually edited.
- UI labels and most status strings are code-defined rather than translation resources. Add or change matching status classes in `src/style.css` when introducing a new status (for example, the `pill-*` and `status-*` patterns).
