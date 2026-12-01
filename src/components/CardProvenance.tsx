// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { openUrl } from "@tauri-apps/plugin-opener";
import type { AnswerProvenance, AnswerSource } from "../lib/dataClient";
import { safeUrl } from "../lib/safeUrl";

/** Names shown in the line; the rest are counted, and listed on hover. */
const SHOWN = 3;

/**
 * The backend's own date, readable and unshifted: a day stays a day, a UTC
 * time shows its minute, and anything else is shown as it was sent rather
 * than parsed into this machine's zone.
 */
export function asOfLabel(asOf: string): string {
  const utc = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|\+00:00)$/.exec(asOf);
  if (utc) return `${utc[1]} ${utc[2]} UTC`;
  return asOf.length > 40 ? `${asOf.slice(0, 39)}…` : asOf;
}

function Source({ source }: { source: AnswerSource }) {
  const link = source.url === undefined ? null : safeUrl(source.url);
  // A source's address is the backend's text: only http(s) is opened, and only by the system browser.
  if (link === null) return <span title={source.detail}>{source.name}</span>;
  return (
    <button type="button" title={source.detail ? `${source.detail}\n${link}` : link} onClick={() => void openUrl(link)}>
      {source.name}
    </button>
  );
}

/**
 * What a card's answer says of itself, under the body: who supplied it and
 * how current it is (an answer envelope; dataClient's envelopeProvenance).
 * The backend's own words throughout -- nothing here is BDOBB's judgement of
 * the data, which is what the completeness and freshness lines are for.
 */
export function CardProvenance({ provenance }: { provenance: AnswerProvenance }) {
  const { sources, asOf, undated } = provenance;
  const shown = sources.slice(0, SHOWN), more = sources.slice(SHOWN);
  return (
    <p className="card-provenance" aria-label="Sources and date">
      {sources.length > 0 ? (
        <span className="card-provenance-sources">
          {sources.length === 1 ? "Source: " : "Sources: "}
          {shown.map((source, i) => (
            <span key={i}>
              {i > 0 ? ", " : null}
              <Source source={source} />
            </span>
          ))}
          {more.length > 0 ? <span title={more.map((source) => source.name).join(", ")}> +{more.length} more</span> : null}
        </span>
      ) : null}
      {asOf !== undefined ? <span className="card-provenance-date">As of {asOfLabel(asOf)}</span> : null}
      {asOf === undefined && undated !== undefined ? <span className="card-provenance-date" title={undated}>Not dated</span> : null}
    </p>
  );
}
