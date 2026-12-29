# FINORA — DESIGN.md

Design system inspired by **Stripe** (tabular financial clarity, calm executive precision, generous whitespace) and **Linear** (crisp `1px` hairlines, quiet slate obsidian dark mode, keyboard-first velocity), aligned with the shared YUTORI Universe tokens.

## 1. Visual Theme & Atmosphere
- **Role:** FUEL — canonical financial ledger, cash-flow journey, reconciliation, and trustworthy automation.
- **Mood:** Quiet private-bank instrument panel. Precision beats spectacle; decoration never competes with numbers.
- **Zero-dependency rule:** Pure CSS, SVG, ECharts (existing), and lightweight Canvas 2D inside Apps Script `HtmlService` and the offline static demo.

## 2. Color Palette & Roles
- **Surfaces:** Deep obsidian slate with delicate `1px` hairline borders (`rgba(255,255,255,0.08)`), subtle top-edge sheen, and restrained blur.
- **Semantic Financial Meaning Only:**
  - Income / Reconciled / Healthy: Mint / Teal
  - Warning / Needs Confirmation / Pace Watch: Warm Amber
  - Outflow / Conflict / Urgent: Coral / Rose
  - Neutral Structure / Passive Logs: Muted Slate / Sky
- **Rule:** Never decorate ordinary buttons or background cards with rainbow hues unrelated to financial state.

## 3. Typography & Numeric Precision
- **Display:** `Space Grotesk` for crisp section titles with tight tracking (`-0.02em`).
- **Body & Controls:** `Inter` with clear contrast and compact hierarchy.
- **All Financial Numbers:** Strict `font-variant-numeric: tabular-nums lining-nums` across KPI cards, tables, pills, charts, and tooltips so decimal points and ₹ columns align vertically.

## 4. Interaction, Performance & Motion
- **Real-Conflict Data Health:** Surface only genuine unresolved conflicts and open `AI Action Queue` items; keep rejected/archived records passively in searchable **Audit Logs**.
- **Scroll Choreography:** Smooth subtle card-settle transitions via native CSS `@supports (animation-timeline: view())`—zero heavy JS scroll listeners, fully disabled under `prefers-reduced-motion` and Calm Static Mode (`data-live-motion="false"`).
- **Performance Discipline:** Narrow single-row sheet lookups (`findTxnRowById_`), `O(1)` `Change Log` appends, batched writes, and `receiptOnly: true` fast mutations before async bootstrap reconciliation.
