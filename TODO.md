# FINORA — Living TODO & Project Handover

**Product:** FINORA — See Beyond Your Money.  
**Last verified:** 2026-12-15 (IST)  
**Current focus:** Gate 0 baseline validation completed on `main` @ `bde40da050359f17cfa4b3c699c78e13cd342b03` (local tests, synthetic demo browser matrix, performance baseline, and backend/schema audit). Feature expansion remains frozen pending ChatGPT independent review, targeted P0/Gate 0 fixes, and Don's isolated Apps Script staging + device acceptance. Canonical accounting, ingestion and production write safety remain frozen. Phase 5 is a future, need-driven direction.  
**Release contract:** engine, parser and schema remain v1.0.0.

This is the single active cross-phase checklist. Read it at the beginning of each development session, update it in the same commit as completed work, and record test evidence and blockers. Keep detailed specifications in their existing docs; do not duplicate them here. Checked items mean verified source work, not an unobserved live deployment. Keep completed milestones concise; archive this file only when the owner decides the project no longer needs it.

## Resume here

1. Read this file and inspect main, recent diffs and CI.
2. Follow [Release acceptance](docs/operations/release-acceptance.md) in staging. No production cutover is implied.
3. Freeze feature expansion; address demonstrated acceptance blockers only.
4. Record actual test evidence, deployment versions and owner approval here. Controlled AI writes remain disabled pending cross-project safety.

## Non-negotiable architecture and product invariants

- Two separate Google Apps Script projects: transaction ingestion and FINORA web app. One private Google Sheets datastore. Separate script locks do not coordinate cross-project writes.
- Preserve existing iOS Shortcut SMS/email capture, 12-field payload (legacy 10 accepted), API keys/status/nextAction compatibility, signed amounts, Asia/Kolkata dates and honest timestamp precision.
- Preserve Transaction Log A:AC, optional AD:AM and workbook-owned AN:AQ; Source Log A:V; Change Log A:J; Rules A:M + optional N:W; Config A:I + optional J; Categories A:B + metadata; Rejected & Archive Log. Preserve formulas and other reporting tables.
- One canonical row per proven financial event, supporting alerts linked in Source Log; uncertain real events stay reviewable, never silently discarded. Preserve raw evidence and audited human decisions; do not count rejected records or double-count card settlements and self-transfers.
- Use deterministic Rules/Config and verified evidence. Gemini assists audits/configuration and prepares corrections; no uncontrolled canonical financial writes, fabricated facts or blind AI approvals.
- No new schema, triggers, dependencies, database, or bulk historical corrections without a demonstrated need and explicit approval. Keep real financial data, secrets and deployment URLs out of the public repository.
- Preserve FINORA's meaningful financial story (Outcome, Drivers, Position, Future, Action, Proof), Security/Growth/Living/Giving, Sankey/Money Flow Journey, Daily Spending Calendar and Rhythm, Financial Weather Calendar, Trust/Integrity views. Mobile-first and responsive laptop layout. Motion is optional and subtle; charts must remain readable. Professional design over decorative characters or novelty.

## Phase 0 — Reliable ingestion

**Status:** source finalized and feature-frozen; live acceptance remains owner-controlled.

### Completed in repository

- [x] Mandatory private token for external financial API requests; reject unauthorized requests before workbook access.
- [x] Cross-channel matching, reference precedence, wrapped alerts, numeric card suffix and refund mapping, single-candidate protection.
- [x] Date-only same-channel repeats retained for review unless strong event identity exists; envelope replay and receipt/capture time distinction.
- [x] Parser validation, DATE_ONLY midnight compatibility, IST timestamp precision and Source Log parse-failure retention.
- [x] Reverse-order payment sign protection via conflict review; prevent approved-state regression on replay/secondary alert.
- [x] Authenticated write diagnostics under lock; recovery metadata and reconciliation backfill; active/archive ID sequence safeguards.
- [x] Engine analytics/default search excludes rejected rows; dense-sheet allocation optimization.
- [x] Final regression suite (78 tests), updated Apps Script preflight, passing GitHub Actions.
- [x] Physical schema comparison against the previously inspected dummy XLSX snapshot; replaced repository binary with reference link.

### Release evidence

- Runtime and tests: [434083b](https://github.com/asish312/FINORA-Living-World/commit/434083bb1d3a23fb8e066eb3c5eb40ad262880ec).
- [GitHub Actions — successful](https://github.com/asish312/FINORA-Living-World/actions/runs/48834024175), 78 automated mocked tests. These do not prove real Sheets behavior.
- Reference cleanup: [69830cf](https://github.com/asish312/FINORA-Living-World/commit/69830cf55b1e9bb389953f73aa2cda482b0ead9f).
- Latest live Google Sheet was not directly inspected; previous snapshot header alignment is verified. Owner reported Config updates and workbook audit; no independent live write verification.

### Owner acceptance gates — still open unless confirmed

- [ ] Back up deployed Apps Script version and private workbook.
- [ ] Install matching latest `TransactionEngine.gs` and `PreflightTests.gs` in ingestion project.
- [ ] Verify execute-as-owner / Anyone for ingestion with private WEB_APP_SECRET; JSON token on all protected requests. Keep actual secrets private; retain automatic PFIS_TXN_SEQ_* counters. Web app remains owner-only.
- [ ] Run `PFIS_VALIDATE()` against configured workbook and verify correct headers/timezone.
- [ ] Run `PFIS_RUN_ALL_PREFLIGHT_TESTS()` in isolated staging, confirm no failures or skipped required cases.
- [ ] Verify authorized SMS and email capture, replay, paired sources, distinct repeats, locked-phone review behavior and existing update path; missing/wrong token denied.
- [ ] Deploy verified version to production; record date, commit and smoke-test outcome here without credentials.

### Residual integrity risks (not completed)

- [x] Targeted literal-text protection added at ingestion/source/audit/archive and update write boundaries; synthetic test passed. Real Sheets round-trip and remaining write paths still require staging validation.
- [ ] Permissive schema warnings for unrecognized/renamed headers: assess strictness with real contract and legacy compatibility.
- [ ] Rule tie signatures omit some outcome-affecting fields (purpose/calendar/budget behavior): confirm conflict cases before changing logic.
- [ ] Cross-project write coordination and rejected-row filtering in web app: address in Phase 1 audit.
- Historical parser recovery, automatic internal-transfer pairing, full module split and additional performance work are deferred unless evidence warrants. See [detailed ingestion backlog](docs/operations/transaction-engine-modernization.md); it contains historical findings and is not the active phase tracker.

## Phase 1 — Practical web app modernization (source batches complete; acceptance open)

**Goal:** make the existing web app reliable, responsive, secure, maintainable and ready for future agentic operations, without losing the existing experience.

- [ ] Audit actual `src/mobile-app/code.gs`, `MobileDataService.gs`, `AIAdvisor.gs`, `Index.html` and mobile tests. Map frontend navigation, API boundaries, data access, caches, configuration, AI and all write paths.
- [ ] Baseline current tests and performance; identify demonstrable correctness, security, latency and maintenance issues. Record prioritized findings before runtime changes.
- [ ] Verify accounting parity with ingestion: active/rejected rows, transfers, card payments, investment versus consumption, signed amounts, income/budget months, precision, reconciliation and totals.
- [ ] Inspect write ownership and concurrency. Prefer audited canonical mutation paths; do not assume separate project locks protect the same ledger. Preserve existing workflows while planning safe coordination.
- [ ] Verify Google owner/session authorization, server-side operation permissions, privacy masking, AI key handling and evidence exposure.
- [ ] Reduce unnecessary spreadsheet reads and duplicate computation; improve initial load and lazy section loading where measured; keep caches fresh after writes and preserve data health visibility.
- [ ] Improve practical reviews, classification and transaction workflows; retain human approval for financial changes.
- [ ] Preserve mobile-first story, Sankey, daily and weather calendars, existing charts, themes and desktop responsiveness. Fix clutter and meaningful usability issues only; keep motion/companion optional.
- [ ] Make APIs and configuration clear enough for later agents; no premature autonomous actions or large rewrite.
- [ ] Run mobile regression suite, syntax checks and synthetic Apps Script verification; check ingestion regression compatibility; record rollout/rollback instructions and owner acceptance.

**Status:** see completed source batches below; unchecked items track outstanding verification.

## Phase 2 — Intelligent minimalism & financial intelligence (source work; acceptance open)

### Adaptive interface batch — 2026-12-12

- [x] Compact Overview: time/period context, session-scoped slow welcome (105 ms/character, 3.2-second hold, 850 ms fade) that fades without layout shifts, contextual navigation, smaller evidence and equation disclosure, simplified branding and chapter labels.
- [x] Manrope/Inter/JetBrains Mono typography; transparent story header and translucent topbar across dark surfaces/light mode; compact data status preserves synchronization and integrity meanings.
- [x] One shared companion docking clamp uses visible viewport, scrollbar, sidebar, header, mobile navigation and quick-add collision; 20px safe margins, 56px launcher, free drag, quick-add home, 60-second idle return and resize/sidebar revalidation. Existing Reset dock and optional motion remain.
- [x] Add source regression assertions for desktop/mobile/zoom bounds, typography, disclosure and session arrival; no financial computation, ingestion or schema change.
- [ ] Verify latest CI, then deploy web app only to staging; test actual Chrome/Safari mobile and desktop, both drag edges, refresh, resize, expanded/collapsed sidebar, masked mode, reduced motion, all themes and proof drilldowns. Confirm welcome never obstructs controls or replays on refresh in same tab. Browser visual acceptance remains owner-controlled.
- [ ] Complete remaining Phase 1 deployment/security/accounting acceptance; do not infer Phase 0/1 or full Phase 2 acceptance from UI source commits.

### Keyboard accessibility & safe interaction — 2026-12-13

- [x] Ctrl/Cmd+K toggles Discover; Escape dismisses only the highest active modal. Modal focus containment, inert background branches, focus restoration and focus-visible styling implemented.
- [x] Alt+Shift+G opens the chart navigator; Discover searches 15 visualization destinations. Existing chart drilldowns, Money Flow Journey nodes, collapse controls and navigation buttons support keyboard activation. Keyboard guide is available from Discover and App Settings → About & diagnostics.
- [x] Source syntax verified; source commits 00af222 and 1353780. No new financial writes, AI calls, dependencies, schema or backend changes.
- [ ] Verify CI and browser acceptance on Chrome/Safari, keyboard-only and screen-reader sessions: nested overlays, draft preservation, focus order/return, collapsed sidebar, 200% zoom, masked data, reduced motion and chart navigation.
- [ ] Extend deterministic accessible data tables / summaries and point-by-point keyboard exploration to all canvas-based charts; preserve masking, scope and unavailable-data semantics. Existing chart explanations and numerical tables remain available.
- [ ] Audit WCAG 2.2 AA contrast, non-text contrast, focus visibility/obscuring, target sizes, labels, live announcements and mobile screen-reader operation. No conformance claim before independent manual and automated testing.

### Financial intelligence backlog (unchanged)

- [ ] Define verified facts versus calculated metrics, forecasts, assumptions and AI interpretation.
- [ ] Improve evidence-grounded insights about outcomes, drivers, financial position, commitments and next actions; cite ledger records and expose uncertainty.
- [ ] Reduce repeated manual investigation and classification through reusable approved rules and prioritized review queues.
- [ ] Validate calculations and recommendations against deterministic financial logic; preserve user control and meaningful visual explanations.
- [ ] Test usefulness, correctness and trust before expanding AI capabilities.

## Phase 3 — Agentic FINORA (read-only source release; acceptance open)

**Sequence:** carry forward unfinished Phase 2 financial-intelligence backlog as the first gate of Phase 3A. No new write capabilities before prior acceptance and evidence validation. Freeze decorative UI; fix only verified usability regressions.

### Phase 3A — evidence and intelligence contract

- [x] Initial source audit: `AIAdvisor.gs` has brief, ask and chart explanation endpoints; `MobileDataService.gs` has canonical analytics, forecast, search and integrity builders; `Index.html` has client snapshot, chart evidence and deterministic fallback. Reuse these instead of adding a parallel intelligence engine.
- [x] Replace client-supplied evidence with bounded server-owned scope, observation identity, coverage and privacy. Live validation remains open.
- [ ] Validate evidence scope and numeric semantics against existing analytics; test missing/stale data, mismatched periods, invented IDs, hide-income behavior, untrusted text and AI disabled. Do not trust model confidence labels as verification.
- [x] Add a small read-only investigation path using existing deterministic builders, with bounded queries and clear missing-data responses. No new dependency, trigger, sheet, or autonomous write. Keep existing assistant and UI; use synthetic fixtures only.
- [ ] Later Phase 3B: prioritized evidence-backed opportunities and risk signals; Phase 3C: explicit human-approved prepared actions only after cross-project write safety and owner acceptance gates are resolved.

### Original Phase 3 goals (retained)

- [ ] Define bounded agent-readable operations and permissions based on actual user workflows.
- [ ] Enable context-aware investigation, recommendations and prepared actions with explicit approval for canonical changes.
- [ ] Ensure auditable evidence, idempotency, least privilege, safe retries and rollback/recovery; no autonomous payments or unsupported ledger mutations.
- [ ] Introduce proactive assistance only where it reduces real effort. No new recurring triggers or external services by default.
- [ ] Validate the end-to-end user experience and maintenance cost before enabling more automation.

## Reference resources

- [Demo Transaction Log — Google Sheets](https://docs.google.com/spreadsheets/d/1hqta4MgdaTUduJVlqZs2WXzzZZw6JvsYiFGTBceKO0g/edit?usp=sharing) — synthetic reference only, not a runtime or CI dependency; online version not independently verified.
- [Reference workbook guide](files/README.md)
- [Architecture](docs/architecture.md) · [Deployment](docs/deployment.md) · [Business rules](docs/business-rules.md)
- [Accounting model](docs/finance/accounting-model.md) · [FINORA philosophy](docs/finora-philosophy.md) · [Mobile experience](docs/mobile-experience.md)
- [Gemini workbook guide](docs/operations/gemini-workbook-guide.md) · [Ingestion backlog](docs/operations/transaction-engine-modernization.md)

## Session log (historical)

Earlier statuses and design choices are retained for traceability; the current release notes and top-level status supersede them.

| Date (IST) | Milestone | Verification / next action |
|---|---|---|
| 2026-12-11 | Ingestion feature freeze | 434083b; 78 tests passed in CI; owner live acceptance pending |
| 2026-12-11 | Reference workbook moved to URL | 69830cf; runtime/test blobs unchanged |
| 2026-12-11 | Living TODO and handover established | Next: Phase 1 architecture audit; retain ingestion acceptance gate |


### Web app experience batch — 2026-12-12

- Source work: visual cash equation using existing KPI basis; mobile story header and risk banner reflow; explicit mobile settings; glowing orbital Panda with edge-snap drag and reset; Executive Slate surface and ambient density settings; ambient canvas respects master motion; bootstrap no longer waits for companion handoff.
- Verified in source: main script and regression-test syntax compilation; isolated cash bridge checks for debt, surplus labels and privacy masking. Regression assertions added to the existing mobile test suite. Full CI and live mobile/desktop smoke tests (narrow screens, theme contrast, drag with overlays, performance) remain pending. Do not mark Phase 1 or Phase 2 complete from this batch.
- Next: instrument API/read/compute/payload timings before changing full history hydration; reconcile metric semantics; design read-only FINORA Intelligence using validated chart specs and shared evidence. Preserve existing Sankey and calendars. Phase 0 acceptance stays open.

### Phase 1 modernization audit — 2026-12-12

- P0: cache key includes all privacy flags; cached snapshot time is preserved; explicit refresh bypasses cached overview; degraded read warnings prevent cache writes. UTF-8 chunk size reduced. Fast API skips unused Dashboard_Calc; timing metadata added to fast/full responses. Full-history hydration retained to avoid missing analytics; no speed claim without live timings.
- P0: server AI disable now applies to chart explanation; provider errors avoid echoing messages; AI brief cache keys incorporate snapshot and privacy; AI no longer starts automatically on Overview. Search excludes noncanonical rows by default, explicit inclusion supported.
- P0: AI queue must be open, target must exist and not be rejected, allowed field only, stale expected value rejected, formula target rejected, ambiguous evidence not cleared by field edits. Explicit manual edit/restore remains available.
- UI: Panda Presence is quiet and event-driven (neutral, review, forecast risk, existing request processing); no perpetual planetary orbit; existing dock, controls, charts and companion preferences retained.
- Remaining acceptance: cross-project writes still use separate locks; durable idempotency, remaining write paths and formula-text handling require staging tests/targeted remediation; verify all accounting/privacy paths and mobile/desktop layouts; benchmark real fast/full calls and write latency. No Phase 2 features or ingestion changes. CI and live deployment acceptance open.

- Follow-up: transaction update/archive/restore/bulk and AI queue use optimistic touched-cell checks and narrow writes; formula-owned touched cells are rejected. Manual append/audit/context literal text guarded, and 11 post-write analytics paths release lock before recomputation (replay paths excluded). Ambiguous AI field edits leave linked conflict evidence unresolved. These are mitigation, not cross-project atomicity. Isolated narrow-write and conflict tests passed; full CI and real Sheets behavior not verified.

- Panda Living Guardian final visual implementation: nine fixed CSS motes maximum (3 subtle / 6 balanced / 9 expressive), depth through graduated scale/brightness, glass shell lighting, natural gaze and blinking, event-driven convergence/release, steady review/risk glow, no particles in calm/hidden states. Existing preferences and financial event handlers reused. No new backend calls, timers or dependencies. Visual direction locked; browser acceptance and full CI remain pending. Include latest commit in Phase 1 acceptance.

- Unified assistant usability follow-up: icon-only guardian launcher, FINORA Assistant heading, Home/Conversation navigation without clearing history, direct deterministic insight CTA, return from linked detail sheets, responsive single scroll area and background scroll isolation. Context-bound local actions and in-flight ask guards added. Full CI, keyboard/scroll and live mobile/desktop acceptance remain open; no backend/ingestion change.

- Assistant panel refinement: same dimensional guardian in conversation header and processing state, no large duplicate mascot, compact controls with priorities/context on Home, no duplicate composer shortcuts. Kept explicit user approval for proposed actions. Full CI and real browser testing remain pending.

- Personalized arrival: authenticated active-user email is reduced server-side to a conservative nickname (no full email in the client, cache, AI prompt or logs); missing/role-based aliases fall back to generic welcome. IST time-aware greeting in Overview after successful data load, once per page load with 64ms character reveal, stable reserved layout, mask/reduced-motion support, no added API calls. Template and greeting regression assertions added. Full CI and live browser/deployment acceptance remain pending; deploy matching code.gs and Index.html together.

- Phase 2 adaptive interface source: [033531a](https://github.com/asish312/FINORA-Living-World/commit/033531a81cd6b9a6f181852ba2295700012c463d), [a67b5db](https://github.com/asish312/FINORA-Living-World/commit/a67b5dba1dbc329d0349bd816f6a2e02bedc7b3e), [93ab606](https://github.com/asish312/FINORA-Living-World/commit/93ab6069f5dae4b6e9a38b1151564241ae811471). CI and real browser acceptance not yet confirmed. Release version remains v1.0.0.

### Phase 2 visual acceptance follow-up — 2026-12-12

- Greeting types at 105 ms per character, holds for 3.2 seconds after completion and fades over 850 ms; same-session refresh does not replay. No layout shift.
- Guardian defaults beside quick-add, supports free dragging without edge snap, discards legacy persisted edge positions, returns home after 60 seconds of assistant inactivity (existing 5-second idle check), pauses return while hovered, dragging, focused by keyboard, processing, displaying a note or an overlay is open. Reduced motion respected. Translucent shell and hover glow.
- Desktop toolbar aligned right; wide desktop combines filters and actions into one row, narrower layouts retain wrapping. No accounting changes.
- Source: [9cb155f](https://github.com/asish312/FINORA-Living-World/commit/9cb155f3ac378cce13de32f3229cbbd6eaa01a59); regression coverage [c784874](https://github.com/asish312/FINORA-Living-World/commit/c78487416b22df94dd6d18f64f1dc54a5b849f21). Prior full web app CI [48865266171](https://github.com/asish312/FINORA-Living-World/actions/runs/48865266171) passed; latest CI and real browser acceptance remain to be confirmed.

### Mobile status compactness follow-up — 2026-12-12

- Mobile toolbar displays compact health/sync state (Data OK, Syncing, Retry, review/map counts); full timestamp and transaction count remain in desktop toolbar/Data Health, with accessible detail on the status control. Equal-height readiness and Safe Daily chips; desktop toolbar unchanged. Failed full-history application responses now surface retry state rather than leaving an indefinite syncing label.
- Source [e43b84c](https://github.com/asish312/FINORA-Living-World/commit/e43b84c6a3ee50a334542b4302814744927dba9f), tests [16f4680](https://github.com/asish312/FINORA-Living-World/commit/16f4680f0b2c422052d5739bb740f466e1577857). JS syntax and five isolated compact-status checks passed. Latest CI and live iPhone acceptance to verify.

### Phase 3 kickoff — 2026-12-12

- Latest mobile UI regression CI [48867702073](https://github.com/asish312/FINORA-Living-World/actions/runs/48867702073) passed. UI source frozen, real-device deployment acceptance still open. Source audit only: no runtime, model, schema, or financial logic change in this kickoff. Next implementation: bounded server-owned evidence contract (Phase 3A); validate on synthetic data before live rollout.

### Phase 3A — bounded ledger investigation, first implementation

- Authenticated `PFIS_MOBILE_INVESTIGATE_LEDGER({sessionTicket,period,viewMode,accountCode?,limit?})` reads Transaction Log once; explicit period, 3 accounting modes, exact account code or all accounts, default 12 evidence rows, maximum 50. Never accepts client totals, evidence rows or citations as truth. No cache, AI call, new sheet or write.
- Response contract 1.0: unique observation ID/time (not a durable version or atomic snapshot), scope, income privacy, visible-row coverage, bounded ledger evidence, existing accounting totals, explicit limitations. No records, mixed currencies, duplicate/missing in-scope eligible IDs, nonfinite normalized amounts and degraded reads have explicit status; metrics withheld where unavailable. Date-only time remains null. Notes, references, raw source content, bank balances and forecasts not included. Review-required rows that existing accounting includes remain labeled, not described as independently verified.
- Tests: synthetic accounting/period/account scope, card settlements/transfers, exclusions, privacy, review, truncation, empty/mixed/degraded/ambiguous rows, authorization and client spoofing. Source [2bdc6f3](https://github.com/asish312/FINORA-Living-World/commit/2bdc6f320e237d2dc7fe48819ba5128d337775d0); tests [21e5fd7](https://github.com/asish312/FINORA-Living-World/commit/21e5fd71cb7d52d709e9dbfafbcc41467299cef6).
- Remaining gate: validate actual sheet headers, malformed raw values (existing parser can normalize missing/invalid values), cross-scope ID integrity, live read latency and owner/session behavior. Single ledger read is not a cross-project consistency guarantee. Existing AI brief/ask/chart endpoints still accept client context; do not mark AI grounding complete. Next batch: integrate bounded server evidence into read-only AI paths with strict citation and scope checks, privacy and stale-context tests. Existing write actions remain unchanged and are not expanded.

### Phase 3A.4 — server-owned Gemini grounding, read-only batch

- `PFIS_MOBILE_GET_AI_BRIEF`, `PFIS_MOBILE_ASK_AI` and `PFIS_MOBILE_EXPLAIN_CHART` now share `runGroundedLedgerAi_`: owner/ticket authorization, strict period/view/account scope, one fresh ledger read, bounded evidence (up to 50 rows), fail closed for unavailable totals and invented/out-of-scope citations. No synthetic fallback citations or model-provided verification/confidence labels. Server brief caching removed; existing client brief cache still scoped by period/account/privacy/boot sequence.
- UI sends selectors and explicit question only; no client financial snapshot, chart numbers, prior assistant claims, or PFIS_Context text sent to Gemini. Chart scope and in-flight response checks include period, accounting mode, account, boot sequence and privacy. Distinguish AI interpretation from local loaded chart/fallback data. Exact chart aggregation, full multi-turn context, user priorities and forecasts are not yet grounded by this ledger-only contract; unsupported visuals use the existing local explanation. Income-hide mode blocks external AI entirely pending stronger privacy validation; visual masking is not a server privacy control. Model-generated edit proposals are suspended for this read-only stage, while existing manual mutation APIs and review workflows remain unchanged.
- Source commits [804b736](https://github.com/asish312/FINORA-Living-World/commit/804b73622209b0f3d1720b32fe6f2243fe2b70a3), [6972a34](https://github.com/asish312/FINORA-Living-World/commit/6972a3419cd7c58e97eea890d3d04a1fced521b0), [a618bc8](https://github.com/asish312/FINORA-Living-World/commit/a618bc86a7f15a89a40d7f824ee405985b3cc17a), [8a96b7f](https://github.com/asish312/FINORA-Living-World/commit/8a96b7f1976a0287ea6171ea71e6363ef99ea788); mocked provider tests [2f6d737](https://github.com/asish312/FINORA-Living-World/commit/2f6d7370ceb3526c1057091cfd8bc23fb458e9da). No changes to ingestion, workbook schema, calculations, dependencies or UI visual design. Deploy matching AIAdvisor.gs and Index.html with latest MobileDataService.gs.
- Next 3A.5: validate raw sheet header/value integrity, actual owner-authorized read and provider latency, stale cross-project ledger changes, numeric claim grounding (citation membership alone does not prove prose accuracy), privacy, and live device fallback; restore richer trusted context and supported forecast/chart metrics incrementally before expanding agentic capabilities. Production acceptance remains open.

### Phase 3 read-only intelligence source release — 2026-12-12

- [x] Strict intelligence-only raw ledger header, amount, date and duplicate-ID validation; standard ingestion and legacy UI reader semantics unchanged.
- [x] Rich server-owned fact catalog: selected-period accounting; top category, merchant and daily drivers; prior equivalent MTD/full-month comparison; bounded question-matched/recent/largest transaction evidence; review, negative-surplus, comparative-spending and projected buffer signals; actual saved priorities as user preferences only.
- [x] Existing forecast/runway calculations conditionally exposed for current period, all accounts, INR-only and sufficient Config/card reconciliation/commitments. Explicit forecast assumptions, 30-day low, operating buffer, upcoming events and milestone estimates. Hypothetical immediate/15-day/30-day purchase scenarios share fixed 30-day horizon and do not initiate payments.
- [x] Numeric fact placeholders rendered server-side; unknown keys, unreferenced digits/currency and out-of-scope citations rejected. AI may select only allowlisted read-only navigation. Bounded previous user questions restore same-scope intent continuity without prior AI claims. No model-generated edits or automatic writes.
- [x] Provider-independent `PFIS_MOBILE_GET_INTELLIGENCE` endpoint works with AI disabled; hide-income sessions receive restricted ledger evidence only. External AI remains blocked in hide-income mode. No extra sheet, dependency, trigger or schema change.
- [x] Synthetic test coverage: strict raw read, MTD comparison, numeric output rejection, forecast gating, hypothetical scenario arithmetic, scoped citations and privacy, allowed navigation, independent operation. [Latest successful web-app CI](https://github.com/asish312/FINORA-Living-World/actions/runs/48872386518). Forecast scenario tests mock the existing forecast builders; they do not establish actual workbook forecast accuracy.
- [x] Updated architecture and API/deployment boundaries in [docs/architecture.md](docs/architecture.md). Runtime commits: 2af49cf, d0c92f4, 9f928ad, 6c08203, 7ea1876; regression tests ffb376b and 4c239e2.
- [ ] Production acceptance: deploy matching MobileDataService.gs, AIAdvisor.gs, Index.html to staging; check real headers/raw values (including historic rows), actual owner authorization, forecasts against Config and cards, real Gemini placeholder compliance/latency/fallback, mobile and desktop. Numeric reference validation does not prove narrative accuracy; no atomic cross-project consistency or bank verification claimed. Existing phase 0/1 acceptance remains open.
- [ ] Remaining agentic extensions: fully grounded historical/portfolio/health-specific analyses and richer server-authorized tools as demonstrated by actual use; controlled prepared writes only after cross-project consistency and idempotency gates. Do not equate this read-only source release with all original Phase 3 capabilities or production sign-off. Freeze feature expansion until acceptance evidence.

### Documentation consolidation — 2026-12-12

- README, changelog, onboarding, deployment, mobile, privacy, operator and enrichment guides updated. Added [Release acceptance](docs/operations/release-acceptance.md). Historical screenshots retained and labelled. No runtime or tests changed. Independent Gemini review and staging remain open.

### Final source closure — 2026-12-12

- Feature development closed. Phase 4 is maintenance: system integrity, measured performance, self-diagnostics, intelligence evaluation, resilience and maintainability only as demonstrated issues warrant. Phase 5 (proactive insights, consent-based memory, multi-step investigation, human-approved prepared actions and financial learning) is an unscheduled future direction, not an active implementation phase.
- README now presents Outcome → Drivers → Position → Future → Action → Proof, while preserving the four life dimensions and v1.0.0. No decorative UI expansion or speculative refactoring.
- Targeted final hardening: literal spreadsheet write protection at ingestion/source/audit/archive/update boundaries (47fc3cf); owner-authorized, privacy-safe Gemini diagnostic (a91551d); named Effective Account extension rather than guessing AP column identity (529842f). New synthetic tests cover each. No spreadsheet migration or financial formula change.
- Remaining gates: actual formula-literal round-trip, all live workbook/owner/AI/device acceptance, and coordinated write safety. Keep AI-generated financial edits suspended. Do not confuse source closure with production certification; deploy only after [release acceptance](docs/operations/release-acceptance.md). Subsequent changes are issue-driven, regression-tested and recorded here.

### Owner-reported navigation delay & self-service acceptance — 2026-12-12

- Removed decorative navigation wait and ordinary tab entrance/stagger; retained chart/companion motion and explicit drill transitions. Last tab render timing is synchronous JS only, not full paint or backend latency. Actual performance needs measurement.
- Guide and Assistant share a 14-question six-chapter journey; choosing a question opens an editable draft and requires explicit Send. Forecast prerequisites and evidence limits visible. No AI writes, payments, schema or ingestion changes.
- Settings adds matching UI/AI server source markers and authenticated on-demand scoped ledger/forecast/configuration diagnostic. No Gemini connectivity test or financial values returned. Optional Script Properties FINORA_DEPLOYED_COMMIT and FINORA_DEPLOYED_AT are owner-recorded metadata, not independently verified; record actual commit SHA and ISO timestamp upon deployment. Retain v1.0.0.
- Owner screenshots showed legacy confidence/basis labels, inconsistent with latest server source. Verify new Settings marker, diagnostics, server-evidence responses, guide drafts, back/forward and rapid navigation in staging. CI and live acceptance remain open.

## Intelligent Simplicity — phase 1 (public experience)

- [x] Product-focused README with direct demo navigation and archived detailed reference.
- [x] Synthetic snapshot uses existing accounting builders; shared frontend compiled without modifying production runtime.
- [x] Demo-only adapter allows bootstrap and fictional transaction detail; other RPCs fail closed. No schema, ingestion, Shortcut or production changes.
- [ ] Verify new demo build/test workflow; enable GitHub Pages Actions source and confirm public deployment.
- [ ] Smoke-test every page on mobile and desktop, chart drill-down, search, masks, navigation and reset; capture real synthetic screenshots after verification.
- [ ] Separate future work: universal search, mobile layout hierarchy, refresh behavior and additional financial modules (explicit scope approval).

See [public demo documentation](docs/public-demo.md). The synthetic builder executed successfully against the current backend; public deployment and device acceptance are not yet verified.

## Intelligent Simplicity — owner-approved follow-on

- [x] Universal search, mobile header disclosure, Overview ordering, keyboard-aware palette and deferred hydration in source.
- [x] Read-only morning brief, financial ratios, recurring charge comparisons, reconstructed wealth attribution, manual XIRR/loan/after-tax/reward calculations, configured insurance commitments.
- [x] Regression assertions for search privacy, scope and calculator boundaries.
- [ ] CI and public demo deployment, mobile/laptop visual acceptance and owner staging.
- [ ] Persistent daily history, scheduled email, verified insurance/reward data and portfolio lot/market/tax integrations require explicit private data contracts. No new schema or trigger in this upgrade.

See [Intelligent Simplicity](docs/intelligent-simplicity.md).

## Gate 0 — Completed Fixes & Handoff Summary (2026-12-15)

**Baseline:** `main` @ `bde40da050359f17cfa4b3c699c78e13cd342b03` | **Contract:** `v1.0.0`  
**Modified files:** `src/transaction-engine/TransactionEngine.gs`, `src/mobile-app/MobileDataService.gs`, `src/mobile-app/AIAdvisor.gs`, `src/mobile-app/Index.html`, `tests/transaction-engine/ingestion-hardening.test.js`, `tests/mobile-app/VerificationSuite.gs`, `tests/mobile-app/companion.test.js`, `TODO.md`

### Fixed & Verified
- **Private workbook:** Gemini reports completing a batch of workbook maintenance operations. Exact rows and identifiers intentionally omitted. Owner must independently verify backup, authorized edits, formulas and accounting-period semantics in staging; repository checks do not verify private workbook changes.
- **Ingestion & AI (`TransactionEngine.gs`, `AIAdvisor.gs`):** Protected positive `refund` type from merchant `expense` overrides, cleared `'refund'` instrument strings, populated `Income Month` for all ingested rows, and added grounded read-only `hygiene.*` / `habits.*` / `context.ruleProposals` facts.
- **Backend & Tests (`MobileDataService.gs`, `VerificationSuite.gs`):** Fixed `hideIncome` `reconGap` leak & `totalIncoming` redaction, added `'merchant / obligation'` & `cVerif` bounds + duplicate EMI guard in `readConfigSheet_`, fixed `PFIS_MOBILE_UPSERT_RULE` width & `viewMode` in lazy Spend/Trends builders, fixed `classifyTransaction_` transfer negation, released `ScriptLock` before `buildIdempotentReplayResponse_`, expanded `computeFastBootstrapCacheKey_`, and aligned `VerificationSuite.gs:265`.
- **Frontend & Living World (`Index.html`):** Fixed `1024×768` KPI truncation, `360px` header `⋯` brand squeeze & `44×44px` touch targets, `1 fix` active pill contrast, Sankey mobile/desktop label clipping (`left`/`right` inward sink labels + dark pills), Money Map overlap, Daily Pulse legend overlap, 90-day pill badges, Stress Test `₹15k` `markLine`, and desktop toast position. Added MoneyMatter-style 3-tile Cash Flow Story Strip, staggered Cash Bridge cascade, `universalTransition` chart morphing, **Paycheck Decay (30d)**, and **Habitual Leak Detector** bubbles.

### Verification Results
- **Node v24.16.0 CI suites:** `TransactionEngine.gs` syntax PASS; ingestion `117/117` PASS; web app `16/16` PASS; `sync-workspace.cjs --check` PASS; demo build & test `1/1` PASS (`68` fictional txns, `6` periods).
- **Demo browser walk (`127.0.0.1:8123`):** `0` console/network errors, `0` horizontal overflows across `360–1440px`; all Gate 0 defects and new charts verified passing after rebuild.
- **NOT RUN (Next Owners):** Don's isolated Apps Script staging (`PFIS_VALIDATE`, `PFIS_RUN_ALL_PREFLIGHT_TESTS`, `runAllPfisVerificationTests`), live `GEMINI_API_KEY` check, and physical device acceptance before P1.


### Independent GitHub review (2026-12-15)
- Reviewed Gemini commit `376bdaf53ca741901e74987204c100a7e9b90950`; GitHub ingestion, web app and public demo workflows returned success. Local browser claims above are Gemini's report, not independently observed by ChatGPT.
- Corrected two new charts: actual dated gross-outflow steps across reporting scopes (refunds separately, no implied cash balance or padded future days), neutral merchant rhythm with gross purchases and evidence. Both fail closed on partial history, masked amounts, mixed/non-INR/unknown currency. Added compact allocation horizon to existing Sankey summary; recorded contributions and operating surplus are distinct and deficits extend past the income boundary. No new screen, dependency, API, trigger or schema.
- Tightened AI repeat-purchase labels, INR-only threshold, canonical purpose notes and unanimous unruled merchant categories. No new financial mutation authority. Added targeted regression cases.
- Removed private ledger references from current public handover; older Git history remains public. Owner should assess exposure, including earlier commits and any test fixtures, before considering an explicitly authorized history rewrite. Never force-push as routine maintenance.
- **Open accounting blocker:** Gemini's waterfall reconciliation gap is live balance minus a historical closing anchored to live balance, so later transactions can masquerade as variance and current-month zero is not independent reconciliation. Hide-income waterfall fields also need a full payload-level privacy review. Do not claim independent bank balance reconciliation; resolve in a separately tested server contract ticket. Income Month population for non-income rows, rule-sheet width, Config obligation parsing, cache invalidation, and reported private workbook edits require staging verification. Cross-project write safety remains unresolved.
- Independent local execution unavailable (container network cannot clone GitHub); new test execution status must be taken from GitHub Actions for this commit. Actual device, private workbook and live provider acceptance remain open. No Gate 0 sign-off or P1 expansion.

## Ecosystem Integration — Deferred Behind Gate 0 (2026-12-20)

**Role in YUTORI Ecosystem:** **FUEL** — financial transactions, reserves, and resources that sustain life (never the goal itself).  
**Constraint:** Do **not** begin until Gate 0 acceptance, the open waterfall reconciliation fix, and the `hideIncome` payload privacy review above are resolved. Zero changes to accounting, ledger, ingestion, or `v1.0.0` schema.

- [ ] **Owner-only redacted `Life Pulse` signal** (extending `YUTORI/universe/bridge/Code.gs`, strictly `WORLD_SYNC_EMAIL` owner only; gated closed under `hideIncome`):
  - Emit only `status: 'calm' | 'watch' | 'review'`, `reviewCount: number` (pending review queue count), and existing `reserveHitDates[]` (`SKY_win`).
  - **Never** emit rupee/currency amounts, account names, balances, merchants, or notes across apps.
- [ ] **Allowlisted read-only deep-link intents** from `YUTORI` (e.g., `?view=plan` or `?view=review` when clicking the quiet resource signal in `YUTORI` Today), strictly enforcing FINORA's own session auth and privacy masking.
- [ ] **Shared pure-procedural `universe/` visual sync:** Pull updated Galaxy Zoom-Out hub via `node scripts/universe.mjs --siblings --write` in `YUTORI`, keeping FINORA's existing `Financial Atmosphere`, `Living Financial Horizon`, and `Money River` Sankey streams intact.
- [ ] **Future proactive Gemini:** Remain strictly read-only/grounded and approval-gated per Phase 3A rules — no autonomous payments or unapproved ledger writes.

---

## Creative Visual Layer — Production-Safe Implementation (2026-12-15)

**Base commit:** `main` @ `39060d361eacf59c53fa87b8ff577f71a1640897`  
**Modified files:** `src/mobile-app/Index.html`, `tests/mobile-app/companion.test.js`, `TODO.md`  
**Invariants preserved:** No workbook schema, financial calculation, ingestion contract, or production write-path changes; existing Sankey chart keys and 7 `workspaceAnalyticsGroups` unchanged.

### Implemented
- **Financial Atmosphere (`computeFinancialAtmosphereState`, `ensureFinancialAtmosphereLayer`, `applyFinancialAtmosphereState`, `syncFinancialAtmosphere`):** Data-driven ambient backdrop (`unknown | risk | watch | healthy | calm`) prioritizing privacy/partial-history safety, forecast shortfall/runway/surplus risk, reconciliation/spend stress, and healthy surplus; attenuated in light theme and frozen when `prefers-reduced-motion` or `liveMotion=false`.
- **Living Financial Horizon (`initFinancialHorizon`, `syncFinancialHorizon`, `destroyFinancialHorizon`):** Subtle curved lower atmospheric rim responding to `data-atmosphere` and rhythm phase (`morning | afternoon | evening | night`), visible only on Overview and Analytics `Cash flow` and hidden on dense Ledger/other tabs and open modal overlays.
- **Living Money Streams (`syncMoneyRiverFlowState`, `renderMoneyRiverParticles`, `setMoneyRiverHoverState`):** Deepened Money River overlay with value-scaled flow particles, gentle pulse on important/active nodes, and node/edge hover path-isolation (brightening connected streams + path-local particles while suppressing unrelated streams) cleanly integrated beneath the `Allocation horizon` strip.

### Verification Results
- `node scripts/sync-workspace.cjs --check`: PASS
- `node tests/mobile-app/companion.test.js`: PASS (including `testLivingCreativeLayers`)
- `node --test tests/transaction-engine/*.test.js`: 117/117 PASS
- `node --test tests/demo/*.test.cjs`: 1/1 PASS
- `node scripts/build-demo.cjs`: PASS
- **Demo browser walk (`http://127.0.0.1:8123/`):** Desktop (`1440×900`) and Mobile (`390×844`) PASS with 0 console errors and 0 horizontal overflow across Overview, Privacy toggle (`unknown` gating), Analytics `Cash flow` (Allocation Horizon + Sankey hover), `Transactions` (Horizon hidden), and Light theme attenuation.
