import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { guestNameBaseKey, guestNameKey, guestSurnameKey } from "../../src/lib/rsvp/store.ts";
import { guestKey as importGuestKey, guestSurname as importGuestSurname } from "./import-guests.mjs";
import { key as rekeyGuestKey, surname as rekeyGuestSurname } from "./rekey-guests.mjs";

const run = promisify(execFile);

test("rekey-guests prints matching-key SQL and does not execute it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "rekey-guests-"));
  const input = join(directory, "export.json");
  await writeFile(input, JSON.stringify([{ id: 7, invited_name: "Ma. Teresa De La Cruz Jr." }]));
  const { stdout } = await run(process.execPath, ["scripts/db/rekey-guests.mjs", input]);
  assert.equal(stdout, "UPDATE invite_seats SET name_key='maria teresa dela cruz jr', surname_key='cruz' WHERE id='7';\n");
  await rm(directory, { recursive: true, force: true });
});

test("import and rekey scripts stay in parity with the RSVP key functions", () => {
  const names = [
    "Ma. Teresa Dela Cruz",
    "Ma Teresa Dela Cruz",
    "Maria Teresa Dela Cruz",
    "Ma. Teresa De La Cruz",
    "Jose Santos Jr.",
    "Jose Santos",
    "Jose Santos Jr",
    "Anne-Marie O'Brien",
    "Anne Marie O'Brien",
    "Anne-Marie O’Brien",
  ];
  for (const name of names) {
    assert.equal(importGuestKey(name), guestNameKey(name));
    assert.equal(rekeyGuestKey(name), guestNameKey(name));
    assert.equal(importGuestSurname(name), guestSurnameKey(name));
    assert.equal(rekeyGuestSurname(name), guestSurnameKey(name));
    assert.equal(guestNameBaseKey(name).split(" ").at(-1), guestSurnameKey(name));
  }
});
