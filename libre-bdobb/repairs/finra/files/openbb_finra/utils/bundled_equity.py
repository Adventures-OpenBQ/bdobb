"""Limited security identities from the FINRA provider's shipped classification file."""

from openbb_finra.utils.constants import MARKET_DATA_DETAIL_URL, SECURITY_TYPES, SECURITY_TYPE_CONDITIONS
from openbb_finra.utils.directory import read_asset
from openbb_finra.utils.generate_securities import CLASS_FIELDS
from openbb_finra.utils.helpers import decode, market_names


def bundled_identities(text, *, search=False, is_symbol=False, security_type="all"):
    """Read only documented identity columns, with the source weeks attached."""
    asset = read_asset()
    if asset.get("fields") != CLASS_FIELDS:
        return []
    exchanges = market_names()
    rows = []
    needle = text.strip().casefold()
    allowed = set(SECURITY_TYPE_CONDITIONS[security_type].split(","))
    weeks = asset.get("weeks", {})
    label = "Bundled FINRA provider security classifications"
    if weeks:
        label += " (" + ", ".join(f"{key} {value}" for key, value in sorted(weeks.items())) + ")"
    symbols = asset["securities"]
    candidates = symbols.items() if search and not is_symbol else [(text.upper(), symbols.get(text.upper()))]
    for symbol, fields in candidates:
        if not fields:
            continue
        row = dict(zip(CLASS_FIELDS, fields))
        name = row.get("name") or ""
        if search:
            if row.get("security_type") not in allowed:
                continue
            if needle not in symbol.casefold() and needle not in name.casefold():
                continue
        market, performance = row.get("listing_market_id"), row.get("performance_id")
        item = {key:row.get(key) for key in ("name","security_description","security_id","performance_id","quote_symbol","currency")}
        item.update(symbol=symbol, security_type=decode(SECURITY_TYPES,row.get("security_type")),
                    classification_source=label,
                    url=f"{MARKET_DATA_DETAIL_URL}?query={market}:{performance}" if market and performance else None)
        if search:
            item.update(country=row.get("country"),exchange=row.get("exchange"),
                        listing_market=decode(exchanges,market),
                        composite_market=decode(exchanges,row.get("composite_exchange_id")))
        else:
            item.update(stock_exchange=row.get("exchange"),exchange_name=decode(exchanges,market),
                        domicile=row.get("domicile"))
        rows.append(item)
    return rows
