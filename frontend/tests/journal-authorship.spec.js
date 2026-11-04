import { expect, test } from "@playwright/test";

const API = process.env.GALLERY_RESEARCH_TEST_API;
test.skip(API !== "http://127.0.0.1:8765", "Requires the isolated Gallery/Research browser fixture.");
test.use({ channel: "chromium" });

for (const category of ["journal", "conference"]) {
 for (const width of [1440, 390]) {
  test(`${category} authorship follows each author through save and edit at ${width}px`, async ({ page, request }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const login = await request.post(`${API}/auth/login`, {
      data: { email: "vishal@srhu.edu.in", password: "Browser-test-only-123!" },
    });
    expect(login.ok()).toBeTruthy();
    const session = await login.json();
    await page.addInitScript((data) => sessionStorage.setItem("cc_auth_session", JSON.stringify({
      access_token: data.access_token, user: data.user, issued_at: Date.now(), expires_at: Date.now() + data.expires_in * 1000,
    })), session);
    await page.goto("/event_manager/research/new");
    await page.getByLabel("Select research type").selectOption(category);
    const authorSection = page.getByRole("heading", { name: "Author name", exact: true }).locator("..").locator("..");
    await expect(authorSection.getByLabel("Authorship", { exact: false })).toHaveCount(1);
    if (width > 600) {
      const nameBox = await page.getByLabel("Author name", { exact: false }).boundingBox();
      const roleBox = await page.getByLabel("Authorship", { exact: false }).boundingBox();
      expect(Math.abs(nameBox.y - roleBox.y)).toBeLessThan(5);
      expect(Math.abs(nameBox.height - roleBox.height)).toBeLessThan(1);
      expect(roleBox.x).toBeGreaterThan(nameBox.x + nameBox.width);
    }
    await page.getByLabel("Authorship", { exact: false }).selectOption("Corresponding author");
    const picker = page.getByRole("combobox", { name: /Author name|Add another author/ });
    await picker.fill("Meera");
    await page.getByRole("option", { name: /Meera Joshi/ }).click();
    await expect(page.getByLabel("Authorship for Meera Joshi", { exact: false })).toHaveValue("Corresponding author");
    await picker.fill("Arjun");
    await page.getByRole("option", { name: /Arjun Rawat/ }).click();
    await expect(page.getByRole("list", { name: "Selected authors" }).getByRole("listitem")).toHaveCount(2);
    await expect(page.getByLabel("Authorship for Arjun Rawat", { exact: false })).toHaveValue("");
    await picker.click();
    await expect(page.getByRole("option", { name: /Arjun Rawat|Meera Joshi/ })).toHaveCount(0);
    await picker.press("Escape");

    await page.getByLabel(category === "journal" ? "Paper title" : "Paper/ Title", { exact: false }).fill(`${category} authorship browser ${width}`);
    await page.getByLabel(category === "journal" ? "Publication date" : "Presentation date", { exact: false }).fill("01/10/2026");
    if (category === "journal") {
      await page.getByLabel("Name of journal", { exact: false }).fill("Journal of Testing");
      await page.locator("#detail-indexing").click();
      await page.getByRole("option", { name: "Scopus", exact: true }).getByRole("button").click();
      await page.locator("#detail-indexing").press("Escape");
    } else {
      await page.locator("#detail-presentation_type").selectOption("Oral presentation");
      await page.getByLabel("Mode", { exact: false }).selectOption("Offline");
      await page.getByLabel("Name of conference", { exact: false }).fill("Research Conference");
      await page.getByLabel("Organised by", { exact: false }).fill("SRHU");
      await page.getByLabel("Level", { exact: false }).selectOption("National");
    }
    await page.getByRole("button", { name: "Save & record", exact: true }).click();
    await expect(page.getByLabel("Authorship for Arjun Rawat", { exact: false })).toHaveAttribute("aria-invalid", "true");
    await expect(page).toHaveURL(/\/research\/new$/);
    await page.getByLabel("Authorship for Arjun Rawat", { exact: false }).selectOption("Co-author");
    await page.getByRole("button", { name: "Remove Meera Joshi", exact: true }).click();
    await expect(page.getByLabel("Authorship for Arjun Rawat", { exact: false })).toHaveValue("Co-author");
    await picker.fill("Meera");
    await page.getByRole("option", { name: /Meera Joshi/ }).click();
    await expect(page.getByLabel("Authorship for Meera Joshi", { exact: false })).toHaveValue("");
    await page.getByLabel("Authorship for Meera Joshi", { exact: false }).selectOption("Corresponding author");
    await expect(page.getByLabel("Authorship for Meera Joshi", { exact: false })).not.toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(authorSection.locator("select")).toHaveCount(2);
    await page.screenshot({ path: testInfo.outputPath(`${category}-authors-${width}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page).toHaveURL(/\/research\/[a-f0-9]{24}$/);
    const id = new URL(page.url()).pathname.split("/").pop();
    await expect(page.getByText("Arjun Rawat: Co-author", { exact: false })).toBeVisible();
    await expect(page.getByText("Meera Joshi: Corresponding author", { exact: false })).toBeVisible();
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(page.getByLabel("Authorship for Arjun Rawat", { exact: false })).toHaveValue("Co-author");
    await expect(page.getByLabel("Authorship for Meera Joshi", { exact: false })).toHaveValue("Corresponding author");
    await page.getByLabel("Authorship for Meera Joshi", { exact: false }).selectOption("Co-author");
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    const response = await request.get(`${API}/research/records/${id}`, { headers: { Authorization: `Bearer ${session.access_token}` } });
    const { record } = await response.json();
    expect(record.details.author_position).toBe("Co-author");
    expect(Object.values(record.authorship_by_faculty)).toEqual(["Co-author", "Co-author"]);
    expect(errors).toEqual([]);
  });
 }
}
