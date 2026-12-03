import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isWithinRateLimit,
  isRsvpActionClosed,
  findNearGuestName,
  parseGuestRows,
  RSVP_DEADLINE_TIME,
  signRsvpToken,
  validateSubmission,
  validateSubmissionProblems,
  verifyRsvpToken,
} from "../src/lib/rsvp/logic.ts";
import { readStoreName } from "../src/lib/store-name.ts";
import { guestNameKey, isSameRsvp, normalizeGuestName } from "../src/lib/rsvp/store.ts";
import { lookupInvite } from "../src/lib/rsvp/lookup.ts";
import { createFakeRsvpStore, fakeFixtures } from "../src/lib/rsvp/store.ts";
import { SLIPPER_SIZES } from "../src/lib/rsvp/slippers.ts";
import { rsvpSubmitInput } from "../src/lib/rsvp/input.ts";
import { MAX_SEATS } from "../src/lib/rsvp/limits.ts";
import { lastUpdatedText } from "../src/lib/rsvp/last-updated.ts";
import { isTitledName } from "../src/lib/rsvp/titles.ts";
import { buildFindActionResponse, runGreetAction } from "../src/lib/guest-actions.ts";
import type { PreviousRsvp } from "../src/lib/rsvp/store.ts";
import {
  buildResponseRow,
  createSheetsRsvpStore,
  parsePreviousResponseRow,
} from "../src/lib/rsvp/legacy-sheets/sheets.ts";
import {
  RSVP_EVENT,
  calendarIcs,
  seatWord,
  ticketNames,
  ticketReference,
} from "../src/lib/rsvp/event.ts";

const rsvpContent = JSON.parse(
  readFileSync(new URL("../src/content/rsvp/rsvp.json", import.meta.url), "utf8"),
) as { copy: { lastUpdatedOther: string; lastUpdatedSelf: string; lastUpdatedHosts: string } };

test("builds ticket data and an RFC 5545 calendar event", () => {
  assert.equal(seatWord(2), "Two");
  assert.equal(seatWord(12), "Twelve");
  assert.equal(
    ticketNames(["Liza Santos", "Marco Santos"]),
    "Liza & Marco",
  );
  assert.equal(ticketReference("santos"), "SANTOS");
  const ics = calendarIcs();
  assert.match(ics, /BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART:20270114T070000Z\r\n/);
  const stamp = ics.match(/DTSTAMP:(\d{8}T\d{6}Z)\r\n/)?.[1];
  assert.ok(stamp && stamp < "20270114T070000Z");
  assert.match(ics, /SEQUENCE:0\r\n/);
  assert.match(ics, new RegExp(`LOCATION:${RSVP_EVENT.location}`));
});

test("normalizes accents, case, and spacing", () => {
  assert.equal(normalizeGuestName("  Sofía   CRUZ "), "sofia cruz");
});

test("compares every RSVP field while ignoring respondent and blank-note differences", () => {
  const previous: PreviousRsvp = {
    attending: true,
    guests: 1,
    email: "guest@example.com",
    note: "Keep this note",
    lastUpdate: { by: "Host editor", at: "2026-11-20T00:00:00.000Z", source: "host" },
    seats: [{ seatId: 1, original: "Ada Fiction", shownName: "Host Ada", name: "Host Ada", attending: true, slipperSize: "W 7", answered: true }],
  };
  const submission = { inviteId: "household-1", name: "A different respondent", attending: true, guests: 1, email: "guest@example.com", note: "  ", seats: [{ seatId: 1, name: "Host Ada", shownName: "Host Ada", attending: true, slipperSize: "W 7" }] };
  assert.equal(isSameRsvp(previous, submission), true);
  for (const change of [
    { attending: false },
    { guests: 2 },
    { email: "changed@example.com" },
    { note: "A new note" },
    { seats: [{ ...submission.seats[0], attending: false }] },
    { seats: [{ ...submission.seats[0], slipperSize: "M 10" }] },
    { seats: [{ ...submission.seats[0], name: "A guest rename" }] },
  ]) {
    assert.equal(isSameRsvp(previous, { ...submission, ...change }), false);
  }
  assert.equal(isSameRsvp(null, submission), false);
  assert.equal(isSameRsvp({ ...previous, seats: [{ ...previous.seats[0], attending: false, answered: false }] }, { ...submission, seats: [{ ...submission.seats[0], attending: false }] }), false);
  const pair: PreviousRsvp = { ...previous, seats: [previous.seats[0], { seatId: 2, original: "Ben Fiction", shownName: "Ben Fiction", name: "Ben Fiction", attending: false, answered: true }] };
  const pairSubmission = { ...submission, seats: [submission.seats[0], { seatId: 2, name: "Ben Fiction", shownName: "Ben Fiction", attending: false }] };
  assert.equal(isSameRsvp(pair, pairSubmission), true);
  assert.equal(isSameRsvp(pair, submission), false);
  assert.equal(isSameRsvp(pair, { ...pairSubmission, seats: [pairSubmission.seats[0], { ...pairSubmission.seats[1], seatId: 9 }] }), false);
  assert.equal(isSameRsvp(pair, { ...pairSubmission, seats: [pairSubmission.seats[0], { ...pairSubmission.seats[0] }] }), false);
  const declined: PreviousRsvp = { ...previous, attending: false, guests: 0 };
  const declinedSubmission = { ...submission, attending: false, guests: 0, seats: [{ ...submission.seats[0], attending: false }] };
  assert.equal(isSameRsvp(declined, declinedSubmission), true);
  assert.equal(isSameRsvp(declined, { ...declinedSubmission, email: "changed@example.com" }), false);
});

test("fake store skips an identical resend for a persisting fixture", async () => {
  const store = createFakeRsvpStore();
  const submission = { inviteId: "solo-persist-test", name: "Iris Solo", attending: true, guests: 1, email: "iris@example.com", note: "", seats: [{ seatId: 1, name: "Iris Solo", shownName: "Iris Solo", attending: true, slipperSize: "W 7" }] };
  assert.deepEqual(await store.submit(submission), { saved: true });
  assert.deepEqual(await store.submit({ ...submission, name: "Someone Else" }), { saved: false });
  assert.deepEqual(await store.submit({ ...submission, email: "iris.new@example.com" }), { saved: true });
});

test("recognizes titled host display names", () => {
  const invited = "Leo Lajara";
  for (const honorific of ["Ninong", "Ninang", "Mayor", "Mayora", "Hon", "Dr", "Atty", "Engr"]) {
    assert.equal(isTitledName(`${honorific} ${invited}`, invited), true);
    assert.equal(isTitledName(`${honorific}. ${invited}`, invited), true);
    assert.equal(isTitledName(`${honorific.toUpperCase()} ${invited}`, invited), true);
  }
  assert.equal(isTitledName("Hon. Mayor Wilson Maralit", "Wilson Maralit"), true);
  assert.equal(isTitledName("Mayora Olalia Maralit", "Olalia Maralit"), true);
});

test("rejects non-title, equal, and substitute display names", () => {
  assert.equal(isTitledName("Friend Leo Lajara", "Leo Lajara"), false);
  assert.equal(isTitledName("Leo Lajara", "Leo Lajara"), false);
  assert.equal(isTitledName("Ninong Leo Lajara Jr.", "Leo Lajara"), false);
  assert.equal(isTitledName("Ninong Olyn Lajara", "Leo Lajara"), false);
});

test("matches invited-name spelling variants without changing the display name", () => {
  const invite = (name: string, id = "one") => ({
    id,
    householdName: "Household",
    ticketCode: id,
    members: [name],
    seats: 1,
    seatList: [{ seatId: 1, kind: "member" as const, invitedName: name, name }],
  });
  for (const [query, invited] of [
    ["Ma Teresa Dela Cruz", "Ma. Teresa Dela Cruz"],
    ["Maria Teresa Dela Cruz", "Ma. Teresa Dela Cruz"],
    ["Ma. Teresa Dela Cruz", "Maria Teresa Dela Cruz"],
    ["Ma. Teresa De La Cruz", "Ma. Teresa Dela Cruz"],
    ["Jose Santos", "Jose Santos Jr."],
    ["Anne Marie O’Brien", "Anne-Marie O'Brien"],
  ]) {
    const result = lookupInvite(query, [invite(invited)]);
    assert.equal(result && "matchedName" in result ? result.matchedName : null, invited);
  }
  assert.equal(guestNameKey("Ma. Teresa De La Cruz"), "maria teresa dela cruz");
  const apostrophe = lookupInvite("O\u2018Brien", [invite("O'Brien")]);
  assert.equal(apostrophe && "matchedName" in apostrophe ? apostrophe.matchedName : null, "O'Brien");
  for (const query of ["O'Brien", "O\u2019Brien", "O\u2018Brien", "O`Brien", "O\u02BCBrien"]) {
    const result = lookupInvite(query, [invite("O'Brien")]);
    assert.equal(result && "matchedName" in result ? result.matchedName : null, "O'Brien");
  }
  assert.equal(lookupInvite("Jose Santos", [invite("Jose Santos Jr.", "jr"), invite("Jose Santos Sr.", "sr")]), null);
  const optionalSuffix = lookupInvite("Jose Santos", [invite("Jose Santos Jr.", "jr")]);
  assert.equal(optionalSuffix && "matchedName" in optionalSuffix ? optionalSuffix.matchedName : null, "Jose Santos Jr.");
  const exactSuffix = lookupInvite("Jose Santos Jr", [invite("Jose Santos Jr.")]);
  assert.equal(exactSuffix && "matchedName" in exactSuffix ? exactSuffix.matchedName : null, "Jose Santos Jr.");
  assert.equal(lookupInvite("Jose Santos Sr", [invite("Jose Santos Jr.")]), null);
  assert.equal(lookupInvite("John Smith III", [invite("John Smith Jr.")]), null);
  const suffixAdded = lookupInvite("Jose Santos Jr", [invite("Jose Santos")]);
  assert.equal(suffixAdded && "matchedName" in suffixAdded ? suffixAdded.matchedName : null, "Jose Santos");
  assert.equal(lookupInvite("Jose Santos", [invite("Jose Santos", "one"), invite("Jose Santos", "two")]), null);
});

test("finds only safe, unambiguous near guest names", async () => {
  assert.equal(findNearGuestName("Mateo Cruz", fakeFixtures), "Mateo Cruz");
  assert.equal(findNearGuestName("Meteo Cruz", fakeFixtures), "Mateo Cruz");
  assert.equal(findNearGuestName("Matoe Cruz", fakeFixtures), "Mateo Cruz");
  assert.equal(findNearGuestName("Mteo Cruz", fakeFixtures), "Mateo Cruz");
  assert.equal(findNearGuestName("Mato Cruz", fakeFixtures), "Mateo Cruz");
  assert.equal(findNearGuestName("Bae Garcia", fakeFixtures), null);
  assert.equal(findNearGuestName("Remedio Cruz", fakeFixtures), "Remedios Cruz");
  assert.equal(findNearGuestName("Paulo Garcia", fakeFixtures), "Paolo Garcia");
  assert.equal(
    findNearGuestName("Maria Santos", [
      { id: "middle", householdName: "Middle", ticketCode: "MIDDLE", members: ["Maria Clara Santos"], seats: 1 },
    ]),
    "Maria Clara Santos",
  );
  assert.equal(
    findNearGuestName("Maria Jane Santos", [
      { id: "middle", householdName: "Middle", ticketCode: "MIDDLE", members: ["Maria Clara Santos"], seats: 1 },
    ]),
    null,
  );
  assert.equal(
    findNearGuestName("Maria Clara Santos", [
      { id: "middle", householdName: "Middle", ticketCode: "MIDDLE", members: ["Maria Clara Santos"], seats: 1 },
    ]),
    "Maria Clara Santos",
  );
  assert.equal(findNearGuestName("Mateo Wrong", fakeFixtures), null);
  assert.equal(findNearGuestName("Jose Santos Sr", [{ id: "jr", householdName: "Jr", ticketCode: "JR", members: ["Jose Santos Jr."], seats: 1 }]), null);
  assert.equal(findNearGuestName("Cruz", fakeFixtures), null);
  assert.equal(findNearGuestName("Mateo", fakeFixtures), null);
  assert.equal(findNearGuestName("M Cruz", fakeFixtures), null);
  assert.equal(findNearGuestName("Cruz Mateo", fakeFixtures), null);
  assert.equal(
    findNearGuestName("Mateo Cruz", [
      ...fakeFixtures,
      { id: "other", householdName: "Other", ticketCode: "OTHER", members: ["Meteo Cruz"], seats: 1 },
    ]),
    null,
  );
  assert.equal(
    findNearGuestName("Liza Santos", fakeFixtures, [], ["liza santos"]),
    null,
  );
  assert.equal(
    findNearGuestName("Mateo Cruz", fakeFixtures, ["cruz"]),
    null,
  );
  assert.deepEqual(await createFakeRsvpStore().findInvite("Matoe Cruz"), {
    invite: null,
    suggestion: "Mateo Cruz",
  });
  const duplicateFixtures = [
    { id: "santos-one", label: "One_Test", householdName: "One", ticketCode: "ONE111", members: ["Maria Santos"], seats: 1, seatList: [{ seatId: 1, kind: "member" as const, invitedName: "Maria Santos", name: "Maria Santos" }] },
    { id: "santos-two", label: "Two_Test", householdName: "Two", ticketCode: "TWO222", members: ["Maria Santos"], seats: 1, seatList: [{ seatId: 2, kind: "member" as const, invitedName: "Maria Santos", name: "Maria Santos" }] },
  ];
  assert.equal(await createFakeRsvpStore(duplicateFixtures).findInvite("Maira Santos"), null);
});

test("signs, verifies, expires, and rejects tampered tokens", async () => {
  const token = await signRsvpToken("santos", 2_000, "secret");
  assert.deepEqual(await verifyRsvpToken(token, "secret", 1_999), {
    inviteId: "santos",
    expiresAt: 2_000,
  });
  assert.equal(await verifyRsvpToken(token, "secret", 2_000), null);
  assert.equal(
    await verifyRsvpToken(token.slice(0, -1) + "x", "secret", 1_999),
    null,
  );
});

test("validates seat checklist rules", () => {
  const invite = { id: "x", householdName: "X", ticketCode: "XXXXXX", members: ["A", "B"], seats: 2 };
  const seats = (a = true, b = false) => [
    { original: "A", name: "A", attending: a, slipperSize: a ? "W 7.5" : undefined },
    { original: "B", name: "B", attending: b, slipperSize: b ? "M 10" : undefined },
  ];
  assert.equal(SLIPPER_SIZES[0], "W 5");
  assert.equal(SLIPPER_SIZES.at(-1), "M 13");
  assert.equal(
    validateSubmission({ attending: true, seats: seats(), invite }),
    true,
  );
  assert.equal(
    validateSubmission({ attending: true, seats: [{ original: "A", name: "A", attending: true }], invite }),
    false,
  );
  assert.equal(
    validateSubmission({ attending: true, seats: [{ original: "A", name: "A", attending: true }, { original: "B", name: "", attending: true }], invite }),
    false,
  );
  assert.equal(
    validateSubmission({ attending: true, seats: seats(false, false), invite }),
    false,
  );
  assert.equal(
    validateSubmission({ attending: true, seats: [{ ...seats()[0], slipperSize: "XL" }, seats()[1]], invite }),
    false,
  );
  assert.equal(
    validateSubmission({ attending: true, seats: [{ ...seats()[0], slipperSize: undefined }, seats()[1]], invite }),
    true,
  );
  assert.equal(
    validateSubmission({ attending: true, seats: [seats()[0], { ...seats()[1], slipperSize: "W 7" }], invite }),
    false,
  );
  assert.equal(
    validateSubmission({ attending: false, seats: seats(false, false), invite }),
    true,
  );
  assert.equal(
    validateSubmission({ attending: false, seats: [{ ...seats(false, false)[0], slipperSize: "W 7" }, seats(false, false)[1]], invite }),
    false,
  );
});

const hostValidationInvite = {
  householdName: "Fictional Family",
  ticketCode: "HOST01",
  members: ["Ada Fiction", "Bea Fiction"],
  seats: 2,
  seatList: [
    { seatId: 1, kind: "member" as const, invitedName: "Ada Fiction", name: "Ada Fiction" },
    { seatId: 2, kind: "member" as const, invitedName: "Bea Fiction", name: "Bea Fiction" },
  ],
};
const hostValidationBase = [
  { seatId: 1, shownName: "Ada Fiction", name: "Ada Fiction", attending: true, slipperSize: "W 7" },
  { seatId: 2, shownName: "Bea Fiction", name: "Bea Fiction", attending: false, slipperSize: undefined },
];
const hostProblems = (input: Parameters<typeof validateSubmissionProblems>[0]) =>
  validateSubmissionProblems(input).map((problem) => problem.message);

test("submission problems refuse a missing answer", () => {
  assert.deepEqual(hostProblems({ attending: null, seats: hostValidationBase, invite: hostValidationInvite }), ["Choose Yes or No."]);
});
test("submission problems refuse Yes with no attending seats", () => {
  assert(hostProblems({ attending: true, seats: hostValidationBase.map((seat) => ({ ...seat, attending: false })), invite: hostValidationInvite }).includes("Tick at least one guest."));
});
test("submission problems accept a ticked seat without a slipper size", () => {
  assert(!hostProblems({ attending: true, seats: hostValidationBase.map((seat) => ({ ...seat, slipperSize: undefined })), invite: hostValidationInvite }).some((message) => message.includes("slipper size")));
});
test("submission problems refuse a ticked seat without a name", () => {
  assert(hostProblems({ attending: true, seats: hostValidationBase.map((seat) => ({ ...seat, name: seat.seatId === 1 ? "" : seat.name, slipperSize: undefined })), invite: hostValidationInvite, requireMemberNames: true }).includes("Add a name to tick this seat."));
});
test("submission problems refuse a blank member name", () => {
  assert(hostProblems({ attending: false, seats: hostValidationBase.map((seat) => ({ ...seat, name: "", attending: false })), invite: hostValidationInvite, requireMemberNames: true }).includes("Add a name, or untick the seat."));
});
test("submission problems refuse duplicate attending names", () => {
  assert(hostProblems({ attending: true, seats: hostValidationBase.map((seat) => ({ ...seat, attending: true, name: "Same Fiction", slipperSize: "W 7" })), invite: hostValidationInvite }).includes("Same Fiction is on two seats. Change one of them."));
});
test("submission problems refuse an overlong name", () => {
  assert(hostProblems({ attending: true, seats: [{ ...hostValidationBase[0], name: "x".repeat(121), slipperSize: "W 7" }, hostValidationBase[1]], invite: hostValidationInvite }).includes("Keep names under 120 characters."));
});
test("submission problems refuse an overlong note", () => {
  assert(hostProblems({ attending: true, seats: hostValidationBase, invite: hostValidationInvite, note: "x".repeat(1001) }).includes("Keep the note under 1,000 characters."));
});
test("submission problems refuse an invalid slipper size", () => {
  assert(hostProblems({ attending: true, seats: [{ ...hostValidationBase[0], slipperSize: "XL" }, hostValidationBase[1]], invite: hostValidationInvite }).includes("Pick a slipper size for Ada."));
});

test("rejects invalid seat counts, duplicate seat ids, and unknown seat ids directly", () => {
  const member = (seatId: number) => ({ seatId, kind: "member" as const, invitedName: `Guest ${seatId}`, name: `Guest ${seatId}` });
  const submitted = (seatId: number) => ({ seatId, name: `Guest ${seatId}`, attending: false });
  assert.equal(validateSubmission({ attending: false, invite: { householdName: "Empty", ticketCode: "EMPTY1", members: [], seats: 0, seatList: [] }, seats: [] }), false);
  assert.equal(validateSubmission({ attending: false, invite: { householdName: "Large", ticketCode: "LARGE1", members: Array.from({ length: MAX_SEATS + 1 }, (_, index) => `Guest ${index + 1}`), seats: MAX_SEATS + 1, seatList: Array.from({ length: MAX_SEATS + 1 }, (_, index) => member(index + 1)) }, seats: Array.from({ length: MAX_SEATS + 1 }, (_, index) => submitted(index + 1)) }), false);
  const invite = { householdName: "Pair", ticketCode: "PAIR11", members: ["Guest 1", "Guest 2"], seats: 2, seatList: [member(1), member(2)] };
  assert.equal(validateSubmission({ attending: false, invite, seats: [submitted(1), submitted(1)] }), false);
  assert.equal(validateSubmission({ attending: false, invite, seats: [submitted(1), submitted(999)] }), false);
});

test("RSVP submit input rejects seat arrays outside one through MAX_SEATS", () => {
  const payload = {
    token: "token",
    name: "Fictional Guest",
    attending: false,
    email: "fictional@example.com",
    turnstileToken: "",
  };
  assert.equal(rsvpSubmitInput.safeParse({ ...payload, seats: [] }).success, false);
  assert.equal(rsvpSubmitInput.safeParse({ ...payload, seats: Array.from({ length: MAX_SEATS + 1 }, (_, index) => ({ seatId: index + 1, name: "", attending: false })) }).success, false);
});

test("RSVP submit input enforces token and shown-name length limits", () => {
  const baseline = {
    token: "token",
    name: "Fictional Guest",
    attending: true,
    seats: [{ seatId: 1, shownName: "Guest", name: "Guest", attending: true, slipperSize: "W 7" }],
    email: "fictional@example.com",
    turnstileToken: "turnstile",
  };
  assert.equal(rsvpSubmitInput.safeParse({ ...baseline, token: "x".repeat(513) }).success, false);
  assert.equal(rsvpSubmitInput.safeParse({ ...baseline, token: "x".repeat(512) }).success, true);
  assert.equal(rsvpSubmitInput.safeParse({ ...baseline, seats: [{ ...baseline.seats[0], shownName: "x".repeat(201) }] }).success, false);
  assert.equal(rsvpSubmitInput.safeParse({ ...baseline, seats: [{ ...baseline.seats[0], shownName: "x".repeat(200) }] }).success, true);
  assert.equal(rsvpSubmitInput.safeParse({ ...baseline, seats: [{ ...baseline.seats[0], shownName: null }] }).success, true);
});

test("RSVP submit input accepts valid and unknown short slipper sizes within the length limit", () => {
  const baseline = {
    token: "token",
    name: "Fictional Guest",
    attending: true,
    seats: [{ seatId: 1, shownName: "Guest", name: "Guest", attending: true, slipperSize: "W 7" }],
    email: "fictional@example.com",
    turnstileToken: "turnstile",
  };
  assert.equal(rsvpSubmitInput.safeParse({ ...baseline, seats: [{ ...baseline.seats[0], slipperSize: "x".repeat(21) }] }).success, false);
  for (const slipperSize of SLIPPER_SIZES) {
    assert.equal(rsvpSubmitInput.safeParse({ ...baseline, seats: [{ ...baseline.seats[0], slipperSize }] }).success, true);
  }
  assert.equal(rsvpSubmitInput.safeParse({ ...baseline, seats: [{ ...baseline.seats[0], slipperSize: "" }] }).success, true);
  assert.equal(rsvpSubmitInput.safeParse({ ...baseline, seats: [{ ...baseline.seats[0], slipperSize: undefined }] }).success, true);
  assert.equal(rsvpSubmitInput.safeParse({ ...baseline, seats: [{ ...baseline.seats[0], slipperSize: "W 99" }] }).success, true);
});

test("keeps the deadline boundary exact", () => {
  assert.equal(
    new Date("2026-12-14T23:59:59+08:00").getTime(),
    RSVP_DEADLINE_TIME,
  );
  assert.equal(
    RSVP_DEADLINE_TIME + 1000,
    new Date("2026-12-15T00:00:00+08:00").getTime(),
  );
});

test("keeps guest greeting available after the RSVP deadline", async () => {
  const afterDeadline = RSVP_DEADLINE_TIME + 1000;
  assert.equal(isRsvpActionClosed("greet", afterDeadline), false);
  assert.equal(isRsvpActionClosed("find", afterDeadline), true);
  assert.equal(isRsvpActionClosed("submit", afterDeadline), true);
  assert.deepEqual(await runGreetAction(createFakeRsvpStore(), "Liza Santos"), {
    invite: { householdName: "Santos Family", seats: 2 },
    matchedName: "Liza Santos",
  });
});

test("find payload exposes only the safe previous RSVP shape", async () => {
  const invite = fakeFixtures.find((candidate) => candidate.id === "cruz")!;
  const previous: PreviousRsvp = {
    attending: true,
    lastUpdate: { by: "Luna Cruz", at: "2026-11-20T00:00:00.000Z", source: "guest" },
    note: "private",
    seats: [{ seatId: 1, original: "Mateo Cruz", shownName: "Mateo Cruz", name: "Mateo Cruz", attending: true, slipperSize: "W 7", answered: true }],
  };
  const result = await buildFindActionResponse({ invite, householdId: invite.id, matchedName: "Mateo Cruz", previous }, "secret", 2_000);
  assert(result.previous);
  assert.deepEqual(Object.keys(result.previous), ["attending", "lastUpdate", "seats"]);
  assert.deepEqual(Object.keys(result.previous.seats[0]), ["attending", "name", "original", "seatId", "shownName", "slipperSize"]);
  assert.deepEqual(Object.keys(result.previous.lastUpdate), ["by", "at", "byHosts"]);
  assert.equal(JSON.stringify(result).includes("private"), false);
  assert.equal("answered" in result.previous.seats[0], false);
});

test("renders the hosts last-updated copy", () => {
  assert.equal(
    lastUpdatedText(
      { by: "", at: "2026-11-20T00:00:00.000Z", byHosts: true },
      "Mateo Cruz",
      [{ invitedName: "Mateo Cruz", name: "Mateo Cruz" }],
      rsvpContent.copy,
    ),
    "Warren & Eunice last updated your RSVP on Nov 20. Change anything below.",
  );
});

test("renders self copy after normalized name matching", () => {
  assert.equal(
    lastUpdatedText(
      { by: "Sofía Cruz", at: "2026-11-20T00:00:00.000Z", byHosts: false },
      "Sofia Cruz",
      [{ invitedName: "Sofía Cruz", name: "Sofía Cruz" }],
      rsvpContent.copy,
    ),
    "You last updated your RSVP on Nov 20. Change anything below.",
  );
});

test("uses another seat's first word to choose the full other name", () => {
  const copy = rsvpContent.copy;
  assert.equal(
    lastUpdatedText(
      { by: "Jose Santos Sr", at: "2026-11-20T00:00:00.000Z", byHosts: false },
      "Ana Reyes",
      [{ invitedName: "Jose Santos Sr", name: "Jose Santos Sr" }, { invitedName: "Jose Santos Jr", name: "Jose Santos Jr" }],
      copy,
    ),
    "Jose Santos Sr last updated your RSVP on Nov 20. Change anything below.",
  );
  assert.equal(
    lastUpdatedText(
      { by: "Paolo Garcia", at: "2026-11-20T00:00:00.000Z", byHosts: false },
      "Ana Reyes",
      [{ invitedName: "Paolo Garcia", name: "Paolo Garcia" }, { invitedName: "Bea Garcia", name: "Bea Garcia" }],
      copy,
    ),
    "Paolo last updated your RSVP on Nov 20. Change anything below.",
  );
});

test("formats last-updated dates in Manila time", () => {
  const copy = rsvpContent.copy;
  const seats = [{ invitedName: "Paolo Garcia", name: "Paolo Garcia" }];
  assert.match(lastUpdatedText({ by: "Paolo Garcia", at: "2026-11-20T17:00:00.000Z", byHosts: false }, "Paolo Garcia", seats, copy), /on Nov 21\./);
  assert.match(lastUpdatedText({ by: "Paolo Garcia", at: "2026-11-20T15:00:00.000Z", byHosts: false }, "Paolo Garcia", seats, copy), /on Nov 20\./);
});

test("find payload marks host and guest previous updates distinctly", async () => {
  const invite = fakeFixtures.find((candidate) => candidate.id === "cruz")!;
  const base = { attending: true, seats: [], note: null };
  const host = await buildFindActionResponse({ invite, householdId: invite.id, matchedName: "Mateo Cruz", previous: { ...base, lastUpdate: { by: "Dashboard editor", at: "2026-11-20T00:00:00.000Z", source: "host" } } }, "secret", 2_000);
  const guest = await buildFindActionResponse({ invite, householdId: invite.id, matchedName: "Mateo Cruz", previous: { ...base, lastUpdate: { by: "Luna Cruz", at: "2026-11-20T00:00:00.000Z", source: "guest" } } }, "secret", 2_000);
  assert.deepEqual(host.previous?.lastUpdate, { by: "", at: "2026-11-20T00:00:00.000Z", byHosts: true });
  assert.deepEqual(guest.previous?.lastUpdate, { by: "Luna Cruz", at: "2026-11-20T00:00:00.000Z", byHosts: false });
});

test("find payload keeps a missing previous response as null", async () => {
  const invite = fakeFixtures.find((candidate) => candidate.id === "cruz")!;
  const result = await buildFindActionResponse({ invite, householdId: invite.id, matchedName: "Mateo Cruz", previous: null }, "secret", 2_000);
  assert.equal(result.previous, null);
});

test("parses guest rows and detects duplicate ids and names", () => {
  const result = parseGuestRows([
    ["santos", "Santos Family", "Liza Santos", ""],
    ["", "Ignored", "Nobody", "4"],
    ["santos", "Duplicate", "Ana Reyes", "1"],
    ["reyes", "Another", "liza santos", "1"],
  ]);
  assert.equal(result.invites[0].seats, 2);
  assert.deepEqual(result.duplicateIds, ["santos"]);
  assert.deepEqual(result.duplicateNames, ["liza santos"]);
});

test("builds attendee, companion, and seat-change columns", () => {
  const row = buildResponseRow({
    inviteId: "cruz",
    name: "Mateo Cruz",
    attending: true,
    guests: 3,
    email: "mateo@example.com",
    seats: [
      { original: "Mateo Cruz", name: "Mateo Cruz", attending: true, slipperSize: "M 9" },
      { original: "Sofía Cruz", name: "Sofia Cruz", attending: true, slipperSize: "W 7" },
      { original: "Remedios Cruz", name: "Remedios Cruz", attending: false },
      { original: null, name: "Jun Dela Cruz", attending: true, slipperSize: "M 9" },
    ],
  });
  assert.equal(row[6], "Sofia Cruz; Jun Dela Cruz");
  assert.equal(row[8], "Mateo Cruz; Sofia Cruz; Jun Dela Cruz");
  assert.equal(row[9], "(plus-one) → Jun Dela Cruz");
  assert.equal(row[10], "Mateo Cruz: M 9; Sofia Cruz: W 7; Jun Dela Cruz: M 9");
  assert.equal(buildResponseRow({
    inviteId: "cruz", name: "Mateo Cruz", attending: false, guests: 0,
    email: "mateo@example.com", seats: [
      { original: "Mateo Cruz", name: "Mateo Cruz", attending: false },
      { original: "Sofía Cruz", name: "Sofía Cruz", attending: false },
    ],
  })[10], "");
});

test("parses current and legacy previous response rows", () => {
  const invite = { id: "cruz", householdName: "Cruz", ticketCode: "CRUZAA", members: ["Mateo Cruz", "Sofía Cruz", "Remedios Cruz"], seats: 4 };
  const current = parsePreviousResponseRow([
    "2026-01-02T00:00:00.000Z", "cruz", "Mateo Cruz", "yes", "2", "a@example.com", "Sofia Cruz", "note", "Mateo Cruz; Sofia Cruz", "", "Mateo Cruz: M 9; Sofia Cruz: W 7",
  ], invite);
  assert.equal(current?.previous.seats[1].name, "Sofia Cruz");
  assert.equal(current?.previous.seats[1].attending, true);
  assert.equal(current?.previous.seats[0].slipperSize, "M 9");
  assert.equal(current?.previous.seats[1].slipperSize, "W 7");
  assert.deepEqual(Object.keys(current?.previous ?? {}).sort(), ["attending", "lastUpdate", "note", "seats"]);
  const legacy = parsePreviousResponseRow([
    "2026-01-01T00:00:00.000Z", "cruz", "Mateo Cruz", "yes", "1", "a@example.com", "", "",
  ], invite);
  assert.equal(legacy?.previous.seats.filter((seat) => seat.attending).length, 1);
  assert.doesNotThrow(() => parsePreviousResponseRow(["bad", "cruz", "Mateo Cruz", "no", "0"], invite));
});

test("appends response rows as RAW values", async () => {
  const originalFetch = globalThis.fetch;
  const requests: Request[] = [];
  globalThis.fetch = async (input, init) => {
    requests.push(new Request(input, init));
    if (String(input).includes("oauth2.googleapis.com")) {
      return new Response(
        JSON.stringify({ access_token: "token", expires_in: 3600 }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({}), { status: 200 });
  };
  try {
    const keyPair = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    const pkcs8 = new Uint8Array(
      await crypto.subtle.exportKey("pkcs8", keyPair.privateKey),
    );
    let binary = "";
    for (const byte of pkcs8) binary += String.fromCharCode(byte);
    const pem =
      "-----BEGIN PRIVATE KEY-----\n" +
      btoa(binary) +
      "\n-----END PRIVATE KEY-----";
    await createSheetsRsvpStore({
      GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({
        client_email: "test@example.com",
        private_key: pem,
      }),
      GOOGLE_SHEET_ID: "sheet",
    }).submit({
      inviteId: "santos",
      name: "Liza Santos",
      attending: true,
      guests: 1,
      seats: [{ original: "Liza Santos", name: "Liza Santos", attending: true }],
      email: "liza@example.com",
      note: "=not-a-formula",
    });
    const append = requests.find((request) =>
      request.url.includes("values/Responses"),
    );
    assert.match(append?.url ?? "", /valueInputOption=RAW/);
    assert.equal(
      ((await append?.json()) as { values: string[][] }).values[0][7],
      "=not-a-formula",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("calls the rate limiter with an options object, as Cloudflare requires", async () => {
  const calls: unknown[] = [];
  const limiter = {
    async limit(options: { key: string }) {
      if (typeof options !== "object" || typeof options?.key !== "string")
        throw new TypeError(
          "Failed to execute 'limit' on 'Ratelimit': parameter 1 is not of type 'RatelimitOptions'.",
        );
      calls.push(options);
      return { success: calls.length <= 1 };
    },
  };
  assert.equal(await isWithinRateLimit(limiter, "203.0.113.7"), true);
  assert.equal(await isWithinRateLimit(limiter, "203.0.113.7"), false);
  assert.deepEqual(calls[0], { key: "203.0.113.7" });
  assert.equal(await isWithinRateLimit(undefined, "203.0.113.7"), true);
});

test("normalizes the RSVP store name", () => {
  for (const value of ["fake", " fake ", "fake\n"]) assert.equal(readStoreName(value), "fake");
  for (const value of ["d1", undefined, "", "Fake", 1]) assert.equal(readStoreName(value), "d1");
});

test("fails open and logs when a real rate limiter is missing or errors", async () => {
  const logs: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => logs.push(args);
  try {
    assert.equal(await isWithinRateLimit(undefined, "key", { name: "RSVP_LIMITER", storeName: "d1" }), true);
    assert.equal(logs.length, 1);
    assert.equal(logs[0]?.[0], "rate_limiter_missing");
    assert.equal(logs[0]?.[1], "RSVP_LIMITER");
    logs.length = 0;
    assert.equal(await isWithinRateLimit({ limit: async () => { throw new Error("binding failed"); } }, "key", { name: "RSVP_LIMITER", storeName: "d1" }), true);
    assert.equal(logs[0]?.[0], "rate_limiter_error");
    assert.equal(logs[0]?.[1], "RSVP_LIMITER");
    logs.length = 0;
    assert.equal(await isWithinRateLimit({ limit: async () => { throw new Error("invalid key 203.0.113.7"); } }, "203.0.113.7", { name: "RSVP_LIMITER", storeName: "d1" }), true);
    assert.equal(logs.length, 1);
    assert.ok(logs[0]?.every((part) => !String(part).includes("203.0.113.7")));
    logs.length = 0;
    assert.equal(await isWithinRateLimit(undefined, "key", { name: "RSVP_LIMITER", storeName: "fake" }), true);
    assert.equal(logs.length, 0);
    assert.equal(await isWithinRateLimit({ limit: async () => ({ success: false }) }, "key", { name: "RSVP_LIMITER", storeName: "d1" }), false);
    assert.equal(await isWithinRateLimit({ limit: async () => ({ success: true }) }, "key", { name: "RSVP_LIMITER", storeName: "d1" }), true);
  } finally {
    console.error = original;
  }
});
