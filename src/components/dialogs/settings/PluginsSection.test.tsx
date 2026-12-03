// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ on: true }));
vi.mock("../../../lib/plugins/platform", () => ({ isPluginHostPlatform: () => platform.on }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ confirm: vi.fn(), open: vi.fn() }));
vi.mock("../../../lib/plugins/packages", () => ({
  installPackageFromFolder: vi.fn(),
  installPackageFromZip: vi.fn(),
  listInstalledPlugins: vi.fn(),
  removePlugin: vi.fn(),
  refreshInstalledPlugins: vi.fn(),
}));

import { confirm, open } from "@tauri-apps/plugin-dialog";
import { installPackageFromFolder, installPackageFromZip, listInstalledPlugins, refreshInstalledPlugins, removePlugin } from "../../../lib/plugins/packages";
import type { InstalledPlugin } from "../../../lib/plugins/manifest";
import { PluginsSection } from "./PluginsSection";

const plotly = {
  id: "plotly",
  version: "1.2.0",
  name: "Plotly",
  widgets: [{ handles: [{ type: "scatter" }, { type: "heatmap" }] }, { handles: [{ type: "scatter" }] }],
} as unknown as InstalledPlugin;

beforeEach(() => {
  platform.on = true;
  vi.mocked(listInstalledPlugins).mockReset().mockResolvedValue([plotly]);
  vi.mocked(installPackageFromFolder).mockReset().mockResolvedValue(plotly);
  vi.mocked(removePlugin).mockReset().mockResolvedValue(undefined);
  vi.mocked(refreshInstalledPlugins).mockReset().mockResolvedValue(undefined);
  vi.mocked(confirm).mockReset();
  vi.mocked(open).mockReset();
});
afterEach(cleanup);

describe("PluginsSection", () => {
  it("lists installed plugins and removes one after confirming", async () => {
    vi.mocked(confirm).mockResolvedValue(true);
    render(<PluginsSection />);
    expect(await screen.findByText("plotly 1.2.0")).toBeTruthy();
    expect(screen.getByText("Plotly")).toBeTruthy();
    expect(screen.getByText("Handles: scatter, heatmap")).toBeTruthy();
    vi.mocked(listInstalledPlugins).mockResolvedValue([]);
    await userEvent.click(screen.getByRole("button", { name: "Remove Plotly" }));
    expect(vi.mocked(confirm).mock.calls[0][0]).toMatch(/Plotly 1\.2\.0.*No dashboard is changed/);
    await waitFor(() => expect(removePlugin).toHaveBeenCalledWith("plotly", "1.2.0"));
    expect(refreshInstalledPlugins).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText("plotly 1.2.0")).toBeNull());
  });

  it("does not remove when the confirmation is declined", async () => {
    vi.mocked(confirm).mockResolvedValue(false);
    render(<PluginsSection />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove Plotly" }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(removePlugin).not.toHaveBeenCalled();
  });

  it("installs the picked folder (picker is recursive) and refreshes", async () => {
    vi.mocked(listInstalledPlugins).mockResolvedValue([]);
    vi.mocked(open).mockResolvedValue("/pkg");
    render(<PluginsSection />);
    await userEvent.click(screen.getByRole("button", { name: "Install from folder…" }));
    await waitFor(() => expect(installPackageFromFolder).toHaveBeenCalledWith("/pkg"));
    expect(open).toHaveBeenCalledWith({ directory: true, recursive: true });
    expect(refreshInstalledPlugins).toHaveBeenCalled();
  });

  it("installs the ZIP selected in Files and refreshes the registry", async () => {
    vi.mocked(open).mockResolvedValue("/picked/chart.zip");
    render(<PluginsSection />);
    await userEvent.click(screen.getByRole("button", { name: "Install from file…" }));
    await waitFor(() => expect(installPackageFromZip).toHaveBeenCalledWith("/picked/chart.zip"));
    expect(refreshInstalledPlugins).toHaveBeenCalled();
  });

  it("does nothing when the picker is cancelled", async () => {
    vi.mocked(open).mockResolvedValue(null);
    render(<PluginsSection />);
    await userEvent.click(screen.getByRole("button", { name: "Install from folder…" }));
    await waitFor(() => expect(open).toHaveBeenCalled());
    expect(installPackageFromFolder).not.toHaveBeenCalled();
    expect(refreshInstalledPlugins).not.toHaveBeenCalled();
  });

  it("shows each rejection reason of an invalid manifest", async () => {
    vi.mocked(open).mockResolvedValue("/pkg");
    vi.mocked(installPackageFromFolder).mockRejectedValue(new Error("plugin.json is not valid: id is bad; version is bad"));
    render(<PluginsSection />);
    await userEvent.click(screen.getByRole("button", { name: "Install from folder…" }));
    expect(await screen.findByText("id is bad")).toBeTruthy();
    expect(screen.getByText("version is bad")).toBeTruthy();
    expect(refreshInstalledPlugins).not.toHaveBeenCalled();
  });

  it("shows the message of any other install failure", async () => {
    vi.mocked(open).mockResolvedValue("/pkg");
    vi.mocked(installPackageFromFolder).mockRejectedValue(new Error("plotly 1.2.0 is already installed"));
    render(<PluginsSection />);
    await userEvent.click(screen.getByRole("button", { name: "Install from folder…" }));
    expect(await screen.findByText(/plotly 1\.2\.0 is already installed/)).toBeTruthy();
  });

  it("disables the button and says so while an install runs", async () => {
    vi.mocked(open).mockResolvedValue("/pkg");
    let finish!: (p: InstalledPlugin) => void;
    vi.mocked(installPackageFromFolder).mockReturnValue(new Promise((r) => (finish = r)));
    render(<PluginsSection />);
    await userEvent.click(screen.getByRole("button", { name: "Install from folder…" }));
    expect(await screen.findByText("Installing…")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Install from folder…" }) as HTMLButtonElement).disabled).toBe(true);
    finish(plotly);
    await waitFor(() => expect(screen.queryByText("Installing…")).toBeNull());
  });

  it("says plugins need the desktop app off-platform and touches nothing", () => {
    platform.on = false;
    render(<PluginsSection />);
    expect(screen.getByText(/available in the desktop and iPad apps/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(listInstalledPlugins).not.toHaveBeenCalled();
  });
});
