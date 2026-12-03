import { MAX_SEATS } from "./limits.ts";
import { lookupInvite } from "./lookup.ts";

export interface InviteSeat { seatId: number; kind: "member" | "plus_one"; invitedName: string | null; name: string | null }
export interface Invite { id?: string; householdName: string; ticketCode: string; seatList?: InviteSeat[]; members: string[]; seats: number }
export interface FakeInvite extends Invite { id: string; label: string }
export interface RsvpSeat { seatId?: number; original?: string | null; shownName?: string | null; name: string; attending: boolean; slipperSize?: string }
export interface PreviousRsvpSeat extends RsvpSeat { answered: boolean }
export interface PreviousRsvp { attending: boolean; guests?: number; email?: string; seats: PreviousRsvpSeat[]; lastUpdate: { by: string; at: string; source: "guest" | "host" }; note: string | null }
export interface RsvpSubmission { inviteId: string; name: string; attending: boolean; guests: number; seats: RsvpSeat[]; email: string; note?: string }
export type InviteLookup = { invite: Invite; householdId: string; matchedName: string; previous: PreviousRsvp | null } | { invite: null; suggestion?: string } | null;
export interface RsvpStore { findInvite(name: string, options?: { includePrevious?: boolean }): Promise<InviteLookup>; findInviteByTicketCode?(ticketCode: string, name: string): Promise<InviteLookup>; submit(submission: RsvpSubmission): Promise<void | { saved: boolean }> }

export const isSameRsvp = (previous: PreviousRsvp | null, submission: RsvpSubmission) => {
  if (!previous || previous.attending !== submission.attending || previous.guests !== submission.guests || previous.email !== submission.email) return false;
  const note = submission.note?.trim() ? submission.note : previous.note ?? null;
  if (note !== previous.note) return false;
  if (previous.seats.length !== submission.seats.length || new Set(submission.seats.map((seat) => seat.seatId)).size !== submission.seats.length) return false;
  return submission.seats.every((seat) => {
    const prior = previous.seats.find((candidate) => candidate.seatId === seat.seatId);
    if (!prior || !prior.answered) return false;
    const priorAttending = previous.attending ? prior.attending : false;
    const shownName = seat.shownName ?? prior.shownName ?? "";
    const renamed = Boolean(seat.name.trim()) && seat.name !== shownName;
    return priorAttending === seat.attending && (prior.slipperSize ?? "") === (seat.slipperSize ?? "") && !renamed;
  });
};

export const normalizeGuestName = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\u0009\u00a0\s]+/g, " ").trim().toLocaleLowerCase();
const NAME_SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv"]);
export const guestNameKey = (value: string) => {
  const normalized = normalizeGuestName(value)
    .replace(/[.]/g, "")
    .replace(/[-]/g, " ")
    .replace(/[\u0027\u2018\u2019\u0060\u02BC]/g, "")
    .replace(/[\u0009\u00a0\s]+/g, " ")
    .trim();
  const tokens = normalized.split(" ").map((token) => token === "ma" ? "maria" : token);
  for (let index = 0; index < tokens.length - 1; index += 1) {
    if ((tokens[index] === "de" && ["la", "los", "las"].includes(tokens[index + 1]))) {
      tokens.splice(index, 2, tokens[index] + tokens[index + 1]);
    }
  }
  return tokens.join(" ");
};
export const guestNameBaseKey = (value: string) => {
  const key = guestNameKey(value);
  const tokens = key.split(" ");
  return NAME_SUFFIXES.has(tokens.at(-1) ?? "") ? tokens.slice(0, -1).join(" ") : key;
};
export const guestNameSuffix = (value: string) => {
  const suffix = guestNameKey(value).split(" ").at(-1) ?? "";
  return NAME_SUFFIXES.has(suffix) ? suffix : null;
};
export const guestNameSuffixesCompatible = (left: string, right: string) => {
  const leftSuffix = guestNameSuffix(left);
  const rightSuffix = guestNameSuffix(right);
  return !leftSuffix || !rightSuffix || leftSuffix === rightSuffix;
};
export const guestNameVariantMatches = (left: string, right: string) =>
  guestNameKey(left) === guestNameKey(right) ||
  (guestNameBaseKey(left) === guestNameBaseKey(right) && guestNameSuffixesCompatible(left, right));
export const guestSurnameKey = (value: string) => guestNameBaseKey(value).split(" ").at(-1) ?? "";
const makeInvite = (id: string, label: string, displayName: string, ticketCode: string, names: string[], total: number): FakeInvite => ({ id, label, householdName: displayName, ticketCode, seatList: [...names.map((name, index) => ({ seatId: index + 1, kind: "member" as const, invitedName: name, name })), ...Array.from({ length: total - names.length }, (_, index) => ({ seatId: names.length + index + 1, kind: "plus_one" as const, invitedName: null, name: null }))], members: names, seats: total });

export const fakeFixtures: FakeInvite[] = [
  makeInvite("santos", "Santos_Manila", "Santos Family", "SANTOS", ["Liza Santos"], 2),
  makeInvite("reyes", "Reyes_Lipa", "Ana Reyes", "REYESA", ["Ana Reyes"], 1),
  makeInvite("cruz", "Cruz_Batangas", "Cruz Family", "CRUZAA", ["Mateo Cruz", "Sofía Cruz", "Remedios Cruz"], 4),
  makeInvite("garcia", "Garcia_Manila", "Garcia Family", "GARCAA", ["Paolo Garcia", "Bea Garcia"], 3),
  makeInvite("lim", "Lim_Quezon", "Lim Family", "LIMDEC", ["Nora Lim", "Theo Lim"], 3),
  makeInvite("solo-persist-test", "Solo_Persist_Test", "Iris Solo", "SOLO01", ["Iris Solo"], 1),
  makeInvite("toledo", "Toledo_Sabang", "Toledo Family", "T2EDOS", ["Luna Toledo"], 2),
  makeInvite("teachaburanatapaporn", "Teachaburanatapaporn_Test", "Teachaburanatapaporn Family", "TEACH1", ["Lea Teachaburanatapaporn"], 12),
  makeInvite("long-display", "Longdisplay_Test", "Verylongteachaburanatapaporn Family!!!!!", "LONG40", ["Nia Longsample"], 1),
  makeInvite("seat-change-test", "Fixture_Conflict", "Fixture Family", "SEATCH", ["Seat Change Test", "Pia Fixture"], 3),
  {
    id: "renamed-seat-test",
    label: "Renamed_Seat_Test",
    householdName: "Renamed Seat Family",
    ticketCode: "RENAM1",
    seatList: [{ seatId: 1, kind: "member", invitedName: "Invited Guest", name: "Host Renamed Guest" }],
    members: ["Invited Guest"],
    seats: 1,
  },
  {
    id: "titled-seat-test",
    label: "Titled_Seat_Test",
    householdName: "Titled Seat Family",
    ticketCode: "TITLE1",
    seatList: [
      { seatId: 1, kind: "member", invitedName: "Tomas Tester", name: "Ninong Tomas Tester" },
      { seatId: 2, kind: "member", invitedName: "Tina Tester", name: "Ninang Tina Tester" },
    ],
    members: ["Tomas Tester", "Tina Tester"],
    seats: 2,
  },
];
const pause = (duration = 2) => new Promise<void>((resolve) => setTimeout(resolve, duration));
const previousByInvite = new Map<string, PreviousRsvp>();
const seatNames = new Map<string, Map<number, string>>();
let seatChangePending = false;

const fixtureInvite = (fixture: FakeInvite): FakeInvite => {
  if (fixture.id !== "seat-change-test" || !seatChangePending) return currentInvite(fixture);
  const changed = currentInvite(fixture);
  const kept = changed.seatList?.filter((seat) => seat.seatId !== 2) ?? [];
  return { ...changed, seatList: kept, members: ["Seat Change Test"], seats: kept.length };
};

const currentInvite = (fixture: FakeInvite): FakeInvite => ({
  ...fixture,
  seatList: fixture.seatList?.map((seat) => ({
    ...seat,
    name: seatNames.get(fixture.id)?.get(seat.seatId) ?? seat.name,
  })),
});

export const createFakeRsvpStore = (fixtureSource: FakeInvite[] = fakeFixtures): RsvpStore => {
  return {
    async findInvite(name, options) {
      await pause();
      if (normalizeGuestName(name) === "error test") throw new Error("fictional RSVP lookup failure");
      const fixtures = fixtureSource.map(fixtureInvite);
      const result = lookupInvite(name, fixtures);
      if (!result || !result.invite) return result;
      const householdId = result.invite.id!;
      if (householdId === "seat-change-test" && seatChangePending) seatChangePending = false;
      return { ...result, householdId, previous: options?.includePrevious === false ? null : previousByInvite.get(householdId) ?? null };
    },
    async findInviteByTicketCode(ticketCode, name) {
      const fixture = fixtureSource.find((item) => item.ticketCode === ticketCode);
      if (!fixture) return null;
      if (fixture.id === "seat-change-test") seatChangePending = true;
      const result = lookupInvite(name, [fixtureInvite(fixture)]);
      if (!result || !result.invite) return result;
      return { ...result, householdId: fixture.id, previous: previousByInvite.get(fixture.id) ?? null };
    },
    async submit(submission) {
      await pause();
      const fixture = fixtureSource.find((item) => item.id === submission.inviteId);
      if (!fixture) throw new Error("invite changed");
      const active = currentInvite(fixture).seatList ?? [];
      if (submission.seats.length !== active.length || submission.seats.some((seat) => !active.some((candidate) => candidate.seatId === seat.seatId))) throw new Error("invite changed");
      const normalizedNames = submission.seats.filter((seat) => seat.attending).map((seat) => normalizeGuestName(seat.name)).filter(Boolean);
      if (new Set(normalizedNames).size !== normalizedNames.length) throw new Error("duplicate guest names");
      const names = seatNames.get(fixture.id) ?? new Map<number, string>();
      for (const seat of submission.seats) {
        const current = active.find((candidate) => candidate.seatId === seat.seatId)!;
        const shown = seat.shownName ?? current.name ?? "";
        if (seat.name.trim() && seat.name !== shown) names.set(seat.seatId!, seat.name);
      }
      const prior = previousByInvite.get(fixture.id);
      if (isSameRsvp(prior ?? null, submission)) return { saved: false };
      if (fixture.id === "garcia" || fixture.id === "lim" || fixture.id === "solo-persist-test") {
        seatNames.set(fixture.id, names);
        previousByInvite.set(fixture.id, {
          attending: submission.attending,
          guests: submission.guests,
          email: submission.email,
          seats: submission.seats.map((item) => ({ ...item, answered: true })),
          lastUpdate: { by: submission.name, at: new Date().toISOString(), source: "guest" },
          note: submission.note?.trim() ? submission.note : prior?.note ?? null,
        });
      }
      return { saved: true };
    },
  };
};
export { MAX_SEATS };
