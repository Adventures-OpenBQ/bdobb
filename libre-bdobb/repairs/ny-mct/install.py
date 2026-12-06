"""Repair publisher MCT dates and chart-series mapping on the exact pinned provider."""
import hashlib
from pathlib import Path
from sysconfig import get_path

def apply(site):
    model=site/'openbb_federal_reserve/models/regional/new_york_mct.py'
    router=site/'openbb_federal_reserve/regional/new_york.py'
    original=model.read_bytes();original_router=router.read_bytes()
    if hashlib.sha256(original).hexdigest()!='f4736cecbbad10675882aec56efa94356a24e018e9fe3442bf04e81fe384f7fa':
        raise ValueError('Unexpected NY Fed MCT model source')
    if hashlib.sha256(original_router).hexdigest()!='01bcb593fd90dfd7865b5bb6fcefd265d54a2e64c0eba52928cd1a6e681a3c4d':
        raise ValueError('Unexpected NY Fed router source')
    text=original.decode()
    changes=[
        ('    2: "mct",\n    3: "mct_upper",\n    4: "mct_upper_2",\n    5: "mct_lower",',
         '    2: "mct_lower",\n    3: "mct",\n    4: "mct_upper",\n    5: "mct_normalized",'),
        ('description="The outer upper uncertainty band of the MCT estimate.",',
         'description="Deprecated: the publisher provides one probability band. Always null.",'),
        ('    headline_pce: float | None = Field(',
         '    mct_normalized: float | None = Field(\n        default=None,\n        description="The normalized Multivariate Core Trend series used in sector charts.",\n    )\n    headline_pce: float | None = Field('),
        ('        frame["date"] = to_datetime(frame["date"], format="%m/%d/%Y", errors="coerce")',
         '''        parsed = to_datetime(frame["date"], format="%m/%d/%Y", errors="coerce")
        missing = parsed.isna()
        parsed.loc[missing] = to_datetime(
            frame.loc[missing, "date"], format="%Y-%m-%d", errors="coerce"
        )
        if parsed.isna().all():
            raise EmptyDataError("The New York Fed MCT file contains no readable month dates.")
        frame["date"] = parsed'''),
    ]
    for before,after in changes:
        if text.count(before)!=1:raise ValueError('Missing original MCT fragment')
        text=text.replace(before,after)
    before='"field": "mct_upper_2",\n                        "headerName": "MCT Upper (Outer)",'
    after='"field": "mct_normalized",\n                        "headerName": "MCT (Normalized)",'
    router_text=original_router.decode()
    if router_text.count(before)!=1:raise ValueError('Missing original MCT column metadata')
    updated=text.encode();updated_router=router_text.replace(before,after).encode()
    if hashlib.sha256(updated).hexdigest()!='daa2de25eb1098718eb8875a6f7ecef231613308dd5c8f89ce6c6d65ae8cab77':
        raise ValueError('Unexpected corrected MCT model')
    if hashlib.sha256(updated_router).hexdigest()!='4164683880df5ee59669682cf6c090d2cfedc1e3ea49e7d43496078de46bbd1c':
        raise ValueError('Unexpected corrected MCT router')
    model.write_bytes(updated);router.write_bytes(updated_router)

if __name__=='__main__':apply(Path(get_path('purelib')))
