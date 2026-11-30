import { describe, expect, it } from "vitest";
import { canTeacherDeleteEvent, canTeacherEditEvent, getEditLockReason } from "../../src/utils/constants";

describe("Teacher delete window", () => {
  it.each(["draft", "rejected", "revoked"])("lets a teacher delete a %s event", (status) => {
    expect(canTeacherDeleteEvent({ status })).toBe(true);
  });

  it.each(["pending", "submitted", "under_review", "approved", "completed"])(
    "keeps a %s event (waiting for the Director, or approved)",
    (status) => {
      expect(canTeacherDeleteEvent({ status })).toBe(false);
    },
  );

  it("treats a browser-only draft (no status yet) as deletable", () => {
    expect(canTeacherDeleteEvent({})).toBe(true);
  });

  it("never offers an archived event, whatever its status", () => {
    expect(canTeacherDeleteEvent({ status: "rejected", archived_at: "2026-11-30T10:00:00Z" })).toBe(false);
    expect(canTeacherEditEvent({ status: "rejected", archived_at: "2026-11-30T10:00:00Z" })).toBe(false);
  });

  it("says why an archived event cannot be edited", () => {
    expect(getEditLockReason({ status: "rejected", archived_at: "2026-11-30T10:00:00Z" })).toMatch(/archived/);
    expect(getEditLockReason({ status: "approved" })).toMatch(/approved/);
  });
});
