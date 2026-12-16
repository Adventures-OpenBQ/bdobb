"""Patch only the pinned Yahoo split calendar fetcher."""
from hashlib import sha256
from pathlib import Path
from sysconfig import get_path

ORIGINAL = "db68252a0306225342ddb52b2127c3bc129e9492ec086d7cb91020b83c07aed5"
UPDATED = "df35823a6e0d5e294c7e9b0e1b761f0ef0a28cb1484a58c708ff4ccb31d7ba71"


def apply(site):
    target = site / "openbb_yfinance/models/calendar_splits.py"
    if target.is_symlink() or sha256(target.read_bytes()).hexdigest() != ORIGINAL:
        raise ValueError("Unexpected Yahoo splits provider")
    source = target.read_text().replace(
        "from typing import Any", "from math import isfinite\nfrom typing import Any"
    ).replace(
        "    symbol: str | None",
        '''    numerator: float | None = Field(description="Numerator of the stock split.")
    denominator: float | None = Field(description="Denominator of the stock split.")
    symbol: str | None''',
    ).replace(
        '''        df = Calendars(start=query.start_date, end=query.end_date).get_splits_calendar()
        if df is None or df.empty:
            raise EmptyDataError()
        return df.to_dict("records")''',
        '''        calendar = Calendars(start=query.start_date, end=query.end_date)
        rows = []
        pages = []
        # Yahoo defaults to 12 and caps each response at 100. Never publish
        # a plausible partial calendar if paging stalls or exceeds the budget.
        for offset in range(0, 2001, 100):
            df = calendar.get_splits_calendar(limit=100, offset=offset)
            if df is None:
                raise ValueError("Missing Yahoo splits page")
            if df.empty:
                break
            if offset >= 2000:
                raise ValueError("Too many split events. Narrow the date range.")
            if any(df.equals(page) for page in pages):
                raise ValueError("Repeated Yahoo splits page")
            pages.append(df)
            if df.index.name == "Symbol" and "Symbol" not in df.columns:
                df = df.reset_index()
            rows.extend(df.to_dict("records"))
            if len(df) < 100:
                break
        if not rows:
            raise EmptyDataError()
        return rows''',
    ).replace(
        "            results.append(",
        """            numerator, denominator = float(numerator), float(denominator)
            if not all(isfinite(term) and term > 0 for term in (numerator, denominator)):
                numerator = denominator = None
            results.append(""",
    ).replace('"numerator": float(numerator)', '"numerator": numerator').replace(
        '"denominator": float(denominator)', '"denominator": denominator'
    )
    if sha256(source.encode()).hexdigest() != UPDATED:
        raise ValueError("Unexpected Yahoo splits patch")
    target.write_text(source)


if __name__ == "__main__":
    apply(Path(get_path("purelib")))
