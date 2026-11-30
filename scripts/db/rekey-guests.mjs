#!/usr/bin/env node
import { readFile } from "node:fs/promises";

export const key = (value) => {
  const tokens = String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[.]/g, "").replace(/[-]/g, " ").replace(/[\u0027\u2018\u2019\u0060\u02BC]/g, "")
    .replace(/[\t\u00a0\s]+/g, " ").trim().split(" ").filter(Boolean).map((token) => token === "ma" ? "maria" : token);
  for (let index = 0; index < tokens.length - 1; index += 1)
    if (tokens[index] === "de" && ["la", "los", "las"].includes(tokens[index + 1])) tokens.splice(index, 2, tokens[index] + tokens[index + 1]);
  return tokens.join(" ");
};
export const surname = (value) => {
  const tokens = key(value).split(" ");
  if (["jr", "sr", "ii", "iii", "iv"].includes(tokens.at(-1))) tokens.pop();
  return tokens.at(-1) ?? "";
};
const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;

async function main() {
  const input = process.argv[2];
  if (!input) {
    console.error("Usage: rekey-guests.mjs <export.json>");
    process.exitCode = 2;
    return;
  }
  const rows = JSON.parse(await readFile(input, "utf8"));
  if (!Array.isArray(rows)) throw new Error("Expected a JSON array");
  for (const row of rows) {
    if (!row || row.id === undefined || row.invited_name === undefined) throw new Error("Each row needs id and invited_name");
    const nameKey = key(row.invited_name);
    console.log(`UPDATE invite_seats SET name_key=${quote(nameKey)}, surname_key=${quote(surname(row.invited_name))} WHERE id=${quote(row.id)};`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
