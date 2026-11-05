import { expect, test } from "@playwright/test";

const user = { id: "chunk-test-manager", name: "Test Manager", email: "manager@example.test", role: "event_manager", is_active: true, email_verified: true };

async function setup(page) {
  let documents = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents += 1;
  });
  await page.route("https://api.chunk-recovery.test/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204 });
    let json;
    if (path === "/auth/login") json = { access_token: "chunk-test-token", expires_in: 3600, user };
    else if (path === "/auth/me") json = { user };
    else if (path === "/notifications") json = { notifications: [], unread: 0 };
    else if (path.endsWith("/events")) json = { events: [], total: 0, dashboard: { all: 0, pending: 0, approved: 0, rejected: 0 } };
    else if (path === "/event-types") json = { event_types: ["Workshop"] };
    else return route.fulfill({ status: 404, json: { detail: `No fixture for ${path}` } });
    return route.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
  });
  return () => documents;
}

async function login(page) {
  await page.goto("/login");
  await page.evaluate(() => localStorage.setItem("cc_teacher_drafts_chunk-test-manager", "[]"));
  await page.getByLabel("Institutional email", { exact: true }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill("browser-fixture-password");
  await page.getByRole("button", { name: "Sign in to portal" }).click();
}

for (const chunk of ["TeacherDashboard", "ReportCustomizationModal", "TeacherShell", "EventReportButton", "Lifecycle"]) {
  test(`Event Manager login recovers when ${chunk} is missing from an older deployment`, async ({ page }) => {
    const documents = await setup(page);
    let failures = 0;
    await page.route(`**/assets/${chunk}-*.js`, (route) => {
      if (failures++ === 0) return route.fulfill({ status: 404, contentType: "text/html", body: "Not Found" });
      return route.continue();
    });
    await login(page);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page).toHaveURL(/\/event_manager\/dashboard$/);
    expect(documents()).toBe(2);
    const session = await page.evaluate(() => JSON.parse(sessionStorage.getItem("cc_auth_session")));
    expect(session.user.role).toBe("event_manager");
    expect(session.access_token).toBe("chunk-test-token");
    expect(await page.evaluate(() => localStorage.getItem("cc_teacher_drafts_chunk-test-manager"))).toBe("[]");
  });
}

for (const width of [1440, 390]) {
  test(`persistent missing chunks show recovery without a reload loop at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const documents = await setup(page);
    let broken = true;
    await page.route("**/assets/TeacherDashboard-*.js", (route) => broken
      ? route.fulfill({ status: 404, contentType: "text/html", body: "Not Found" })
      : route.continue());
    await login(page);
    await expect(page.getByRole("heading", { name: "This page could not be loaded" })).toBeVisible();
    expect(documents()).toBe(2);
    await page.screenshot({ path: testInfo.outputPath("chunk-load-recovery.png"), fullPage: true });
    // Once files become available, the explicit button fetches a fresh module graph.
    broken = false;
    await page.getByRole("button", { name: "Reload page" }).click();
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page).toHaveURL(/\/event_manager\/dashboard$/);
    expect(documents()).toBe(3);
  });
}

test("Event Manager login without a missing chunk needs no refresh", async ({ page }) => {
  const documents = await setup(page);
  await login(page);
  await expect(page.locator("main h1")).toBeVisible();
  await expect(page).toHaveURL(/\/event_manager\/dashboard$/);
  expect(documents()).toBe(1);
});

test("a route evaluation error shows a generic fallback without auto-refresh", async ({ page }) => {
  const documents = await setup(page);
  await page.route("**/assets/TeacherDashboard-*.js", (route) => route.fulfill({
    contentType: "application/javascript",
    body: 'throw new Error("Example route evaluation failure"); export default function Dashboard() {}',
  }));
  await login(page);
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload page" })).toBeVisible();
  expect(documents()).toBe(1);
});

test("first login escapes cached old HTML when its dashboard files have been removed", async ({ page, request }) => {
  const { oldHtml, previousDashboard } = await (await request.get("/__previous-release.json")).json();
  const documents = await setup(page);
  let staleDocuments = 0;
  await page.route("**/*", (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const url = new URL(route.request().url());
    // Model an intermediary serving stale HTML even after an ordinary reload.
    if (!url.searchParams.has("__cc_reload")) {
      staleDocuments += 1;
      return route.fulfill({ contentType: "text/html", body: oldHtml });
    }
    return route.continue();
  });
  await page.route(`**/${previousDashboard}`, (route) => route.fulfill({ status: 404, body: "Removed old dashboard" }));
  await login(page);
  await expect(page.locator("main h1")).toBeVisible();
  await expect(page).toHaveURL(/\/event_manager\/dashboard$/);
  expect(staleDocuments).toBe(1);
  expect(documents()).toBe(2);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("cc_auth_session")).access_token)).toBe("chunk-test-token");
  expect(await page.evaluate(() => localStorage.getItem("cc_teacher_drafts_chunk-test-manager"))).toBe("[]");
});

test("a tab from a previous release logs in without a refresh when its assets are retained", async ({ page, request }) => {
  const { oldHtml, previousDashboard } = await (await request.get("/__previous-release.json")).json();
  const documents = await setup(page);
  await page.route("**/login", (route) => route.request().resourceType() === "document"
    ? route.fulfill({ contentType: "text/html", body: oldHtml })
    : route.fallback());
  const previousChunk = page.waitForResponse((response) => response.url().endsWith(`/${previousDashboard}`) && response.ok());
  await login(page);
  await previousChunk;
  await expect(page.locator("main h1")).toBeVisible();
  await expect(page).toHaveURL(/\/event_manager\/dashboard$/);
  expect(documents()).toBe(1);
});
