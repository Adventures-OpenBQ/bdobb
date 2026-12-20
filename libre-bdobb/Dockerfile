# syntax=docker/dockerfile:1
# Libre Terminal (https://github.com/samlazs/libre-terminal, AGPL-3.0-or-later) installed from a pinned
# commit by its own installer. Adapter source and licensing are documented in NOTICE.
ARG PYTHON_IMAGE=python:3.12-slim
FROM ${PYTHON_IMAGE}

# v1.5.0. Change both together and review adapter contracts when repinning.
ARG LIBRE_VERSION=v1.5.0
ARG LIBRE_COMMIT=e1efc34ca0a0683f4306125c0c91eec47a499348
ARG UV_VERSION=0.11.32

ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1 \
    UV_NO_CACHE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never

# uv runs the upstream installer; procps gives its launcher `ps`.
# Behind a TLS-inspecting proxy, pass its CA with: --secret id=extra_ca,src=/path/to/ca.crt
# mode=0444: apt drops to its own user to download and must still read the CA.
RUN --mount=type=secret,id=extra_ca,required=false,mode=0444 \
    if [ -s /run/secrets/extra_ca ]; then \
      export SSL_CERT_FILE=/run/secrets/extra_ca PIP_CERT=/run/secrets/extra_ca; \
      APT_CA="-o Acquire::https::CAInfo=/run/secrets/extra_ca"; \
    fi; \
    sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources \
    && apt-get ${APT_CA:-} update \
    && apt-get ${APT_CA:-} install -y --no-install-recommends procps \
    && rm -rf /var/lib/apt/lists/* \
    && python -m pip install "uv==${UV_VERSION}" \
    && useradd --create-home --uid 10001 libre

ADD --chown=10001:10001 https://github.com/samlazs/libre-terminal.git#${LIBRE_COMMIT} /opt/libre-terminal

USER libre
WORKDIR /opt/libre-terminal
# The upstream installer: creates .venv-v5 from config/requirements-v5.lock.txt and builds OpenBB.
RUN --mount=type=secret,id=extra_ca,required=false,uid=10001 \
    --mount=type=bind,source=remove_tornado_test_key.py,target=/tmp/remove_tornado_test_key.py,readonly \
    --mount=type=bind,source=filter_user_agent_records.py,target=/tmp/filter_user_agent_records.py,readonly \
    if [ -s /run/secrets/extra_ca ]; then export SSL_CERT_FILE=/run/secrets/extra_ca; fi; \
    python scripts/launcher.py install \
    && PYTHONDONTWRITEBYTECODE=1 .venv-v5/bin/python -c 'from markdown_it import MarkdownIt; assert "<table>" in MarkdownIt("commonmark", {"html": False}).enable("table").render("| Code | Label |\n| --- | --- |\n| A | Example |")' \
    && .venv-v5/bin/python /tmp/remove_tornado_test_key.py \
    && .venv-v5/bin/python /tmp/filter_user_agent_records.py \
    && mkdir -p local ~libre/.openbb_platform

# Fiscal mapping imports the pinned, unmodified issuer model from the guard process.
COPY --chown=10001:10001 guard/health.py guard/upcoming.py guard/oecd_dimensions.py guard/etf_holdings.py guard/eodhd_quote.py guard/fiscal_reports.py guard/ecb_reference_rates.py guard/cboe_table_metadata.py guard/ny_fed_routes.py /opt/guard/
COPY --chown=10001:10001 guard/watchlist.py /opt/guard/watchlist.py
COPY --chown=10001:10001 guard/catalog.py /opt/guard/catalog.py
COPY --chown=10001:10001 guard/earnings.html /opt/guard/earnings.html
COPY --chown=10001:10001 guard/guard.py /opt/guard/guard.py
COPY --chown=10001:10001 --chmod=755 entrypoint.sh /opt/guard/entrypoint.sh

USER root
ENV MALLOC_ARENA_MAX=2
# Retained provider repairs have installed-preimage checks. No Fed wheel or
# Multpl replacement is installed; both come from the pinned Libre installer.
RUN --mount=type=bind,source=repairs,target=/build/repairs,readonly \
    set -eu; py=/opt/libre-terminal/.venv-v5/bin/python; \
    for name in providers finra sec; do "$py" "/build/repairs/$name/apply.py"; done; \
    cd "$("$py" -c 'import sysconfig; print(sysconfig.get_path("purelib"))')"; \
    sha256sum -c /build/repairs/imf/original.sha256; \
    cp -R /build/repairs/imf/overlay/. .; \
    sha256sum -c /build/repairs/imf/overlay.sha256; \
    "$py" /build/repairs/yahoo-yield/install.py; \
    "$py" /build/repairs/yahoo-splits/install.py; \
    "$py" /build/repairs/yahoo-ipo/install.py; \
    "$py" /build/repairs/nasdaq-ipo/install.py; \
    "$py" /build/repairs/yahoo-yield/apply_views.py; \
    "$py" /build/repairs/richmond/install.py; \
    "$py" /build/repairs/ny-mct/install.py; \
    "$py" /build/repairs/sec-filing-scale/install.py; \
    "$py" /build/repairs/deribit-settlements/install.py; \
    "$py" /build/repairs/treasury-auction-dates/install.py; \
    "$py" /build/repairs/core/apply.py; \
    "$py" /build/repairs/fallbacks-supplement/install.py; \
    "$py" /build/repairs/standalone-charts/apply.py; \
    "$py" /build/repairs/usda-current/install.py; \
    "$py" /build/repairs/cboe-index-choice/install.py; \
    mkdir -p /usr/local/share/libre-bdobb/notices; \
    cd /build/repairs; \
    find . -type f \( -name NOTICE -o -name LICENSE -o -path '*/licenses/*' \) \
        -exec cp --parents '{}' /usr/local/share/libre-bdobb/notices/ \;
USER libre

LABEL org.opencontainers.image.title="libre-bdobb" \
      org.opencontainers.image.description="Libre Terminal as a BDOBB backend" \
      libre-terminal.version="${LIBRE_VERSION}" libre-terminal.commit="${LIBRE_COMMIT}" \
      libre-bdobb.compatibility="native-contracts-1"

# 7900: OpenBB data backend (widgets.json, apps.json, /api/v1).  7950: Libre Terminal's computed views (/x).
EXPOSE 7900 7950
HEALTHCHECK --interval=30s --timeout=10s --start-period=300s --retries=5 \
    CMD ["python", "/opt/guard/health.py"]
ENTRYPOINT ["/opt/guard/entrypoint.sh"]
