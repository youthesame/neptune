// @ts-expect-error Node typings are intentionally not part of the browser app.
import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
declare const process: { env: Record<string, string | undefined> };

const cifPath = process.env.NEPTUNE_C8_BTBT_CIF;
const local = cifPath && existsSync(cifPath) ? test : test.skip;

local(
  "validates contiguous C8-BTBT molecules in the actual UI",
  async ({ page }) => {
    test.setTimeout(60_000);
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
    const viewer = page.getByRole("application", {
      name: /Interactive 3D view/,
    });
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
    await page.getByRole("button", { name: "Structure information" }).click();
    await page.locator(".atom-info-table tbody tr").nth(1).click();
    await page
      .getByRole("button", { name: "Close structure information" })
      .click();
    await expect(viewer).toHaveAttribute("data-selected-count", "2");
    await page.getByRole("button", { name: "Edit selection" }).click();
    await page.getByRole("button", { name: "Clear selection" }).click();
    for (const [index, style] of [
      [0, "atom-only"],
      [1, "space-filling"],
      [2, "wireframe"],
    ] as const) {
      await page.getByRole("button", { name: "Structure information" }).click();
      await page.locator(".atom-info-table tbody tr").nth(index).click();
      await page
        .getByRole("button", { name: "Close structure information" })
        .click();
      await page.getByRole("button", { name: "Edit selection" }).click();
      await page.getByLabel("Selected atom display style").selectOption(style);
      await page.getByRole("button", { name: "Apply style" }).click();
      await page.getByRole("button", { name: "Clear selection" }).click();
    }
    await page.getByRole("button", { name: "Structure information" }).click();
    for (const index of [0, 1, 2])
      await page.locator(".atom-info-table tbody tr").nth(index).click();
    await page
      .getByRole("button", { name: "Close structure information" })
      .click();
    await expect(viewer).toHaveAttribute("data-selected-count", "3");
    await expect(viewer).toHaveAttribute("data-style-override-count", "3");
    const canvasBox = (await viewer.locator("canvas").boundingBox())!;
    await page.keyboard.down("Shift");
    await page.mouse.move(
      canvasBox.x + canvasBox.width * 0.45,
      canvasBox.y + canvasBox.height * 0.45,
    );
    await page.mouse.down();
    await page.mouse.move(
      canvasBox.x + canvasBox.width * 0.58,
      canvasBox.y + canvasBox.height * 0.52,
      { steps: 8 },
    );
    await page.mouse.up();
    await page.keyboard.up("Shift");
    const rotatedQuaternion = await viewer.getAttribute(
      "data-structure-quaternion",
    );
    expect(rotatedQuaternion).not.toBe("0.000000,0.000000,0.000000,1.000000");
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
    await expect(viewer).toHaveAttribute("data-style-override-count", "3");
    await expect(viewer).toHaveAttribute(
      "data-structure-quaternion",
      rotatedQuaternion!,
    );
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(viewer).toHaveAttribute(
      "data-structure-quaternion",
      "0.000000,0.000000,0.000000,1.000000",
    );
    const fittedBounds = JSON.parse(
      (await viewer.getAttribute("data-fit-bounds-projection"))!,
    ) as number[][];
    expect(
      Math.max(...fittedBounds.flatMap(([x, y]) => [Math.abs(x), Math.abs(y)])),
    ).toBeLessThanOrEqual(1.001);
    await page.getByRole("button", { name: /1×1×1/ }).click();
    await expect(viewer).toHaveAttribute("data-atom-count", "144");
    await expect(viewer).toHaveAttribute("data-bond-count", "150");
    await expect(viewer).toHaveAttribute("data-style-override-count", "3");

    await page.getByRole("tab", { name: "Display" }).click();
    for (const style of [
      "ball-and-stick",
      "space-filling",
      "wireframe",
      "atom-only",
      "stick",
    ])
      await page.getByLabel("Global display style").selectOption(style);
    await page.getByRole("button", { name: "Toggle theme" }).click();
    await page.getByRole("button", { name: /perspective/ }).click();
    await page.screenshot({
      path: "test-results/final-c8-light-stick-mixed.png",
      fullPage: true,
    });
    await page.getByRole("button", { name: /orthographic/ }).click();
    await page.getByLabel("Global display style").selectOption("wireframe");
    await page.getByRole("button", { name: "Toggle theme" }).click();
    await page.screenshot({
      path: "test-results/final-c8-dark-wireframe-mixed.png",
      fullPage: true,
    });

    const luminanceRange = await viewer
      .locator("canvas")
      .evaluate((canvas: HTMLCanvasElement) => {
        const context = canvas.getContext("webgl2", {
          preserveDrawingBuffer: true,
        });
        if (!context) throw new Error("WebGL readback unavailable");
        const pixels = new Uint8Array(canvas.width * canvas.height * 4);
        context.readPixels(
          0,
          0,
          canvas.width,
          canvas.height,
          context.RGBA,
          context.UNSIGNED_BYTE,
          pixels,
        );
        let minimum = 255;
        let maximum = 0;
        for (let offset = 0; offset < pixels.length; offset += 4) {
          const luminance =
            pixels[offset] * 0.2126 +
            pixels[offset + 1] * 0.7152 +
            pixels[offset + 2] * 0.0722;
          if (luminance > 20) {
            minimum = Math.min(minimum, luminance);
            maximum = Math.max(maximum, luminance);
          }
        }
        return maximum - minimum;
      });
    expect(luminanceRange).toBeGreaterThan(80);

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
