import { sql } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import type { D1Database } from "../db/types.ts";
import { fakeFixtures, guestNameKey, guestNameVariantMatches } from "../rsvp/store.ts";

export interface SongInput { name: string; song: string; artist?: string; dedication?: string; spotifyTrackId?: string; coverUrl?: string }
export interface SongStore { add(input: SongInput): Promise<void> }

export class SongGuestError extends Error {
  constructor() { super("song-guest-not-found"); this.name = "SongGuestError"; }
}

export class SongCapError extends Error {
  readonly kind: "song-total-cap" | "song-name-cap";
  constructor(kind: "song-total-cap" | "song-name-cap") {
    super(kind);
    this.name = "SongCapError";
    this.kind = kind;
  }
}

export class SongRateLimitError extends Error {
  constructor() { super("song-rate-limit"); this.name = "SongRateLimitError"; }
}

export const createD1SongStore = (database: D1Database): SongStore => {
  const db = getDb(database);
  return { async add(input) {
    const nameKey = guestNameKey(input.name);
    let guestSeats = await db.all(sql`select s.invited_name, s.name from invite_seats s join households h on h.id = s.household_id
      where s.name_key = ${nameKey} and s.status = 'active' and h.status = 'active' and (s.kind = 'member' or s.name is not null) limit 1`);
    let guest = guestSeats.length > 0;
    if (!guest) {
      guestSeats = await db.all(sql`select s.invited_name, s.name from invite_seats s join households h on h.id = s.household_id
        where s.status = 'active' and h.status = 'active' and (s.kind = 'member' or s.name is not null)`);
      guest = guestSeats.some((seat) => {
        const row = seat as { invited_name?: string | null; name?: string | null };
        return [row.invited_name, row.name].some((value) => value !== null && value !== undefined && guestNameVariantMatches(input.name, value));
      });
    }
    if (!guest) throw new SongGuestError();
    const result = await db.run(sql`insert into songs (name, name_key, song, artist, dedication, spotify_track_id, cover_url, created_at)
      select ${input.name}, ${nameKey}, ${input.song}, ${input.artist ?? null}, ${input.dedication ?? null}, ${input.spotifyTrackId ?? null}, ${input.coverUrl ?? null}, ${new Date().toISOString()}
      where (select count(*) from songs where removed_at is null) < 500 and (select count(*) from songs where name_key = ${nameKey} and removed_at is null) < 20`);
    if (Number((result as { changes?: number; meta?: { changes?: number } }).changes ?? (result as { meta?: { changes?: number } }).meta?.changes ?? 0) > 0) return;
    const [total, byName] = await Promise.all([
      db.all(sql`select count(*) as count from songs where removed_at is null`),
      db.all(sql`select count(*) as count from songs where name_key = ${nameKey} and removed_at is null`),
    ]);
    const totalCount = Number((total[0] as { count?: number } | undefined)?.count ?? 0);
    const nameCount = Number((byName[0] as { count?: number } | undefined)?.count ?? 0);
    if (totalCount >= 500) throw new SongCapError("song-total-cap");
    if (nameCount >= 20) throw new SongCapError("song-name-cap");
    throw new Error("song insert did not change any rows");
  } };
};

const fakeEntries: SongInput[] = [];
export const createFakeSongStore = (fixtureSource = fakeFixtures): SongStore => {
  return { async add(input) {
    if (input.song === "TEST TOTAL CAP") throw new SongCapError("song-total-cap");
    if (input.song === "TEST NAME CAP") throw new SongCapError("song-name-cap");
    if (input.song === "TEST RATE LIMIT") throw new SongRateLimitError();
    const guest = fixtureSource.some((fixture) => (fixture.seatList ?? []).some((seat) =>
      [seat.invitedName, seat.name].some((value) => value && guestNameVariantMatches(input.name, value))));
    if (!guest) throw new SongGuestError();
    if (fakeEntries.length >= 500) throw new SongCapError("song-total-cap");
    if (fakeEntries.filter((entry) => guestNameKey(entry.name) === guestNameKey(input.name)).length >= 20) throw new SongCapError("song-name-cap");
    fakeEntries.push(input);
  } };
};
