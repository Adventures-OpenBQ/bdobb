"""Patch only the pinned Yahoo IPO calendar fetcher."""
from hashlib import sha256
from pathlib import Path
from sysconfig import get_path

ORIGINAL = "e62854e3981754dd68966d15f02b9f523b0fb2555bf99d4578806056b0ad60bb"
UPDATED = "5861ecfbc309090ecc3df92533d6f000502295a07504ecc7e8d5cbd37a899a3e"


def apply(site):
    target = site / "openbb_yfinance/models/calendar_ipo.py"
    if target.is_symlink() or sha256(target.read_bytes()).hexdigest() != ORIGINAL:
        raise ValueError("Unexpected Yahoo IPO provider")
    source = target.read_text().replace(
        ').get_ipo_info_calendar()',
        ').get_ipo_info_calendar(limit=min(100, max(1, query.limit or 100)))',
    ).replace(
        '        return df.to_dict("records")',
        '''        if df.index.name == "Symbol" and "Symbol" not in df.columns:
            df = df.reset_index()
        return df.to_dict("records")''',
    )
    if sha256(source.encode()).hexdigest() != UPDATED:
        raise ValueError("Unexpected Yahoo IPO patch")
    target.write_text(source)


if __name__ == "__main__":
    apply(Path(get_path("purelib")))
