import { expect, test } from "@playwright/test";

const API = process.env.DEAN_RESEARCH_AUTOCOMPLETE_TEST_API;
test.skip(API !== "http://127.0.0.1:8765", "Start tests.research_suggestions_browser_server first.");
test.use({ channel: "chromium" });

async function enter(page, request, path = "/dean/research", email = "dean@srhu.edu.in") {
  const response = await request.post(`${API}/auth/login`, { data: { email, password: "Browser-test-only-123!" } });
  expect(response.ok()).toBeTruthy();
  await page.addInitScript((body) => sessionStorage.setItem("cc_auth_session", JSON.stringify({
    access_token: body.access_token, user: body.user, issued_at: Date.now(), expires_at: Date.now() + body.expires_in * 1000,
  })), await response.json());
  await page.goto(path);
}

for (const width of [1440, 390]) {
  test(`Dean record autocomplete works across pages at ${width}px`, async ({ page, request }, testInfo) => {
    await page.setViewportSize({ width, height: 950 });
    await enter(page, request);
    const search = page.getByRole("combobox", { name: "Search by title or teacher", exact: true });
    await search.fill("G");
    await expect(page.getByRole("option", { name: /Gauri Rao/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /Megha Sen/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /Genomics record 00/ })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`dean-suggestions-${width}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
    await search.fill("genomics record 07");
    await page.getByRole("option", { name: /Genomics record 07/ }).click();
    await expect(search).toHaveValue("Genomics record 07");
    await expect(page).toHaveURL(/q=Genomics\+record\+07/);
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Genomics record 07/ })).toBeVisible();
    await page.getByRole("button", { name: "Clear search", exact: true }).click();
    await expect(search).toHaveValue("");
    await expect(page).not.toHaveURL(/[?&]q=/);
    await search.fill("g");
    await expect(page.getByRole("option", { name: /Gauri Rao/ })).toBeVisible();
    await search.press("ArrowDown");
    await search.press("Enter");
    await expect(search).toHaveValue("Gauri Rao");
    await expect(page).toHaveURL(/q=Gauri\+Rao/);
    await search.fill("zzzz-no-research-match");
    await expect(page.getByText("No suggestions. You can keep typing.", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/q=zzzz-no-research-match/);
    await search.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await search.fill("g");
    await expect(page.getByRole("option", { name: /Megha Sen/ })).toBeVisible();
    const lastLabel = await page.getByRole("listbox").getByRole("option").last().locator("span").first().innerText();
    await search.press("ArrowUp");
    await search.press("Enter");
    await expect(search).toHaveValue(lastLabel);
  });
}

test("Every category search and Faculty-wise Research provide contextual suggestions", async ({ page, request }) => {
  await enter(page, request, "/dean/research/category/patent");
  const recordsSearch = page.getByRole("combobox", { name: "Search by title or teacher", exact: true });
  await recordsSearch.fill("g");
  await expect(page.getByRole("option", { name: /Gravitational design/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /Genomics/ })).toHaveCount(0);
  await expect(page.getByRole("option", { name: /Megha Sen/ })).toHaveCount(0);
  await page.getByRole("option", { name: /Gravitational design/ }).click();
  await expect(page).toHaveURL(/\/category\/patent\?q=Gravitational\+design/);
  await page.goto("/dean/research/faculty");
  const facultySearch = page.getByRole("combobox", { name: "Search by teacher or title", exact: true });
  await facultySearch.fill("g");
  await page.getByRole("option", { name: /Megha Sen/ }).click();
  await expect(facultySearch).toHaveValue("");
  await expect(page).toHaveURL(/faculty=/);
  expect(new URL(page.url()).pathname).toBe("/dean/research");
  await expect(page.getByRole("cell", { name: "Megha Sen", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Show everyone", exact: true }).click();
  await expect(page).not.toHaveURL(/[?&]faculty=/);
  await expect(page.getByRole("link", { name: /Gravitational design/ })).toBeVisible();
  await facultySearch.fill("genomics record 39");
  await expect(page.getByRole("option", { name: /Genomics record 39/ })).toBeVisible();
  await facultySearch.press("Tab");
  await expect(page.getByRole("listbox")).toHaveCount(0);
});

test("Late suggestions cannot replace a newer query and API failures preserve free-text search", async ({ page, request }) => {
  await enter(page, request);
  let released = false;
  await page.route("**/dean/research/search-suggestions?**", async (route) => {
    const response = await route.fetch();
    if (new URL(route.request().url()).searchParams.get("q") === "Gen") {
      await new Promise((resolve) => setTimeout(resolve, 450));
      released = true;
    }
    try { await route.fulfill({ response }); } catch { /* The obsolete browser request was aborted. */ }
  });
  const search = page.getByRole("combobox", { name: "Search by title or teacher", exact: true });
  const oldRequest = page.waitForRequest((r) => r.url().includes("search-suggestions") && new URL(r.url()).searchParams.get("q") === "Gen");
  await search.fill("Gen");
  await oldRequest;
  await search.fill("Gra");
  await expect(page.getByRole("option", { name: /Gravitational design/ })).toBeVisible();
  await expect.poll(() => released).toBeTruthy();
  await expect(page.getByRole("option", { name: /Genomics/ })).toHaveCount(0);
  await page.unroute("**/dean/research/search-suggestions?**");
  await page.route("**/dean/research/search-suggestions?**", (route) => route.fulfill({ status: 503, json: { detail: "Suggestions unavailable" } }));
  await search.fill("Genomics");
  await expect(page.getByText("Suggestions unavailable. You can still search.", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/q=Genomics/);
  await expect(page.getByRole("link", { name: /Genomics record 44/ })).toBeVisible();
});

test("Event Manager and teacher search controls retain their existing behavior", async ({ page, request }) => {
  await enter(page, request, "/event_manager/research", "vishal@srhu.edu.in");
  await expect(page.getByRole("textbox", { name: "Search by title or teacher", exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Search by title or teacher", exact: true })).toHaveCount(0);
});
