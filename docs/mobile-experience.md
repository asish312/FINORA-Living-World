# FINORA Mobile Experience

## The experience: a financial story, not a spreadsheet on a phone

FINORA's mobile app is a first-class product surface. It is designed to turn a verified financial record into a connected story:

**What happened → Why it happened → What comes next → What matters to you.**

It uses a deep-space visual language, layered glass surfaces, subtle ambient motion and a flowing Money River motif. Neon mint marks positive flow, violet highlights intelligence, blue represents Living and amber calls attention to caution. Motion should guide attention—not compete with the numbers.

## The story arc

| Chapter | What the person sees | Why it matters |
|---|---|---|
| **What Happened** | Verified income, consumption, investments, spending rhythm and key money moments | Establish the facts before interpreting them |
| **Why It Moved** | Category and payee drivers, period comparisons, spending patterns and one-off versus baseline context | Explain the drivers instead of showing an unexplained total |
| **What Comes Next** | Upcoming commitments, salary burn-down, 30/60/90-day forecasts and risk signals | Make future pressure visible early enough to act |
| **What Matters** | Security, Growth, Living and Giving, permanent life outcomes and active priorities | Connect financial choices to the life being built |

## Main areas

| Area | Experience and capabilities |
|---|---|
| **Home / Overview** | Story feed, executive brief, evidence rail, verified snapshot, six-pillar Financial Health Radar, calm recovery guidance and financial wins |
| **Insights / Analytics** | Animated Cash Flow River (Sankey) with live particle overlay, Money Universe/map, Spending DNA, trends, heatmaps, treemaps, waterfall and multi-month diagnostics |
| **Transactions / Ledger** | Searchable money moments, transaction stories, source evidence, audit trail, mindful tags, subscription analysis and bulk operations |
| **Accounts / Wealth** | Account positions, liquidity, net-worth storyline, credit-card obligations and reconciliation, savings-sweep planning and verification, Household Pulse |
| **Plan / Decision Theatre** | Decision queue, scenario presets, 12-month simulator, 90-day cash projection, commitment timing and five-shock financial stress test |
| **Trust / Data Health** | Parse pipeline, source-to-transaction reconciliation, duplicate/conflict handling, review queue, audit and data-quality signals |
| **FINORA AI** | On-demand Financial Brief, scoped questions and supported chart interpretations using server evidence, numeric fact references and read-only handoffs |
| **Reports** | Executive story report, print/PDF output and privacy masking |

## Adaptive experience (Phase 2)

The compact header prioritizes period, Readiness and Safe Daily. Personalized arrival is once per browser session: 105 ms per character, 3.2-second hold after typing and 850 ms fade, without shifting the dashboard. Desktop actions align right, with a shared filter/action row at wide widths. Mobile status compresses to health/sync/retry/review indicators; full freshness details remain in Data Health.

Use Manrope for headings, Inter for data/interface and JetBrains Mono for technical metadata. Transparent/glass surfaces and contextual navigation reduce chrome. Evidence classifications and calculation detail remain accessible through disclosure controls. Guardian defaults beside quick-add, supports free drag within safe bounds, glows on hover, returns after 60 seconds of eligible inactivity and honors reduced motion. These are implementation defaults; actual device acceptance is open.

## Signature visualisations

- **Money River / Sankey:** makes the movement from income to consumption, investments and remaining cash visible. The particle overlay follows the actual flow paths; it is not a substitute for the chart.
- **Money Universe:** gives a spatial view of where money is allocated.
- **Spending DNA:** reveals patterns across category, weekday and time of day only when the data sample is sufficient.
- **Financial Health Radar:** brings multiple aspects of financial readiness into one view.
- **Financial Weather and 90-day Forecast:** makes upcoming commitments and possible cash-buffer dips visible.
- **Stress Test and 12-month Simulator:** explores scenarios such as delayed salary or a major purchase, without pretending estimates are guaranteed outcomes.
- **Net Worth Storyline:** connects current positions to a projected trajectory while clearly distinguishing live facts from assumptions.

These visualisations are core product capabilities. Do not remove the Sankey or replace analytical charts with decorative animations. Adapt density and arrangement for phone and desktop while preserving readability.

## Life-centred features

- **Four Dimensions:** Security, Growth, Living and Giving.
- **Eight Permanent Life Outcomes:** the long-term compass; not a checklist or pressure score.
- **Two or Three Quarterly Priorities:** keep attention focused without discarding the other outcomes.
- **Financial Thumbs-Up Jar:** recognise verifiable positive behaviours outside the transaction ledger.
- **Empty Box:** plan experiences, family support and generosity as first-class objectives.
- **Recover, Don't Regret:** explain one-offs and baseline changes, then offer a calm and realistic recovery path.
- **Mindful tags:** Purposeful and Impulse are explicitly user-selected. FINORA never infers intent from transaction metadata.

## Trust, clarity and AI

- A financial claim should lead back to its evidence and audit context.
- Verified ledger facts, calculated metrics, forecast estimates and assumptions must be labelled distinctly.
- AI can interpret scoped server-owned evidence, compare spending, explain conditional forecasts and hypothetical scenarios, and suggest read-only navigation. It cannot silently change canonical financial facts; model-generated financial edit proposals are currently suspended. Existing manual workflows remain available.
- Ambiguous records stay in review. A candidate duplicate is not a confirmed duplicate.
- Privacy masking and owner-only access are part of the experience. Server-side income privacy blocks external AI; display masking does not. See [Architecture](architecture.md) for evidence limitations and [Release acceptance](operations/release-acceptance.md) for actual device checks.

## Responsive and operational requirements

- Mobile-first layouts with desktop support.
- Compact information density without clipping charts, hiding context or making labels unreadable.
- Clear loading, empty, stale-data, error and review states.
- Honour reduced-motion preferences and avoid ambient animation that harms performance or legibility.
- Preserve existing chart contracts, DOM IDs, event handlers, accessibility and interaction paths during refactoring.
- Keep the transaction engine and mobile app as separate Apps Script deployments unless their entry-point and authorisation contracts are deliberately redesigned.
