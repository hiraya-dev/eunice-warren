import { findNearGuestName } from "./logic.ts";
import { guestNameBaseKey, guestNameKey } from "./store.ts";
import type { Invite, InviteLookup } from "./store.ts";

export function lookupInvite(name: string, invites: Invite[]): InviteLookup {
  const wanted = guestNameKey(name);
  const nameCounts = new Map<string, number>();
  for (const invite of invites) {
    for (const member of invite.members) {
      const normalized = guestNameKey(member);
      nameCounts.set(normalized, (nameCounts.get(normalized) ?? 0) + 1);
    }
  }
  const duplicateNames = [...nameCounts]
    .filter(([, count]) => count > 1)
    .map(([normalized]) => normalized);
  const exact = invites.flatMap((invite) =>
    invite.seatList
      ?.filter((seat) => seat.kind === "member" && seat.invitedName && guestNameKey(seat.invitedName) === wanted)
      .map((seat) => ({ invite, seat })) ?? [],
  );
  const householdIds = [...new Set(exact.map(({ invite }) => invite.id))];
  if (exact.length === 1 && householdIds.length === 1) {
    return {
      invite: exact[0].invite,
      householdId: exact[0].invite.id ?? exact[0].invite.ticketCode,
      matchedName: exact[0].seat.invitedName!,
      previous: null,
    };
  }
  if (exact.length === 0) {
    const baseMatches = invites.flatMap((invite) =>
      invite.seatList
        ?.filter((seat) => seat.kind === "member" && seat.invitedName && guestNameBaseKey(seat.invitedName) === guestNameBaseKey(name))
        .map((seat) => ({ invite, seat })) ?? [],
    );
    const baseHouseholds = [...new Set(baseMatches.map(({ invite }) => invite.id))];
    if (baseMatches.length === 1 && baseHouseholds.length === 1) {
      return { invite: baseMatches[0].invite, householdId: baseMatches[0].invite.id ?? baseMatches[0].invite.ticketCode, matchedName: baseMatches[0].seat.invitedName!, previous: null };
    }
  }
  const suggestion = findNearGuestName(name, invites, [], duplicateNames);
  return suggestion ? { invite: null, suggestion } : null;
}

export function inviteCandidates(name: string, invites: Invite[]): Invite[] {
  const wanted = guestNameKey(name);
  const surname = wanted.split(" ").at(-1) ?? wanted;
  return invites.filter((invite) =>
    invite.members.some((member) => guestNameKey(member).split(" ").at(-1) === surname),
  );
}
