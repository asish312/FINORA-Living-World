# Public demo — FINORA Intelligent Simplicity, phase 1

The public demo is built from the same source interface and accounting builders as FINORA, with generated fictional transactions. It is not a second app and does not require a Google Sheet. Its purpose is product discovery, repeatable design review and safe demonstration.

## Local preview

Run from repository root with Node.js 22:

~~~sh
node scripts/build-demo.cjs
node --test tests/demo/*.test.cjs
python -m http.server 8000 --directory dist/finora-demo
~~~

Open http://localhost:8000. Try the Overview, Insights, Transactions, Accounts, Plan, Data Health and Guide; search the fictional ledger, inspect a transaction, change the theme and privacy mask, and test chart drill-down. Direct entry links use #home, #insights, #transactions, #accounts, #plan, #health and #guide.

## GitHub Pages

In repository **Settings → Pages → Build and deployment → Source**, select **GitHub Actions**. The Public demo workflow builds and tests an isolated static artifact, and publishes only on main or a manual run on main. The intended address is https://asish312.github.io/FINORA-Living-World/. No production Apps Script deployment is involved.

The workflow does not publish the repository root, workbook files, source logs, deployment configuration, or private credentials. Its output directory contains only the rendered public UI, synthetic snapshot, local adapter `.nojekyll` and a public commit ID in `revision.txt`. The public demo uses the existing public chart and font CDN dependencies; its network policy permits data requests only to its own origin. The browser settings are held in memory, and reset on reload.

## Boundaries

- All data originates in scripts/demo-fixture.cjs, not a workbook. The real accounting builders calculate the synthetic snapshot. Dates and available months reflect the build date.
- The real UI is compiled by replacing its four server template placeholders and installing a demo-only RPC adapter. Production source files are not changed.
- Bootstrap and fictional transaction detail are supported. All other RPC methods fail closed with a read-only message. AI, writes, source evidence and production diagnostics are intentionally unavailable.
- The public demo is not an exact replica of server-side behavior: it uses a single synthetic full-history snapshot and locally selects the requested period and accounting view. No real ledger is certified by this demonstration.
- The existing mobile layout, ledger search and chart interactions are retained for this phase. Universal search, layout simplification and additional modules are separate proposed changes.

## Acceptance

The automated demo tests check synthetic snapshot accounting, route generation, placeholder substitution, read-only adapter behavior and output boundaries. Playwright exercises the compiled app at phone and desktop widths before deployment. After deployment, the workflow checks the public revision, repeats navigation against Pages and saves the screenshots for review.
