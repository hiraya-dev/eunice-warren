export const singleSurnameParticles = new Set([
  "de",
  "del",
  "dela",
  "delos",
  "della",
  "san",
  "sta",
  "sto",
  "van",
  "von",
  "da",
  "di",
]);

export const placeholderPattern =
  /^(\d+)\s+guest(?:s|\(s\))?$|^\+(\d+)$|^plus\s+one$/i;

const leadingTitles = new Set([
  "ninong",
  "ninang",
  "mayor",
  "mayora",
  "hon",
  "dr",
  "atty",
]);

export function normalizeName(value: string) {
  return value
    .normalize("NFC")
    .replace(/[\t\u00a0\s]+/g, " ")
    .trim();
}

export function stripLeadingTitle(value: string) {
  const clean = normalizeName(value);
  const parts = clean.split(" ");
  if (parts.length < 2) return clean;
  const title = parts[0].replace(/\.$/, "").toLocaleLowerCase();
  return leadingTitles.has(title) ? parts.slice(1).join(" ") : clean;
}

export function givenName(value: string) {
  return stripLeadingTitle(value).split(" ")[0] ?? "";
}

export function duplicateNameKey(value: string) {
  return normalizeName(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase();
}

export function displaySurname(name: string) {
  const tokens = normalizeName(name).split(" ").filter(Boolean);
  if (tokens.length < 2) return tokens[0] ?? "";
  const last = tokens.at(-1)!;
  const before = tokens.at(-2)!;
  const twoBefore = tokens.at(-3);
  if (twoBefore?.toLowerCase() === "de" && before.toLowerCase() === "los")
    return `${twoBefore} ${before} ${last}`;
  if (singleSurnameParticles.has(before.toLowerCase()))
    return `${before} ${last}`;
  return last;
}

export function parsePlusOne(value: string) {
  const clean = normalizeName(value);
  const match = clean.match(placeholderPattern);
  if (!match && clean.toLocaleLowerCase() !== "guest") return 0;
  return Number(match?.[1] ?? match?.[2] ?? 1) || 1;
}

const firstWords = (name: string) =>
  stripLeadingTitle(name).split(" ").slice(0, 2).join(" ");

export function suggestInvitationName(names: string[]) {
  const values = names.map(stripLeadingTitle).filter(Boolean);
  if (!values.length) return "";
  if (values.length === 1) return values[0].slice(0, 40);
  const surnames = values.map((value) =>
    value.includes(" ") ? displaySurname(value) : "",
  );
  const counts = new Map<string, number>();
  for (const surname of surnames) {
    if (!surname) continue;
    counts.set(
      duplicateNameKey(surname),
      (counts.get(duplicateNameKey(surname)) ?? 0) + 1,
    );
  }
  const [commonKey, commonCount] = [...counts.entries()].sort(
    (a, b) => b[1] - a[1],
  )[0] ?? ["", 0];
  const common =
    surnames.find((surname) => duplicateNameKey(surname) === commonKey) ?? "";
  if (
    commonCount === values.length ||
    (values.length >= 3 && commonCount > values.length / 2)
  )
    return `${common} Family`.slice(0, 40);
  if (values.length === 2) {
    const full = `${values[0]} & ${values[1]}`;
    if (full.length <= 40) return full;
    const short = `${givenName(values[0])} & ${givenName(values[1])}`;
    if (short.length <= 40) return short;
    return `${firstWords(values[0])} & ${firstWords(values[1])}`.slice(0, 40);
  }
  const full = `${values[0]} & family`;
  if (full.length <= 40) return full;
  const short = `${givenName(values[0])} & family`;
  if (short.length <= 40) return short;
  return `${firstWords(values[0])} & family`.slice(0, 40);
}

export function slugifyName(value: string) {
  return duplicateNameKey(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function generateHostId(
  invitationName: string,
  taken: Iterable<string> = [],
) {
  const core = normalizeName(invitationName)
    .replace(/^the\s+/i, "")
    .replace(/\s*&\s*family$/i, "")
    .replace(/\s+family$/i, "");
  const base =
    displaySurname(core)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/[^A-Z]/g, "")
      .slice(0, 72) || "HOUSEHOLD";
  const used = new Set([...taken].map((value) => value.toLowerCase()));
  let suffix = 1;
  while (used.has(`${base}-${String(suffix).padStart(2, "0")}`.toLowerCase()))
    suffix += 1;
  return `${base}-${String(suffix).padStart(2, "0")}`;
}
