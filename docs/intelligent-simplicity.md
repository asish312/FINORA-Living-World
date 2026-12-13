# Intelligent Simplicity — experience and financial intelligence

Owner-approved follow-on to the public demo. Production API and workbook schema stay at v1.0.0. No change to ingestion, canonical accounting or write permissions.

## Experience

- Open Find or ask FINORA (Ctrl/Cmd+K) to find pages, charts, merchants, categories, transactions, accounts, commitments and tools. Search uses the selected reporting period, accounting mode and account; incomplete history is labelled. Amount search is exact and disabled when masked. Income-hidden records are excluded. Ask FINORA uses explicit draft handoff; Enter opens the highlighted match or prepares a question, not an AI request.
- Desktop uses a central command bar; mobile pairs a compact Find / Ask control with the scope filter and opens a keyboard-aware bottom sheet. The floating companion is hidden by default on both layouts and can be restored under App Settings → Intelligence & Companion → Floating companion (browser-local preference). The assistant uses the selected Living Compass, Classic or Minimal identity on its welcome screen, conversation header and processing indicator; actual chat request state drives its animation, with independent browser-local motion control and global/system reduced-motion limits. Life priorities stay separate. AI consent, privacy and search settings remain independent. Transaction notes are multiline and placed first in the edit dialog; the existing audit reason and mutation endpoints remain unchanged. Privacy and trust remain visible. Scope filters and secondary actions expand on demand. Overview prioritizes the existing hero and calendar before explanatory detail. Desktop navigation and signature visualizations remain.
- Keyboard-aware search and deferred history hydration avoid replacing an active search or detail interaction. Existing route/scroll history is retained.

## Keyboard & accessibility

| Shortcut | Action |
|---|---|
| Ctrl/Cmd+K | Toggle Discover |
| Alt+Shift+G | Open chart navigator |
| Esc | Close topmost dialog |
| Tab / Shift+Tab | Move focus |
| Arrow keys | Navigate results and navigation items |
| Home / End | First / last navigation item |
| Enter / Space | Activate focused control |

The in-app reference is in App Settings → About & diagnostics, or search for keyboard. Chart navigation covers 15 destinations; Money Flow Journey nodes support keyboard activation. Modal focus restoration and visible focus indicators are implemented. Full canvas data-point exploration, screen-reader testing, contrast and WCAG 2.2 AA acceptance remain open in [TODO](../TODO.md).

## Interaction and mutation receipts

- Context-aware, reasoning-first prompts are shared between Discover and the assistant. Ask uses the selected period/account and is disabled under applicable privacy and sync restrictions. Find supports all loaded history.
- Semantic card icons and grouped actions preserve existing chart handlers and the Sankey. Accounts distinguish bank cash, card dues and wallets without cross-group netting or mixed-currency totals.
- Compact receipts are enabled for quick approvals, verifier resolution, mindful tags, ordinary single-transaction edits without rule creation, and bulk categorization. Compound rule workflows retain their existing path. Audited writes, locks, validation, flush and cache invalidation remain unchanged. Receipt timing is recorded; the client labels prior analytics during refresh and retains request IDs until confirmation. Default callers still receive full bootstrap.
- Browser and real Sheets latency, full edit/bulk coverage, cache TTL limitations and incremental analytics remain acceptance or follow-up work. No live performance claim is made.

## Financial tools

- Morning brief: scope-labelled loaded snapshot, comparable spending change, investments, available Safe Daily estimate, next configured commitment and urgent checks. No scheduled email or daily persistent history.
- Financial checkup: consumption, investment, cash retention and debt ratios; existing reserve measure; recurring ledger charges compared across calendar months; net-worth movement attributed to reconstructed cash, contributions and liabilities. Not market performance or proof of a subscription price rise.
- Financial calculators: manually supplied loan prepayment estimate, conventional dated cash-flow XIRR (outflows followed by a final valuation), simplified annual after-tax return versus FD. No rate/tax lookup or statutory calculation. No writes.
- Protection & rewards: confirmed insurance-labelled configured commitment dates; manual net reward redemption value estimate. Not policy administration, actual reward balance, or expiry tracking.

## Deferred data-dependent work

Persistent daily financial snapshots, scheduled email, verified policy coverage/renewals, issuer points/expiry balances, lot-level portfolio XIRR, actual tax treatment and market prices require explicit private data contracts and owner consent. Do not fabricate these from incomplete records or introduce scheduled triggers or new sheets silently. Physical locker management is outside scope.

## Acceptance

Run the existing mobile app regression tests, ingestion tests, and public demo tests. Verify phone and desktop layout, masked and income-hidden search, back navigation, full-history hydration, and financial calculators with synthetic data before deploying matching files to Apps Script. No claim of live-workbook or browser acceptance until actually observed.
