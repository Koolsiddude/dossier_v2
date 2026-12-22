import { afterEach, expect, it, vi } from "vitest";

import { checkAnnouncementsIfDue } from "./announcements/check";
import { readCatalog } from "./portals/catalog";
import { checkForUpdate, checkIfNewDay } from "./update-check";
import { pingIfNewDay } from "./usage-ping";

vi.mock("@/lib/env", () => ({ env: { DOSSIER_TELEMETRY: "off", DOSSIER_PROJECT_CHECKS: "off" } }));
vi.mock("@/lib/prisma", () => ({ prisma: { portalCatalog: { findUnique: async () => null, upsert: vi.fn() } } }));
vi.mock("@/lib/settings-data", () => ({
  loadSettings: async () => ({ updateCheck: true, announcementFeed: null }),
  saveSettings: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("skips production background requests and forced catalog reads but allows an explicit release check", async () => {
  vi.stubEnv("NODE_ENV", "production");
  const request = vi.fn(async () => new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", request);

  expect(await pingIfNewDay()).toBe("skipped");
  expect(await checkIfNewDay()).toBe("skipped");
  await checkAnnouncementsIfDue({ announcementFeed: null });
  expect(await readCatalog()).toBe("skipped");
  expect(await readCatalog({ force: true })).toBe("skipped");
  expect(request).not.toHaveBeenCalled();

  await checkForUpdate();
  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith(expect.stringContaining("https://api.github.com/"), expect.anything());
});
