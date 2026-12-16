"""Patch only the pinned Yahoo split calendar fetcher."""
from hashlib import sha256
from pathlib import Path
from sysconfig import get_path

ORIGINAL = "db68252a0306225342ddb52b2127c3bc129e9492ec086d7cb91020b83c07aed5"
UPDATED = "3a9d3018bd4a68acaa6704d6eb2d80ef6681b58dec847e60c0d1ad96b70cdae0"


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
        '        return df.to_dict("records")',
        '''        if df.index.name == "Symbol" and "Symbol" not in df.columns:
            df = df.reset_index()
        return df.to_dict("records")''',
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
