# Libre Terminal statements: what BDOBB matches, and how that was established

Date: 2026-11-30. Follows `2026-11-28-libre-statement-pivot-design.md`.

## Method

Libre Terminal is AGPL-3.0-or-later and none of its code is an input here. Its
statement features were listed from two places only:

- its public README, which says statements "switch between reported values,
  common size (percent of revenue or of total assets), and year-over-year
  change";
- the running application (release 1.1.0), driven through its own web page
  for `AAPL`: the Company dashboard's Financials tab, each control pressed and
  the visible text read back.

`terminal/static/statements.js` and its tests were not opened for this. Every
calculation below was written from BDOBB's own row model
(`src/lib/statementRows.ts`) and its own vocabulary
(`src/lib/statementModel/vocabulary.ts`), and BDOBB's wording, labels,
sections and layout are its own.

## Feature by feature

| What Libre's statement card does | BDOBB |
|---|---|
| Income statement, balance sheet and cash flow for one symbol | The same three routes, as widgets of a Libre connection |
| Switch source between Yahoo Finance and the SEC | Libre's backend declares one statement widget per provider; add the one wanted, or both side by side |
| Annual or quarterly | The card's Period parameter, with fiscal labels worked out from each company's year end |
| Limit the number of periods | The card's Limit parameter |
| Lines down, periods across, newest first | Statement view |
| Sections, with totals in bold | Statement view, from BDOBB's vocabulary; sections also collapse |
| Figures in millions, negatives in brackets, a caption naming the unit | Each cell uses the table's own number format, which abbreviates and carries its suffix. Different presentation, same information |
| Per cent of revenue (income), per cent of total assets (balance) | **Added here**: the share reading |
| Year-over-year change, with no figure across a sign change | **Added here**: the change reading. A quarter is set against the same quarter a year earlier |
| Filter the lines by name | **Added here**: Filter lines |
| Download the statement | CSV, JSON and XLSX export of the Statement |
| A foot naming the source and counting lines and periods | The card header names the source; the filter reports its count. No period count |

## Where BDOBB differs on purpose or goes further

- Several companies on one card, each with its own fiscal labels, and a
  layout with companies side by side.
- A Statement template bound from the card's columns, readable in the pivot.
- An offer to hide lines that repeat another line's figures.

## Not matched

- **Line names.** Libre shows hand-written short names. BDOBB shows each
  field's name in title case, or the widget's own header where it declares
  one. Copying Libre's names is not an option; writing BDOBB's own is open.
- **Indentation** of a line under its subtotal. BDOBB's sections are flat.
- **The readings are not saved** with the card and do not reach an export.
- **A template Statement has no change reading**: its columns are not rows, so
  it carries no year-earlier column. It does have the share reading.
