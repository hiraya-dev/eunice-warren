export const RSVP_EVENT = {
  start: "2027-01-14T15:00:00+08:00",
  end: "2027-01-14T23:00:00+08:00",
  dateLabel: "14.01.27",
  vowsLabel: "15:00",
  dressLabel: "ISLAND",
  location: "Our Lady of the Most Holy Rosary Parish in Boracay",
} as const;

export const RSVP_EVENT_STAMP = "20261202T000000Z";

const SEAT_WORDS = [
  "Zero",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
];

export const seatWord = (value: number) =>
  SEAT_WORDS[Math.max(0, Math.min(12, Math.round(value)))] ?? "Twelve";
export const ticketNames = (names: string[] | string, legacyCompanion?: string) => {
  const list = Array.isArray(names)
    ? names.filter((name) => name.trim())
    : [names, ...(legacyCompanion?.trim() ? [legacyCompanion.trim()] : [])];
  if (list.length <= 1) return list[0] ?? "";
  const firstNames = list.map((name) => name.trim().split(/\s+/)[0]);
  if (firstNames.length === 2) return `${firstNames[0]} & ${firstNames[1]}`;
  return `${firstNames.slice(0, -1).join(", ")} & ${firstNames.at(-1)}`;
};
export const ticketReference = (ticketCode: string) => ticketCode.toUpperCase();
export const ticketFilename = (ticketCode: string) => `eunice-warren-ticket-${ticketCode}.png`;

const icsDate = (value: string) =>
  new Date(value)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");

export const calendarIcs = () =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Warren & Eunice//Wedding//EN",
    "BEGIN:VEVENT",
    "UID:eunice-warren-wedding-20270114@eunice-warren",
    "SEQUENCE:0",
    `DTSTAMP:${RSVP_EVENT_STAMP}`,
    `DTSTART:${icsDate(RSVP_EVENT.start)}`,
    `DTEND:${icsDate(RSVP_EVENT.end)}`,
    "SUMMARY:Warren & Eunice's wedding",
    `LOCATION:${RSVP_EVENT.location}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n") + "\r\n";
