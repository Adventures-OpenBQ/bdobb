// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const openUrl = vi.fn();
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: (u: string) => openUrl(u) }));

import { MarkdownRenderer, markdownText } from "./MarkdownRenderer";
import { NewsfeedRenderer } from "./NewsfeedRenderer";

afterEach(() => { cleanup(); openUrl.mockReset(); });

// An item as Libre Terminal 1.2.0's news view sent it on 2026-11-30: no author, no body; a publisher and an address.
const wire = { title: "Rates held", url: "https://news.example/rates-held", date: "2026-11-30T08:36:10Z", source: "Example Wire", tag: "", excerpt: "", tier: 2, score: 9.44, sources_n: 1, feed: "example" };

describe("a newsfeed of headlines with addresses", () => {
  it("names the publisher and the minute, and opens the article in the system browser", () => {
    render(<NewsfeedRenderer data={[wire]} />);
    expect(screen.getByText("2026-11-30 08:36 UTC · Example Wire")).toBeInTheDocument();
    const headline = screen.getByRole("button", { name: /Rates held/ });
    expect(headline).not.toHaveAttribute("aria-expanded");
    fireEvent.click(headline);
    expect(openUrl).toHaveBeenCalledExactlyOnceWith("https://news.example/rates-held");
  });

  it("prefers the documented author, and shows only the day of a time with no zone", () => {
    render(<NewsfeedRenderer data={[{ ...wire, author: "A. Writer", date: "2026-11-30T08:36:10" }]} />);
    expect(screen.getByText("2026-11-30 · A. Writer")).toBeInTheDocument();
  });

  it("opens nothing that is not http or https", () => {
    render(<NewsfeedRenderer data={[{ ...wire, url: "javascript:alert(1)" }, { ...wire, title: "Local", url: "file:///etc/hosts" }]} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Rates held")).toBeInTheDocument();
  });

  it("keeps a body's headline as the fold, and offers the address beside the body", () => {
    render(<NewsfeedRenderer data={[{ ...wire, body: "The full text." }]} />);
    fireEvent.click(screen.getByRole("button", { name: /Rates held/ }));
    expect(openUrl).not.toHaveBeenCalled();
    expect(screen.getByText("The full text.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open article" }));
    expect(openUrl).toHaveBeenCalledExactlyOnceWith("https://news.example/rates-held");
  });
});

describe("markdown inside an answer envelope", () => {
  // Libre Terminal's markdown views declare no dataKey and answer { content, sources, status, ... }.
  const envelope = { content: "### Example Corp\n\nA company.", sources: [{ name: "Example" }], status: "ok", as_of_na: "no dated figure" };

  it("shows the envelope's text", () => {
    render(<MarkdownRenderer data={envelope} />);
    expect(screen.getByRole("heading", { name: "Example Corp" })).toBeInTheDocument();
    expect(screen.queryByText(/not markdown/)).toBeNull();
  });

  it("still refuses a payload that carries no text", () => {
    expect(markdownText("plain")).toBe("plain");
    expect(markdownText({ content: 3 })).toEqual({ content: 3 });
    expect(markdownText([{ content: "x" }])).toEqual([{ content: "x" }]);
    render(<MarkdownRenderer data={{ results: [] }} />);
    expect(screen.getByText("This payload is not markdown.")).toBeInTheDocument();
  });
});
