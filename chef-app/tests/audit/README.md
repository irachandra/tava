# Browser audit scripts

Playwright checks used for the UX audits (Dec 2026). Fictional local data only.

Setup (run from `chef-app/`):
1. `pip install playwright && playwright install chromium`
2. `npm i --no-save axe-core` (or set `AXE_PATH` to any axe.min.js)
3. `npm run db -- --fresh` and, in another terminal, `npm run dev` (port 5174, DEMO=true)

Run from `chef-app/`, e.g. `python3 tests/audit/verify_cal.py`. Output goes to `tests/audit/out/` (git-ignored).

- `sweep2.py`: visits every screen for every role, phone + desktop, light + dark; screenshots + axe. Resumable.
- `flows2.py`: end-to-end flows across roles.
- `verify_features.py`: guest quiz, photos, review quotes, analytics.
- `verify_round2.py`: the 27 round-2 fixes (73 checks).
- `verify_cal.py`: availability calendar + weekly-plan perk (20 checks).
- `sql.mjs`: `node tests/audit/sql.mjs "SELECT ..."` against the local PGlite DB.
