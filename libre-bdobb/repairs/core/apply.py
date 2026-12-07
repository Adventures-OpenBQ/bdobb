"""Apply reviewed changes to the installed Libre 1.4.5 sources; reject changed preimages."""
from pathlib import Path
import sysconfig

def edit(path,changes):
    text=path.read_text()
    for old,new in changes:
        if text.count(old)!=1: raise ValueError(f"Unexpected source in {path.name}: {old[:65]}")
        text=text.replace(old,new)
    path.write_text(text)

site=Path(sysconfig.get_paths()['purelib'])
usda=site/'openbb_government_us/usda/utils'
edit(usda/'ers_vegetables_and_pulses.py',[('raw = archive.read(CSV_MEMBER)','''member = "vegetables-pulses-data.csv"
        raw = archive.read(member if member in archive.namelist() else CSV_MEMBER)''')])
edit(usda/'ers_livestock_and_meat_domestic_data.py',[('raw = archive.read(f"{ZIP_DIR}/{config[\'member\']}")','''member = config["member"]
        renamed = {"MeatSD.csv": "Meat-Supply-Disappearance.csv", "MeatStats.csv": "Meat-Statistics.csv"}
        current = f"{ZIP_DIR}/{renamed.get(member, member)}"
        raw = archive.read(current if current in archive.namelist() else f"{ZIP_DIR}/{member}")''')])
edit(usda/'ers_farm_household_income_and_characteristics.py',[('return int(column.rstrip("F"))','return int(column[:-1] if column.endswith(("F", "P")) else column)'),('return (parse_year(column), column.endswith("F"))','return (parse_year(column), 2 if column.endswith("F") else int(column.endswith("P")))'),('def year_sort_key(column: str) -> tuple[int, bool]:','def year_sort_key(column: str) -> tuple[int, int]:'),('tuple[int, bool]\n','tuple[int, int]\n')])
edit(site/'openbb_yfinance/models/price_target.py',[('return v.upper() if isinstance(v, str) else ",".join(v).upper()','''if isinstance(v, str) and v.strip():
            return v.upper()
        if isinstance(v, (list, tuple)) and v and all(isinstance(s, str) and s.strip() for s in v):
            return ",".join(v).upper()
        raise ValueError("A symbol is required for Yahoo Finance price targets.")''')])
backend=Path('/opt/libre-terminal/scripts/run_backend.py')
edit(backend,[
 ('''blob = gzip.compress(pickle.dumps(value, protocol=pickle.HIGHEST_PROTOCOL), compresslevel=5)
            if len(blob) > 60 * 1024 * 1024:
                return
            p.parent.mkdir(parents=True, exist_ok=True)
            tmp.write_bytes(blob)''','''p.parent.mkdir(parents=True, exist_ok=True)
            with gzip.open(tmp, "wb", compresslevel=5) as stream:
                pickle.dump(value, stream, protocol=pickle.HIGHEST_PROTOCOL)
            if tmp.stat().st_size > 60 * 1024 * 1024:
                tmp.unlink()
                return'''),
 ('ttl, bound, attempts, label = policy','''ttl, bound, attempts, label = policy
        if cls.__module__.startswith("openbb_government_us.usda."):
            label = "USDA"'''),
])
