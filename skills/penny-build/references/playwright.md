# Browser tests with Playwright

For end-to-end tests, UI checks and browser automation. Pulling data from a site
is fine where its terms allow it. Do not use it to get around logins, captchas or
rate limits.

Check current Playwright docs before relying on an option not shown here.

## 1. Setup

```bash
npm install -D @playwright/test
npx playwright install chromium     # add firefox webkit when you need them
npx playwright test --version
```

Minimal `playwright.config.ts`:

```ts
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
  },
});
```

Headless mode and timeouts are config values. The runner reads no environment
variable for them.

## 2. Writing tests

Find elements the way a person does. These survive redesigns, and double as an
accessibility check:

```ts
page.getByRole('button', { name: 'Send invoice' })
page.getByLabel('Email')
page.getByText('Payment received')
page.getByTestId('chart')          // last resort
```

Assert with `await expect(locator)…`, which retries until true. Never
`waitForTimeout`: it is both slow and flaky — a fixed sleep is a bet on the
slowest machine that will ever run the suite, so it costs its full length on
every pass and still races on a loaded CI box. What to use instead:

| Waiting for | Use |
|-------------|-----|
| text, state, count, visibility | `await expect(locator)…` — it polls |
| a request or response | `page.waitForRequest` / `waitForResponse`, in a `Promise.all` with the click that triggers it |
| any other event | `page.waitForEvent('requestfailed')` and friends |
| a URL change | `page.waitForURL(/…/)` — a RegExp when the value is in the query string, since a glob's `**/` wants a path separator |
| an animation to settle before a screenshot | `toHaveScreenshot(name, { animations: 'disabled' })`, which fast-forwards to the end state |

```ts
test('rejects an expired card', async ({ page }) => {
  await page.goto('/checkout');
  await page.getByLabel('Card number').fill('4000000000000069');
  await page.getByRole('button', { name: 'Pay' }).click();
  await expect(page.getByRole('alert')).toContainText('expired');
});
```

- Each test builds its own data and runs in any order.
- Sign in once in a setup project and reuse `storageState`. Keep that file out of
  git: it is a live session.
- Mock what you do not own (`page.route`). Use the real thing for what you do.
- Few and important: the paths that lose money or users when broken.

## 3. Looking at a page

For design work, where seeing is the point:

```ts
for (const width of [360, 768, 1280]) {
  await page.setViewportSize({ width, height: 900 });
  await page.screenshot({ path: `shots/${width}.png`, fullPage: true });
}
```

Sideways scroll, as an assertion:

```ts
expect(await page.evaluate(() =>
  document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
```

Use `page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })` to check
themes and motion.

## 4. Running and debugging

| Need | Command |
|------|---------|
| one file | `npx playwright test e2e/login.spec.ts` |
| by name | `npx playwright test -g "expired card"` |
| step through | `npx playwright test --debug` |
| interactive | `npx playwright test --ui` |
| inspect a failure | `npx playwright show-trace <trace.zip>` |
| record a draft | `npx playwright codegen http://localhost:3000` |
| accept new screenshots | `npx playwright test -u`, after looking at them |

**Flaky?** Run `--repeat-each=20`. Usual causes, in order: a fixed wait, data shared
between tests, an animation, a selector matching two things, a request not awaited.
Retries hide flakiness; they do not fix it.

## 5. Verify the install

Before blaming a test, prove the toolchain works. Each step fails for a
different reason, so run them in order and stop at the first failure.

```bash
npx playwright test --version          # the runner resolves
npx playwright install chromium        # idempotent: a no-op if already present
```

Do not try to detect a missing browser with `install --dry-run`: it prints the
planned install location and download URL whether or not the browser is already
there, so its output does not answer the question. `install` itself is
idempotent, so just run it.

Then a temporary smoke spec that depends on nothing of yours (you will delete
both the spec and its config right after):

```bash
TMP_DIR=$(mktemp -d ./playwright-smoke.XXXXXX) || exit 1
TMP_SPEC="$TMP_DIR/smoke.spec.ts"
TMP_CFG="$TMP_DIR/playwright.config.mjs"
cat <<'EOF' > "$TMP_SPEC"
import { test, expect } from '@playwright/test';
test('toolchain works', async ({ page }) => {
  await page.setContent('<h1>ok</h1>');
  await expect(page.getByRole('heading')).toHaveText('ok');
});
EOF
printf 'import { defineConfig } from "@playwright/test";\nexport default defineConfig({});\n' > "$TMP_CFG"
rc=0
npx playwright test "$(basename "$TMP_SPEC")" --config="$TMP_CFG" --output="$TMP_DIR/results" || rc=$?
clean_rc=0
rm -rf "$TMP_DIR/results" || clean_rc=$?
rm -f "$TMP_SPEC" "$TMP_CFG" || clean_rc=$?
rmdir "$TMP_DIR" || clean_rc=$?
if [ "$clean_rc" -ne 0 ]; then
  echo "Playwright smoke cleanup failed; remaining temp path: $TMP_DIR" >&2
  [ "$rc" -eq 0 ] && rc=$clean_rc
fi
(exit "$rc")
```

Your `playwright.config.ts` has a `webServer` block, so the project config
starts `npm run dev` before any test runs. If the app fails to boot, this spec
never executes and the failure says nothing about the install — which is the
one thing it exists to isolate.

`setContent` is the point: it needs no server, no network and no fixtures, so if
this fails the problem is the install, and if it passes every later failure is
yours. The common causes, in the order they occur: browsers never downloaded
(`install` not run after `npm install`), a mismatch between `@playwright/test`
and the installed browser build after an upgrade, and a sandboxed CI image
missing system libraries — `npx playwright install --with-deps` on Linux.

## 6. Examples

In `../examples/`. They target `example.com` to show patterns, so change the URLs and
selectors before expecting them to pass.

| File | Shows |
|------|-------|
| `01-basic-navigation.spec.ts` | visit, click, type, assert |
| `02-form-submission.spec.ts` | login, validation, uploads, multi-step |
| `03-web-scraping.spec.ts` | extracting lists, tables, pages |
| `04-api-intercept.spec.ts` | mocking and watching requests |
| `05-mobile-testing.spec.ts` | viewports, touch |
| `06-visual-regression.spec.ts` | screenshot comparison |
| `07-performance.spec.ts` | load timing, web vitals |

```bash
# Resolve and validate AGENT_KIT from the loaded skill's absolute directory
# (two levels up from <skill_dir>), including versioned marketplace caches.
if [ -n "${AGENT_KIT:-}" ] && [ ! -d "$AGENT_KIT/skills/penny-build/examples" ]; then
  AGENT_KIT=""
fi
if [ -z "${AGENT_KIT:-}" ]; then
  cand="$(cd "<skill_dir>/../.." 2>/dev/null && pwd)"
  if [ -n "$cand" ] && [ -d "$cand/skills/penny-build/examples" ]; then
    AGENT_KIT="$cand"
  else
    echo "AGENT_KIT could not be resolved — ask the user for the kit path and stop." >&2
    exit 1
  fi
fi
mkdir -p e2e
for f in "$AGENT_KIT"/skills/penny-build/examples/*.spec.ts; do
  dest="e2e/$(basename "$f")"
  if [ -e "$dest" ]; then
    echo "skipping existing $dest (ask for explicit approval before overwriting)"
  else
    cp "$f" "$dest"
  fi
done
```

The runner only finds specs inside `testDir`, so copy them first.
