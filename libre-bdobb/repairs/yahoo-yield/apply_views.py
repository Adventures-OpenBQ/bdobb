"""Consume normalized dividend yields in the two Libre composite views."""
import hashlib
from pathlib import Path


def apply(directory):
    patches = {
        "comps.py": ('"div_yield": dy / 100 if dy is not None else None,                  # Yahoo now reports the dividend yield in percent',
                     '"div_yield": dy,'),
        "lookup.py": ('C._num(dy, "{:,.2f}", "%")', 'C._num(dy * 100, "{:,.2f}", "%")'),
    }
    sums = Path(__file__).with_name("views.sha256").read_text().splitlines()
    expected = {name: digest for digest, name in (line.split() for line in sums)}
    changes = []
    for name, (before, after) in patches.items():
        source = directory / name
        if source.is_symlink() or hashlib.sha256(source.read_bytes()).hexdigest() != expected[name]:
            raise ValueError(f"Unexpected Libre consumer source for {name}")
        text = source.read_text()
        if text.count(before) != 1:
            raise ValueError(f"Unexpected dividend-yield expression in {name}")
        changes.append((source, text.replace(before, after)))
    for source, updated in changes:
        source.write_text(updated)


if __name__ == "__main__":
    apply(Path("/opt/libre-terminal/terminal/composite/equity"))
