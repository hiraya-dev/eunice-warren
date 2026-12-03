import { normalizeGuestName } from "./store.ts";

const HONORIFICS = new Set([
  "ninong",
  "ninang",
  "mayor",
  "mayora",
  "hon",
  "dr",
  "atty",
  "engr",
]);

export function isTitledName(shown: string, invited: string): boolean {
  const normalizedShown = normalizeGuestName(shown);
  const normalizedInvited = normalizeGuestName(invited);
  if (!normalizedShown || !normalizedInvited || normalizedShown === normalizedInvited) return false;

  const suffix = ` ${normalizedInvited}`;
  if (!normalizedShown.endsWith(suffix)) return false;

  const prefix = normalizedShown.slice(0, -suffix.length).trim();
  return prefix.split(" ").every((token) => HONORIFICS.has(token.replace(/\.$/, "")));
}
