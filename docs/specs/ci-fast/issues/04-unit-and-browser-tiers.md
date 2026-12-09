# Unit and browser test tiers

Status: claimed

The default unit command runs both type checks, the Node suites, and every Vitest file outside the browser tier. The browser command runs 33 Vitest files. An explicit file selector includes either tier. Set `KINGDOWN_TEST_ALL=1` or run `npm run test:all` for both.

Each run builds the widget once when a selected test needs it. Each browser test gets its own game state where cases run concurrently. Unit workers keep file isolation. The shared-worker trial exposed state from account, rendering, and simulation tests in later files.

The CI plan still selects all 654 files and five additional WebKit runs. The database jobs run PostgreSQL 17. One ordinary test job installs Python, Pillow, and NumPy.

## Checks

The original combined command took 619.33 seconds and had two failures. An isolated unit run passed 12,206 tests in 111.88 seconds. It kept the three tracked Python bytecode files clean. The 25-second unit and 60-second browser targets remain open.

Use `npm run typecheck` and `npm test` for the default gate. Use `npm run test:browser` for all browser cases. Set a disposable database URL and run `npm run plugin:db:init-test` before checking the database cases.
