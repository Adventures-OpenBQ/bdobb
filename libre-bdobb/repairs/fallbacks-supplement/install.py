"""Apply hash-bound upstream USDA trade and Treasury public-form provider fixes."""
from pathlib import Path
import hashlib

here = Path(__file__).resolve().parent
site = Path("/opt/libre-terminal/.venv-v5/lib/python3.12/site-packages")
changes = [
    ("usda_trade.py", "openbb_government_us/usda/utils/ers_livestock_and_meat_international_trade_data.py",
     "713133b6d3cb10762029a5802ebb33ffd4af4e7f725ea8d10d1939935077940a", "f447acebd9796cd18dffde76ce1ea1c012567f369df9b6365191728fbf2db887"),
    ("treasury_prices.py", "openbb_government_us/treasury/models/treasury_prices.py",
     "154e38a86f36e91af2acdbb08642a217f94e6e4548581430b86fcfe144dc00c1", "dfae1ac8a274e9cab159c70633062e93b30a0568311c290d5bbb7b3ab5afc465"),
]
for src,target,before,after in changes:
    if hashlib.sha256((here/"files"/src).read_bytes()).hexdigest()!=after or hashlib.sha256((site/target).read_bytes()).hexdigest()!=before:
        raise ValueError(f"Unreviewed source at {target}")
for src,target,_,_ in changes:
    (site/target).write_bytes((here/"files"/src).read_bytes())
