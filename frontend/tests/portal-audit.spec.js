import fs from "node:fs";
import { expect, test } from "@playwright/test";

const sessionFile = process.env.PORTAL_AUDIT_SESSION_FILE;
const fixture = sessionFile ? JSON.parse(fs.readFileSync(sessionFile, "utf8")) : null;
const API = "http://127.0.0.1:8765";
test.skip(!fixture, "Start tests.portal_audit_server and set PORTAL_AUDIT_SESSION_FILE.");
test.use({ channel: "chromium" });

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status !== "passed") {
    await page.screenshot({ path: testInfo.outputPath("audit-evidence.png"), fullPage: true });
  }
});

async function enter(page, role, path) {
  await page.addInitScript((session) => sessionStorage.setItem("cc_auth_session", JSON.stringify({
    ...session, issued_at: Date.now(), expires_at: Date.now() + 3600000,
  })), fixture.sessions[role]);
  await page.goto(path);
  await expect(page.locator("main h1").first()).toBeVisible();
}

const screens = {
  teacher: ["dashboard", "my-events", "create-event", "profile", "research", "research/new"],
  event_manager: ["dashboard", "my-events", "create-event", "profile", "research", "research/new", "research/faculty", "research/category/journal", "research/category/conference"],
  dean: ["dashboard", "events", "archive", "gallery", "teachers", "profile", "research", "research/faculty", "research/category/journal"],
  superadmin: ["dashboard", "events", "users", "create-dean", "create-event-manager", "settings", "audit-logs", "profile"],
};

for (const width of [1440, 390]) {
  for (const [role, routes] of Object.entries(screens)) {
    test(`AUD-SMOKE ${role} pages at ${width}px`, async ({ page }, testInfo) => {
      test.setTimeout(90000);
      await page.setViewportSize({ width, height: 950 });
      const errors = [];
      const serverErrors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("response", (response) => {
        if (response.url().startsWith(API) && response.status() >= 500) serverErrors.push(`${response.status()} ${response.url()}`);
      });
      await enter(page, role, `/${role}/${routes[0]}`);
      for (const route of routes) {
        await page.goto(`/${role}/${route}`);
        await expect(page.locator("main h1").first(), route).toBeVisible();
        await page.waitForLoadState("networkidle");
        expect(new URL(page.url()).pathname, route).toBe(`/${role}/${route}`);
        const size = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: window.innerWidth }));
        if (size.content > size.viewport + 1) {
          await page.screenshot({ path: testInfo.outputPath(`overflow-${route.replaceAll("/", "-")}.png`), fullPage: true });
          await testInfo.attach(`overflow-${route}`, { body: JSON.stringify(size), contentType: "application/json" });
        }
        expect.soft(size.content <= size.viewport + 1, `Overflow: ${role}/${route} (${size.content}/${size.viewport}px)`).toBeTruthy();
      }
      const eventKey = role === "event_manager" ? "event_manager_approved" : "teacher_approved";
      if (role !== "superadmin" || fixture.events[eventKey]) {
        await page.goto(`/${role}/events/${fixture.events[eventKey]}`);
        await expect(page.locator("main h1").first()).toBeVisible();
        await page.waitForLoadState("networkidle");
      }
      if (role !== "superadmin") {
        await page.goto(`/${role}/research/${fixture.research.journal}`);
        await expect(page.locator("main h1").first()).toBeVisible();
        await page.waitForLoadState("networkidle");
      }
      await page.screenshot({ path: testInfo.outputPath(`${role}-${width}.png`), fullPage: true });
      expect(errors).toEqual([]);
      expect(serverErrors).toEqual([]);
    });
  }

  test(`AUD-PUBLIC authentication pages at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 950 });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    for (const path of ["/", "/login", "/register", "/forgot-password", "/reset-password", "/accept-invite", "/verify-email", "/nonexistent-audit-page"]) {
      await page.goto(path);
      await expect(page.locator("#root")).not.toBeEmpty();
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), path).toBeTruthy();
    }
    expect(errors).toEqual([]);
  });
}

for (const category of ["journal", "conference"]) {
test(`BUG-001 ${category} faculty picker supports the advertised email search`, async ({ page, request }) => {
  await enter(page, "event_manager", "/event_manager/research/new");
  await page.getByLabel("Select research type").selectOption(category);
  const email = fixture.sessions.teacher.user.email;
  const response = await request.get(`${API}/research/faculty`, {
    params: { q: email }, headers: { Authorization: `Bearer ${fixture.sessions.event_manager.access_token}` },
  });
  expect((await response.json()).faculty.map((person) => person.email)).toContain(email);
  await page.getByRole("combobox", { name: /Author name/ }).fill(email);
  await expect(page.getByRole("option", { name: /QA Teacher/ })).toBeVisible({ timeout: 3000 });
  await page.getByRole("option", { name: /QA Teacher/ }).click();
  await expect(page.getByRole("list", { name: "Selected authors" })).toContainText("QA Teacher");
});
}

test("BUG-002 DOI Fetch details button starts a lookup", async ({ page }, testInfo) => {
  const errors = [];
  const lookups = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => { if (request.url().includes("/research/doi?")) lookups.push(request.url()); });
  // The failure happens before any HTTP request. Abort as a precaution so
  // this reproduction never calls Crossref, including after the bug is fixed.
  await page.route("**/research/doi?*", (route) => route.abort());
  await enter(page, "event_manager", "/event_manager/research/new");
  await page.getByLabel("Select research type").selectOption("journal");
  await page.getByLabel("DOI URL", { exact: false }).fill("10.1234/audit-paper");
  await page.getByRole("button", { name: "Fetch details", exact: true }).click();
  await page.waitForTimeout(100);
  await testInfo.attach("lookup-evidence", { body: JSON.stringify({ lookups, errors }), contentType: "application/json" });
  await expect.poll(() => ({ lookups: lookups.length, errors }), { timeout: 3000 }).toEqual({ lookups: 1, errors: [] });
});

for (const method of ["button", "enter", "paste"]) {
  test(`BUG-002 DOI ${method} fills real form through the Crossref simulation`, async ({ page }) => {
    test.skip(!fixture.crossref_simulation, "Start the local Postman Crossref simulation.");
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await enter(page, "event_manager", "/event_manager/research/new");
    await page.getByLabel("Select research type").selectOption("journal");
    const doi = `10.5555/audit-${method}`;
    const input = page.getByLabel("DOI URL", { exact: false });
    if (method === "paste") {
      await input.evaluate((element, value) => {
        const data = new DataTransfer();
        data.setData("text", value);
        element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      }, doi);
    } else {
      await input.fill(doi);
      if (method === "enter") await input.press("Enter");
      else await page.getByRole("button", { name: "Fetch details", exact: true }).click();
    }
    await expect(page.getByLabel("Paper title", { exact: false })).toHaveValue("Simulated research paper");
    await expect(page.getByLabel("Name of journal", { exact: false })).toHaveValue("QA Journal");
    await expect(page.getByLabel("Publication date", { exact: false })).toHaveValue("01/10/2026");
    await expect(page.getByText(/Filled in as a journal publication from Crossref/)).toBeVisible();
    expect(errors).toEqual([]);
  });
}

for (const [suffix, message] of [
  ["missing", "Crossref has no record of that DOI"],
  ["error", "Crossref could not answer just now"],
  ["bad-json", "Crossref sent an answer that could not be read"],
]) {
  test(`BUG-002 DOI ${suffix} shows an error and preserves entered data`, async ({ page }) => {
    test.skip(!fixture.crossref_simulation, "Start the local Postman Crossref simulation.");
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await enter(page, "event_manager", "/event_manager/research/new");
    await page.getByLabel("Select research type").selectOption("journal");
    await page.getByLabel("Paper title", { exact: false }).fill("Manually entered paper");
    await page.getByLabel("DOI URL", { exact: false }).fill(`10.5555/audit-${suffix}`);
    await page.getByRole("button", { name: "Fetch details", exact: true }).click();
    await expect(page.getByText(message, { exact: false })).toBeVisible();
    await expect(page.getByLabel("Paper title", { exact: false })).toHaveValue("Manually entered paper");
    await expect(page.getByRole("button", { name: "Fetch details", exact: true })).toBeEnabled();
    expect(errors).toEqual([]);
  });
}

for (const width of [320, 390, 768, 1440]) {
  test(`BUG-005 every settings tab fits at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 950 });
    await enter(page, "superadmin", "/superadmin/settings");
    for (const [name, heading] of [
      ["Photos & videos", "Photo upload limits"],
      ["Documents", "Document upload limits"],
      ["Research evidence", "Research evidence limits"],
    ]) {
      await page.getByRole("tab", { name, exact: true }).click();
      await expect(page.getByRole("tab", { name, exact: true })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), name).toBeTruthy();
      if (width === 390 && name === "Photos & videos") {
        await page.screenshot({ path: testInfo.outputPath("fixed-photo-settings-390.png"), fullPage: true, animations: "disabled" });
      }
    }
    await page.screenshot({ path: testInfo.outputPath(`settings-${width}.png`), fullPage: true, animations: "disabled" });
  });
}
