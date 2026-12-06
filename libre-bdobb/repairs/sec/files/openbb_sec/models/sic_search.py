"""SEC Standard Industrial Classification Code (SIC) Model."""

from typing import Any

from openbb_core.provider.abstract.data import Data
from openbb_core.provider.abstract.fetcher import Fetcher
from openbb_core.provider.abstract.query_params import QueryParams
from pydantic import Field


class SecSicSearchQueryParams(QueryParams):
    """SEC Standard Industrial Classification Code (SIC) Query.

    Source: https://sec.gov/
    """

    query: str = Field(
        default="", description="Literal search for an SIC code, industry title, or office. Leave blank to list all codes."
    )
    use_cache: bool = Field(
        default=True,
        description="Whether or not to use cache.",
    )


class SecSicSearchData(Data):
    """SEC Standard Industrial Classification Code (SIC) Data."""

    __alias_dict__ = {
        "sic": "SIC Code",
        "industry": "Industry Title",
        "office": "Office",
    }

    classification_source: str | None = Field(default=None, description="SEC source and retrieval date when using the bundled reference table.")

    sic: int = Field(description="Sector Industrial Code (SIC)")
    industry: str = Field(description="Industry title.")
    office: str = Field(
        description="Reporting office within the Corporate Finance Office"
    )


class SecSicSearchFetcher(
    Fetcher[
        SecSicSearchQueryParams,
        list[SecSicSearchData],
    ]
):
    """SEC SIC Search Fetcher."""

    @staticmethod
    def transform_query(
        params: dict[str, Any], **kwargs: Any
    ) -> SecSicSearchQueryParams:
        """Transform the query."""
        return SecSicSearchQueryParams(**params)

    @staticmethod
    async def aextract_data(
        query: SecSicSearchQueryParams,
        credentials: dict[str, str] | None,
        **kwargs: Any,
    ) -> list[dict]:
        """Extract data from the SEC website table."""
        import json
        from io import StringIO
        from pathlib import Path

        from aiohttp import ClientError
        from openbb_core.app.model.abstract.error import OpenBBError
        from pandas import read_html

        from openbb_sec.utils.cache import cached_request
        from openbb_sec.utils.helpers import SEC_HEADERS, sec_callback

        url = "https://www.sec.gov/search-filings/standard-industrial-classification-sic-code-list"
        columns = ["SIC Code", "Office", "Industry Title"]
        records = []
        try:
            response = await cached_request(
                url, headers=SEC_HEADERS, response_callback=sec_callback,
                use_cache=query.use_cache, expire=3600 * 24 * 30,
            )
            for table in read_html(StringIO(response)):
                if not set(columns).issubset(table.columns) and len(table):
                    table.columns = table.iloc[0].astype(str).str.strip()
                    table = table.iloc[1:]
                if set(columns).issubset(table.columns):
                    values = table[columns].dropna().astype(str)
                    values = values[values["SIC Code"].str.fullmatch(r"\d{1,4}")]
                    records = values.to_dict("records")
                    if records:
                        break
        except (OpenBBError, ClientError, TimeoutError, ValueError):
            pass
        if not records:
            path = Path(__file__).resolve().parents[1] / "assets/sec_sic_snapshot.json"
            records = json.loads(path.read_text(encoding="utf-8"))
            for record in records:
                record["classification_source"] = "SEC SIC code list, captured 2026-12-05"
        term = query.query.strip().casefold()
        return [
            record for record in records
            if not term or any(term in str(record[c]).casefold() for c in columns)
        ]

    @staticmethod
    def transform_data(
        query: SecSicSearchQueryParams, data: list[dict], **kwargs: Any
    ) -> list[SecSicSearchData]:
        """Transform the data."""
        return [SecSicSearchData.model_validate(d) for d in data]
