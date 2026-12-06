"""Accept the two Richmond Fed service-survey worksheet names on the original provider."""
import hashlib
from pathlib import Path

from sysconfig import get_path

def apply(model):
    original = model.read_bytes()
    if hashlib.sha256(original).hexdigest() != "935c6a2eee07ab562e89fa62fac64fda142ce654eb3121bfd9d0694953624b4f":
        raise ValueError("Unexpected Richmond Fed service-sector provider source")
    text = original.decode("utf-8")
    before = '''        records = parse_survey_wide(
            data[0]["_raw"], SHEET, query.start_date, query.end_date
        )'''
    after = '''        from io import BytesIO

        from openpyxl import load_workbook

        content = data[0]["_raw"]
        book = load_workbook(BytesIO(content), read_only=True)
        try:
            sheet = "Non-Mfg Series" if SHEET not in book.sheetnames and "Non-Mfg Series" in book.sheetnames else SHEET
        finally:
            book.close()
        records = parse_survey_wide(content, sheet, query.start_date, query.end_date)'''
    if text.count(before) != 1:
        raise ValueError("Missing original worksheet selection")
    updated = text.replace(before, after).encode("utf-8")
    if hashlib.sha256(updated).hexdigest() != "04dc5710dbd32c67175dd42fea31e585c5f1b44b29d3ec38844068a6d91b275c":
        raise ValueError("Unexpected patched Richmond service-survey source")
    model.write_bytes(updated)


if __name__ == "__main__":
    apply(Path(get_path("purelib")) / "openbb_federal_reserve/models/regional/richmond_service_sector.py")
