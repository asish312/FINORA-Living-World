# Executive Dashboard Specification

This document describes the dashboard's structural contracts. Cell locations may change only with a deliberate workbook migration and a matching documentation update.

## Layout principles

Place the primary KPI summary first, followed by an Account Balances and Liquidity layer, then cash-flow and analytical sections. This keeps point-in-time positions distinct from period activity.

## Liquidity cards

The workbook dashboard groups account views into primary deposit account, secondary deposit/wealth position, wallet positions and credit-card obligations. Values must be formula-driven from the configured reporting matrix and reconciliation log. Never hard-code balances.

## Credit-card obligations

Use the canonical card-reconciliation snapshot range. Do not sum both a verified snapshot section and a parallel LIVE section if they represent the same card spend. Label the value as a liability/obligation, not cash.

## Relationship to cash flow

Liquidity is a balance snapshot. Cash flow is a period measure. Neither substitutes for the other. See [Accounting Model](accounting-model.md).

## Maintenance rules

- Preserve existing charts and analytical sections when editing unrelated dashboard areas.
- Keep Sankey and other meaningful analytical visualisations available and readable.
- Use documented formulas/helper ranges rather than pasted values.
- Prefer dynamic or bounded ranges that expand safely with the ledger.
- Show a no-data state when evidence is absent; never fabricate a series.
- Verify calculations in Google Sheets rather than relying only on XLSX cached values.
