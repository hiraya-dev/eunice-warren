import { normalizeGuestName } from "./store.ts";

export interface LastUpdate {
  by: string;
  at: string;
  byHosts: boolean;
}

export interface LastUpdatedSeat {
  invitedName: string | null;
  name: string | null;
}

export interface LastUpdatedCopy {
  lastUpdatedOther: string;
  lastUpdatedSelf: string;
  lastUpdatedHosts: string;
}

export const lastUpdatedText = (
  lastUpdate: LastUpdate,
  matchedName: string,
  seats: LastUpdatedSeat[],
  copy: LastUpdatedCopy,
): string => {
  const firstWord = lastUpdate.by.trim().split(/\s+/)[0] ?? "";
  const ambiguous = seats.some((seat) => {
    const name = seat.name ?? seat.invitedName ?? "";
    return name.trim().split(/\s+/)[0]?.toLocaleLowerCase() === firstWord.toLocaleLowerCase() && name !== lastUpdate.by;
  });
  const name = ambiguous ? lastUpdate.by : firstWord;
  const date = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "Asia/Manila",
  }).format(new Date(lastUpdate.at));
  const template = lastUpdate.byHosts
    ? copy.lastUpdatedHosts
    : normalizeGuestName(lastUpdate.by) === normalizeGuestName(matchedName)
      ? copy.lastUpdatedSelf
      : copy.lastUpdatedOther;
  return template.replace("{name}", () => name).replace("{date}", () => date);
};
