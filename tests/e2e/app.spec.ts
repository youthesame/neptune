import { expect, test } from "@playwright/test";
test("opens a sample and changes viewer controls", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /Inspect crystal structures/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Sodium chloride/ }).click();
  await expect(page.getByText(/source atoms/).last()).toBeVisible();
  await page.getByLabel("Display style").selectOption("wireframe");
  await page.getByRole("tab", { name: "Packing" }).click();
  await page.getByRole("button", { name: /2×2×2/ }).click();
  await expect(page.getByText(/displayed/).last()).toBeVisible();
});

test("keeps the viewer and file control usable on responsive layouts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto("/");
  await page.getByRole("button", { name: /Benzene/ }).click();
  const viewer = page.getByRole("img", { name: /Interactive 3D view/ });
  await expect(viewer).toBeVisible();
  expect((await viewer.boundingBox())!.width).toBeGreaterThan(300);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Open file" })).toBeVisible();
});

test("shows packing errors and supports table-driven measurements", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Sodium chloride/ }).click();
  await page.getByRole("tab", { name: "Packing" }).click();
  await page.getByLabel("a minimum").fill("1");
  await expect(page.getByRole("alert")).toContainText(/minimum ≤ maximum/);

  await page.getByRole("tab", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Distance" }).click();
  const rows = page.locator(".atom-table button");
  await rows.nth(0).click();
  await rows.nth(1).click();
  await expect(page.locator(".panel-content .result").first()).toContainText(
    "distance",
  );
});
