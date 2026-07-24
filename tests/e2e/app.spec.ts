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
    page.getByRole("application", { name: /Interactive 3D view/ }),
  ).toBeVisible();
}

async function openWater(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /Water/ }).click();
  await expect(
    page.getByRole("application", { name: /Interactive 3D view/ }),
  ).toBeVisible();
}

const numericAttribute = async (
  locator: ReturnType<Page["locator"]>,
  name: string,
) =>
  (await locator.getAttribute(name))!.split(",").map((value) => Number(value));

const jsonAttribute = async <T>(
  locator: ReturnType<Page["locator"]>,
  name: string,
): Promise<T> => JSON.parse((await locator.getAttribute(name))!);

async function dragWithModifier(
  page: Page,
  key: "Shift" | "Meta" | "Alt" | "Control",
  start: { x: number; y: number },
  end: { x: number; y: number },
) {
  await page.keyboard.down(key);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up(key);
  await page.waitForTimeout(50);
}

async function selectionPixels(page: Page) {
  return page
    .locator(".viewer canvas")
    .evaluate((canvas: HTMLCanvasElement) => {
      const context = canvas.getContext("webgl2", {
        preserveDrawingBuffer: true,
      });
      if (!context) throw new Error("WebGL readback unavailable");
      const width = canvas.width;
      const height = canvas.height;
      const data = new Uint8Array(width * height * 4);
      context.readPixels(
        0,
        0,
        width,
        height,
        context.RGBA,
        context.UNSIGNED_BYTE,
        data,
      );
      let count = 0;
      let rimCount = 0;
      let sumX = 0;
      let sumY = 0;
      let axisRed = 0;
      let axisGreen = 0;
      let axisBlue = 0;
      for (let offset = 0; offset < data.length; offset += 4) {
        const red = data[offset];
        const green = data[offset + 1];
        const blue = data[offset + 2];
        if (red > 180 && red - green > 45 && red - blue > 35) axisRed += 1;
        if (green > 150 && green - red > 25 && green - blue > 15)
          axisGreen += 1;
        if (blue > 170 && blue - red > 35 && blue - green > 15) axisBlue += 1;
        if (red > 130 && blue > 65 && red - green > 45 && blue - green > 25)
          rimCount += 1;
        if (red > 130 && blue > 65 && red - green > 55 && blue - green > 40) {
          const pixel = offset / 4;
          count += 1;
          sumX += pixel % width;
          sumY += height - 1 - Math.floor(pixel / width);
        }
      }
      return {
        count,
        rimCount,
        x: count ? sumX / count : 0,
        y: count ? sumY / count : 0,
        width,
        height,
        axisRed,
        axisGreen,
        axisBlue,
      };
    });
}

test("reclaims the sidebar width and keeps structure information closed by default", async ({
  page,
}) => {
  await openSodiumChloride(page);
  await expect(page.locator(".left-panel")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const viewer = page.getByRole("application", { name: /Interactive 3D view/ });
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

test("toggles multiple selections and keeps style and color overrides independent", async ({
  page,
}) => {
  await openSodiumChloride(page);
  const viewer = page.getByRole("application", {
    name: /Interactive 3D view/,
  });
  await page.getByRole("button", { name: "Structure information" }).click();
  const dialog = page.getByRole("dialog", { name: "Structure information" });
  const rows = dialog.locator(".atom-info-table tbody tr");

  await rows.nth(0).click();
  await rows.nth(1).click();
  await expect(dialog.getByText("2 selected", { exact: true })).toBeVisible();
  await rows.nth(0).click();
  await expect(dialog.getByText("1 selected", { exact: true })).toBeVisible();

  const firstCheckbox = rows.nth(0).getByRole("checkbox");
  await firstCheckbox.focus();
  await page.keyboard.press("Space");
  await expect(firstCheckbox).toBeChecked();
  await expect(dialog.getByText("2 selected", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Close structure information" })
    .click();

  await expect(page.getByText("2 atoms selected")).toBeVisible();
  await expect(viewer).toHaveAttribute("data-selected-count", "2");
  const sceneRevision = await viewer.getAttribute("data-scene-revision");
  await page.getByRole("button", { name: "Edit selection" }).click();
  const styleSelect = page.getByLabel("Selected atom display style");
  await expect(page.getByRole("button", { name: "Apply style" })).toHaveCount(
    0,
  );
  for (const style of [
    "ball-and-stick",
    "stick",
    "space-filling",
    "wireframe",
    "atom-only",
  ]) {
    await styleSelect.selectOption(style);
    await expect(viewer).toHaveAttribute("data-style-override-count", "2");
    await expect(viewer).toHaveAttribute("data-scene-revision", sceneRevision!);
  }
  await styleSelect.selectOption("inherit-global");
  await expect(viewer).toHaveAttribute("data-style-override-count", "0");

  await page
    .getByRole("textbox", { name: "Selected color", exact: true })
    .fill("#ff3366");
  await page.getByRole("button", { name: "Color selected atoms" }).click();
  await styleSelect.selectOption("wireframe");
  await page.getByRole("button", { name: "Reset all custom colors" }).click();
  await expect(viewer).toHaveAttribute("data-style-override-count", "2");
  await page.getByRole("button", { name: "Reset all style overrides" }).click();
  await expect(viewer).toHaveAttribute("data-style-override-count", "0");
  await expect(
    page.getByText(/Color and style overrides are independent/),
  ).toBeVisible();

  await page.getByRole("button", { name: "Clear selection" }).click();
  await expect(viewer).toHaveAttribute("data-selected-count", "0");
  await expect(page.getByText("2 atoms selected")).toHaveCount(0);
  await expect(page.locator(".status")).toContainText("0 selected");
});

test("renders colored axes and visible selection rims in every style and theme", async ({
  page,
}) => {
  await openSodiumChloride(page);
  const viewer = page.getByRole("application", {
    name: /Interactive 3D view/,
  });
  const initialPixels = await selectionPixels(page);
  expect(initialPixels.axisRed).toBeGreaterThan(20);
  expect(initialPixels.axisGreen).toBeGreaterThan(20);
  expect(initialPixels.axisBlue).toBeGreaterThan(20);

  await page.getByRole("button", { name: "Structure information" }).click();
  await page.locator(".atom-info-table tbody tr").last().click();
  await page
    .getByRole("button", { name: "Close structure information" })
    .click();

  const styleSelect = page.getByLabel("Global display style");
  for (const theme of ["dark", "light"] as const) {
    if (theme === "light")
      await page.getByRole("button", { name: "Toggle theme" }).click();
    for (const style of [
      "ball-and-stick",
      "stick",
      "space-filling",
      "wireframe",
      "atom-only",
    ]) {
      await styleSelect.selectOption(style);
      await expect(viewer).toHaveAttribute("data-selected-count", "1");
      await page.waitForTimeout(30);
      const pixels = await selectionPixels(page);
      expect(
        pixels.rimCount,
        `${theme} ${style} selection rim should be visible`,
      ).toBeGreaterThan(10);
      await page.screenshot({
        path: `test-results/final-nacl-${theme}-${style}.png`,
        fullPage: true,
      });
    }
  }
});

test("uses trackball drag and constrains Shift drag to the view plane", async ({
  page,
}) => {
  await openSodiumChloride(page);
  const viewer = page.getByRole("application", { name: /Interactive 3D view/ });
  const canvas = viewer.locator("canvas");
  const box = (await canvas.boundingBox())!;
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const endPoint = { x: center.x + 90, y: center.y + 55 };

  const initialQuaternion = await viewer.getAttribute(
    "data-structure-quaternion",
  );
  const initialCamera = await viewer.getAttribute("data-camera-position");
  const initialReference = await viewer.getAttribute(
    "data-reference-projection",
  );
  const initialStructure = await viewer.getAttribute(
    "data-structure-projection",
  );
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(endPoint.x, endPoint.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(50);
  await expect(viewer).not.toHaveAttribute(
    "data-structure-quaternion",
    initialQuaternion!,
  );
  await expect(viewer).toHaveAttribute("data-camera-position", initialCamera!);
  await expect(viewer).not.toHaveAttribute(
    "data-reference-projection",
    initialReference!,
  );
  await expect(viewer).not.toHaveAttribute(
    "data-structure-projection",
    initialStructure!,
  );

  const quaternionAfterPlain = await viewer.getAttribute(
    "data-structure-quaternion",
  );
  const referenceAfterPlain = JSON.parse(
    (await viewer.getAttribute("data-reference-projection"))!,
  ) as number[][];
  const structureAfterPlain = JSON.parse(
    (await viewer.getAttribute("data-structure-projection"))!,
  ) as number[][];
  await dragWithModifier(page, "Shift", center, {
    x: center.x + 80,
    y: center.y,
  });
  await expect(viewer).not.toHaveAttribute(
    "data-structure-quaternion",
    quaternionAfterPlain!,
  );
  const referenceAfterShift = JSON.parse(
    (await viewer.getAttribute("data-reference-projection"))!,
  ) as number[][];
  const structureAfterShift = JSON.parse(
    (await viewer.getAttribute("data-structure-projection"))!,
  ) as number[][];
  expect(referenceAfterShift.map((point) => point.slice(0, 2))).not.toEqual(
    referenceAfterPlain.map((point) => point.slice(0, 2)),
  );
  expect(structureAfterShift.map((point) => point.slice(0, 2))).not.toEqual(
    structureAfterPlain.map((point) => point.slice(0, 2)),
  );
  for (let index = 0; index < referenceAfterPlain.length; index += 1)
    expect(referenceAfterShift[index][2]).toBeCloseTo(
      referenceAfterPlain[index][2],
      5,
    );
  for (let index = 0; index < structureAfterPlain.length; index += 1)
    expect(structureAfterShift[index][2]).toBeCloseTo(
      structureAfterPlain[index][2],
      5,
    );
  await expect(viewer).toHaveAttribute("data-camera-position", initialCamera!);
  await page.screenshot({
    path: "test-results/rigid-model-rotation.png",
    fullPage: true,
  });

  const cameraBeforePan = await numericAttribute(
    viewer,
    "data-camera-position",
  );
  const targetBeforePan = await numericAttribute(viewer, "data-camera-target");
  await dragWithModifier(page, "Meta", center, {
    x: center.x + 65,
    y: center.y - 35,
  });
  const cameraAfterPan = await numericAttribute(viewer, "data-camera-position");
  const targetAfterPan = await numericAttribute(viewer, "data-camera-target");
  for (let index = 0; index < 3; index += 1)
    expect(cameraAfterPan[index] - cameraBeforePan[index]).toBeCloseTo(
      targetAfterPan[index] - targetBeforePan[index],
      5,
    );

  const perspectiveDistanceBefore = Math.hypot(
    ...cameraAfterPan.map((value, index) => value - targetAfterPan[index]),
  );
  await dragWithModifier(page, "Control", center, {
    x: center.x,
    y: center.y + 60,
  });
  const cameraAfterZoom = await numericAttribute(
    viewer,
    "data-camera-position",
  );
  const targetAfterZoom = await numericAttribute(viewer, "data-camera-target");
  const perspectiveDistanceAfter = Math.hypot(
    ...cameraAfterZoom.map((value, index) => value - targetAfterZoom[index]),
  );
  expect(perspectiveDistanceAfter).toBeGreaterThan(perspectiveDistanceBefore);

  await page.getByRole("button", { name: /perspective/ }).click();
  const orthoBefore = Number(
    await viewer.getAttribute("data-orthographic-zoom"),
  );
  await dragWithModifier(page, "Control", center, {
    x: center.x,
    y: center.y - 55,
  });
  const orthoAfter = Number(
    await viewer.getAttribute("data-orthographic-zoom"),
  );
  expect(orthoAfter).toBeGreaterThan(orthoBefore);

  const quaternionBeforeNoop = await viewer.getAttribute(
    "data-structure-quaternion",
  );
  await page.keyboard.down("Shift");
  await page.keyboard.down("Alt");
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(endPoint.x, endPoint.y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await page.keyboard.up("Shift");
  await expect(viewer).toHaveAttribute(
    "data-structure-quaternion",
    quaternionBeforeNoop!,
  );
  await expect(viewer).toHaveAttribute("data-axes-depth-test", "true");
  await expect(viewer).toHaveAttribute("data-labels-depth-test", "true");
});

test("uses a freeform lasso with toggle semantics and cancels safely", async ({
  page,
}) => {
  await openSodiumChloride(page);
  const viewer = page.getByRole("application", { name: /Interactive 3D view/ });
  const canvas = viewer.locator("canvas");
  const box = (await canvas.boundingBox())!;
  const points = [
    [box.x + 8, box.y + 8],
    [box.x + box.width - 8, box.y + 20],
    [box.x + box.width * 0.72, box.y + box.height * 0.52],
    [box.x + box.width - 15, box.y + box.height - 10],
    [box.x + 10, box.y + box.height - 8],
  ];
  await page.keyboard.down("Alt");
  await page.mouse.move(points[0][0], points[0][1]);
  await page.mouse.down();
  for (const [x, y] of points.slice(1))
    await page.mouse.move(x, y, { steps: 4 });
  const polygon = page.locator(".selection-lasso polygon");
  await expect(polygon).toBeVisible();
  const drawnPoints = (await polygon.getAttribute("points"))!.split(" ");
  expect(drawnPoints.length).toBeGreaterThan(8);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(page.locator(".selection-lasso")).toHaveCount(0);
  const selected = Number(await viewer.getAttribute("data-selected-count"));
  expect(selected).toBeGreaterThan(1);

  await page.keyboard.down("Alt");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.up("Alt");
  await expect(viewer).toHaveAttribute("data-selected-count", String(selected));

  await page.keyboard.down("Alt");
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + 50, { steps: 4 });
  await expect(page.locator(".selection-lasso")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.up("Alt");
  await expect(page.locator(".selection-lasso")).toHaveCount(0);
  await expect(viewer).toHaveAttribute("data-selected-count", String(selected));

  await page.keyboard.down("Alt");
  await page.mouse.move(points[0][0], points[0][1]);
  await page.mouse.down();
  for (const [x, y] of points.slice(1))
    await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(viewer).toHaveAttribute("data-selected-count", "0");
});

test("plain clicks measure in order and reset recovers rotated zoomed bounds", async ({
  page,
}) => {
  await openWater(page);
  const viewer = page.getByRole("application", { name: /Interactive 3D view/ });
  const canvas = viewer.locator("canvas");
  const box = (await canvas.boundingBox())!;
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await dragWithModifier(page, "Shift", center, {
    x: center.x + 80,
    y: center.y + 35,
  });
  await dragWithModifier(page, "Meta", center, {
    x: center.x + 120,
    y: center.y - 70,
  });
  await dragWithModifier(page, "Control", center, {
    x: center.x,
    y: center.y - 100,
  });
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(viewer).toHaveAttribute(
    "data-structure-quaternion",
    "0.000000,0.000000,0.000000,1.000000",
  );
  const bounds = await jsonAttribute<number[][]>(
    viewer,
    "data-fit-bounds-projection",
  );
  expect(bounds.length).toBe(8);
  for (const [x, y, z] of bounds) {
    expect(Math.abs(x)).toBeLessThanOrEqual(1.001);
    expect(Math.abs(y)).toBeLessThanOrEqual(1.001);
    expect(z).toBeGreaterThanOrEqual(-1.001);
    expect(z).toBeLessThanOrEqual(1.001);
  }

  await dragWithModifier(page, "Shift", center, {
    x: center.x - 70,
    y: center.y + 45,
  });
  await page.getByRole("tab", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Distance" }).click();
  const projected = await jsonAttribute<number[][]>(
    viewer,
    "data-structure-projection",
  );
  const first = projected[0];
  const second = projected
    .slice(1)
    .sort(
      (a, b) =>
        (b[0] - first[0]) ** 2 +
        (b[1] - first[1]) ** 2 -
        ((a[0] - first[0]) ** 2 + (a[1] - first[1]) ** 2),
    )[0];
  const clickProjected = async (point: number[]) =>
    page.mouse.click(
      box.x + ((point[0] + 1) * box.width) / 2,
      box.y + ((1 - point[1]) * box.height) / 2,
    );
  await clickProjected(first);
  await clickProjected(second);
  await expect(
    page.locator(".result").filter({ hasText: "distance" }),
  ).toBeVisible();
  await expect(viewer).toHaveAttribute("data-interaction-mode", "select");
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
    .getByRole("application", { name: /Interactive 3D view/ })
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
      .getByRole("application", { name: /Interactive 3D view/ })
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
    page.getByRole("application", { name: /Interactive 3D view/ }),
  ).toBeVisible();
  expect(offOrigin).toEqual([]);
  expect(failures).toEqual([]);
});
