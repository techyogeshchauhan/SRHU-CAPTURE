import fs from "node:fs";
import { expect, test } from "@playwright/test";

const file = process.env.PORTAL_AUDIT_SESSION_FILE;
const fixture = file ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
const API = "http://127.0.0.1:8765";
test.skip(!fixture, "Requires tests.portal_audit_server and its disposable MongoDB.");
test.use({ channel: "chromium" });

async function enter(page, role) {
  await page.addInitScript((session) => sessionStorage.setItem("cc_auth_session", JSON.stringify({
    ...session, issued_at: Date.now(), expires_at: Date.now() + 3600000,
  })), fixture.sessions[role]);
  await page.goto(`/${role}/research/new`);
  await page.getByLabel("Select research type").selectOption("patent");
}

for (const width of [1440, 390]) {
  test(`Design Patent and reusable custom IPR category save/edit at ${width}px`, async ({ page, request }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await enter(page, "event_manager");
    const headers = { Authorization: `Bearer ${fixture.sessions.event_manager.access_token}` };
    const type = page.getByLabel(/^IPR type/);
    const addCategory = page.getByRole("button", { name: "Add Category", exact: true });
    await expect(addCategory).toBeVisible();
    const typeBox = await type.boundingBox();
    const addBox = await addCategory.boundingBox();
    expect(addBox.x).toBeGreaterThanOrEqual(typeBox.x + typeBox.width);
    expect(Math.abs(addBox.y + addBox.height / 2 - typeBox.y - typeBox.height / 2)).toBeLessThan(2);
    await addCategory.click();
    await expect(page.getByRole("dialog", { name: "Add IPR Category", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(type).toHaveValue("");
    for (const name of ["Design Patent", "Copyright", "Trademark"]) {
      await expect(type.getByRole("option", { name, exact: true })).toHaveCount(1);
    }
    await type.selectOption("Design Patent");
    await page.getByRole("combobox", { name: /Name of inventor/ }).fill("QA Teacher");
    await page.getByRole("option", { name: /QA Teacher/ }).click();
    await page.getByLabel(/^Title/).fill(`Design Patent browser ${width} ${Date.now()}`);
    await page.getByLabel(/^Filing date/).fill("01/10/2026");
    await page.getByLabel(/^All inventors/).fill("QA Teacher");
    await page.getByLabel(/^Patent office/).selectOption("India (IPO)");
    await page.getByLabel(/^Application number/).fill(`IPR-${width}-${Date.now()}`);
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page).toHaveURL(/\/research\/[a-f0-9]{24}$/);
    const id = new URL(page.url()).pathname.split("/").pop();
    try {
      await expect(page.getByText("Design Patent", { exact: true })).toBeVisible();
      await page.getByRole("link", { name: "Edit", exact: true }).click();
      await expect(type).toHaveValue("Design Patent");
      await type.selectOption("Other");
      await expect(addCategory).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`ipr-type-inline-${width}.png`), fullPage: true, animations: "disabled" });
      await page.getByRole("button", { name: "Save & record", exact: true }).click();
      await expect(page.locator("#detail-ipr_type_other")).toHaveAttribute("aria-invalid", "true");
      await page.getByRole("button", { name: "Add Category", exact: true }).click();
      const modal = page.getByRole("dialog", { name: "Add IPR Category", exact: true });
      await modal.getByRole("button", { name: "Add and select", exact: true }).click();
      await expect(modal.getByRole("alert")).toHaveText("Enter a name for the IPR category.");
      await modal.getByLabel("Category name", { exact: false }).fill("Cancelled category");
      await modal.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(modal).toHaveCount(0);
      await expect(type).toHaveValue("Other");
      await page.getByRole("button", { name: "Add Category", exact: true }).click();
      const name = `Utility Model ${width} ${Date.now()}`;
      await modal.getByLabel("Category name", { exact: false }).fill(name);
      await page.screenshot({ path: testInfo.outputPath(`add-category-${width}.png`), fullPage: true, animations: "disabled" });
      const added = page.waitForResponse((response) => response.url().endsWith("/research/ipr-types") && response.request().method() === "POST");
      await modal.getByRole("button", { name: "Add and select", exact: true }).click();
      expect((await added).status()).toBe(201);
      await expect(type).toHaveValue(name);
      await expect(page.locator("#detail-ipr_type_other")).toHaveCount(0);
      await expect(page.getByRole("alert")).toHaveCount(0);
      await page.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/research/${id}$`));
      const saved = await request.get(`${API}/research/records/${id}`, { headers });
      const { record } = await saved.json();
      expect(record.details).toMatchObject({ ipr_type: "Other", ipr_type_other: name });
      await page.getByRole("link", { name: "Edit", exact: true }).click();
      await expect(type).toHaveValue(name);
      await page.reload();
      await expect(type).toHaveValue(name);
      await page.goto("/event_manager/research/new");
      await page.getByLabel("Select research type").selectOption("patent");
      await expect(type.getByRole("option", { name, exact: true })).toHaveCount(1);
      await type.selectOption(name);
      await expect(type).toHaveValue(name);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBeTruthy();
    } finally {
      await request.delete(`${API}/research/records/${id}`, { headers });
    }
  });
}

test("Teachers can add shared IPR types; read-only roles cannot; Other achievement is unchanged", async ({ page, request }) => {
  await enter(page, "teacher");
  await page.getByLabel(/^IPR type/).selectOption("Other");
  await page.getByRole("button", { name: "Add Category", exact: true }).click();
  const name = `Teacher IPR ${Date.now()}`;
  const modal = page.getByRole("dialog", { name: "Add IPR Category", exact: true });
  await modal.getByLabel("Category name", { exact: false }).fill(name);
  await modal.getByRole("button", { name: "Add and select", exact: true }).click();
  await expect(page.getByLabel(/^IPR type/)).toHaveValue(name);
  const managerHeaders = { Authorization: `Bearer ${fixture.sessions.event_manager.access_token}` };
  const duplicate = await request.post(`${API}/research/ipr-types`, { headers: managerHeaders, data: { name: name.toLowerCase() } });
  expect(duplicate.status()).toBe(200);
  expect((await duplicate.json()).ipr_type).toBe(name);
  for (const role of ["dean", "superadmin"]) {
    const denied = await request.post(`${API}/research/ipr-types`, {
      headers: { Authorization: `Bearer ${fixture.sessions[role].access_token}` }, data: { name: "Disallowed category" },
    });
    expect(denied.status()).toBe(403);
  }
  expect((await request.get(`${API}/research/ipr-types`)).status()).toBe(401);
  await page.goto("/teacher/research/new");
  await page.getByLabel("Select research type").selectOption("other");
  await expect(page.getByRole("button", { name: "Add Category", exact: true })).toHaveCount(0);
  await expect(page.getByLabel(/^Kind/).getByRole("option", { name: "Fellowship", exact: true })).toHaveCount(1);
});
