import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeFixtures } from "../src/lib/rsvp/store";
import { reveal } from "./helpers/reveal";

const RSVP_DEADLINE_LABEL = /RSVP_DEADLINE_LABEL = "([^"]+)"/.exec(readFileSync("src/consts.ts", "utf8"))![1];

const rsvpCopy = JSON.parse(readFileSync("src/content/rsvp/rsvp.json", "utf8")) as { copy: { seats: string; decline: string; noneComing: string; openSeat: string; guestHelp: string; addNameForSeat: string; accept: string } };

const rsvp = (page: import("@playwright/test").Page) =>
  page.locator("#rsvp");
const visiblePanels = (page: import("@playwright/test").Page) =>
  rsvp(page).locator("[data-rsvp-panel]:not([hidden])");
const santos = fakeFixtures.find((invite) => invite.id === "santos")!;
const cruz = fakeFixtures.find((invite) => invite.id === "cruz")!;
const lim = fakeFixtures.find((invite) => invite.id === "lim")!;
const renamedSeat = fakeFixtures.find((invite) => invite.id === "renamed-seat-test")!;
const titledSeat = fakeFixtures.find((invite) => invite.id === "titled-seat-test")!;
const limLock = join(tmpdir(), `eunice-warren-lim-${createHash("sha1").update(process.cwd()).digest("hex").slice(0, 12)}`);
const withLimLock = async (run: () => Promise<void>) => {
  for (;;) {
    try {
      mkdirSync(limLock);
      break;
    } catch {
      try {
        if (Date.now() - statSync(limLock).mtimeMs > 60_000) rmSync(limLock, { recursive: true, force: true });
      } catch {
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  try {
    await run();
  } finally {
    rmSync(limLock, { recursive: true, force: true });
  }
};
const firstName = (name: string) => name.split(" ")[0];

async function findInvite(
  page: import("@playwright/test").Page,
  name: string,
  invite: (typeof fakeFixtures)[number],
) {
  const section = rsvp(page);
  await section.locator("[data-rsvp-name]").fill(name);
  await section.locator("[data-rsvp-find] button.rsvp_primary").click();

  const panel = section.locator("[data-rsvp-panel='2']");
  const seatRows = section.locator("[data-rsvp-seat-list] .rsvp_seat-row");
  await expect(panel).toBeVisible();
  await expect(seatRows).toHaveCount(invite.seats);
  return { panel, seatRows };
}

async function submitRsvp(
  page: import("@playwright/test").Page,
  email: string,
) {
  const section = rsvp(page);
  await section.getByRole("button", { name: "Continue" }).click();
  await expect(section.locator("[data-rsvp-panel='3']")).toBeVisible();
  for (const select of await section.locator("[data-rsvp-slipper-list] select").all()) await select.selectOption("W 7");
  await section.locator("#rsvp-email").fill(email);
  await section.getByRole("button", { name: "Send RSVP" }).click();
}

async function checkSeats(
  section: import("@playwright/test").Locator,
  count: number,
) {
  for (let index = 0; index < count; index += 1) await section.locator(`#rsvp-seat-${index}`).check();
}

test.describe("RSVP paths", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await rsvp(page).scrollIntoViewIfNeeded();
    await reveal(rsvp(page).locator("[data-rsvp-name]"));
  });

  test("unticks a seat before submitting", async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, cruz.members[0], cruz);
    await checkSeats(section, cruz.members.length);

    const count = section.locator("[data-rsvp-count]");
    const initialCount = cruz.members.length;
    await expect(count).toHaveText(rsvpCopy.copy.seats.replace("{count}", String(initialCount)).replace("{total}", String(cruz.seats)));

    const untickedGuest = cruz.members[0];
    await section.locator("#rsvp-seat-0").uncheck();
    await expect(count).toHaveText(rsvpCopy.copy.seats.replace("{count}", String(initialCount - 1)).replace("{total}", String(cruz.seats)));

    await submitRsvp(page, "mateo@example.com");
    const ticket = page.locator("#rsvp-ticket-modal");
    await expect(ticket).toBeVisible();
    await expect(ticket.locator("[data-ticket-names]")).not.toContainText(
      firstName(untickedGuest),
    );
    await page.keyboard.press("Escape");
    await expect(ticket).toBeHidden();

    await expect(section.locator("[data-rsvp-panel='sent']")).toBeVisible();
    const summary = section.locator("[data-rsvp-guests-summary-value]");
    for (const guest of cruz.members.slice(1)) {
      await expect(summary).toContainText(guest);
    }
    await expect(summary).not.toContainText(untickedGuest);
  });

  test("rebuilds after-party rows from the checked seats", async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, cruz.members[0], cruz);
    await checkSeats(section, cruz.members.length);
    await section.locator("#rsvp-seat-1").uncheck();
    await section.getByRole("button", { name: "Continue" }).click();
    await expect(section.locator("[data-rsvp-slipper-list] .rsvp_after-party-row")).toHaveCount(cruz.members.length - 1);
    await expect(section.locator("[data-rsvp-slipper-list]")).not.toContainText(cruz.members[1]);
    await expect(section.locator("[data-rsvp-not-coming]")).toBeVisible();
    await expect(section.locator("[data-rsvp-not-coming]")).toContainText(cruz.members[1]);
  });

  test("submits without a slipper size", async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, santos.members[0], santos);
    await section.locator("#rsvp-seat-0").check();
    await section.getByRole("button", { name: "Continue" }).click();
    await expect(section.locator("[data-rsvp-not-coming]")).toBeHidden();
    await section.locator("#rsvp-email").fill("liza-size@example.com");
    await section.getByRole("button", { name: "Send RSVP" }).click();
    await expect(section.locator("[data-rsvp-panel='sent']")).toBeVisible();
  });

  test("pre-ticks a matched seat when the host display name differs", { tag: ["@single"] }, async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, renamedSeat.members[0], renamedSeat);
    await expect(section.locator("#rsvp-seat-0")).toBeChecked();
    await expect(section.locator("[data-rsvp-seat-list] .rsvp_seat-row").first().locator(".rsvp_seat-change-line")).toBeVisible();
    await expect(section.locator("[data-rsvp-seat-list] .rsvp_seat-row").first().locator(".rsvp_seat-change-line")).toContainText(renamedSeat.seatList![0].invitedName!);
  });

  test("uses a titled host display name as the renamed seat undo baseline", { tag: ["@single"] }, async ({ page }) => {
    const section = rsvp(page);
    const hostName = titledSeat.seatList![0].name!;
    const editedName = `${titledSeat.members[0]} Edited`;
    await findInvite(page, titledSeat.members[0], titledSeat);

    const rows = section.locator("[data-rsvp-seat-list] .rsvp_seat-row");
    await expect(rows).toHaveCount(titledSeat.seats);
    for (const [index, seat] of titledSeat.seatList!.entries()) {
      await expect(rows.nth(index).locator(".rsvp_seat-name")).toHaveText(seat.name!);
    }
    await expect(section.locator(".rsvp_seat-change-line")).toHaveCount(0);

    const row = rows.first();
    const action = row.locator("[data-rsvp-seat-action]");
    const changeLine = row.locator(".rsvp_seat-change-line");
    await expect(row.locator(".rsvp_seat-name")).toHaveText(hostName);
    await expect(changeLine).toBeHidden();

    await action.click();
    await row.locator("#rsvp-seat-name-0").fill(editedName);
    await row.locator(".rsvp_seat-edit > button").first().click();
    await expect(changeLine).toBeVisible();
    await expect(changeLine).toContainText(hostName);
    await changeLine.locator("button").click();
    await expect(row.locator(".rsvp_seat-name")).toHaveText(hostName);
    await expect(changeLine).toBeHidden();

    await row.locator("[data-rsvp-seat-action]").click();
    await row.locator("#rsvp-seat-name-0").fill(editedName);
    await row.locator(".rsvp_seat-edit > button").first().click();
    await row.locator("[data-rsvp-seat-action]").click();
    const editChange = row.locator(".rsvp_seat-change");
    await expect(editChange).toBeVisible();
    await expect(editChange).toContainText(hostName);
    await row.locator(".rsvp_seat-change + button").click();
    await expect(row.locator("#rsvp-seat-name-0")).toHaveValue(hostName);
    await expect(editChange).toBeHidden();
  });

  test("clears slipper sizes after declining and re-ticking a seat", { tag: ["@single"] }, async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, santos.members[0], santos);
    await section.locator("#rsvp-seat-0").check();
    await section.getByRole("button", { name: "Continue" }).click();
    const slipper = section.locator("[data-rsvp-slipper-list] select").first();
    await slipper.selectOption("W 7");
    await section.locator("[data-rsvp-details-back]").click();
    await section.getByRole("button", { name: rsvpCopy.copy.noneComing }).click();
    await section.locator("#rsvp-seat-0").check();
    await section.getByRole("button", { name: "Continue" }).click();
    await expect(section.locator("[data-rsvp-slipper-list] select").first()).toHaveValue("");
  });

  test("lets a guest clear a picked slipper size", { tag: ["@single"] }, async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, santos.members[0], santos);
    await section.locator("#rsvp-seat-0").check();
    await section.getByRole("button", { name: "Continue" }).click();
    const slipper = section.locator("[data-rsvp-slipper-list] select").first();
    await slipper.selectOption("W 7");
    await slipper.selectOption("");
    await expect(slipper).toHaveValue("");
    await section.locator("[data-rsvp-details-back]").click();
    await section.getByRole("button", { name: "Continue" }).click();
    await expect(section.locator("[data-rsvp-slipper-list] select").first()).toHaveValue("");
  });

  test("has no attending radios in the guest RSVP section", { tag: ["@single"] }, async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, santos.members[0], santos);
    await expect(section.locator("[data-rsvp-panel='2'] input[name='attending']")).toHaveCount(0);
  });

  test("uses source copy for the unnamed plus-one row", { tag: ["@single"] }, async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, santos.members[0], santos);
    await expect(section.locator("[data-rsvp-seat-list] .rsvp_seat-row").nth(1)).toContainText(rsvpCopy.copy.openSeat);
  });

  test("fills the guest helper deadline from source copy", { tag: ["@single"] }, async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, santos.members[0], santos);
    await expect(section.locator("[data-rsvp-guest-help]")).toHaveText(rsvpCopy.copy.guestHelp.replace("{deadline}", RSVP_DEADLINE_LABEL));
  });

  test("accepts a named plus-one when Continue commits the open edit", { tag: ["@single"] }, async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, santos.members[0], santos);
    await section.getByRole("button", { name: rsvpCopy.copy.noneComing }).click();
    await expect(section.locator("[data-rsvp-seat-toggle]:checked")).toHaveCount(0);
    await section.getByRole("button", { name: rsvpCopy.copy.addNameForSeat.replace("{number}", "2") }).click();
    await section.locator("[aria-label='Name for seat 2']").fill("Fictional Companion");
    await section.getByRole("button", { name: "Continue" }).click();
    await expect(section.locator("[data-rsvp-panel='3']")).toBeVisible();
    await expect(section.locator("[data-rsvp-after-party]")).toBeVisible();
    await section.locator("#rsvp-email").fill("plus-one@example.com");
    await section.getByRole("button", { name: "Send RSVP" }).click();
    await expect(section.locator("[data-rsvp-panel='sent']")).toBeVisible();
    await expect(section.locator("[data-rsvp-attending-summary]")).toContainText(rsvpCopy.copy.accept);
    await expect(page.locator("#rsvp-ticket-modal")).toBeVisible();
  });

  test("renames a member via Edit before submitting", async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, cruz.members[0], cruz);
    await checkSeats(section, cruz.members.length);

    const oldName = cruz.members[1];
    const newName = "Marisol Renamed";
    await section
      .getByRole("button", { name: `Edit ${oldName}` })
      .click();
    await section.locator("[aria-label='Name for seat 2']").fill(newName);
    const done = section.getByRole("button", { name: `Done editing ${oldName}` });
    const inset = await done.evaluate((button) => {
      const range = document.createRange();
      range.selectNodeContents(button);
      const text = range.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      return { left: text.left - box.left, right: box.right - text.right };
    });
    expect(inset.left).toBeGreaterThanOrEqual(8);
    expect(Math.abs(inset.left - inset.right)).toBeLessThanOrEqual(2);
    await submitRsvp(page, "mateo-renamed@example.com");
    const ticket = page.locator("#rsvp-ticket-modal");
    await expect(ticket).toBeVisible();
    await expect(ticket.locator("[data-ticket-names]")).toContainText(firstName(newName));
    await expect(ticket.locator("[data-ticket-names]")).not.toContainText(firstName(oldName));
    await page.keyboard.press("Escape");
    await expect(ticket).toBeHidden();

    const summary = section.locator("[data-rsvp-guests-summary-value]");
    await expect(summary).toContainText(newName);
    await expect(summary).not.toContainText(oldName);
  });

  test("opens a blank plus-one name and blocks Next until it is named", async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, santos.members[0], santos);
    await section.locator("#rsvp-seat-0").check();
    await section.locator("#rsvp-seat-1").check();
    const name = section.locator("[aria-label='Name for seat 2']");
    await expect(name).toBeVisible();
    await section.getByRole("button", { name: "Continue" }).click();
    const error = section.locator("[data-seat-index='1'] .rsvp_seat-edit .rsvp_error");
    await expect(error).toBeVisible();
    await expect(section.locator("[data-rsvp-panel='2']")).toBeVisible();
    await name.fill("Fictional Companion");
    await section.getByRole("button", { name: "Continue" }).click();
    await expect(section.locator("[data-rsvp-guest-error]")).toBeHidden();
    await expect(section.locator("[data-rsvp-panel='3']")).toBeVisible();
  });

  test("continues to step 3 when a blank plus-one is open and the guest declines", async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, santos.members[0], santos);
    await section.locator("#rsvp-seat-0").check();
    await section.locator("#rsvp-seat-1").check();
    await expect(section.locator("[aria-label='Name for seat 2']")).toBeVisible();
    await section.getByRole("button", { name: rsvpCopy.copy.noneComing }).click();
    await section.getByRole("button", { name: "Continue" }).click();
    await expect(section.locator("[data-rsvp-panel='3']")).toBeVisible();
  });

  test("tells the server the sent name when an undone name is sent again", async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, cruz.members[0], cruz);
    const original = cruz.members[0];
    await section.locator("#rsvp-seat-0").check();
    await section.getByRole("button", { name: `Edit ${original}` }).click();
    const changed = `${original} Substitute`;
    await section.locator("[aria-label='Name for seat 1']").fill(changed);
    await section.getByRole("button", { name: `Done editing ${original}` }).click();
    await submitRsvp(page, "cruz-renamed@example.com");
    const ticket = page.locator("#rsvp-ticket-modal");
    await expect(ticket).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(ticket).toBeHidden();
    await section.locator("[data-rsvp-edit]").click();
    await section.getByRole("button", { name: `Edit ${changed}` }).click();
    await section.getByRole("button", { name: `Undo name change for ${changed}` }).click();
    const resent = page.waitForRequest((request) => request.url().includes("/_actions/rsvp.submit"));
    await submitRsvp(page, "cruz-undone@example.com");
    const seat = (JSON.parse((await resent).postData() ?? "{}") as { seats: Array<{ name: string; shownName: string }> }).seats[0];
    expect(seat.name).toBe(original);
    expect(seat.shownName).toBe(changed);
  });

  test("blocks duplicate attending names until one seat is renamed", async ({ page }) => {
    const section = rsvp(page);
    let actionRequests = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/_actions/")) actionRequests += 1;
    });
    await findInvite(page, santos.members[0], santos);
    await section.locator("#rsvp-seat-0").check();
    const actionRequestsAfterFind = actionRequests;
    await section.locator("#rsvp-seat-1").check();
    const name = section.locator("[aria-label='Name for seat 2']");
    await name.fill(santos.members[0]);
    await section.getByRole("button", { name: "Done editing seat 2" }).click();
    await section.getByRole("button", { name: "Continue" }).click();

    const error = section.locator("[data-rsvp-guest-error]");
    await expect(error).toBeVisible();
    await expect(error).toContainText(`${santos.members[0]} is on two seats. Change one of them.`);
    await expect(section.locator("[data-rsvp-panel='2']")).toBeVisible();
    expect(actionRequests).toBe(actionRequestsAfterFind);

    await section.getByRole("button", { name: `Edit ${santos.members[0]}` }).nth(1).click();
    await section.locator("[aria-label='Name for seat 2']").fill("Fictional Companion");
    await section.getByRole("button", { name: `Done editing ${santos.members[0]}` }).click();
    await expect(error).toBeHidden();
    await section.getByRole("button", { name: "Continue" }).click();
    await expect(section.locator("[data-rsvp-panel='3']")).toBeVisible();
  });

  test("reloads a changed seat set and keeps typed values for surviving seat ids", { tag: ["@single"] }, async ({ page }) => {
    const fixture = fakeFixtures.find((invite) => invite.id === "seat-change-test")!;
    const section = rsvp(page);
    await findInvite(page, fixture.members[0], fixture);
    await checkSeats(section, fixture.members.length);
    await section.getByRole("button", { name: `Edit ${fixture.members[0]}` }).click();
    await section.locator("[aria-label='Name for seat 1']").fill("Kept Typed Value");
    await section.getByRole("button", { name: `Done editing ${fixture.members[0]}` }).click();
    await submitRsvp(page, "fixture-conflict@example.com");
    await expect(section.locator("[data-rsvp-submit-error]")).toBeVisible();
    await expect(section.locator("[data-rsvp-submit-error]")).toHaveAttribute("role", "alert");
    await expect(section.locator("[data-rsvp-seat-list] .rsvp_seat-row")).toHaveCount(2);
    await expect(section.locator("[data-rsvp-seat-list]")).toContainText("Kept Typed Value");
    await expect(section.locator("[data-rsvp-seat-list]")).not.toContainText("Pia Fixture");
  });

  test("edits an accepted RSVP and resubmits a decline", async ({ page }) => {
    const section = rsvp(page);
    await findInvite(page, santos.members[0], santos);
    await section.locator("#rsvp-seat-0").check();
    await submitRsvp(page, "liza-edit@example.com");

    const ticket = page.locator("#rsvp-ticket-modal");
    await expect(ticket).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(ticket).toBeHidden();
    await expect(section.locator("[data-rsvp-panel='sent']")).toBeVisible();

    await section.locator("[data-rsvp-edit]").click();
    await expect(section.locator("[data-rsvp-panel='2']")).toBeVisible();
    await section.getByRole("button", { name: rsvpCopy.copy.noneComing }).click();
    await submitRsvp(page, "liza-edit@example.com");

    await expect(section.locator("[data-rsvp-panel='sent']")).toBeVisible();
    await expect(visiblePanels(page)).toHaveCount(1);
    await expect(section.locator("[data-rsvp-attending-summary]")).toHaveText(rsvpCopy.copy.decline);
    await expect(section.locator("[data-rsvp-guests-summary]")).toBeHidden();
  });

  test("leaves seats unticked when a declined guest returns and refreshes remembered invite details", async ({ page }) => {
    test.slow();
    await withLimLock(async () => {
      const section = rsvp(page);
      await findInvite(page, lim.members[0], lim);
      await section.getByRole("button", { name: rsvpCopy.copy.noneComing }).click();
      await submitRsvp(page, "paolo-decline@example.com");
      await expect(section.locator("[data-rsvp-panel='sent']")).toBeVisible();

      await page.reload();
      await section.scrollIntoViewIfNeeded();
      await reveal(section.locator("[data-rsvp-name]"));
      await findInvite(page, lim.members[0], lim);
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("ew-guest-v2") || "null"))).toMatchObject({
        name: lim.members[0],
        householdName: lim.householdName,
        seats: lim.seats,
      });
      for (let index = 0; index < lim.members.length; index += 1) {
        await expect(section.locator(`#rsvp-seat-${index}`)).not.toBeChecked();
      }
      await expect(section.locator(`#rsvp-seat-${lim.seats - 1}`)).not.toBeChecked();
    });
  });
});
