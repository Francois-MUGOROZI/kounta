# Kounta: rules for AI agents and contributors

Kounta is a personal finance app (React Native, Expo, TypeScript) in `apps/mobile`. Everything is stored in one SQLite file on the user's phone. There is no server and no second copy.

**People use this app with real money records.** A mistake can lose data that nobody can get back. If a rule here conflicts with a request, say so before writing code.

## Never break existing users

Read [ADR-001](docs/adr/adr-001-backward-compatibility.md) before touching stored data, defaults, constants, backups or releases. In short:

1. Any past release and any old backup must open in the new version with the same money and records.
2. Change stored data only by **adding** a migration to `apps/mobile/db/migrations.ts`. Never edit, reorder or delete a released one, and never change `db/baseline.ts`.
3. Add columns and tables; don't rename, drop or give them a new meaning. Don't rewrite a user's history.
4. Default types, categories and settings are for new installs only. Changing them must not affect existing users.
5. Don't change or remove stored constants: app ID, `kounta.db`, transaction type names, receivable types and statuses, currency codes and decimals, `STORAGE_KEYS`. Adding is fine.
6. Never edit or delete files in `tests/fixtures/`, and never loosen a test to make a change pass.

If a change can't follow these, stop and ask.

## Money rules

- Balances change only in `repositories/`, together with the transaction that caused them, inside one `inTransaction` (`db/transaction.ts`). Don't nest it.
- Round every stored amount with `roundMoney` or `MONEY_SQL` (`utils/money.ts`). Show amounts only through `utils/currency.ts`.
- Transactions are created once. They are never edited or deleted.
- There is no currency conversion, so everything one action touches must share one currency. `repositories/currencyRules.ts` enforces it and `alignCurrency` keeps forms to matching choices; use both for anything new that links two records. Never add up amounts across currencies.
- Dates are the user's own calendar day, `YYYY-MM-DD`. Use `utils/date.ts`; older data also has UTC timestamps.
- Refuse invalid input with a message the user can act on. A refused action changes nothing.

How each part must behave: [assets](docs/assets.md), [liabilities](docs/liabilities.md), [receivables](docs/receivables.md). Data types are in `apps/mobile/types.ts`. Update the docs when behaviour changes.

## Where code goes

| Folder in `apps/mobile` | Holds |
| :--- | :--- |
| `db/`, `database.ts` | Migrations, SQL transactions, backup checks, defaults for new installs |
| `repositories/` | All SQL and all balance rules |
| `hooks/` | Loading and saving for screens, through repositories |
| `screens/`, `components/` | UI only. No SQL and no money rules |
| `components/ui/` | Shared UI. Reuse it before adding more |
| `*Draft.ts` beside a form | The form's validation and what it saves, as plain functions |
| `constants/`, `utils/`, `theme/` | Fixed values, pure helpers, colours and fonts |

Use React Native Paper, theme colours and Material Community Icons ([brand guideline](docs/brand-guideline.md)). Screens must work in light and dark mode. Ask before adding, removing or replacing a package.

## Tests

From `apps/mobile`, with Node 24:

```bash
npm run check   # types, lint and all tests; must pass before a change is done
npm test        # tests only
```

- Tests run the real repositories and migrations against a real SQLite database, so most changes need no mocks. Start from `createWorld()` in `tests/setup/world.ts`.
- **Every bug fix needs a test that fails without the fix.**
- Every new or changed money rule needs a test for what it allows, what it refuses, and that a refusal changes nothing.
- A new kind of transaction also goes into the random test in `tests/ledger.test.ts`.
- Tests don't cover how screens look or native modules. Check those on a device or emulator, and say if you couldn't.

## Before you finish

- [ ] Would this work for someone updating from v2.0.0 with years of data? For a new user? For someone who renamed every default?
- [ ] What if the app closes halfway, or the user taps twice?
- [ ] `npm run check` passes, and the docs match the behaviour.
- [ ] Never commit secrets (`.env`), a user's database or a real backup. This repository is public.
