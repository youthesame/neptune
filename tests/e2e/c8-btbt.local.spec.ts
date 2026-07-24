// @ts-expect-error Node typings are intentionally not part of the browser app.
import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
declare const process: { env: Record<string, string | undefined> };

const cifPath = process.env.NEPTUNE_C8_BTBT_CIF;
const local = cifPath && existsSync(cifPath) ? test : test.skip;

local(
  "validates contiguous C8-BTBT molecules in the actual UI",
  async ({ page }) => {
    const failures: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error")
        failures.push(`console: ${message.text()}`);
    });
    page.on("pageerror", (error) =>
      failures.push(`pageerror: ${error.message}`),
    );
    page.on("requestfailed", (request) =>
      failures.push(`requestfailed: ${request.url()}`),
    );
    page.on("request", (request) => {
      if (new URL(request.url()).origin !== "http://127.0.0.1:4187")
        failures.push(`off-origin: ${request.url()}`);
    });

    await page.goto("/");
    await page.locator('input[type="file"]').first().setInputFiles(cifPath!);
    const viewer = page.getByRole("img", { name: /Interactive 3D view/ });
    await expect(viewer).toBeVisible();
    await expect(viewer).toHaveAttribute("data-atom-count", "144");
    await expect(viewer).toHaveAttribute("data-bond-count", "150");
    await expect(viewer).toHaveAttribute("data-component-count", "2");
    await expect(viewer).toHaveAttribute("data-finite-offset-bond-count", "0");
    await expect(viewer).toHaveAttribute(
      "data-has-periodic-graph-shift",
      "true",
    );
    const maximumBond = Number(
      await viewer.getAttribute("data-max-bond-length"),
    );
    expect(maximumBond).toBeLessThan(2);
    expect(maximumBond).toBeCloseTo(1.75489, 4);

    for (const name of [
      "View along direct lattice vector a",
      "View along direct lattice vector b",
      "View along direct lattice vector c",
      "View along reciprocal vector a star, normal to the (100) plane",
      "View along reciprocal vector b star, normal to the (010) plane",
      "View along reciprocal vector c star, normal to the (001) plane",
    ]) {
      await page.getByRole("button", { name }).click();
    }

    await page.getByRole("button", { name: "Structure information" }).click();
    await page.locator(".atom-info-table tbody tr").first().click();
    await page
      .getByRole("button", { name: "Close structure information" })
      .click();
    await page.getByRole("button", { name: "Edit selection" }).click();
    await page
      .getByRole("button", { name: "Color their whole components" })
      .click();
    await expect(viewer).toHaveAttribute(
      "data-component-colored-atom-count",
      "72",
    );
    await page
      .getByRole("button", { name: "Clear colors in selected scope" })
      .click();
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("tab", { name: "Analyze" }).click();
    await page.getByRole("radio", { name: "Short contacts" }).click();
    await page
      .getByRole("button", { name: /Run short-contact analysis/ })
      .click();
    await expect(page.getByText("Results").last()).toBeVisible();
    await page.getByRole("tab", { name: "Packing" }).click();
    await page.getByRole("button", { name: /2×2×2/ }).click();
    await expect(viewer).toHaveAttribute("data-atom-count", "1152");
    await expect(viewer).toHaveAttribute("data-bond-count", "1200");
    await expect(viewer).toHaveAttribute("data-component-count", "16");

    const activeLabel = await viewer.getAttribute("aria-label");
    await page.getByRole("tab", { name: "Compare" }).click();
    await page
      .locator('input[type="file"][multiple]')
      .setInputFiles([cifPath!, cifPath!]);
    expect(await viewer.getAttribute("aria-label")).toBe(activeLabel);
    await page.getByRole("button", { name: "Compare local packing" }).click();
    const table = page.getByRole("table", {
      name: /Neptune local packing fingerprint score/,
    });
    await expect(table.locator("tbody tr").nth(1)).toContainText("100.00");

    await page.screenshot({
      path: "test-results/c8-btbt-ui.png",
      fullPage: true,
    });
    expect(failures).toEqual([]);
  },
);
