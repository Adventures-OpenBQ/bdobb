from pathlib import Path
import sysconfig
p=Path(sysconfig.get_paths()['purelib'])/'openbb_government_us/usda/utils/ers_client.py'
s=p.read_text()
anchor='    result = await amake_request(\n        url,\n'
assert s.count(anchor)==1
s=s.replace(anchor,'''    # These published all-years or national CSVs are 18–25 MB before filtering.
    large_files = {
        f"{BASE_URL}/media/5766/feed-grains-yearbook-tables-all-years.csv",
        f"{BASE_URL}/media/5414/2020-area-and-road-ruggedness-scales.csv",
        f"{BASE_URL}/media/5443/2020-rural-urban-commuting-area-codes-census-tracts.csv",
    }
    result = await amake_request(
        url,
        timeout=60 if url in large_files else 10,
''')
p.write_text(s)
