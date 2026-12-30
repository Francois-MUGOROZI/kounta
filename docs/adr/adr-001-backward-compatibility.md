# ADR-001: An update never loses or changes what a user already has

Status: Accepted
Date: 2026-12-30

## Context

Kounta keeps everything in one SQLite file on the user's phone. There is no server copy, so we can't repair data after a bad update. The app is now shared with other people, who:

- skip versions: someone can go from v3.0 straight to the latest release;
- restore backups made by any older version;
- have renamed or deleted the default types and categories, and added their own.

Until v3.7.1, a migration was deleted from the code one or two releases after it was added. That only works when every user installs every release. It had already gone wrong: someone updating from v3.6.0 to v3.7.1 never got the "Unpaid Expense" type that a v3.7 feature relies on.

## Decision

We will treat everything already stored on a phone as a contract. Any release from v2.0.0 on, and any backup made by one, must open in every later version with the same money and the same records.

### 1. Stored data changes only through numbered migrations

- `apps/mobile/db/migrations.ts` is append-only. A released migration is never edited, reordered or deleted, however old it is.
- The version is stored in the database file (`PRAGMA user_version`), so a backup carries it too. Each migration runs once, in its own SQL transaction: it finishes, or nothing changes.
- A new install runs the same migrations as an update. There is no separate "current schema" to keep in step.
- A migration contains its own SQL and literal values. It doesn't import constants, repositories or defaults, because those change later.
- Data saved by a newer version is refused with a clear message, never opened and guessed at.

### 2. Add first, remove much later

- Add columns as nullable or with a default that means the same as "not set".
- To rename a column or change its meaning, add the new one, copy the values in a migration, and stop using the old one. Leave the old column or table in place unless keeping it causes harm.
- Never drop, merge or rewrite a user's records to tidy up. A migration that must change amounts, dates, types or links needs its own ADR and a test that totals stay the same.
- New rules apply to new entries. Records that were valid when saved must still open, display and count.

### 3. Defaults are for new installs only

- Editing a default list affects new users only. An update never adds, renames or restores a default for an existing user.
- If a feature needs a certain row, add it in a migration and handle the user having renamed it. Don't look up rows the user can rename by their default name.
- A setting's default can't change silently. Keep the old behaviour for anyone who never chose, or ask.

### 4. Some constants can't change

Adding an entry is fine. Changing or removing one is not:

| Constant | Why |
| :--- | :--- |
| Package and bundle ID `com.francoismugorozi.kounta`, and the Android signing key | With a different one, the update won't install over the app. Uninstalling deletes the data. |
| Database file name `kounta.db` | A new name opens an empty app. |
| Transaction types `Income`, `Expense`, `Transfer` | The money rules look them up by name. |
| Receivable types and statuses | Stored as text in every record. Older types still exist in some databases. |
| Currency codes and their decimals | Stored on every account and debt. |
| `STORAGE_KEYS` values | A renamed key loses the user's setting. |
| Date formats already stored | `YYYY-MM-DD` now, UTC timestamps from older versions. Read both. |

### 5. Tests hold this in place

- `tests/fixtures/releases/` holds the database each past release really created. Every one is updated and checked in CI. These files are never edited or deleted.
- `tests/contract.test.ts` pins the constants above. If it fails, change the code, not the test.
- Every bug fix comes with a test that fails without the fix. Every new money rule has a test for what it allows and what it refuses.

### Checklist: changing stored data

1. Add the next number to `MIGRATIONS`, with a function in its own file under `db/`.
2. Add the schema snapshot `tests/fixtures/schema/v<number>.sql`, and tests for what the migration does to existing rows.
3. Run `npm run check`. Open the new build over the previous release on a device or emulator.
4. Follow the release steps below, and commit the new fixture with the release.

### Every release

1. In `app.json`, set the new `version` and raise `android.versionCode` by 1. Android uses the code, not the version, to tell which build is newer.
2. Run `npx expo prebuild --platform android` so the local `android/` folder gets both numbers.
3. If the release has a new migration, run `npm run db:capture` once.

### Version numbers

`MAJOR.MINOR.PATCH` in `app.json`: PATCH for fixes, MINOR for features and any migration, MAJOR for a large redesign. No number, MAJOR included, gives permission to break data. A released version is never rebuilt with different content.

## Options considered

- **Keep deleting migrations once they have run.** Less code, and what we did until now. It loses data changes for anyone who skips a release or restores an older backup.
- **Numbered, permanent migrations.** Any version can update to any later one, and the same path covers backups and new installs. Old code stays in the app for good.

## Why

We can't see or repair a user's data, so a failed update must be impossible to ship unnoticed. A few hundred lines of permanent migration code is a small price for that.

## Consequences

Better:

- Skipping releases and restoring old backups are supported and tested.
- A failed update leaves the data as it was, and the user can retry.

Worse:

- Migration code and fixtures only grow. Unused columns and tables stay in the schema.
- Mistakes in a released migration are permanent. They are corrected by another migration.
- Going back to an older app version stops working once a newer one has added a migration. The user must update again.
- Amounts are still stored as decimals and rounded to 4 places on every write. Moving to whole minor units would be safer, and would need its own ADR and migration.

To watch:

- iOS has not been tested against these rules on a device.
- The Android signing key must be chosen, backed up and never changed.
