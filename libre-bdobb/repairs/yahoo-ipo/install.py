"""Patch only the pinned Yahoo IPO calendar fetcher."""
from hashlib import sha256
from pathlib import Path
from sysconfig import get_path

ORIGINAL = "e62854e3981754dd68966d15f02b9f523b0fb2555bf99d4578806056b0ad60bb"
UPDATED = "8e0a2b17d46e8fd754e4062210807a00909f15e21f372dcfa3fbbaff8d01f91d"


def apply(site):
    target = site / "openbb_yfinance/models/calendar_ipo.py"
    if target.is_symlink() or sha256(target.read_bytes()).hexdigest() != ORIGINAL:
        raise ValueError("Unexpected Yahoo IPO provider")
    source = target.read_text().replace(
        '        df = Calendars(',
        '''        ticker = (query.symbol or "").strip().upper()
        calendar = Calendars
        if ticker:
            from yfinance.calendars import CalendarQuery

            # Preserve Yahoo's date alternatives and apply the ticker before the row cap.
            class SymbolCalendar(Calendars):
                def _get_data(self, calendar_type, query, **options):
                    match = CalendarQuery("eq", ["ticker", ticker])
                    return super()._get_data(
                        calendar_type=calendar_type,
                        query=CalendarQuery("and", [query, match]),
                        **options,
                    )

            calendar = SymbolCalendar
        df = calendar(''',
    ).replace(
        ').get_ipo_info_calendar()',
        ').get_ipo_info_calendar(limit=min(100, max(1, query.limit or 100)))',
    ).replace(
        '        return df.to_dict("records")',
        '''        if df.index.name == "Symbol" and "Symbol" not in df.columns:
            df = df.reset_index()
        if ticker:
            if "Symbol" not in df.columns:
                raise EmptyDataError()
            df = df[df["Symbol"].astype("string").str.upper() == ticker]
            if df.empty:
                raise EmptyDataError()
        return df.to_dict("records")''',
    )
    if sha256(source.encode()).hexdigest() != UPDATED:
        raise ValueError("Unexpected Yahoo IPO patch")
    target.write_text(source)


if __name__ == "__main__":
    apply(Path(get_path("purelib")))
