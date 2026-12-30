# Kounta

Follow [AGENTS.md](../AGENTS.md). Before touching stored data, defaults, constants, backups or releases, read [ADR-001](../docs/adr/adr-001-backward-compatibility.md).

The rules that matter most, because users' only copy of their money records is on their phone:

- Change stored data only by adding a migration to `apps/mobile/db/migrations.ts`. Never edit or remove a released migration or `db/baseline.ts`.
- Add columns and tables; never rename, drop or repurpose them.
- Defaults (types, categories, settings) are for new installs only.
- Never change or remove stored constants: app ID, `kounta.db`, transaction type names, receivable types and statuses, currency codes and decimals, storage keys.
- Change balances only in `repositories/`, inside `inTransaction`, rounded with `roundMoney` or `MONEY_SQL`.
- No SQL or money rules in screens or components.
- Every bug fix and money rule needs a test. Never loosen a test or edit `tests/fixtures/` to make a change pass.
- `npm run check` in `apps/mobile` must pass.
