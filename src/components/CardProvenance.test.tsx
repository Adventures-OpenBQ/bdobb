// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const openUrl = vi.fn();
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: (u: string) => openUrl(u) }));

import { envelopeProvenance } from "../lib/dataClient";
import { CardProvenance, asOfLabel } from "./CardProvenance";

afterEach(() => { cleanup(); openUrl.mockReset(); });

// The shapes are those Libre Terminal 1.2.0's views answered with on 2026-11-30; names and values are made up.
const source = (name: string, url = `https://${name.toLowerCase().replace(/\s+/g, "")}.example/`) => ({ name, detail: `${name} series`, url });

describe("what an answer envelope says of its origins", () => {
  it("reads each named source and the date of the newest figure", () => {
    const payload = { results: [], status: "ok", sources: [source("Central Bank"), { name: "Terminal", detail: "last build", url: "" }], as_of: "2026-11-30" };
    expect(envelopeProvenance(payload)).toEqual({
      sources: [{ name: "Central Bank", detail: "Central Bank series", url: "https://centralbank.example/" }, { name: "Terminal", detail: "last build" }],
      asOf: "2026-11-30",
    });
  });

  it("keeps the stated reason when there is no date, and prefers a date when both are sent", () => {
    expect(envelopeProvenance({ content: "#", status: "ok", sources: [source("Terminal")], as_of_na: "A status report, not market data." }))
      .toMatchObject({ undated: "A status report, not market data." });
    expect(envelopeProvenance({ results: [], status: "ok", sources: [], as_of: "2026-11-30", as_of_na: "x" })).toEqual({ sources: [], asOf: "2026-11-30" });
  });

  it("drops what is not a named source and caps the list", () => {
    const many = Array.from({ length: 80 }, (_, i) => source(`Feed ${i}`));
    expect(envelopeProvenance({ results: [], status: "ok", sources: [null, "x", { name: "" }, { name: 3 }, ...many] })!.sources).toHaveLength(50 - 4);
  });

  it("is undefined for anything that is not an envelope, or an envelope that names nothing", () => {
    expect(envelopeProvenance({ results: [], sources: [source("A")] })).toBeUndefined();
    expect(envelopeProvenance({ results: [], status: "shipped", sources: [source("A")], as_of: "2026-11-30" })).toBeUndefined();
    expect(envelopeProvenance({ results: [], status: "ok", sources: [] })).toBeUndefined();
    expect(envelopeProvenance([{ status: "ok", sources: [source("A")] }])).toBeUndefined();
    expect(envelopeProvenance("text")).toBeUndefined();
  });
});

describe("the line under a card", () => {
  it("names one source, opens its address in the system browser and shows the date as sent", () => {
    render(<CardProvenance provenance={{ sources: [source("Central Bank")], asOf: "2026-11-30" }} />);
    const line = screen.getByLabelText("Sources and date");
    expect(line).toHaveTextContent("Source: Central Bank");
    expect(line).toHaveTextContent("As of 2026-11-30");
    const link = screen.getByRole("button", { name: "Central Bank" });
    expect(link).toHaveAttribute("title", "Central Bank series\nhttps://centralbank.example/");
    fireEvent.click(link);
    expect(openUrl.mock.calls).toEqual([["https://centralbank.example/"]]);
  });

  it("shows three names and counts the rest, listing them on hover", () => {
    render(<CardProvenance provenance={{ sources: ["A", "B", "C", "D", "E"].map((n) => source(n)), asOf: "2026-11-30T08:36:10Z" }} />);
    const line = screen.getByLabelText("Sources and date");
    expect(line).toHaveTextContent("Sources: A, B, C +2 more");
    expect(screen.getByText("+2 more")).toHaveAttribute("title", "D, E");
    expect(line).toHaveTextContent("As of 2026-11-30 08:36 UTC");
  });

  it("opens nothing that is not http or https, and still names the source", () => {
    render(<CardProvenance provenance={{ sources: [{ name: "Script", url: "javascript:alert(1)" }, { name: "Local", detail: "a file", url: "file:///etc/hosts" }, { name: "Bare" }] }} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Local")).toHaveAttribute("title", "a file");
    expect(screen.getByLabelText("Sources and date")).toHaveTextContent("Sources: Script, Local, Bare");
  });

  it("says a view is not dated and keeps its reason for the hover", () => {
    render(<CardProvenance provenance={{ sources: [source("Terminal")], undated: "A status report, not market data." }} />);
    expect(screen.getByText("Not dated")).toHaveAttribute("title", "A status report, not market data.");
    expect(screen.queryByText(/^As of/)).toBeNull();
  });

  it("labels a date without moving it to another zone", () => {
    expect(asOfLabel("2026-11-30")).toBe("2026-11-30");
    expect(asOfLabel("2026-11-30T23:59:59+00:00")).toBe("2026-11-30 23:59 UTC");
    expect(asOfLabel("2026-11-30T23:59:59-05:00")).toBe("2026-11-30T23:59:59-05:00");
    expect(asOfLabel("x".repeat(60))).toHaveLength(40);
  });
});
