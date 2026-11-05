import { afterEach, describe, expect, it, vi } from "vitest";
import { installChunkRecovery, isChunkLoadError, recoverChunkLoad, reloadApp } from "../../src/utils/chunkRecovery";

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
  browser.location = { href: "https://campus.test/event_manager/dashboard?view=recent#events", replace: vi.fn() };
  browser.history = { state: { idx: 1 }, replaceState: vi.fn() };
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
    expect(browser.location.replace).toHaveBeenCalledTimes(1);
    const destination = new URL(browser.location.replace.mock.calls[0][0]);
    expect(destination.origin).toBe("https://campus.test");
    expect(destination.pathname).toBe("/event_manager/dashboard");
    expect(destination.searchParams.get("view")).toBe("recent");
    expect(destination.searchParams.has("__cc_reload")).toBe(true);
    expect(destination.hash).toBe("#events");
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
    expect(browser.location.replace).not.toHaveBeenCalled();
  });

  it.each(["getItem", "setItem"])("does not risk a reload loop when storage %s fails", (method) => {
    const browser = browserFixture();
    browser.sessionStorage[method] = () => { throw new Error("Storage blocked"); };
    expect(recoverChunkLoad(missingChunk, browser)).toBe(false);
    expect(browser.location.replace).not.toHaveBeenCalled();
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
    expect(browser.location.replace).toHaveBeenCalledTimes(1);
  });

  it("removes only the recovery marker after the new entry has loaded", () => {
    const browser = browserFixture();
    browser.location.href = "https://campus.test/event_manager/events/one?view=recent&__cc_reload=123#report";
    const uninstall = installChunkRecovery(browser);
    expect(browser.history.replaceState).toHaveBeenCalledWith({ idx: 1 }, "", "/event_manager/events/one?view=recent#report");
    expect(browser.location.replace).not.toHaveBeenCalled();
    uninstall();
  });

  it("the manual reload bypasses cached HTML even when session storage is blocked", () => {
    const browser = browserFixture();
    browser.sessionStorage.getItem = () => { throw new Error("Storage blocked"); };
    reloadApp(browser);
    expect(new URL(browser.location.replace.mock.calls[0][0]).searchParams.has("__cc_reload")).toBe(true);
  });
});
