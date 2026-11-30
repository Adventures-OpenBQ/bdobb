// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { safeUrl } from "../../lib/safeUrl";
import { MarkdownRenderer } from "./MarkdownRenderer";

/**
 * OpenBB's newsfeed item is title, date, author, excerpt and body. A wire of
 * headlines has no body to show and names its publisher and its article
 * instead (Libre Terminal's news view: `source` and `url`); both are read
 * where the documented field is absent.
 */
type Article = { title?: string; date?: string; author?: string; excerpt?: string; body?: string; source?: string; url?: string };

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/** The article's calendar day, and its minute where the date states UTC. Kept
 *  as the ISO text so it is locale- and timezone-stable: a time with no zone
 *  could be anyone's clock, so only its day is shown. */
function day(date: string | undefined): string | undefined {
  if (date === undefined) return undefined;
  const utc = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|\+00:00)$/.exec(date);
  if (utc) return `${utc[1]} ${utc[2]} UTC`;
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(date);
  return iso ? iso[1] : date;
}

function articlesOf(data: unknown): Article[] {
  if (!Array.isArray(data)) return [];
  return data.filter((a): a is Article => typeof a === "object" && a !== null);
}

/** One article row: a byline and excerpt. An article with a body has an
 *  expandable headline that reveals it as markdown. One with no body but an
 *  http(s) address opens that address in the system browser instead; the
 *  address reaches nothing but `openUrl`, as the RSS card's links do. */
function Item({ article }: { article: Article }) {
  const [open, setOpen] = useState(false);
  const title = str(article.title) ?? "Untitled";
  const meta = [day(str(article.date)), str(article.author) ?? str(article.source)].filter((v) => v !== undefined).join(" · ");
  const excerpt = str(article.excerpt);
  const body = str(article.body);
  const address = str(article.url);
  const link = address === undefined ? null : safeUrl(address);

  const head = (
    <>
      <span className="newsfeed-title">{title}</span>
      {meta !== "" ? <span className="newsfeed-meta">{meta}</span> : null}
    </>
  );

  return (
    <li className="newsfeed-item">
      {body !== undefined ? (
        <button
          type="button"
          className="newsfeed-head"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {head}
        </button>
      ) : link !== null ? (
        <button type="button" className="newsfeed-head" title={link} onClick={() => void openUrl(link)}>
          {head}
        </button>
      ) : (
        <div className="newsfeed-head newsfeed-head-static">{head}</div>
      )}
      {excerpt !== undefined ? <p className="newsfeed-excerpt">{excerpt}</p> : null}
      {open && body !== undefined ? (
        <div className="newsfeed-body">
          <MarkdownRenderer data={body} />
          {link !== null ? (
            <button type="button" className="newsfeed-open" title={link} onClick={() => void openUrl(link)}>
              Open article
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** A list of fetched articles. */
export function NewsfeedRenderer({ data }: { data: unknown }) {
  const articles = articlesOf(data);
  if (articles.length === 0) return <p className="empty-state">No articles in this feed.</p>;
  return (
    <ul className="newsfeed">
      {articles.map((article, i) => (
        <Item key={i} article={article} />
      ))}
    </ul>
  );
}
