"""Connect the saved New York Fed widgets to their installed domain routes."""

RATE_SERIES = ("sofr", "effr", "overnight_bank_funding")
ECONOMY_SERIES = ("central_bank_holdings", "primary_dealer_positioning", "primary_dealer_fails")


def repair_ny_endpoints(widgets):
    for series in RATE_SERIES + ECONOMY_SERIES:
        domain = "fixedincome/rate" if series in RATE_SERIES else "economy"
        target = f"/api/v1/{domain}/{series}"
        current = widgets.get(f"ny_{series}_federal_reserve_obb", {})
        counterpart = widgets.get(f"{domain.replace('/', '_')}_{series}_federal_reserve_obb", {})
        if (isinstance(current, dict) and isinstance(counterpart, dict)
                and current.get("endpoint") == f"/api/v1/federal_reserve/ny/{series}"
                and counterpart.get("endpoint") == target):
            current["endpoint"] = target
