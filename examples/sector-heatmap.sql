-- Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
-- Daily yfinance prices, including December 2024 for the January baseline.
WITH daily AS (
  SELECT symbol, CAST("date" AS DATE) AS day_key,
         CAST(adjusted_close AS DOUBLE) AS px
  FROM prices
), month_ends AS (
  SELECT symbol, year(day_key) AS yr, month(day_key) AS mo, px
  FROM daily
  WHERE day_key IS NOT NULL
  QUALIFY row_number() OVER (
    PARTITION BY symbol, year(day_key), month(day_key) ORDER BY day_key DESC
  ) = 1
), returns AS (
  SELECT a.symbol, a.yr, a.mo,
         round(100 * (a.px / nullif(b.px, 0) - 1), 2) AS pct
  FROM month_ends a
  LEFT JOIN month_ends b ON a.symbol = b.symbol
    AND a.yr * 12 + a.mo = b.yr * 12 + b.mo + 1
)
SELECT yr AS "Year", CASE
         WHEN symbol = 'XLB' THEN 'Materials'
         WHEN symbol = 'XLC' THEN 'Communication services'
         WHEN symbol = 'XLE' THEN 'Energy'
         WHEN symbol = 'XLF' THEN 'Financials'
         WHEN symbol = 'XLI' THEN 'Industrials'
         WHEN symbol = 'XLK' THEN 'Technology'
         WHEN symbol = 'XLP' THEN 'Consumer staples'
         WHEN symbol = 'XLRE' THEN 'Real estate'
         WHEN symbol = 'XLU' THEN 'Utilities'
         WHEN symbol = 'XLV' THEN 'Health care'
         WHEN symbol = 'XLY' THEN 'Consumer discretionary'
         ELSE symbol END AS "Sector",
       max(pct) FILTER (WHERE mo = 1) AS "Jan",
       max(pct) FILTER (WHERE mo = 2) AS "Feb",
       max(pct) FILTER (WHERE mo = 3) AS "Mar",
       max(pct) FILTER (WHERE mo = 4) AS "Apr",
       max(pct) FILTER (WHERE mo = 5) AS "May",
       max(pct) FILTER (WHERE mo = 6) AS "Jun",
       max(pct) FILTER (WHERE mo = 7) AS "Jul",
       max(pct) FILTER (WHERE mo = 8) AS "Aug",
       max(pct) FILTER (WHERE mo = 9) AS "Sep",
       max(pct) FILTER (WHERE mo = 10) AS "Oct",
       max(pct) FILTER (WHERE mo = 11) AS "Nov",
       max(pct) FILTER (WHERE mo = 12) AS "Dec"
FROM returns
GROUP BY yr, symbol
ORDER BY "Year", "Sector"
