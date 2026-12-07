// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { ParamInput } from "./ParamInput";

test("publishes a hydrated endpoint list without inserting options individually into the live picker", () => {
  const change = vi.fn();
  const props = { id: "symbol", kind: "endpoint" as const, value: "VOLV B", onChange: change };
  const choices = [{ label: "Volvo B", value: "VOLV B" }, { label: "Volvo A", value: "VOLV A" }];
  const { rerender } = render(<ParamInput {...props} disabled unoffered={["VOLV B"]} />);
  const loading = screen.getByRole("combobox");
  const mutations = new MutationObserver(() => {});
  mutations.observe(loading, { childList: true });
  rerender(<ParamInput {...props} options={choices} />);
  const inserted = mutations.takeRecords().flatMap(record => Array.from(record.addedNodes));
  mutations.disconnect();
  expect(inserted).toHaveLength(0);
  const picker = screen.getByRole<HTMLSelectElement>("combobox");
  expect(Array.from(picker.options, o => [o.label, o.value])).toEqual([["Volvo B", "VOLV B"], ["Volvo A", "VOLV A"]]);
  expect(picker).toHaveValue("VOLV B");
  expect(change).not.toHaveBeenCalled();

  picker.focus();
  rerender(<ParamInput {...props} options={[...choices, { label: "Atlas", value: "ATCO A" }]} />);
  expect(picker).toHaveFocus();
  fireEvent.change(picker, { target: { value: "ATCO A" } });
  expect(change).toHaveBeenCalledWith("ATCO A");
});
