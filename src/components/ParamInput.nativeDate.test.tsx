// Copyright 2026 SecretoftheUniverse.com LLC. SPDX-License-Identifier: AGPL-3.0-only
import { render, screen, fireEvent } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { ParamInput } from "./ParamInput";

test("an empty native date stays unset and never applies today's date", () => {
 const change=vi.fn();render(<><label htmlFor="qa-date">Start</label><ParamInput id="qa-date" kind="date" native value="" onChange={change} onBlur={()=>{}} /></>);
 const input=screen.getByLabelText("Start");expect(input).toHaveValue("");expect(input).toHaveAccessibleDescription("Unset");expect(screen.getByText("Unset")).toBeVisible();fireEvent.blur(input);expect(change).not.toHaveBeenCalled();
});
test("an explicit native date remains editable", () => {
 const change=vi.fn();render(<><label htmlFor="qa-date">Start</label><ParamInput id="qa-date" kind="date" native value="2026-11-01" onChange={change} onBlur={()=>{}} /></>);
 const input=screen.getByLabelText("Start");expect(input).toHaveValue("2026-11-01");expect(screen.queryByText("Unset")).toBeNull();fireEvent.change(input,{target:{value:"2026-11-02"}});expect(change).toHaveBeenCalledWith("2026-11-02");
});
