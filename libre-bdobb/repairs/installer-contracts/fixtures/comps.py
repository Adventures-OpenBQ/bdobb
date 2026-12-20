"""Comparable companies selection, EV components, and peer table view."""

from __future__ import annotations

import hashlib
import json
import math
import re
import threading
import time
from collections import OrderedDict
import urllib.error
import urllib.parse
import urllib.request

import composite as C

# ---------------------------------------------------------------- comparable companies
def _slug(s):
    return re.sub(r"[^a-z0-9]+", "-", str(s or "").lower()).strip("-")


def _norm_name(n):
    n = re.sub(r"[^a-z0-9 ]+", " ", str(n or "").lower())
    n = re.sub(r"\b(the|inc|incorporated|corp|corporation|co|company|plc|ag|se|sa|nv|n v|ltd|limited|holdings?|group|class [abc]|ord|adr)\b", " ", n)
    return " ".join(n.split())[:24]


BANK_NA = "n/m for banks"
# for a bank, interest is revenue and debt is raw material: gross margin, EBITDA and EV multiples carry no meaning
BANK_BLANK = ("ev_usd", "ev_ebitda", "ev_sales", "nd_ebitda", "gross_margin", "ebitda_margin")


def is_bank(industry):
    """A deposit-taking bank by Yahoo's industry ('Banks - Diversified', 'Banks—Regional'); not exchanges, payment
    companies, insurers or asset managers, whose EV and margins mean what they say."""
    return bool(re.match(r"\s*banks?\b", str(industry or ""), re.I))


def _profiles(symbols):
    """{symbol: {name, sector, industry, market_cap, currency, type}} from Yahoo profiles, kept 7 days."""
    symbols = sorted(set(symbols))
    if not symbols:
        return {}

    def run():
        out = {}
        chunks = [symbols[i:i + 30] for i in range(0, len(symbols), 30)]

        def one(ch):
            try:
                return C.api(C.V5, "equity/profile", symbol=",".join(ch), provider="yfinance") or []
            except C.CompositeError as e:
                C.partial_from(e, "Yahoo Finance company profiles")
                return []
        with C.cf.ThreadPoolExecutor(max_workers=3) as ex:
            for rows in ex.map(one, chunks):
                for r in rows:
                    if r.get("symbol"):
                        out[r["symbol"]] = {"name": r.get("name") or "", "sector": r.get("sector") or "", "industry": r.get("industry_category") or "",
                                            "market_cap": r.get("market_cap"), "currency": r.get("currency"), "type": str(r.get("issue_type") or "").upper()}
        if not out:
            raise C.CompositeError("Yahoo Finance returned no company profiles.")
        return out
    return C.cached_disk("prof_" + hashlib.sha1(",".join(symbols).encode()).hexdigest()[:16], 7 * 86400, run)


def _yahoo_recs(sym):
    """Yahoo Finance's 'people also watch' list for a symbol (public, no key)."""
    def run():
        j = json.loads(C._download(f"https://query2.finance.yahoo.com/v6/finance/recommendationsbysymbol/{urllib.parse.quote(sym)}", timeout=20))
        res = ((j.get("finance") or {}).get("result") or [{}])[0] or {}
        return [r["symbol"] for r in res.get("recommendedSymbols") or [] if r.get("symbol")]
    return C.cached_disk("recs_" + re.sub(r"[^A-Za-z0-9]+", "_", sym), 7 * 86400, run)


def _peers(sym):
    """Peers for a company: same industry (Yahoo classification), from the stocks investors also watch and the
    largest companies of its sector, ranked by closeness in size. Kept 7 days."""
    def run():
        subj = (C._profiles([sym]) or {}).get(sym)
        if not subj:
            raise C.CompositeError(f"Yahoo Finance has no company profile for {sym}, so peers cannot be found. Press Peers on the card to type them.")
        r1 = C._safe(C._yahoo_recs, sym, missing="Yahoo Finance recommendations") or []
        with C.cf.ThreadPoolExecutor(max_workers=5) as ex:
            r2 = [s for lst in ex.map(lambda s: C._safe(C._yahoo_recs, s, missing="Yahoo Finance recommendations") or [], r1) for s in lst]
        pool = []
        if subj["sector"]:
            sk = C._slug(subj["sector"])
            for path, extra in (("yfinance/sectors/top_companies", {}), ("yfinance/industry/top_performing", {"industry": C._slug(subj["industry"])}),
                                ("yfinance/industry/top_growth", {"industry": C._slug(subj["industry"])})):
                rows = C._safe(lambda: C.api(C.V5, path, sector=sk, provider="yfinance", **extra), missing="Yahoo Finance sector lists") or []
                pool += [r.get("symbol") for r in rows if r.get("symbol")]
        cand = [s for s in dict.fromkeys(r1 + r2 + pool) if s and s != sym]
        prof = C._profiles(cand)
        fx = C._usd_rates({p.get("currency") for p in prof.values()} | {subj.get("currency")})

        def usd_cap(p):
            mc, rate = p.get("market_cap"), fx.get(p.get("currency"))
            # Yahoo reports market cap in the major unit even when prices are quoted in pence
            if mc and rate and p.get("currency") in C.MINOR_UNITS:
                rate = rate / C.MINOR_UNITS[p["currency"]][1]
            return mc * rate if mc and rate else None
        base = usd_cap(subj)

        def dist(s):
            c = usd_cap(prof[s])
            return abs(math.log(c / base)) if c and base and c > 0 and base > 0 else 9.0
        own = C._norm_name(subj["name"])
        seen_names = {own}

        def ok(s):
            p = prof.get(s)
            return p and p["type"] in ("", "EQUITY") and C._norm_name(p["name"]) not in seen_names
        rank = {s: (0 if s in r1 else 1 if s in r2 else 2) for s in cand}
        band = math.log(50)                    # within 50x of the company's size either way
        same_ind = sorted([s for s in cand if ok(s) and subj["industry"] and prof[s]["industry"] == subj["industry"] and dist(s) <= band], key=lambda s: (rank[s], dist(s)))
        out = []

        def take(s):
            if ok(s) and s not in out:
                seen_names.add(C._norm_name(prof[s]["name"]))
                out.append(s)
        for s in same_ind:
            if len(out) >= 10:
                break
            take(s)
        if len(out) < 5:                       # thin industry: same sector of similar size, then what investors also watch
            for s in sorted([s for s in cand if prof.get(s) and prof[s]["sector"] == subj["sector"] and dist(s) <= band], key=lambda s: (rank[s], dist(s))):
                if len(out) >= 8:
                    break
                take(s)
            for s in r1:
                if len(out) >= 8:
                    break
                if prof.get(s) and dist(s) <= band:
                    take(s)
        if not out:
            raise C.CompositeError(f"No peers found for {sym}. Press Peers on the card to type them.")
        return out
    return C.cached_disk("peers_" + re.sub(r"[^A-Za-z0-9]+", "_", sym), 7 * 86400, run)


COMP_FIELDS = ["mcap_usd", "ev_usd", "pe", "fwd_pe", "peg", "ev_ebitda", "ev_sales", "pb", "gross_margin", "ebitda_margin", "op_margin", "net_margin",
               "rev_growth", "eps_growth", "roe", "nd_ebitda", "div_yield", "beta", "ret_1y"]

_METRICS: OrderedDict = OrderedDict()                 # symbol -> (time fetched, Yahoo key metrics); bounded in comps()
_METRICS_LOCK = threading.Lock()
_METRICS_MAX = 512


# The one plausibility rule for every multiple (audit E8): a real value is kept; only a figure that cannot be right is
# blanked, with a note naming the symbol: not a finite number, a zero or negative denominator, or, for a multiple with a
# registered band (core/num.py BANDS: EV/EBITDA and P/B above 200x, EV/sales above 100x), a value only a source error gives
# (pence read as pounds on London listings). P/E and forward P/E have no ceiling: a tiny profit gives a real 900x.
MULTIPLES = {"pe": ("P/E", "earnings"), "fwd_pe": ("Forward P/E", "forward earnings"), "ev_ebitda": ("EV/EBITDA", "EBITDA"),
             "ev_sales": ("EV/sales", "revenue"), "pb": ("P/B", "book value"), "peg": ("PEG", "EPS growth")}


def _source_error(raw) -> bool:
    return isinstance(raw, (int, float)) and not isinstance(raw, bool) and (not math.isfinite(raw) or raw <= 0)


def peg(fwd_pe, eps_growth, what=None):
    """PEG = forward P/E / EPS growth in percent (18 / 12 = 1.50), with the growth the comps row shows (latest quarter
    against a year earlier, a fraction), through multiple(). Growth zero or negative: blank with a note. No forward
    P/E (missing, or blank for negative forward earnings): no PEG, silently (that blank is noted already)."""
    f, g = C.num(fwd_pe), C.num(eps_growth)
    if f is None or g is None:
        return None
    if g <= 0:
        C.note_blank(f"PEG{f' for {what}' if what else ''} left blank: EPS growth zero or negative ({g * 100:+.1f}%)")
        return None
    return multiple("peg", f / (g * 100), what)


def multiple(field, raw, what=None):
    """raw as a float when it can be the multiple MULTIPLES[field] names; None for a missing figure (silently) and for a
    source error (non-finite, zero or negative denominator, outside the field's band), with a note on the answer."""
    label, den = MULTIPLES[field]
    who = f" for {what}" if what else ""
    if isinstance(raw, (int, float)) and not isinstance(raw, bool) and not math.isfinite(raw):
        C.note_blank(f"{label}{who} left blank: not a finite number")
        return None
    v = C.num(raw)
    if v is None:
        return None
    if v <= 0:
        C.note_blank(f"{label}{who} left blank: {den} zero or negative ({v:,.4g}x)")
        return None
    return C.banded(field, v, what) if field in C.BANDS else v


def _ev_parts(m, ccy, fx, what=None):
    """_ev_figures with every multiple through the one rule (multiple()): a figure Yahoo sent as zero, negative,
    non-finite or outside its band is blank with a note naming `what` (the symbol)."""
    out = C._ev_figures(m, ccy, fx)
    for f, key in (("ev_ebitda", "enterprise_to_ebitda"), ("ev_sales", "enterprise_to_revenue"), ("pb", "price_to_book")):
        if out[f] is not None:
            out[f] = multiple(f, out[f], what)
        elif _source_error(m.get(key)):
            multiple(f, m.get(key), what)            # blank already: say why
    return out


def _ev_figures(m, ccy, fx):
    """Enterprise-value figures for one company, currency-consistent.

    Yahoo adds the market cap (trading currency) to net debt (reporting currency, metrics["currency"]) without converting,
    so for a company that reports in another currency (ADRs, London listings reporting in dollars) its enterprise value and
    every EV multiple are wrong. Net debt, EBITDA and sales are recovered in the reporting currency and recombined.
    fx: USD per unit, keyed by currency code as quoted (minor units such as GBp included). Amounts returned in USD billions.
    """
    def pos(v):
        v = C.num(v)
        return v if v is not None and v > 0 else None
    q = C.MINOR_UNITS.get(ccy, (ccy,))[0]
    rq = fx.get(ccy)
    if rq and ccy in C.MINOR_UNITS:
        rq = rq / C.MINOR_UNITS[ccy][1]               # market cap and EV are in the major unit (GBP, not pence)
    f = m.get("currency")
    f = C.MINOR_UNITS.get(f, (f,))[0] if f else None
    mc, ev = pos(m.get("market_cap")), m.get("enterprise_value")
    ev = C.num(ev)
    eve, evs, pb = pos(m.get("enterprise_to_ebitda")), pos(m.get("enterprise_to_revenue")), pos(m.get("price_to_book"))
    out = {"mcap_usd": mc * rq / 1e9 if mc and rq else None, "ev_usd": None, "ev_ebitda": None, "ev_sales": None, "pb": None,
           "nd_ebitda": None, "note": None, "ev_q": None}
    if mc and ev is not None and eve:                 # EBITDA = ev / eve, kept only when positive (the one multiple rule)
        nd = (ev - mc) / (ev / eve) if ev and ev / eve > 0 else None   # both in the reporting currency: ratio right as is
        out["nd_ebitda"] = nd
    if not f or f == q:                              # one currency (or unknown): Yahoo's figures stand, with the old sanity guard
        if mc and ev and not 0.2 < ev / mc < 5:
            out["nd_ebitda"] = None
            out["note"] = "EV and P/B left out: Yahoo reports them in the home currency"
            return out
        out.update(ev_usd=ev * rq / 1e9 if ev and rq else None, ev_ebitda=eve, ev_sales=evs, pb=pb, ev_q=ev)
        return out
    rf = fx.get(f)
    if not (mc and ev is not None and rq and rf):
        out["note"] = f"EV and P/B left out: reported in {f}, no exchange rate"
        return out
    k = rq / rf                                      # reporting-currency units per trading-currency unit
    whole = False                                    # Yahoo sometimes gives the whole EV in the reporting currency (TSM: TWD)
    if ev > 0 and not 0.5 <= k <= 2:
        whole = abs(math.log(ev / mc / k)) < abs(math.log(ev / mc))
    blank = dict(nd_ebitda=None, note=f"EV and P/B left out: Yahoo's enterprise value for this listing is not usable (reported in {f})")
    # Neither reading is believable (share-count mismatches on some ADRs, e.g. TSM, ASML): show nothing rather than a guess.
    if (whole and not 0.5 <= ev / mc / k <= 3) or (not whole and not 0.2 < (mc * rq + (ev - mc) * rf) / (mc * rq) < 5):
        out.update(blank)
        return out
    if whole:
        nd = (ev - mc * k) / (ev / eve) if eve else None
        out.update(ev_usd=ev * rf / 1e9, ev_q=ev / k, ev_ebitda=eve, ev_sales=evs, nd_ebitda=nd,
                   note=f"P/B left out: book value is reported in {f}")
        return out
    ev_usd = mc * rq + (ev - mc) * rf                # market cap in dollars + net debt converted from the reporting currency
    ev_f = ev_usd / rf
    out.update(ev_usd=ev_usd / 1e9, ev_q=ev_usd / rq,
               ev_ebitda=pos(ev_f / (ev / eve)) if eve and ev else None,
               ev_sales=pos(ev_f / (ev / evs)) if evs and ev else None,
               note=f"P/B left out: book value is reported in {f}")
    return out


def comps(symbol="AAPL", peers=None, exclude=None, **_):
    """Comparable-company table for one ticker: valuation, margins, growth, returns, with the peer median. `peers` (a
    comma-separated list) is taken as given and replaces the automatic set, so peers outside Yahoo's industry can be
    compared; without it, _peers picks the same Yahoo industry within 50x of the company's size, falling back to the
    same sector, then to the stocks investors also watch, when the industry gives fewer than five. `exclude` leaves
    tickers out of the peer set before any metric is fetched, so the pinned peer rows are over the rest only."""
    sym = (C._syms(symbol, 1) or ["AAPL"])[0]
    custom = [p for p in C._syms(peers, 25) if p != sym]
    plist = custom or C._peers(sym)
    drop = set(C._syms(exclude, 25)) - {sym}
    excluded = [p for p in plist if p in drop]
    plist = [p for p in plist if p not in drop]
    syms = [sym] + plist

    # Kept per symbol, and only for symbols Yahoo actually answered: a throttled, partial answer used to be cached whole
    # for an hour, leaving peers on "no data". Missing symbols get one retry now and another on the next view.
    now = time.time()
    met = {}
    with _METRICS_LOCK:
        for s in syms:
            hit = _METRICS.get(s)
            if hit and now - hit[0] < 3600:
                _METRICS.move_to_end(s)
                met[s] = hit[1]
    for attempt in range(2):
        need = [s for s in syms if s not in met]
        if not need:
            break
        try:
            rows = C.api(C.V5, "equity/fundamental/metrics", symbol=",".join(need), provider="yfinance") or []
        except C.CompositeError as e:
            if attempt and not met:
                raise
            if attempt:
                C.partial_from(e, "Yahoo Finance key metrics")
            rows = []
        with _METRICS_LOCK:
            for r in rows:
                if r.get("symbol"):
                    sym_r = r["symbol"]
                    met[sym_r] = r
                    _METRICS[sym_r] = (now, r)
                    _METRICS.move_to_end(sym_r)
                    while len(_METRICS) > _METRICS_MAX:
                        _METRICS.popitem(last=False)
        if not attempt and len(met) < len(syms):
            time.sleep(1.5)                   # Yahoo's client sometimes drops symbols when several requests run at once
    meta = C._meta(syms)
    try:
        prof = C._profiles(syms)
    except C.CompositeError as e:
        C.partial_from(e, "Yahoo Finance company profiles")
        prof = {}
    fx = C._usd_rates({(meta.get(s) or {}).get("currency") for s in syms} | {(met.get(s) or {}).get("currency") for s in syms} - {None})

    def pos(v):
        v = C.num(v)
        return v if v is not None and v > 0 else None
    rows = []
    for s in syms:
        m, q = met.get(s), meta.get(s) or {}
        name = q.get("name") or s
        if not m:
            rows.append({"name": name, "symbol": s, "note": "no data on Yahoo Finance", "_hl": s == sym})
            continue
        ccy = q.get("currency")
        e = C._ev_parts(m, ccy, fx, s)                    # EV rebuilt in one currency (ADRs, dollar reporters listed abroad)
        nd = e["nd_ebitda"]
        dy = C.num(m.get("dividend_yield"))
        rows.append({
            "name": name, "symbol": s, "currency": ccy,
            "mcap_usd": e["mcap_usd"], "ev_usd": e["ev_usd"],
            "pe": multiple("pe", m.get("pe_ratio"), s), "fwd_pe": (fpe := multiple("fwd_pe", m.get("forward_pe"), s)),
            "peg": peg(fpe, m.get("earnings_growth"), s),
            "ev_ebitda": e["ev_ebitda"], "ev_sales": e["ev_sales"], "pb": e["pb"],
            "gross_margin": m.get("gross_margin"), "ebitda_margin": m.get("ebitda_margin"), "op_margin": m.get("operating_margin"), "net_margin": m.get("profit_margin"),
            "rev_growth": m.get("revenue_growth"), "eps_growth": m.get("earnings_growth"), "roe": m.get("return_on_equity"), "nd_ebitda": nd,
            "div_yield": dy / 100 if dy is not None else None,                  # Yahoo now reports the dividend yield in percent
            "beta": m.get("beta"), "ret_1y": m.get("price_return_1y"), "_hl": s == sym,
            "note": e["note"],
        })
        if is_bank((prof.get(s) or {}).get("industry")):
            rows[-1].update({f: None for f in BANK_BLANK})
            rows[-1]["note"] = "; ".join(x for x in (e["note"], "bank: EV, EBITDA and gross margin " + BANK_NA) if x)
    out = {"results": rows + peer_stats(rows[1:]), "peers": plist, "auto": not custom,
           "peer_sectors": {s: {"sector": p.get("sector") or "", "industry": p.get("industry") or ""}
                            for s in syms if isinstance(p := prof.get(s), dict) and p}}
    if excluded:
        out["excluded"] = excluded
    return out


PEER_STATS = (("median", "Peer median"), ("trimmed", "Peer trimmed mean (20%)"), ("mean", "Peer mean"), ("high", "Peer high"),
              ("low", "Peer low"))
TRIM = 0.2                                            # share of the values left out at each end for the trimmed mean


def trimmed_mean(vals, share=TRIM):
    """Mean of sorted vals without floor(share x n) values at each end (the plain mean below five values at 20%)."""
    k = int(len(vals) * share)
    kept = vals[k:len(vals) - k] or vals
    return sum(kept) / len(kept)


def peer_stats(peers):
    """Pinned summary rows over the peers only (never the subject): median, 20% trimmed mean, mean, high and low of
    each COMP_FIELDS column, from its finite values; a column no peer has a value for stays blank. _stat names the
    statistic, so the page can recompute the row when a peer is left out."""
    out = [{"name": label, "symbol": "", "_pin": True, "_stat": stat} for stat, label in PEER_STATS]
    for f in COMP_FIELDS:
        vals = sorted(v for r in peers if (v := C.num(r.get(f))) is not None)
        if not vals:
            continue
        k = len(vals) // 2
        got = {"median": vals[k] if len(vals) % 2 else (vals[k - 1] + vals[k]) / 2, "trimmed": trimmed_mean(vals), "mean": sum(vals) / len(vals),
               "high": vals[-1], "low": vals[0]}
        for row in out:
            row[f] = got[row["_stat"]]
    return out
