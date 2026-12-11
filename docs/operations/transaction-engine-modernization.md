# FINORA — Transaction Engine Modernization (Phase 1)

Status: historical implementation backlog and deferred engineering reference. The current execution status and remaining acceptance gates are maintained in [TODO.md](../../TODO.md). Release, schema and parser identifiers stay v1.0.0. Older findings below describe the state at the time of discovery and are superseded where the consolidated release or TODO records a fix.
Scope: ingestion Apps Script only. Web app modernization follows successful ingestion acceptance. Keep the existing iOS Shortcut actions, 12-field format (legacy 10 accepted), request and response keys, nextAction values, timestamp precision, accounting and review semantics. A credential configuration change is unavoidable only if the current client sends none. No workbook schema change is required for this phase; Gemini may inspect and repair data separately, never replace the deterministic engine.

## Prioritized checklist

### P0 — security and compatibility (do first)

- [x] Guard the router's authentication-failure path: rejected/failed auth must not call the private workbook diagnostic writer. Preserve authenticated runtime-error diagnostics. Add executable Node mock regression cases. This is source-level work, not a deployed fix.
- [ ] Inventory actual deployment access, token usage for ingest AND update, legacy flag and all API consumers; run read-only schema check. Never print actual credentials. Back up production script version and workbook before rollout.
- [ ] Configure a random 256-bit secret in Script Properties WEB_APP_SECRET; retain existing JSON token. Verify both SMS and email Shortcut paths and update calls on a staging deployment. If credential absent, add only the token field to existing HTTP calls; no workflow redesign. Revoke/rotate if previously shared. Remove the obsolete PFIS_ALLOW_UNAUTHENTICATED property after successful smoke test. Source-level bypass removal is implemented; live configuration and deployment remain pending. Existing health/ping behavior is preserved (no workbook access; configured secret still requires a token). Keep compatible response keys and error codes.
- [x] Remove the external financial request authentication bypass at source level and reject non-string tokens. Preserve configured string token and editor/preflight compatibility. Mock tests cover both HTTP entry points and authenticated ingest/update routing; real staging smoke tests remain required.
- [ ] Add configurable request-size bounds, strict primitive types and explicit action allowlists before workbook access. Preserve valid legacy inputs, review flag semantics, error receipt and response fields. Separate auth failures from operational errors. Do not log secrets, raw payloads or account identifiers in Cloud Logging; minimize caller-controlled error text and request IDs. Inspect URL/query token exposure; prefer existing JSON POST for sensitive reads, retain GET clients during migration. ContentService responses carry application error codes; don't assume custom HTTP statuses are available.
- [ ] Prevent spreadsheet formula injection for untrusted text at ALL write boundaries (source, transaction, change, archive and failure paths). Use verified literal storage / RAW write semantics for text fields, preserve exact evidence on readback and hash, numbers/dates/booleans and existing formulas. Test leading '=' and spreadsheet/export metacharacters; do not blindly alter originalText or signed amount.
- [ ] Introduce optional client registry in Script Properties: client identity, token digest, allowed actions, enabled/disabled, rotation. Resolve principal from authenticated credential (never a caller-supplied email or actor); default Shortcut permissions ingest/update only after identifying other consumers. Limit updates to existing permitted fields. Administrative operations and evidence reads require separate scope; maintain backward-compatible WEB_APP_SECRET until clients migrate. No real emails, tokens or spreadsheet IDs in source. PFIS_ALLOWED_EMAILS is optional for separately authenticated Google admin requests ONLY; deny when verified identity is unavailable; never use effective execution owner or a JSON email as authentication. Single owner/private workbook model remains; multi-user tenancy not implied.
- [ ] Run negative tests: no token, bad token, disabled client, wrong action/scope, spoofed email/actor, oversize or malformed body, token leakage, formula text, GET mutation attempt. Unauthorized attempts must cause zero workbook access, no lock and no financial log mutation.

### P1 — characterization, concurrency and recovery

- [ ] Establish baseline with PFIS_VALIDATE(), PFIS_RUN_ALL_PREFLIGHT_TESTS() and PFIS_PERF_LOG. Use synthetic 1k/10k/50k transaction/source datasets for scaling. Record p50/p95 execution and lock wait, read/write counts, replay/reconcile/insert outcomes; do not claim speed gains without measurement.
- [ ] Add CI Node syntax and pure-logic regression tests using synthetic fixtures and Apps Script adapters/mocks; retain real Apps Script preflight for Sheets behavior. Gate each change on the existing suite. Preserve cross-channel matching, same-channel exact replay versus near-time distinct purchases, card payment matching, failed parse retries, source conflicts, timestamp fallback, salary rules, month offsets, optional headers, safe row reuse and audit/archive behavior.
- [ ] Keep all ingestion mutations and authenticated failure diagnostics under the same engine script lock; avoid diagnostic writes outside the locked section. Ensure flush before release when needed, with bounded lock waits, clear BUSY result and retry of original payload. Never hold a lock during network/model work. A different Apps Script project's lock does not coordinate; document remaining mobile/direct-sheet writer race and resolve canonical write gateway in the subsequent web app phase. Never claim full cross-project atomicity now.
- [ ] Fault-injection cases after source PROCESSING write, transaction insert, auxiliary writes, audit write and finalization; retry must converge on one canonical event and preserve evidence. Do not replace existing journal/recovery mechanism. Inspect recovery of missing auxiliary cells after a partial insert. No destructive repair or automatic ambiguous duplicate archive.
- [ ] Verify actor and request correlation from authenticated identity while preserving source/request IDs; keep original source evidence private. Avoid changing historical rows.

### P2 — modularize without behavior change

- [ ] Separate cohesive source files in the SAME transaction-engine Apps Script project; no imports or runtime project split. Preserve public function names and PFIS global names, use a single declaration per symbol, guard top-level initialization order (constant dependencies in one schema/config file or explicit lazy initialization).
- [ ] Move functions incrementally, one concern per commit; compare pre/post test outputs before optimizing. Suggested flat bundle:
  - EngineConfig.gs — constants, schema, Script Properties and request context
  - HttpGateway.gs — doGet/doPost, routing, authentication/authorization, response envelope
  - IngestionService.gs — ingest, replay, recovery, source state transitions
  - Parser.gs — transaction contract, dates, amount, raw evidence normalization
  - Reconciliation.gs — matching, card payments, duplicate/conflict detection
  - Classification.gs — Rules/Config/Categories, purpose/calendar resolution
  - LedgerRepository.gs — sheet access, row allocation, indexes, ID allocation, literal writes
  - LedgerMutations.gs — updates, reclassification, review, archive and approved purpose application
  - AuditAndDiagnostics.gs — audit events, safe errors, performance instrumentation
  - ReadApi.gs — existing analytics/read endpoints
  - Receipt.gs — displayText, nextAction and transaction responses
  - Utilities.gs — small pure shared helpers
- [ ] Maintain deployable manifest/file list and update deployment docs. Verify flat Apps Script filenames and that old monolith is not deployed alongside moved definitions. Consider clasp only if it simplifies manual deployment; keep project ID/credentials private. No additional runtime dependencies or paid services.

### P3 — optimize actual bottlenecks (after parity)

- [ ] pfisGetSourceCache/pfisFindSourceByHash: build request-scoped hash+channel and transaction indexes; preserve reverse-order selection/status filters. Avoid rebuilding all rows after each mutation by patching in-memory indexes only after successful writes; on uncertainty invalidate and reread.
- [ ] pfisReadTransactions/pfisFindTransactionRow/pfisGenerateTransactionId: share request-scoped ID/row map and max sequence snapshot, maintain under lock. Preserve existing ID format, sequence property, collision detection and test override. Do not assume external editors cannot change row positions.
- [ ] pfisGetNextAvailableRow: read narrow key column first, inspect candidate blank rows' full values/formulas before reuse; preserve FALSE-only checkbox exceptions and partial-row protections. Benchmark against full-range scanning; never overwrite formulas. Retain safe append fallback.
- [ ] pfisAppendChangeOnce/Internal/Batch: use a request-scoped audit-ID index and existing batched writes where safe; verify deterministic audit IDs and partial failure recovery.
- [ ] Read Rules/Config/Categories once per execution (already cached in current code); optimize sheet access, schema/header and optional column lookups without trusting stale schema across requests. Use in-memory narrow candidate maps for bank/amount/date/ref with full semantic matching and unbounded exact replay coverage. Never introduce a hard recent-window cutoff for deduplication or late evidence.
- [ ] Reuse response data when verified committed state is equivalent; retain rereads when recovery/reconciliation needs them. Batch contiguous writes only if formula cells remain untouched. Avoid a persistent index sheet or cache service until benchmark proves necessity; caches are acceleration, not ledger authority.
- [ ] Acceptance: no accounting/response drift on same fixtures; lower sheet calls and measurable p95 improvement on synthetic large datasets, no new review/duplicate errors. Set numerical latency targets after baseline; record trade-offs.

### P4 — operational resilience (only after core stability)

- [ ] Add admin-only diagnostics: last successful ingestion, schema status, stale PROCESSING states, orphan links, parser failures, latency and lock contention. Reuse Source/Change Log; no new tab unless necessary and explicitly approved.
- [ ] Optional single time-driven health/recovery job, disabled by default, only if it removes real manual effort. Idempotent install/uninstall; bounded batches and safe retry from retained evidence when parser inputs available. Never fabricate missing fields or auto-resolve uncertain duplicates. No Gmail ingestion, Calendar, AI automation or additional triggers in this phase.
- [ ] Prepare deployment runbook: staging workbook, source snapshot, preflight, authenticated SMS/email/update smoke tests, replay verification, controlled production deployment and previous version rollback. Do not change live settings via GitHub commits.

## Code findings / evidence

- TransactionEngine.gs is about 6.3k lines, with existing deterministic replay and recovery, request caches, fixed schema, locks and performance instrumentation.
- pfisAuthorize requires WEB_APP_SECRET for external financial requests; the old PFIS_ALLOW_UNAUTHENTICATED bypass has been removed at source level, with non-string credentials rejected. Prior router catch sent authorization failures through pfisLogUnhandledRequestError; the first patch isolated that path. Production configuration and deployment remain owner-controlled.
- Historical finding (locking fixed in consolidated release): pfisLogUnhandledRequestError could append raw evidence and Change Log records after the write lock was released. The router now holds the write lock through authorized write diagnostics and flushes before release. Diagnostic redaction remains a separate concern.
- pfisGetSourceCache reads entire Source Log; pfisFindSourceByHash scans cached rows; pfisReadTransactions loads whole ledger. Repeated full-column ID lookups, sequence scans and full values+formulas row allocation are concrete optimization candidates, not measured performance defects.
- Google Sheets setValues interprets leading '=' as formulas; inspect all text writes and preserve literal evidence.
- Existing PreflightTests.gs is substantial and uses a synthetic workbook; do not discard it. Runtime trigger/deployment configuration and private workbook are not visible in the repository.

## References

- https://developers.google.com/apps-script/reference/base/session
- https://developers.google.com/apps-script/guides/web
- https://developers.google.com/apps-script/reference/spreadsheet/range
- https://developers.google.com/apps-script/guides/support/best-practices
- https://developers.google.com/apps-script/reference/lock/lock

## Explicitly deferred

Web app UI, Sankey and calendars, Gemini workbook maintenance, new data-source tabs, agentic enrichment, Gmail polling, AppSheet and other integrations. No automatic financial actions or direct AI ledger changes. Do not add infrastructure simply for modularity. Move to web app only after ingestion passes the acceptance checklist.


## Consolidated safe ingestion release checkpoint

Implemented in source (requires staging and production preflight):
- Mandatory existing token authentication and rejected-auth isolation.
- SBI date-only opposite-channel matching using corroborated raw purchase evidence; preserve ambiguous cases.
- Source-visible numeric card purchase suffix precedence using existing Config scorer; preserve conditional rules.
- Strict JSON types for source input, while retaining supported parser formats and Source Log failure routing.
- Hold write lock during authenticated failure diagnostics and flush before release; read and lock-acquisition failures do not write financial logs.
- Prevent precise-time cross-channel matching when references conflict.
- Reconstruct monthly sequence above active and archived transaction IDs when archive ID header matches.
- Dense-sheet allocation fast path reads only ID column; gaps retain full formula/partial-row checks.
- Automated mocked regression suites and dependency-free GitHub Actions gate.

Deferred deliberately: historical parser repair requires redacted failing payloads; merchant enrichment remains Rules-driven; auto-pairing internal transfers needs verified ownership and matched real evidence, and must preserve both legs. No new DLQ, schema, trigger, persistent index or separate deployment. Full module split, comprehensive literal-text write migration, cross-project write coordination and further performance changes require staging evidence. Do not describe these as completed. Existing PreflightTests.gs still must pass in Apps Script; GitHub tests do not simulate actual Sheets behavior. No live workbook edits or deployments from repository commits.
