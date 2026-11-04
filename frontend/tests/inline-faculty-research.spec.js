import { expect, test } from "@playwright/test";

const API = process.env.DEAN_RESEARCH_AUTOCOMPLETE_TEST_API;
test.skip(API !== "http://127.0.0.1:8765", "Start tests.research_suggestions_browser_server first.");
test.use({ channel: "chromium" });

async function enter(page, request, role, path) {
  const email = role === "dean" ? "dean@srhu.edu.in" : "vishal@srhu.edu.in";
  const response = await request.post(`${API}/auth/login`, { data: { email, password: "Browser-test-only-123!" } });
  expect(response.ok(), await response.text()).toBeTruthy();
  await page.addInitScript((body) => sessionStorage.setItem("cc_auth_session", JSON.stringify({
    access_token: body.access_token, user: body.user, issued_at: Date.now(), expires_at: Date.now() + body.expires_in * 1000,
  })), await response.json());
  await page.goto(path || `/${role}/research`);
}

test("Event Manager faculty navigation keeps its existing behavior", async ({ page, request }) => {
  await enter(page, request, "event_manager");
  await page.getByRole("link", { name: "Faculty-wise", exact: true }).click();
  await expect(page).toHaveURL(/\/event_manager\/research\/faculty$/);
  await expect(page.getByRole("heading", { name: "Faculty-wise Research", exact: true })).toBeVisible();
});

for (const role of ["dean"]) {
  for (const width of [1440, 390]) {
    test(`${role} faculty search and selection stay on Research at ${width}px`, async ({ page, request }, testInfo) => {
      await page.setViewportSize({ width, height: 950 });
      await enter(page, request, role);
      const path = `/${role}/research`;
      let documentNavigations = 0;
      page.on("request", (request) => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documentNavigations += 1; });
      await page.getByTitle("Show faculty-wise research on this page").click();
      expect(new URL(page.url()).pathname).toBe(path);
      const panel = page.getByRole("region", { name: "Faculty-wise research", exact: true });
      await expect(panel.getByRole("cell", { name: "Megha Sen", exact: true })).toBeVisible();
      const search = page.getByRole(role === "dean" ? "combobox" : "textbox", { name: "Search by teacher or title", exact: true });
      await search.fill("Megha");
      await page.getByRole("option", { name: /Megha Sen/ }).click();
      await expect(page).toHaveURL(/faculty=/);
      expect(new URL(page.url()).pathname).toBe(path);
      expect(new URL(page.url()).searchParams.has("q")).toBeFalsy();
      expect(documentNavigations).toBe(0);
      await expect(page.getByRole("status").filter({ hasText: "Showing the research of" })).toContainText("Megha Sen");
      await expect(page.getByRole("link", { name: /Gravitational design/ })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Next", exact: true })).toBeEnabled();
      await page.screenshot({ path: testInfo.outputPath(`inline-faculty-${role}-${width}.png`), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
      await page.reload();
      await expect(panel).toBeVisible();
      await page.getByRole("button", { name: "Show everyone", exact: true }).click();
      await expect(page.getByRole("link", { name: /Gravitational design/ })).toBeVisible();
      expect(new URL(page.url()).pathname).toBe(path);
      await page.getByTitle("Show faculty-wise research on this page").click();
      await expect(panel).toHaveCount(0);
      expect(new URL(page.url()).pathname).toBe(path);
    });
  }

  test(`${role} inline faculty preserves category and year filters and exports`, async ({ page, request }) => {
    const path = `/${role}/research/category/patent`;
    await enter(page, request, role, `${path}?year=2026-27&per=50`);
    await page.getByTitle("Show faculty-wise research on this page").click();
    const panel = page.getByRole("region", { name: "Faculty-wise research", exact: true });
    await expect(panel.getByRole("cell", { name: "Gauri Rao", exact: true })).toBeVisible();
    await expect(panel.getByRole("cell", { name: "Megha Sen", exact: true })).toHaveCount(0);
    const summary = page.waitForEvent("download");
    await panel.getByRole("button", { name: "Faculty summary Excel", exact: true }).click();
    expect((await summary).suggestedFilename()).toContain(".xlsx");
    await panel.getByRole("button", { name: "View Gauri Rao's research", exact: true }).click();
    expect(new URL(page.url()).pathname).toBe(path);
    expect(new URL(page.url()).searchParams.get("year")).toBe("2026-27");
    expect(new URL(page.url()).searchParams.get("per")).toBe("50");
    await expect(page.getByRole("link", { name: /Gravitational design/ })).toBeVisible();
    const excel = page.waitForEvent("download");
    await panel.getByRole("button", { name: "Download Gauri Rao's research as Excel", exact: true }).click();
    expect((await excel).suggestedFilename()).toContain(".xlsx");
    const pdf = page.waitForEvent("download");
    await panel.getByRole("button", { name: "Download Gauri Rao's research CV as PDF", exact: true }).click();
    expect((await pdf).suggestedFilename()).toContain(".pdf");
  });

  test(`${role} old faculty link opens the existing Research view`, async ({ page, request }) => {
    await enter(page, request, role, `/${role}/research/faculty?q=Megha&year=2026-27`);
    await expect(page).toHaveURL(/view=faculty/);
    expect(new URL(page.url()).pathname).toBe(`/${role}/research`);
    expect(new URL(page.url()).searchParams.get("q")).toBe("Megha");
    await expect(page.getByRole("region", { name: "Faculty-wise research", exact: true })).toBeVisible();
  });
}
