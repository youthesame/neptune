import { expect, test, type Page } from "@playwright/test";

function collectFailures(page: Page) {
  const failures: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") failures.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => failures.push(`pageerror: ${error.message}`));
  page.on("requestfailed", (request) =>
    failures.push(`requestfailed: ${request.url()}`),
  );
  return failures;
}

async function openSodiumChloride(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /Sodium chloride/ }).click();
  await expect(
    page.getByRole("img", { name: /Interactive 3D view/ }),
  ).toBeVisible();
}

test("reclaims the sidebar width and keeps structure information closed by default", async ({
  page,
}) => {
  await openSodiumChloride(page);
  await expect(page.locator(".left-panel")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const viewer = page.getByRole("img", { name: /Interactive 3D view/ });
  expect((await viewer.boundingBox())!.width).toBeGreaterThan(800);

  const trigger = page.getByRole("button", { name: "Structure information" });
  await trigger.focus();
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Structure information" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("table", { name: "" })).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("offers all mathematically defined camera actions and responsive inspector access", async ({
  page,
}) => {
  await openSodiumChloride(page);
  for (const name of [
    "View along direct lattice vector a",
    "View along direct lattice vector b",
    "View along direct lattice vector c",
    "View along reciprocal vector a star, normal to the (100) plane",
    "View along reciprocal vector b star, normal to the (010) plane",
    "View along reciprocal vector c star, normal to the (001) plane",
  ]) {
    const button = page.getByRole("button", { name });
    await expect(button).toBeEnabled();
    await button.click();
  }
  await page.keyboard.press("Alt+KeyA");
  await page.keyboard.press("Alt+Shift+KeyC");

  await page.setViewportSize({ width: 1000, height: 700 });
  await expect(
    page.getByRole("complementary", { name: "Inspector" }),
  ).not.toBeInViewport();
  await page.getByRole("button", { name: "Inspector", exact: true }).click();
  await expect(
    page.getByRole("complementary", { name: "Inspector" }),
  ).toBeInViewport();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Open file" })).toBeVisible();
  const inspectorButton = page.getByRole("button", {
    name: "Inspector",
    exact: true,
  });
  await expect(inspectorButton).toBeInViewport();
  await expect(page.getByText("Export", { exact: true })).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "Close inspector" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close inspector" }).click();
  const toolbar = page.locator(".viewport-toolbar");
  await toolbar.evaluate((element) =>
    element.scrollTo({ left: element.scrollWidth }),
  );
  await expect(
    page.getByRole("button", {
      name: "View along reciprocal vector c star, normal to the (001) plane",
    }),
  ).toBeInViewport();
});

test("runs first-class contact presets and exposes editable criteria", async ({
  page,
}) => {
  await openSodiumChloride(page);
  await page.getByRole("tab", { name: "Analyze" }).click();

  await page.getByRole("radio", { name: "Short contacts" }).click();
  await page.getByLabel("Gap / tolerance (Å)").fill("0.15");
  await page.getByLabel("Bonded pairs").selectOption("exclude");
  await page.getByLabel("Molecular relation").selectOption("intermolecular");
  await page
    .getByRole("button", { name: /Run short-contact analysis/ })
    .click();
  await expect(page.getByText("Results").last()).toBeVisible();

  await page.getByRole("radio", { name: "Hydrogen-bond-like" }).click();
  await expect(page.getByLabel("H···A maximum (Å)")).toHaveValue("2.6");
  await expect(
    page.getByText(/chemically incomplete, non-proprietary/),
  ).toBeVisible();

  await page.getByRole("radio", { name: "Arbitrary pair" }).click();
  await page.getByLabel("Element A").fill("Na");
  await page.getByLabel("Element B").fill("Cl");
  await page.getByLabel("Minimum (Å)").fill("2");
  await page.getByLabel("Maximum (Å)").fill("4");
  await page.getByRole("button", { name: /Run pair analysis/ }).click();
  await expect(page.locator(".contact-results button").first()).toBeVisible();
});

test("keeps selection explicit and applies atom or whole-component colors", async ({
  page,
}) => {
  await openSodiumChloride(page);
  await page.getByRole("button", { name: "Structure information" }).click();
  const rows = page.locator(".atom-info-table tbody tr");
  await rows.nth(0).click();
  await rows.nth(1).click({ modifiers: ["Shift"] });
  await page
    .getByRole("button", { name: "Close structure information" })
    .click();
  await expect(page.getByText("2 atoms selected")).toBeVisible();
  await page.getByRole("button", { name: "Edit selection" }).click();
  await page.getByLabel("Selected color").fill("#ff3366");
  await page.getByRole("button", { name: "Color selected atoms" }).click();
  await page
    .getByRole("button", { name: "Color their whole components" })
    .click();
  await page
    .getByRole("button", { name: "Clear colors in selected scope" })
    .click();
  await page.getByRole("button", { name: "Reset all custom colors" }).click();
  await expect(
    page.getByText(/Color precedence is atom override/),
  ).toBeVisible();
});

test("filters disorder without mutating source data", async ({ page }) => {
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles("tests/e2e/synthetic-disorder.cif");
  await page.getByRole("tab", { name: "Analyze" }).click();
  await expect(page.getByText("Assembly A")).toBeVisible();
  await expect(page.getByText(/Group 1/)).toBeVisible();
  const before = await page.getByText(/source atoms ·/).textContent();
  await page.getByText("Group 2").locator("..").getByRole("checkbox").uncheck();
  await expect(page.getByText(/2 displayed/)).toBeVisible();
  expect(await page.getByText(/source atoms ·/).textContent()).toContain(
    "3 source atoms",
  );
  expect(before).toContain("3 source atoms");
});

test("compares multiple local CIFs without replacing the active structure", async ({
  page,
}) => {
  await openSodiumChloride(page);
  const activeTitle = await page
    .getByRole("img", { name: /Interactive 3D view/ })
    .getAttribute("aria-label");
  await page.getByRole("tab", { name: "Compare" }).click();
  await page
    .locator('input[type="file"][multiple]')
    .setInputFiles([
      "tests/e2e/synthetic-molecule.cif",
      "tests/e2e/synthetic-molecule.cif",
    ]);
  await expect(page.getByText("synthetic-molecule.cif").first()).toBeVisible();
  expect(
    await page
      .getByRole("img", { name: /Interactive 3D view/ })
      .getAttribute("aria-label"),
  ).toBe(activeTitle);
  await page.getByRole("button", { name: "Compare local packing" }).click();
  const table = page.getByRole("table", {
    name: /Neptune local packing fingerprint score/,
  });
  await expect(table).toBeVisible();
  await expect(table.locator("tbody tr").nth(1)).toContainText("100.00");
  await page.getByRole("tab", { name: "Display" }).click();
  await page.getByRole("tab", { name: "Compare" }).click();
  await expect(page.getByText("synthetic-molecule.cif")).toHaveCount(2);
  await expect(
    page.getByText(
      /not a probability, polymorph classifier, or CCDC packing similarity/,
    ),
  ).toBeVisible();
});

test("reports periodic-network references as unavailable", async ({ page }) => {
  await openSodiumChloride(page);
  await page.getByRole("tab", { name: "Compare" }).click();
  await page
    .locator('input[type="file"][multiple]')
    .setInputFiles([
      "public/samples/diamond.cif",
      "public/samples/diamond.cif",
    ]);
  await page.getByRole("button", { name: "Compare local packing" }).click();
  const rows = page.locator(".comparison-table tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("N/A");
  await expect(rows.nth(0)).toContainText(
    "Periodic networks do not have finite molecular environments",
  );
  await expect(rows.nth(1)).toContainText("N/A");
});

test("makes no off-origin requests and supports repository-subpath assets", async ({
  page,
}) => {
  const failures = collectFailures(page);
  const offOrigin: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== "http://127.0.0.1:4187") offOrigin.push(request.url());
  });
  const response = await page.request.get("/");
  const html = await response.text();
  expect(html).toMatch(/(?:src|href)="\.\/assets\//);
  await page.goto("/");
  await page.getByRole("button", { name: /Benzene/ }).click();
  await expect(
    page.getByRole("img", { name: /Interactive 3D view/ }),
  ).toBeVisible();
  expect(offOrigin).toEqual([]);
  expect(failures).toEqual([]);
});
