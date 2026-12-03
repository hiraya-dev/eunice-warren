import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRsvpNotification,
  diffRsvp,
  getRsvpNotificationConfig,
  parseNotifyTo,
  scheduleRsvpNotification,
  sendRsvpNotification,
} from "../src/lib/rsvp/notify.ts";
import { GuestActionFailure, runSubmitAction } from "../src/lib/guest-actions.ts";
import { signRsvpToken } from "../src/lib/rsvp/logic.ts";
import type {
  RsvpNotificationData,
  SendEmailMessage,
} from "../src/lib/rsvp/notify.ts";
import type { PreviousRsvp, RsvpStore } from "../src/lib/rsvp/store.ts";

const data = (isUpdate = false): RsvpNotificationData => ({
  householdId: "household-1",
  householdName: "Fictional Family",
  respondentName: "Ada Fiction",
  isUpdate,
  previous: null,
  submission: {
    inviteId: "household-1",
    name: "Ada Fiction",
    attending: true,
    guests: 1,
    email: "ada@example.test",
    note: "Please seat us near the stage.",
    seats: [
      {
        seatId: 1,
        shownName: "Ada Fiction",
        name: "Ada <script>alert(1)</script>",
        attending: true,
        slipperSize: "W 7",
      },
      {
        seatId: 2,
        shownName: "Bea Fiction",
        name: "Bea Fiction",
        attending: false,
      },
    ],
  },
});

const env = (binding: unknown = { send: async () => {} }) => ({
  RSVP_STORE: "d1",
  NOTIFY_TO: " host@example.test ",
  RSVP_EMAIL: binding,
});

const previous = (overrides: Partial<PreviousRsvp> = {}): PreviousRsvp => ({
  attending: true,
  lastUpdate: { by: "Ada Fiction", at: "2026-11-20T00:00:00.000Z", source: "guest" },
  note: "Please seat us near the stage.",
  seats: [{ seatId: 1, original: "Ada Fiction", shownName: "Ada Fiction", name: "Ada Fiction", attending: true, answered: true }],
  ...overrides,
});

test("uses New for a first reply and Updated for a later reply", () => {
  assert.match(
    buildRsvpNotification(data(false)).subject,
    /^New RSVP: Fictional Family$/,
  );
  assert.match(
    buildRsvpNotification(data(true)).subject,
    /^Updated RSVP: Fictional Family$/,
  );
});

test("includes every RSVP field in text and html, escaping guest values in html", () => {
  const message = buildRsvpNotification({
    ...data(),
    submission: {
      ...data().submission,
      note: "<script>alert('note')</script>",
    },
  });
  assert.match(
    message.text,
    /Ada <script>alert\(1\)<\/script> — Attending — slipper size: W 7/,
  );
  assert.match(message.text, /Bea Fiction — Declined/);
  assert.match(message.text, /<script>alert\('note'\)<\/script>/);
  assert.match(message.text, /ada@example\.test/);
  assert.match(message.text, /Ada Fiction/);
  assert.match(
    message.text,
    /https:\/\/thefisheswedding\.com\/admin\/rsvps\?household=household-1/,
  );
  assert.match(message.html, /Ada &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(message.html, /<script>alert/);
  assert.match(
    message.html,
    /&lt;script&gt;alert\(&#39;note&#39;\)&lt;\/script&gt;/,
  );
  assert.match(message.html, /ada@example\.test/);
});

test("puts Changes directly after Seats and escapes HTML change lines", () => {
  const message = buildRsvpNotification({
    ...data(true),
    previous: previous(),
    submission: { ...data(true).submission, seats: [{ ...data(true).submission.seats[0], name: "<b>Guest</b>" }] },
  });
  assert(message.text.indexOf("Changes:") > message.text.indexOf("Seats:"));
  assert(message.text.indexOf("Changes:") < message.text.indexOf("Note:"));
  assert(message.html.indexOf("<strong>Changes:</strong>") > message.html.indexOf("<strong>Seats:</strong>"));
  assert(message.html.indexOf("<strong>Changes:</strong>") < message.html.indexOf("<strong>Note:</strong>"));
  assert.match(message.html, /&lt;b&gt;Guest&lt;\/b&gt;/);
});

test("diffs overall attendance changes", () => {
  const seat = { seatId: 1, name: "Ada Fiction", shownName: "Ada Fiction", attending: true };
  assert.deepEqual(diffRsvp(previous({ attending: false }), { ...data(true).submission, attending: true, seats: [seat] }).lines, ["Ada Fiction: now attending"]);
  assert.deepEqual(diffRsvp(previous(), { ...data(true).submission, attending: false, seats: [{ ...seat, attending: false }] }).lines, ["Ada Fiction: now not coming"]);
});

test("does not treat unticked seats after a household decline as changes", () => {
  const prior = previous({ attending: false, seats: [{ seatId: 1, original: "Ada Fiction", shownName: "Ada Fiction", name: "Ada Fiction", attending: true, answered: true }] });
  const unchanged = diffRsvp(prior, { ...data(true).submission, attending: false, seats: [{ seatId: 1, name: "Ada Fiction", shownName: "Ada Fiction", attending: false }] });
  const ticked = diffRsvp(prior, { ...data(true).submission, attending: true, seats: [{ seatId: 1, name: "Ada Fiction", shownName: "Ada Fiction", attending: true }] });
  assert.deepEqual(unchanged.lines, []);
  assert.deepEqual(ticked.lines, ["Ada Fiction: now attending"]);
});

test("diffs named and open-seat renames, but ignores a blank submitted name", () => {
  const named = diffRsvp(previous(), { ...data(true).submission, seats: [{ seatId: 1, name: "Bea Fiction", shownName: "Ada Fiction", attending: true }] });
  const open = diffRsvp(previous({ seats: [{ seatId: 1, original: "", shownName: "", name: "", attending: true, answered: true }] }), { ...data(true).submission, seats: [{ seatId: 1, name: "Bea Fiction", shownName: "", attending: true }] });
  const blank = diffRsvp(previous(), { ...data(true).submission, seats: [{ seatId: 1, name: " ", shownName: "Ada Fiction", attending: true }] });
  assert.deepEqual(named.lines, ["Seat 1 renamed: Ada Fiction → Bea Fiction"]);
  assert.deepEqual(open.lines, ["Seat 1 renamed: Open seat → Bea Fiction"]);
  assert.deepEqual(blank.lines, []);
});

test("uses a member seat's invited name as the rename baseline", () => {
  const prior = previous({
    seats: [{ seatId: 1, original: "Ana Reyes", shownName: "", name: "", attending: true, answered: true }],
  });
  const lines = diffRsvp(prior, {
    ...data(true).submission,
    seats: [{ seatId: 1, name: "Ana R. Reyes", shownName: "", attending: true }],
  }).lines;
  assert.deepEqual(lines, ["Seat 1 renamed: Ana Reyes → Ana R. Reyes"]);
});

test("diffs slipper changes, including cleared and added sizes", () => {
  const base = { seatId: 1, original: "Ada Fiction", shownName: "Ada Fiction", name: "Ada Fiction", attending: true, answered: true };
  assert.deepEqual(diffRsvp(previous({ seats: [{ ...base, slipperSize: "W 7" }] }), { ...data(true).submission, seats: [{ ...base, slipperSize: "M 9" }] }).lines, ["Ada Fiction slippers: W 7 → M 9"]);
  assert.deepEqual(diffRsvp(previous({ seats: [{ ...base, slipperSize: "W 7" }] }), { ...data(true).submission, seats: [base] }).lines, ["Ada Fiction slippers: W 7 → none"]);
  assert.deepEqual(diffRsvp(previous({ seats: [base] }), { ...data(true).submission, seats: [{ ...base, slipperSize: "M 9" }] }).lines, ["Ada Fiction slippers: none → M 9"]);
});

test("reports an unanswered seat only as a new seat", () => {
  const prior = previous({ seats: [{ seatId: 1, original: "", shownName: "", name: "", attending: false, slipperSize: "W 7", answered: false }] });
  const lines = diffRsvp(prior, { ...data(true).submission, seats: [{ seatId: 1, name: "New Guest", shownName: "", attending: true, slipperSize: "M 9" }] }).lines;
  assert.deepEqual(lines, ["New seat since last RSVP: New Guest, attending"]);
});

test("reports only meaningful note changes", () => {
  const changed = diffRsvp(previous({ note: "old" }), { ...data(true).submission, note: "new", seats: previous().seats }).lines;
  const blank = diffRsvp(previous({ note: "old" }), { ...data(true).submission, note: "  ", seats: previous().seats }).lines;
  const same = diffRsvp(previous({ note: "old" }), { ...data(true).submission, note: "old", seats: previous().seats }).lines;
  assert.deepEqual(changed, ["Note changed"]);
  assert.deepEqual(blank, []);
  assert.deepEqual(same, []);
});

test("identifies the previous guest or dashboard editor and reports no changes", () => {
  const unchanged = buildRsvpNotification({ ...data(true), previous: previous(), submission: { ...data(true).submission, seats: previous().seats } });
  const host = buildRsvpNotification({ ...data(true), previous: previous({ lastUpdate: { by: "Ignored", at: "2026-11-20T00:00:00.000Z", source: "host" } }), submission: { ...data(true).submission, seats: previous().seats } });
  assert.match(unchanged.text, /Updated by Ada Fiction \(previously Ada Fiction\)/);
  assert.match(host.text, /Updated by Ada Fiction \(previously Warren & Eunice, dashboard edit\)/);
  assert.match(unchanged.text, /No changes\./);
});

test("keeps the first-submission email format unchanged", () => {
  const message = buildRsvpNotification(data(false));
  assert.equal(message.subject, "New RSVP: Fictional Family");
  assert.equal(message.text, "Household: Fictional Family\nOverall: Attending\nSeats:\n- Ada <script>alert(1)</script> — Attending — slipper size: W 7\n- Bea Fiction — Declined\nNote: Please seat us near the stage.\nGuest email: ada@example.test\nRespondent: Ada Fiction\nDashboard: https://thefisheswedding.com/admin/rsvps?household=household-1");
  assert.equal(message.html, "<div style=\"font-family:Arial,sans-serif;line-height:1.5;color:#2f2925\"><p><strong>Household:</strong> Fictional Family</p><p><strong>Overall:</strong> Attending</p><p><strong>Seats:</strong></p><ul><li><strong>Ada &lt;script&gt;alert(1)&lt;/script&gt;</strong> &mdash; Attending &mdash; slipper size: W 7</li><li><strong>Bea Fiction</strong> &mdash; Declined</li></ul><p><strong>Note:</strong> Please seat us near the stage.</p><p><strong>Guest email:</strong> ada@example.test</p><p><strong>Respondent:</strong> Ada Fiction</p><p><a href=\"https://thefisheswedding.com/admin/rsvps?household=household-1\" style=\"color:#6d4b38\">Open this RSVP in the dashboard</a></p></div>");
});

test("strips control characters from the subject", () => {
  assert.equal(
    buildRsvpNotification({
      ...data(),
      householdName: "Fictional\r\nBcc: attacker@example.test",
    }).subject,
    "New RSVP: FictionalBcc: attacker@example.test",
  );
});

test("enables notifications only for the real store with recipients and a binding", () => {
  assert.equal(
    getRsvpNotificationConfig({ ...env(), RSVP_STORE: "fake" }),
    null,
  );
  assert.equal(getRsvpNotificationConfig({ ...env(), NOTIFY_TO: "  " }), null);
  assert.equal(
    getRsvpNotificationConfig({ ...env(), RSVP_EMAIL: undefined }),
    null,
  );
  assert.ok(getRsvpNotificationConfig(env()));
});

test("parses comma-separated recipients with spaces and empty entries", () => {
  assert.deepEqual(
    parseNotifyTo(" first@example.test, ,second@example.test ,"),
    ["first@example.test", "second@example.test"],
  );
});

test("passes the structured message to the injected Email Service binding", async () => {
  let message: SendEmailMessage | undefined;
  const binding = {
    send: async (next: SendEmailMessage) => {
      message = next;
    },
  };
  await sendRsvpNotification(data(), {
    RSVP_STORE: "d1",
    NOTIFY_TO: " first@example.test, second@example.test ",
    RSVP_EMAIL: binding,
  });
  assert.deepEqual(message?.from, {
    email: "rsvp@thefisheswedding.com",
    name: "Warren & Eunice RSVP",
  });
  assert.deepEqual(message?.to, ["first@example.test", "second@example.test"]);
  assert.equal(message?.replyTo, "ada@example.test");
  assert.equal(message?.subject, "New RSVP: Fictional Family");
});

test("swallows a rejected send and logs only safe error details", async () => {
  const logs: unknown[][] = [];
  const logger = { error: (...args: unknown[]) => logs.push(args) };
  await assert.doesNotReject(() =>
    sendRsvpNotification(
      data(),
      {
        ...env(),
        RSVP_EMAIL: {
          send: async () => {
            throw Object.assign(
              new Error("recipient ada@example.test rejected"),
              { code: "E_RECIPIENT_NOT_ALLOWED" },
            );
          },
        },
      },
      logger,
    ),
  );
  assert.equal(logs.length, 1);
  assert.deepEqual(logs[0], [
    "RSVP notification failed",
    {
      householdId: "household-1",
      code: "E_RECIPIENT_NOT_ALLOWED",
      message: "recipient [address] rejected",
    },
  ]);
});

const submitInput = {
  token: "",
  name: "Ada Fiction",
  attending: false,
  email: "ada@example.test",
  seats: [
    {
      seatId: 1,
      name: "Ada Fiction",
      shownName: "Ada Fiction",
      attending: false,
    },
  ],
};
const submitInvite = {
  id: "household-1",
  householdName: "Fictional Family",
  ticketCode: "HOUSE1",
  members: ["Ada Fiction"],
  seats: 1,
  seatList: [
    {
      seatId: 1,
      kind: "member" as const,
      invitedName: "Ada Fiction",
      name: "Ada Fiction",
    },
  ],
};

const submitStore = (previous: PreviousRsvp | null): RsvpStore => ({
  findInvite: async () => null,
  findInviteByTicketCode: async () => ({
    invite: submitInvite,
    householdId: "household-1",
    matchedName: "Ada Fiction",
    previous,
  }),
  submit: async () => {},
});

test("uses the store's previous response to mark New versus Updated", async () => {
  const token = await signRsvpToken("HOUSE1", Date.now() + 60_000, "secret");
  const states: boolean[] = [];
  await runSubmitAction(
    submitStore(null),
    { ...submitInput, token },
    "secret",
    (result) => states.push(result.isUpdate),
  );
  await runSubmitAction(
    submitStore({ attending: false, seats: [], lastUpdate: { by: "Ada Fiction", at: new Date().toISOString(), source: "guest" }, note: null }),
    { ...submitInput, token },
    "secret",
    (result) => states.push(result.isUpdate),
  );
  assert.deepEqual(states, [false, true]);
});

test("an identical resend returns success without calling onSuccess", async () => {
  const token = await signRsvpToken("HOUSE1", Date.now() + 60_000, "secret");
  let callbacks = 0;
  const prior = previous({ guests: 1, email: "ada@example.test", note: "Keep this" });
  const store: RsvpStore = {
    findInvite: async () => null,
    findInviteByTicketCode: async () => ({ invite: submitInvite, householdId: "household-1", matchedName: "Ada Fiction", previous: prior }),
    submit: async () => ({ saved: false }),
  };
  const result = await runSubmitAction(store, { ...submitInput, token, name: "Another household member", note: "  " }, "secret", () => { callbacks += 1; });
  assert.deepEqual(result, { ok: true });
  assert.equal(callbacks, 0);
});

test("a rejected send does not change a successful submit result", async () => {
  const token = await signRsvpToken("HOUSE1", Date.now() + 60_000, "secret");
  const pending: Promise<unknown>[] = [];
  const logger = { error: () => {} };
  const result = await runSubmitAction(
    submitStore(null),
    { ...submitInput, token },
    "secret",
    (notification) => {
      scheduleRsvpNotification(
        notification,
        {
          ...env(),
          RSVP_EMAIL: {
            send: async () => {
              throw new Error("send failed");
            },
          },
        },
        (promise) => pending.push(promise),
        logger,
      );
    },
  );
  assert.deepEqual(result, { ok: true });
  await Promise.all(pending);
});

test("scheduling without waitUntil still swallows a rejected send", async () => {
  const logs: unknown[][] = [];
  const logger = { error: (...args: unknown[]) => logs.push(args) };
  assert.doesNotThrow(() =>
    scheduleRsvpNotification(
      data(),
      {
        ...env(),
        RSVP_EMAIL: {
          send: async () => {
            throw new Error("send failed");
          },
        },
      },
      undefined,
      logger,
    ),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(logs.length, 1);
});

test("a failed submit never calls the sender", async () => {
  const token = await signRsvpToken("HOUSE1", Date.now() + 60_000, "secret");
  let sends = 0;
  const store: RsvpStore = {
    findInvite: async () => null,
    findInviteByTicketCode: async () => ({ invite: null }),
    submit: async () => {},
  };
  await assert.rejects(() =>
    runSubmitAction(store, { ...submitInput, token }, "secret", () => {
      sends += 1;
    }),
  );
  assert.equal(sends, 0);
});

test("a submit without a token secret fails before touching the store", async () => {
  let calls = 0;
  const store: RsvpStore = {
    findInvite: async () => { calls += 1; return null; },
    findInviteByTicketCode: async () => { calls += 1; return null; },
    submit: async () => { calls += 1; },
  };
  await assert.rejects(
    () => runSubmitAction(store, { ...submitInput, token: "invalid" }, ""),
    (error: unknown) => error instanceof GuestActionFailure && error.code === "INTERNAL_SERVER_ERROR" && error.message === "Something went wrong. Please try again.",
  );
  assert.equal(calls, 0);
});
