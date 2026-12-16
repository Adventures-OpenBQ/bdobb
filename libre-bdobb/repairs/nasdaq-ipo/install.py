"""Apply the card filters to the pinned Nasdaq monthly IPO response."""
from hashlib import sha256
from sysconfig import get_path
from pathlib import Path

ORIGINAL = "b4ea625e34f7bce97e2820e1342005c4e44e5b46844a2a0c1b67ab14e3a0cca6"
UPDATED = "46203bf374ddbdffed7eb9ea48bb7f763843f1bc0906570ddaf1c7f4228d0c91"


def project(source):
    return source.replace(
        "        return NasdaqCalendarIpoQueryParams(**params)",
        """        query = NasdaqCalendarIpoQueryParams(**params)
        if query.start_date > query.end_date:
            raise ValueError("Start date must not be after end date.")
        if query.limit is not None and query.limit < 0:
            raise ValueError("IPO row limit cannot be negative.")
        return query""",
    ).replace(
        "        return sorted(results, key=lambda r: getattr(r, field) or dateType.min)",
        """        # Nasdaq supplies full months. Each status uses a different event date.
        ticker = (query.symbol or "").strip().upper()
        matches = []
        for row in results:
            day = getattr(row, field)
            if day is None or not query.start_date <= day <= query.end_date:
                continue
            if ticker and (row.symbol or "").strip().upper() != ticker:
                continue
            matches.append(row)
        matches.sort(key=lambda row: getattr(row, field))
        return matches[:query.limit]""",
    )


def apply(site):
    target = site / "openbb_nasdaq/models/calendar_ipo.py"
    if target.is_symlink() or sha256(target.read_bytes()).hexdigest() != ORIGINAL:
        raise ValueError("Unexpected Nasdaq IPO provider")
    source = project(target.read_text())
    if sha256(source.encode()).hexdigest() != UPDATED:
        raise ValueError("Unexpected Nasdaq IPO patch")
    target.write_text(source)


if __name__ == "__main__":
    apply(Path(get_path("purelib")))
