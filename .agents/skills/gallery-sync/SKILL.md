---
name: gallery-sync
description: Add new photos from the couple's shared Google Drive folder to the gallery canvas. Use when the user says "sync gallery photos", asks to pull new photos from Drive, or asks why a Drive photo is not on the site. Manual only; there is no scheduled sync.
---

# Sync gallery photos from Drive

The gallery canvas shows every `src/assets/images/gallery/*.jpg`
(`Gallery.astro` globs the folder at build time). Those files mirror the
couple's shared Drive folder "Warren & Eunice_Wedding RSVP"
(folder ID `1lTu9eJWLcG2mm-eAT7aU65axREdhX-aX`), shared to the user as a
viewer. A sync adds new photos only; it never deletes.

## 1. Find the local copy

Google Drive for Desktop mirrors the folder on the user's Mac. Read it there,
not through the Google Drive connector (its download returns base64 into the
context, too large for phone photos).

```sh
find ~/Library/CloudStorage -maxdepth 4 -type d \
  -path '*/.shortcut-targets-by-id/1lTu9eJWLcG2mm-eAT7aU65axREdhX-aX/*' | head -1
```

Nothing found → ask the user to open Drive for Desktop, or to use "Add
shortcut to Drive" on the folder, then retry. Never copy the folder path into
the repository; it holds the user's account email.

## 2. List what is new

Repo names are the Drive name lowercased, spaces and `_` turned into `-`, with
a `.jpg` extension (`IMG_4477.HEIC` → `img-4477.jpg`,
`20250127_115343.jpg` → `20250127-115343.jpg`). Compare the two lists by that
rule and sort the differences:

| Drive file | Action |
| --- | --- |
| `.heic`, `.jpg`, `.jpeg` with no repo match | add |
| `.mov`, `.mp4` and other video | skip |
| a name ending in a space and `(1)`, `(2)` | skip; it is a duplicate upload |
| `.png` (screenshots, generated art) | skip unless the user names it |
| a repo `.jpg` with no Drive match (`heart-hands-edit.jpg`) | keep |

A trailing `_1` or `_2` (`20251011_182625_2.jpeg`) is a burst shot, not a
duplicate; map it like any other name. Show the user the add list, with counts for each skip reason, before
converting. Nothing to add → say so and stop; there is no PR.

## 3. Convert

`sips` decodes HEIC but leaves the rotation as an EXIF flag, so the site would
read a portrait photo as landscape. Decode with `sips`, then let `sharp` (in
`node_modules`) bake the rotation in, cap the long edge at 1600 px and strip
EXIF, which drops the location. Per photo, `SRC` is the Drive file, `NAME` its
mapped repo name without `.jpg`, and `TMP` the scratchpad; the full-size JPG
never goes into the repo.

```sh
sips -s format jpeg "$SRC" --out "$TMP/full.jpg"
node -e "require('sharp')(process.argv[1]).rotate().resize(1600,1600,{fit:'inside',withoutEnlargement:true}).jpeg({quality:80,mozjpeg:true}).toFile(process.argv[2])" \
  "$TMP/full.jpg" "src/assets/images/gallery/$NAME.jpg"
```

Check every new file: `file` shows `progressive` with no `Exif`, the long edge
is at most 1600, and a portrait photo reads taller than wide. Look at two or
three of them to confirm they are the right way up. Expect about 300 KB each.

## 4. Ship

Never delete or rename an existing gallery file. `Hero.astro` imports
`img-4477`, `img-4464` and `img-2509` by name, and the build fails without
them.

New images make this a **Normal** `runtime` change: a draft PR, `pr-reviewer`,
then Local review. In the review pack, link the preview's gallery section and
list the added filenames. The PR body states the folder was read on the date
of the sync and how many files were skipped, and why.
