# Derived from Libre Terminal and the BDOBB fiscal report adaptation.
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Resolve adapter report selections using the pinned Libre issuer model."""
import calendar
import datetime as dt
import re


class ReportUnavailable(Exception):
    pass


def _statement_quarters(C, sym):
    """SEC fiscal labels keyed by the period's end month (also the precision of Nasdaq's report calendar)."""
    rows = C.cached(("release_statement_quarters", sym), 900, lambda: C.api(
        C.V5, "equity/fundamental/income", provider="sec", symbol=sym, period="quarterly", limit=20))
    quarters = {}
    for row in rows or []:
        end = C._iso_date(row.get("period_ending"))
        quarter = str(row.get("fiscal_period") or "")
        year = str(row.get("fiscal_year") or "")
        if end and re.fullmatch(r"Q[1-4]", quarter) and re.fullmatch(r"[0-9]{4}", year):
            period = (dt.date.fromisoformat(end), int(year), int(quarter[1]))
            if end[:7] in quarters and quarters[end[:7]] != period:
                raise C.CompositeError(f"Conflicting fiscal statement periods for {sym}.", kind="not_covered")
            quarters[end[:7]] = period
    return quarters


def _current_quarter(C, quarters, today):
    """Use filed ends where available. Project only unambiguous intervals on week-based calendars."""
    known = sorted(quarters.values())
    for end, year, quarter in known:
        if end >= today and (end - today).days < 98:
            return year, quarter
    if not known or known[-1][0] >= today:
        return None
    end, year, quarter = known[-1]
    month_ends = len(known) >= 4 and all(d.day == calendar.monthrange(d.year, d.month)[1] for d, _, _ in known[-4:])
    for step in (1, 2):
        if month_ends:
            month = C.minus_months(end, -3 * step)
            earliest = latest = month.replace(day=calendar.monthrange(month.year, month.month)[1])
        else:
            # A 52/53-week issuer can add a week. Avoid assigning a quarter in the ambiguous interval.
            earliest = end + dt.timedelta(weeks=13 * step)
            latest = earliest + dt.timedelta(weeks=1)
        if today <= earliest:
            index = quarter - 1 + step
            return year + index // 4, index % 4 + 1
        if today <= latest:
            break
    return None


def _relative_release(C, sym, dates, report, quarters, today):
    current = _current_quarter(C, quarters, today)
    if current is None:
        raise C.CompositeError(f"Cannot establish the current fiscal quarter for {sym}.", kind="not_covered")
    year, quarter = current
    offset = int(report[2:])
    annual = report.startswith("FY")
    if annual:
        year += offset
    else:
        shift, index = divmod(quarter - 1 + offset, 4)
        year, quarter = year + shift, index + 1
    targets = {month for month, (_, fy, fq) in quarters.items()
               if (fy == year if annual else (fy, fq) == (year, quarter))}
    for date in sorted(dates, reverse=True):
        if not targets or date[:7] < min(targets):
            break
        period = C._report_info(sym, date).get("period")
        if period in targets and C._earnings_release(sym, date):
            return date
        if period not in quarters and C._earnings_release(sym, date):
            raise C.CompositeError(f"Cannot verify the fiscal period of the {date} release for {sym}.", kind="not_covered")
    label = f"FY{year}" if annual else f"Q{quarter} FY{year}"
    raise C.CompositeError(f"No verified earnings release for {sym} covering {label}.", kind="not_covered")


def select_report(symbol, report, options):
    import composite as C

    sym = (C._syms(symbol, 1) or [""])[0]
    relative = report in ("FY0", "FY-1", "FQ0", "FQ-1", "FQ-4")
    if report and not relative and not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", report):
        raise ValueError("Choose a listed filing date or fiscal period.")
    dates = {item["value"] for item in options if isinstance(item, dict)
             and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", str(item.get("value") or ""))}
    try:
        try:
            periods = _statement_quarters(C, sym)
        except C.CompositeError:
            if relative:
                raise
            periods = {}
        date = _relative_release(C, sym, dates, report, periods, C._today()) if relative else report or max(dates, default=None)
        if not date or date not in dates:
            raise ReportUnavailable(f"No verified earnings release for {sym} on {date or 'the selected date'}.")
        period = periods.get(C._report_info(sym, date).get("period"))
        label = f"Q{period[2]} FY{period[1]}" if period else "Fiscal quarter unavailable"
        filing = C._earnings_release(sym, date) or {}
        if filing.get("date"):
            label += f" · Filed {filing['date']}"
        return date, label
    except C.CompositeError as exc:
        if exc.kind == "not_covered":
            raise ReportUnavailable(str(exc)) from exc
        raise OSError("Libre could not retrieve the issuer report.") from exc
