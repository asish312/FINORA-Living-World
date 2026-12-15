# FINORA — Dual-Agent Product Evolution Plan
**See Beyond Your Money.**  
Date: 2026-12-15 | Status: proposed next-release roadmap; not production acceptance  
Baseline: main @ `644b9597d80970887096fa1dceadf77368ca49b7`  
Product owner: Don | Repository: FINORA-Living-World

## 1. Mission

Make FINORA the financial decision system that earns a place in everyday life, not a dashboard opened for novelty. Keep a single trusted ledger and make the existing six story chapters answer: outcome, drivers, position, future, action and proof. Preserve Security, Growth, Living and Giving, intentional spending, recovery without guilt, and the eight permanent life outcomes.

The differentiation is a closed loop: **Observe → Understand → Anticipate → Decide → Act with approval → Verify → Learn.** A financial decision should have a traceable reason, an explicit user choice and a later outcome where measurable. Animation is a communication medium, not a substitute for financial logic. No mascots, new decorative objects, engagement streaks or arbitrary life scores in this initiative.

Success means fewer repeated investigations, less manual reconciliation effort, better visibility of upcoming shortfalls and clearer trade-offs. It does not mean more screens, more AI requests or longer time spent in the app.

## 2. Repository baseline and constraints

Reviewed README, repository tree, architecture, product reference, accounting model, security, philosophy, workspace specification, release acceptance, TODO and CI definitions at the baseline above. This was a source/documentation review, not a complete runtime audit or device test.

| Existing capability | Where to extend it rather than rebuild |
|---|---|
| Canonical transaction ingestion, source evidence, review, rules, replay | src/transaction-engine/TransactionEngine.gs; freeze until proven defect and separate acceptance |
| Private workbook, aggregation, positions, forecasts and CRUD | src/mobile-app/MobileDataService.gs |
| Owner/session boundary | src/mobile-app/code.gs |
| Five bounded intelligence RPCs and optional Gemini | src/mobile-app/AIAdvisor.gs, MobileDataService.gs; see docs/architecture.md |
| Six story chapters, seven workspaces, chart interactions, privacy and motion | src/mobile-app/Index.html |
| Navigation, notifications, widgets, watchlist, CSV preview | src/mobile-app/workspace/Workspace.js; regenerate embedded source via scripts/sync-workspace.cjs |
| Fictional public demo | scripts/build-demo.cjs, demo-adapter.js, demo-fixture.cjs |
| Existing regressions | tests/mobile-app, tests/transaction-engine, tests/demo |

Already implemented in source: Sankey, calendar, Financial Weather, Safe Daily, 90-day projection, 12-month scenario simulator, 5-shock stress test, hypothetical purchases now/15/30 days, evidence-based AI, optional daily Gmail verification, notifications, account scopes, session watchlist and local CSV preview. Do not pitch these as new products. Extend them only when measurable gaps are identified.

Open: actual desktop/phone acceptance, live private workbook and provider validation, historical/portfolio grounding, cross-project write coordination and partial-write recovery. The existing v1.0.0 release-acceptance document explicitly freezes feature expansion until evidence is recorded. This roadmap does NOT override it. Resolve release gates first. See [release acceptance](operations/release-acceptance.md), [living TODO](../TODO.md), [architecture](architecture.md), [workspace plan](FINORA-INTELLIGENT-WORKSPACE.md) and [accounting model](finance/accounting-model.md). Record results in TODO, not a competing status ledger.

## 3. Division of responsibilities

Assignment is based on available execution environments (GitHub-connected ChatGPT and Gemini with local development tools), not an unverified claim that either model is inherently better at a discipline. Each may propose ideas across the boundary; only the named implementation owner edits the assigned files during a ticket.

| Responsibility | ChatGPT 6.2 — repository architect / independent reviewer | Gemini local — implementation engineer / experience laboratory | Don |
|---|---|---|---|
| Product strategy | Define outcomes, rank features, cut duplication, own spec | Surface friction from real local runs; propose alternatives | Choose goals and accept value |
| Financial contracts | Own definitions, invariants, evidence schema, risk cases, contract tests | Reproduce failures locally; run tests and verify expected arithmetic | Confirm private workbook meaning |
| Runtime backend | Own changes to MobileDataService.gs, AIAdvisor.gs, code.gs and corresponding server contract tests when assigned; review ingestion separately | Run Apps Script staging checks; diagnose performance; propose fixes with evidence | Approve schema/secret/deployment changes |
| UX and visual intelligence | Define behavior, semantics, data/privacy boundaries, review diffs | Own Index.html, Workspace.js, client fixtures and interaction tests; prototype and render locally | Choose visual direction on actual device |
| Testing | Design independent expected results; review test gaps, audit scope/auth | Execute full regression, browser matrix, performance/profile and staging smoke checks | Approve actual-device/private deployment |
| Git integration | Commit specs, contracts, review fixes and backend tickets to main; inspect exact SHA | Deliver scoped patch or commit approved local work to main after handoff; no concurrent edits | Final release decision |
| Runtime AI | Design allowed tools, grounding/evals, failure modes and privacy | Test optional Gemini provider with approved synthetic/staging inputs; build helpful UI and fallback | Decide opt-in |

ChatGPT can review and commit directly via GitHub access. It must not claim to have executed local browsers or deployed Apps Script unless the actual tool result proves it. Gemini local should use its local terminal, browser and tooling only if available; record missing access explicitly. Neither agent may claim another agent has completed a task without a commit/test artifact.

### Single-branch collaboration protocol

- Existing default branch is **main** (not master). No extra branches for this initiative unless owner changes policy. No force push; do not overwrite dirty local work. Before each ticket, fetch main, inspect git status, record baseline SHA and fast-forward only when clean. If main has advanced, re-read the diff and reconcile before any write.
- One active writer at a time. Backend and frontend phases are sequential handoffs even if analysis is parallel. ChatGPT commits the interface contract first; Gemini pulls that exact SHA and builds against it. Gemini commits the UI only after local checks; ChatGPT reviews the resulting diff at its exact SHA and commits narrowly scoped fixes if needed.
- Each commit is one coherent, revertible unit; test changes travel with implementation. Do not commit synthetic build output unless the current repository intentionally tracks it. Never commit workbook data, secrets, real screenshots or production endpoints. No auto-deploy private Apps Script from a GitHub push.
- Avoid overlapping edits to Index.html or generated workspace embed. Assign one owner for source plus generation. If generated content differs, stop and diagnose.
- No agent changes a protected financial calculation, sheet schema, ingestion contract or external transmission policy under a UI ticket. Ask Don for explicit approval when changing a data contract or private runtime access. Approval is not needed for routine work within an approved ticket and scope.
- Record handoff in TODO with the ticket, exact baseline/result commit, changed files, contract version, actual test output summary, browser evidence if available, remaining risks, rollback and next owner. Mark unrun tests NOT RUN. No green status from mocked tests alone.
- Direct-main workflow is a trade-off: public demo can deploy automatically on matching changes. Use small tested commits, default-off flags for incomplete work, revert if regression. Do not disable CI or weaken tests to ship.

## 4. Product priorities — next release candidates

Scores are qualitative proposals, not measured usage. Implement one vertical slice at a time after Gate 0, in order below unless evidence changes the ranking. No standalone navigation destinations for these features.

### Gate 0 — Make the existing product dependable (blocking; P0)
**Owner:** Gemini executes local and staging verification, ChatGPT independently audits gaps and owns targeted backend corrections.

- Run all current tests, demo build, workspace sync check. Baseline timings for first usable KPIs, full history, navigation, forecast and AI response; collect repeated cold/warm runs, p50/p95 where sample size supports it.
- Check all accounting modes, transfer/card settlement exclusion, duplicates, refunds, investments, historical header compatibility, privacy and session scope. Verify cross-project risk rather than declaring it solved. Keep ingestion frozen unless a reproducible defect requires an approved ticket.
- Walk current synthetic demo at 360/390/430 and 1024/1280/1440 CSS pixels. Check Chrome/Safari where available, actual phone/laptop with Don, keyboard, focus, mask, hide-income, reduced motion, offline/stale refresh, protected charts.
- Validate actual AI provider with synthetic or authorized staging inputs; verify scoped references, malformed responses, prompt injection, unavailable key, latency and deterministic fallback. Do not send private ledger to development tools or publish any private artifacts.
- Don creates a backup and isolated staging workbook/projects using existing release guide. Agents cannot substitute repository tests for runtime sign-off.

Exit: record all required release acceptance gates in TODO; no P0 integrity/privacy/regression blockers. Private production acceptance remains Don's decision. Do not implement P1–P5 until existing freeze is lifted by recorded acceptance.

### P1 — Financial Decision Brief (highest-value feature)
**Question:** What changed since I last looked, why does it matter, and what should I do?

Extend existing Overview attention panel, notification centre and deterministic intelligence catalog. A single compact brief with up to three meaningful items: upcoming risk, material change, or an opportunity tied to an active priority. Quiet state when nothing warrants attention. Use existing scopes, baseline comparisons and deep links. Distinguish urgent ledger trust issues from financial warnings and ordinary observations. Never manufacture an alert to fill the page.

ChatGPT: define observation IDs, deduplication keys, materiality (configurable thresholds), eligible comparison windows, evidence and suppression rules. Prefer deterministic facts; AI may paraphrase and explain but never decide urgency alone. Test duplicate, stale, mixed-currency, missing history, period changes, unresolved rows and privacy.
Gemini: integrate within existing attention/notification experience, one-click evidence trail, mobile-first progressive disclosure; render data refresh and real transition events. Don't create a second assistant or alert feed.
Acceptance: known synthetic changes appear exactly once, equivalent unchanged data has no alert, each item links to correct evidence, no masked leakage, AI-off works, user can reach actionable detail within two interactions. Distinguish acknowledgement from resolution. Persist cross-device state only after approved storage contract.

### P2 — Decision Theatre 2.0: affordability and trade-off outcomes
**Question:** If I make this decision, what changes in my future?

Extend existing Plan, Financial Weather, Safe Daily, stress tests and purchase comparisons; do not duplicate the 90-day or 12-month simulators. Show baseline versus one/two alternatives over the same horizon: projected liquidity floor, date of tightest point, known commitments, buffer assumptions and affected active goal. Support one-off purchase, delayed purchase and recurring commitment only where existing data is adequate. No implication of guaranteed returns or loan eligibility.

ChatGPT: reconcile forecast equations with canonical service, deterministic scenario deltas, missing commitment gating, currency, horizon, assumed income and reserve policy. Validate against independent expected cases; preserve existing API and calculation semantics or propose migration separately.
Gemini: build comparative timeline/lens in existing Decision Theatre, synchronized sliders and labels, readable uncertainty, linked calendar. Optional meaningful transitions represent delta rather than decorative particles. No chart interpolation that suggests false precision.
Acceptance: independent synthetic arithmetic matches every displayed amount/date, identical scenarios yield zero delta, unknown inputs produce unavailable state, same horizon and scope, privacy safe, no writes from simulation. Proposed future decision journal: save a minimal explicit decision/assumption snapshot and compare later actuals only with approved persistence; not a new transaction or inferred outcome.

### P3 — Financial foresight: commitments and recurring spend
**Question:** What is likely to come due, and what can I verify or change?

Use existing commitments, transaction history and category watchlists. Infer candidate cadence from sufficiently repeated verified history; expose date/amount range and supporting rows. Compare recurring baseline vs exceptional spend, detect material changes. Confirm/dismiss candidate and link to actual commitment; suppress transfers/card settlements/refunds and unresolved data where appropriate. No automatic subscription cancellations or claims that inferred recurring spend is a confirmed liability.

ChatGPT: recurrence contract, conservative candidate rules, minimum history, currency boundaries, evidence, false-positive cases, deterministic cost/annualization with labels. Feed confirmed commitments into existing forecast only through approved contract; never double count.
Gemini: add focused view inside Plan/Insights; group by due window, evidence and explicit review. Reuse existing calendar/watchlist patterns and quiet reminders; avoid alert fatigue.
Acceptance: fixtures for monthly/weekly patterns, missed month, changing dates/amounts, annual/irregular payments, refunds, card settlements, insufficient history, duplicates, manual confirmed commitments. Report precision/recall on labeled synthetic and optionally authorized private samples; review false positives before live activation. No new scheduler or persistence without consent.

### P4 — Financial alignment: priorities, goals and deliberate living
**Question:** Am I using money for the life I want?

Build on existing eight outcomes, quarterly priorities, Living/Giving boxes, mindful wins and verified sweep rules. Connect two or three owner-selected priorities to deterministic measurable progress (target, date, verified allocations, commitments, gap and estimated range). Add a periodic review of what changed, which priority is funded and which trade-off was made. No moral judgments, spending guilt or wealth-only scoring. Avoid claiming that mere planned allocations are savings.

ChatGPT: map existing configuration and state, verified progress formulas, target/policy changes, distinguish historical contributions from current funded balance, evidence and uncertainty. Propose minimal additive storage only if current storage cannot support.
Gemini: integrate a restrained priority view into existing Guide/Plan and existing four-dimension visuals; show empty states and reveal linked facts. Build optional data-driven motion based on real progress and reduced-motion alternative.
Acceptance: planned versus verified amounts never mixed; no double counting one transaction across goals unless explicit split; targets configurable; stale/missing balances visible; editable only through explicitly approved path. Positive decisions can be acknowledged without artificial scores/streaks.

### P5 — Review efficiency and evidence-backed AI copilot
**Question:** Can FINORA remove repetitive work without losing my control?

Extend the current verification centre, rules, AI evidence tools and optional verifier, not a separate autonomous agent. Prioritize exceptions by deterministic risk, cluster equivalent issues, explain duplicate candidates, suggest reusable category rules or fixes, expose source-to-ledger audit. In read-only mode present a proposal and navigate to the existing user-controlled manual action. Later prepared writes are a separate project and remain disabled until cross-project coordination, durable idempotency, stale-write protection, partial-write recovery, audit and rollback are validated and explicitly approved.

ChatGPT: contracts for review ranking, rule conflict and evidence, provider evaluation and strict tool allowlist; no uncontrolled tool loop. Design write-safety investigation separately with deterministic replay/rollback tests.
Gemini: compact review workspace, diff preview, keyboard support, existing manual handoff, local test of actual provider with synthetic adversarial inputs. Do not simulate a completed mutation.
Acceptance: every proposal links to correct evidence, cannot mutate from AI, permission and scope checked server-side, repeated suggestions deduped, conflicting rules do not silently apply, no prompt-injection compliance, useful fallback when provider fails.

### Later / only with a demonstrated need
- Historical balance/portfolio grounding: first prove reliable position snapshots and valuation source. No fake investment returns, tax or insurance analytics from incomplete data.
- Statement reconciliation: extend existing local CSV preview into ledger comparison only after format validation, deterministic identity, opt-in dry-run and audit contract. Ingestion writes separately gated.
- Receipt OCR, direct bank/AA connections, live market feeds, push notifications, native app or alternate backend: feasibility, privacy/legal/operating cost and user need first; no presumed access or credentials. No unapproved triggers, paid services or migration.
- Do not build a generic expense chatbot, new mascot system, full drag/drop layout, dashboard clones or a social leaderboard. Retire a feature if repeated review finds no decisions improved.

## 5. Technical design and experience rules

- Single source of truth: canonical ledger and server calculations; use documented signed amounts, retained cash/operating surplus semantics, income/budget/date modes. Card settlements not a second purchase; owned-account transfers not spending; investments separate. Use existing exact account/currency scope, no silent conversion.
- New read-only decision response proposal: version, observationId, observedAt, scope, coverage, facts[{key,value,unit,evidenceIds}], estimates[{key,value,assumptions}], signals[{stableKey,severity,reasonFactKeys,actionTarget}], unavailableReasons. Map to existing intelligence structures first; additive only when needed. Schema example is illustrative, not a replacement API. Every numeric AI statement must be resolved from validated server facts; semantic accuracy still requires evaluation.
- Deterministic for totals, categorization rules, trend arithmetic, forecasting assumptions, recurrence, priority and action eligibility. Optional AI for concise explanation, ambiguity clarification, comparing supported alternatives and natural-language intent. No secrets, raw SMS, unbounded ledger, fabricated values or autonomous financial action. Respect hide-income and provider opt-in; visual masking is not consent to provider transmission. AI disabled/unavailable must not disable core functionality.
- Maintain Apps Script deployment separation, stable DOM IDs, routing, sheet headers, read/write authority, public demo synthetic/read-only, supported themes, current default and privacy settings. Avoid new dependencies unless justified and license reviewed. Modularize only the code touched by a real slice; giant Index.html extraction is not a prerequisite.
- Visual language: enterprise-grade cinematic minimalism. Preserve Sankey, Daily Spending Calendar, Financial Weather and other meaningful analytical views. A living field may express genuine data (flow volume, forecast pressure, change since prior comparable period) only with deterministic mapping, accessible textual equivalent and masking/reduced-motion support. On absent data the field becomes neutral, not fabricated. Animate actual fetch/hydration phases, not invented progress. No cartoons or ambient animation that masks risk, increases battery use or slows first usable view.
- Performance budget: establish baseline before choosing a hard threshold; proposed acceptance is no >10% regression in median and p95 first usable view/navigation under identical test conditions, with exceptions explicitly reviewed. Record environment, sample counts, payload, script reads and memory/long tasks where available. Prefer progressive hydration and cache freshness over unnecessary recomputation. Pause motion in hidden tabs; do not require WebGL.
- Public demo parity: add synthetic, deterministic fixtures and UI to same assembled source; no private reads/writes or external model calls. Clearly label demo estimates and unavailable capabilities.

## 6. Tests and release evidence

Run in clean checkout with Node.js 22 per current workflows:

~~~sh
node --check < src/transaction-engine/TransactionEngine.gs
node --test tests/transaction-engine/*.test.js
node tests/mobile-app/companion.test.js
node scripts/sync-workspace.cjs --check
node scripts/build-demo.cjs
node --test tests/demo/public-demo.test.cjs
python -m http.server 8000 --directory dist/finora-demo
~~~

Use repository workflows as authority if commands change. Verify Apps Script isolated staging per existing release guide (PFIS_VALIDATE, PFIS_RUN_ALL_PREFLIGHT_TESTS, runAllPfisVerificationTests); no tests against production ledger without explicit approval. Record skipped tests, browser availability, actual provider and staging limitations. No accessibility certification or financial correctness claim from automated checks alone.

Feature-level checks: expected arithmetic independent of code under test; missing/stale/corrupt data; empty and large histories; mixed currency; privacy/mask/hide-income race; authorization and session; AI-off, malformed model references; responsive 360–1440 widths; keyboard/screen reader; reduced motion; demo read-only; back navigation; exact source-to-evidence links. Screenshot and profile using fictional data only. Don validates on actual devices before private deploy; back up workbook and previous Apps Script version. Reverting code does not reverse ledger writes.

## 7. Measure usefulness, not engagement

Establish a baseline for two weekly review cycles before claiming improvements. Use a short manual review or privacy-preserving local measurements; no new tracking service or personal telemetry by default.

| Outcome | Proposed measurement |
|---|---|
| Faster clarity | Time from open to understanding highest-priority issue; time to reach evidence |
| Less repeated work | Review items resolved per session, repeat investigations, review backlog age |
| Reliable foresight | Compare forecast vs actual over matched horizon; record error and missing commitments |
| Better decisions | Count user-confirmed decisions supported by evidence; revisit decision outcome where available |
| Trust | Arithmetic reconciliation, unsupported AI claim count, stale-data/false-positive alert rate |
| Sustainable experience | Cold/warm latency, mobile usability, AI request cost/count, ongoing maintenance effort |

Proposed trial target: 30% lower median time for representative review/investigation tasks, zero known arithmetic/auth/privacy regressions, and no added recurring manual tracking burden. These are targets, not claims. Keep/change/remove a feature based on observed usefulness. No need to use FINORA every day if it is quietly protecting financial clarity.

## 8. Copy-ready first handoff prompts

### Gemini local — start with Gate 0 only

> Read docs/FINORA-DUAL-AGENT-EVOLUTION.md, TODO.md, docs/operations/release-acceptance.md and docs/architecture.md on the latest main. Do not start new feature coding. Inspect git status and fast-forward only if clean. Run repository CI-equivalent tests, workspace sync check and local fictional demo build. Use local browser tools if available to validate mobile and desktop, privacy, reduced motion, navigation, Sankey, Financial Weather, notifications, AI-off and demo read-only. Capture only synthetic screenshots; baseline first usable KPIs, hydration and navigation timings. Identify the top five reproducible defects or friction points with exact paths, steps, expected/actual and severity. Report tests actually executed, unavailable runtime access, baseline commit, and candidate fixes. Do not change schema, ledger, financial formulas, ingestion, AI permissions or deploy. Update TODO with sanitized evidence; coordinate the single-writer slot before pushing to existing main. Hand the result to ChatGPT for independent review. Don will handle private staging access and device acceptance.

### ChatGPT GitHub — audit after Gemini evidence

> Read docs/FINORA-DUAL-AGENT-EVOLUTION.md and latest TODO. Retrieve Gemini's exact result SHA, inspect diff and reproducible evidence. Review accounting, auth/privacy, evidence semantics and tests independently. Separate release blockers from enhancements; own only assigned backend or contract tickets. Do not claim local/browser/staging execution if unavailable. Commit narrowly scoped contracts, corrections and tests to main, with no new branches; hand off exact SHA, expected values, fixtures, permitted frontend files and remaining blockers. Do not start P1 before Gate 0 is accepted and the feature freeze is lifted.

### Gemini local — later UI implementation ticket (only after contract handoff)

> Pull the exact reviewed main SHA and read the assigned ticket and contract. Implement only its UI/interaction slice using existing workspaces and real data semantics. Preserve Sankey, privacy, responsive layout and reduced motion. No cartoons, fake charts, duplicate assistant, unapproved external requests or financial calculations in the browser that disagree with server definitions. Prototype locally using synthetic fixtures, test actual views and all relevant regressions, regenerate workspace embed if touched, then commit scoped changes to main in the agreed writer slot. Return exact SHA, actual test results, synthetic evidence, performance comparison, limitations and rollback instructions for ChatGPT review.

## 9. Immediate decision

Begin Gate 0 with Gemini's local verification, while ChatGPT reviews source/contracts read-only. Don handles actual private staging and approves release acceptance. Then ship P1 as the first evidence-backed vertical slice. P2–P5 stay queued until each preceding slice proves value. No runtime changes or deployment are authorized merely by committing this plan.

This document is a roadmap. Existing release, security, accounting and architecture contracts remain authoritative. Update TODO for actual execution status.
