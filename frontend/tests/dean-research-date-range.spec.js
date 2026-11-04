import { expect, test } from "@playwright/test";

const API = process.env.DEAN_RESEARCH_AUTOCOMPLETE_TEST_API;
test.skip(API !== "http://127.0.0.1:8765", "Start tests.research_suggestions_browser_server first.");
test.use({ channel: "chromium" });

async function enter(page, request, path) {
  const response = await request.post(`${API}/auth/login`, { data: { email: "dean@srhu.edu.in", password: "Browser-test-only-123!" } });
  expect(response.ok()).toBeTruthy();
  await page.addInitScript((body) => sessionStorage.setItem("cc_auth_session", JSON.stringify({
    access_token: body.access_token, user: body.user, issued_at: Date.now(), expires_at: Date.now() + body.expires_in * 1000,
  })), await response.json());
  await page.goto(path);
}

for (const width of [1440, 390]) {
  test(`Custom range stays inline and validates dates at ${width}px`, async ({ page, request }, testInfo) => {
    await page.setViewportSize({ width, height: 950 });
    await enter(page, request, "/dean/research?q=Genomics+record+07&per=50");
    const toggle = page.getByTitle("Filter by research date range");
    await toggle.click();
    const panel = page.getByRole("region", { name: "Custom research date range", exact: true });
    const start = panel.getByLabel("Start Date", { exact: true });
    const end = panel.getByLabel("End Date", { exact: true });
    const apply = panel.getByRole("button", { name: "Apply Filter", exact: true });
    await expect(panel).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(apply).toBeDisabled();
    await start.fill("01/10/2026");
    await end.fill("02/10/2026");
    const applied = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === "/dean/research/records" && url.searchParams.get("start_date") === "2026-10-01" && url.searchParams.get("end_date") === "2026-10-02";
    });
    await apply.click();
    expect((await applied).status()).toBe(200);
    await expect(page).toHaveURL(/from=2026-10-01&to=2026-10-02/);
    expect(new URL(page.url()).searchParams.get("q")).toBe("Genomics record 07");
    expect(new URL(page.url()).searchParams.get("per")).toBe("50");
    await expect(page.getByRole("link", { name: /Genomics record 07/ })).toBeVisible();
    await expect(panel).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`inline-range-${width}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
    await start.fill("11/10/2026");
    await expect(panel.getByRole("alert")).toHaveText("Start date cannot be after end date.");
    await expect(apply).toBeDisabled();
    await start.fill("01/10/2026");
    await end.fill("31/02/2026");
    await apply.click();
    await expect(panel.getByRole("alert")).toHaveText("Enter a valid end date in DD/MM/YYYY format.");
    await expect(page).toHaveURL(/to=2026-10-02/);
    await panel.getByRole("button", { name: "Clear filter", exact: true }).click();
    await expect(start).toHaveValue("");
    await expect(end).toHaveValue("");
    await expect(apply).toBeDisabled();
    await expect(page).toHaveURL((url) => !url.searchParams.has("from") && !url.searchParams.has("to"));
    await end.fill("30/09/2026");
    await apply.click();
    await expect(page).toHaveURL(/to=2026-09-30/);
    await expect(page.getByText("No research records here", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "All time", exact: true }).click();
    await expect(panel).toHaveCount(0);
    expect(new URL(page.url()).searchParams.has("to")).toBeFalsy();
    await expect(page.getByRole("link", { name: /Genomics record 07/ })).toBeVisible();
  });
}

test("Category page restores inline dates and applies open and inclusive ranges without losing filters", async ({ page, request }) => {
  await enter(page, request, "/dean/research/category/journal?q=Genomics+record+07&from=2026-09-30&to=2026-10-02&per=50&page=2");
  const panel = page.getByRole("region", { name: "Custom research date range", exact: true });
  const start = panel.getByLabel("Start Date", { exact: true });
  const end = panel.getByLabel("End Date", { exact: true });
  await expect(start).toHaveValue("30/09/2026");
  await expect(end).toHaveValue("02/10/2026");
  await start.fill("02/10/2026");
  await end.clear();
  await panel.getByRole("button", { name: "Apply Filter", exact: true }).click();
  await expect(page).toHaveURL(/\/category\/journal\?/);
  expect(new URL(page.url()).searchParams.get("from")).toBe("2026-10-02");
  expect(new URL(page.url()).searchParams.has("to")).toBeFalsy();
  expect(new URL(page.url()).searchParams.has("page")).toBeFalsy();
  expect(new URL(page.url()).searchParams.get("q")).toBe("Genomics record 07");
  await expect(page.getByText("No research records here", { exact: true })).toBeVisible();
  await page.getByTitle("Filter by research date range").click();
  await expect(panel).toHaveCount(0);
  await page.getByTitle("Filter by research date range").click();
  await expect(start).toHaveValue("02/10/2026");
  await start.fill("01/10/2026");
  await end.fill("01/10/2026");
  await panel.getByRole("button", { name: "Apply Filter", exact: true }).click();
  await expect(page.getByRole("link", { name: /Genomics record 07/ })).toBeVisible();
  await page.reload();
  await expect(start).toHaveValue("01/10/2026");
  await expect(end).toHaveValue("01/10/2026");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
