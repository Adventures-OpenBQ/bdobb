"""Normalize Yahoo dividendYield (percentage points) at the provider boundary."""
import hashlib
from pathlib import Path
from sysconfig import get_path


def apply(site):
    models = site / "openbb_yfinance" / "models"
    replacements = (
        ("key_metrics.py",
         '@field_validator("dividend_yield_5y_avg")', '@field_validator("dividend_yield", "dividend_yield_5y_avg")'),
        ("equity_profile.py",
         '                        result[\n', '''                        if field == "dividendYield":
                            # Yahoo's separate fund "yield" field already contains a fraction.
                            if ticker[field] is not None:
                                result["dividend_yield"] = float(ticker[field]) / 100
                            continue
                        result[
'''),
    )
    changes = []
    checksums = Path(__file__).with_name("original.sha256").read_text().splitlines()
    originals = {name: digest for digest, name in (line.split() for line in checksums)}
    for name, before, after in replacements:
        target = models / name
        if target.is_symlink() or hashlib.sha256(target.read_bytes()).hexdigest() != originals[name]:
            raise ValueError(f"Unexpected installed source for {name}")
        text = target.read_text()
        if text.count(before) != 1:
            raise ValueError(f"Unexpected replacement site for {name}")
        text = text.replace(before, after)
        if name == "key_metrics.py":
            text = text.replace("return float(v) / 100 if v else None", "return float(v) / 100 if v is not None else None")
        changes.append((target, text))
    for target, text in changes:
        target.write_text(text)


if __name__ == "__main__":
    apply(Path(get_path("purelib")))
