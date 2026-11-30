import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { reveal } from "./helpers/reveal.ts";

const MESSAGE_US_HREF = readFileSync("src/consts.ts", "utf8").match(/MESSAGE_US_HREF = "([^"]+)"/)![1];
const copy = JSON.parse(readFileSync("src/content/rsvp/rsvp.json", "utf8")) as { copy: { intro: string } };
const openIntro = copy.copy.intro.split("{deadline}")[0].trim();
const rsvp = (page: import("@playwright/test").Page) => page.locator("#rsvp");
const actionError = (code: string, status: number) => ({ status, contentType: "application/json", body: JSON.stringify({ type: "AstroActionError", code, status, message: code }) });

const openPage = async (page: import("@playwright/test").Page, time: string) => {
  await page.addInitScript(() => localStorage.setItem("ew-test-skip-preloader", "1"));
  await page.clock.install({ time: new Date(time) });
  await page.goto("/");
  await reveal(rsvp(page).locator("[data-rsvp-intro]"));
};

test.describe("RSVP closed state", () => {
  test("shows the closed card after the deadline", { tag: "@smoke" }, async ({ page }) => {
    await openPage(page, "2026-12-15T00:00:00+08:00");
    await expect(rsvp(page).locator("[data-rsvp-closed]")).toBeVisible();
    await expect(rsvp(page).locator("[data-rsvp-find]")).toBeHidden();
    await expect(rsvp(page).locator("[data-rsvp-intro]")).not.toContainText(openIntro);
    await expect(rsvp(page).locator("[data-rsvp-steps]")).toBeHidden();
    await expect(rsvp(page).locator("[data-rsvp-panel='2']")).toBeHidden();
    await expect(rsvp(page).locator("[data-rsvp-closed] a")).toHaveAttribute("href", MESSAGE_US_HREF);
  });

  test("shows the find form before the deadline", { tag: "@smoke" }, async ({ page }) => {
    await openPage(page, "2026-12-14T23:00:00+08:00");
    await expect(rsvp(page).locator("[data-rsvp-find]")).toBeVisible();
    await expect(rsvp(page).locator("[data-rsvp-closed]")).toBeHidden();
    await expect(rsvp(page).locator("[data-rsvp-intro]")).toContainText(openIntro);
  });

  test("switches to the closed card when find returns GONE", async ({ page }) => {
    await openPage(page, "2026-12-14T23:00:00+08:00");
    await page.route(/\/_actions\/rsvp\.find\/?$/, (route) => route.fulfill(actionError("GONE", 410)));
    await reveal(rsvp(page).locator("[data-rsvp-name]"));
    await rsvp(page).locator("[data-rsvp-name]").fill("Mateo Cruz");
    await rsvp(page).locator("[data-rsvp-find] button[type='submit']").click();
    await expect(rsvp(page).locator("[data-rsvp-closed]")).toBeVisible();
  });

  test("switches to the closed card when submit returns GONE", async ({ page }) => {
    await openPage(page, "2026-12-14T23:00:00+08:00");
    await page.route(/\/_actions\/rsvp\.submit\/?$/, (route) => route.fulfill(actionError("GONE", 410)));
    await reveal(rsvp(page).locator("[data-rsvp-name]"));
    await rsvp(page).locator("[data-rsvp-name]").fill("Liza Santos");
    await rsvp(page).locator("[data-rsvp-find] button[type='submit']").click();
    await expect(rsvp(page).locator("[data-rsvp-panel='2']")).toBeVisible();
    await rsvp(page).locator("[data-rsvp-seat-list] input[type='checkbox']").first().check();
    await rsvp(page).getByRole("button", { name: "Continue" }).click();
    await rsvp(page).locator("#rsvp-email").fill("liza@example.com");
    await rsvp(page).locator("[data-rsvp-slipper-list] select").first().selectOption("W 7");
    await rsvp(page).locator("[data-rsvp-submit]").click();
    await expect(rsvp(page).locator("[data-rsvp-closed]")).toBeVisible();
  });

  test("keeps the inline error for a non-GONE find error", async ({ page }) => {
    await openPage(page, "2026-12-14T23:00:00+08:00");
    await page.route(/\/_actions\/rsvp\.find\/?$/, (route) => route.fulfill(actionError("INTERNAL_SERVER_ERROR", 500)));
    await reveal(rsvp(page).locator("[data-rsvp-name]"));
    await rsvp(page).locator("[data-rsvp-name]").fill("Mateo Cruz");
    await rsvp(page).locator("[data-rsvp-find] button[type='submit']").click();
    await expect(rsvp(page).locator("[data-rsvp-name-error]")).toBeVisible();
  });

  test("stays closed when an edit is opened after the deadline passes", async ({ page }) => {
    await openPage(page, "2026-12-14T23:00:00+08:00");
    await expect(rsvp(page).locator("[data-rsvp-find]")).toBeVisible();
    await page.clock.setFixedTime(new Date("2026-12-15T00:00:00+08:00"));
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("rsvp-ticket-edit")));
    await expect(rsvp(page).locator("[data-rsvp-closed]")).toBeVisible();
    await expect(rsvp(page).locator("[data-rsvp-panel='2']")).toBeHidden();
    await expect(rsvp(page).locator("[data-rsvp-steps]")).toBeHidden();
  });
});
