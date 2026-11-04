import { afterEach, describe, expect, it, vi } from "vitest";
import { installChunkRecovery, isChunkLoadError, recoverChunkLoad } from "../../src/utils/chunkRecovery";

const missingChunk = new TypeError("Failed to fetch dynamically imported module: /assets/TeacherDashboard-old.js");

function browserFixture() {
  const storage = new Map([
    ["cc_auth_session", "existing-session"],
    ["cc_teacher_drafts_manager", "existing-draft"],
  ]);
  const browser = new EventTarget();
  browser.sessionStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  };
  browser.location = { reload: vi.fn() };
  return browser;
}

afterEach(() => vi.restoreAllMocks());

describe("missing deployment chunk recovery", () => {
  it.each([
    missingChunk.message,
    "error loading dynamically imported module: https://site/assets/old.js",
    "Importing a module script failed.",
    "Unable to preload CSS for /assets/old.css",
    "Loading chunk 12 failed.",
  ])("recognizes browser load errors: %s", (message) => {
    expect(isChunkLoadError(new Error(message))).toBe(true);
  });

  it("reloads once across page loads without clearing session or drafts", () => {
    const browser = browserFixture();
    expect(recoverChunkLoad(missingChunk, browser)).toBe(true);
    expect(recoverChunkLoad(missingChunk, browser)).toBe(false);
    expect(browser.location.reload).toHaveBeenCalledTimes(1);
    expect(browser.sessionStorage.getItem("cc_auth_session")).toBe("existing-session");
    expect(browser.sessionStorage.getItem("cc_teacher_drafts_manager")).toBe("existing-draft");
  });

  it("allows recovery from a later deployment failure after the cooldown", () => {
    const browser = browserFixture();
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    recoverChunkLoad(missingChunk, browser);
    vi.mocked(Date.now).mockReturnValue(now + 60_001);
    expect(recoverChunkLoad(missingChunk, browser)).toBe(true);
  });

  it("does not auto-reload ordinary runtime errors or API failures", () => {
    const browser = browserFixture();
    for (const error of [new Error("Failed to fetch"), new Error("Permission denied"), new Error("Cannot read properties of undefined")]) {
      expect(recoverChunkLoad(error, browser)).toBe(false);
    }
    expect(browser.location.reload).not.toHaveBeenCalled();
  });

  it.each(["getItem", "setItem"])("does not risk a reload loop when storage %s fails", (method) => {
    const browser = browserFixture();
    browser.sessionStorage[method] = () => { throw new Error("Storage blocked"); };
    expect(recoverChunkLoad(missingChunk, browser)).toBe(false);
    expect(browser.location.reload).not.toHaveBeenCalled();
  });

  it("suppresses only the preload error that starts recovery", () => {
    const browser = browserFixture();
    const uninstall = installChunkRecovery(browser);
    const dispatch = () => {
      const event = new Event("vite:preloadError", { cancelable: true });
      event.payload = missingChunk;
      browser.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(dispatch()).toBe(true);
    expect(dispatch()).toBe(false);
    uninstall();
    expect(dispatch()).toBe(false);
    expect(browser.location.reload).toHaveBeenCalledTimes(1);
  });
});
