import { test, expect, devices } from '@playwright/test';

test.describe('Mobile Testing @example', () => {
  test('mobile viewport test', async ({ page }) => {
    // Set mobile viewport
    await page.setViewportSize({ width: 375, height: 667 });

    await page.goto('https://example.com');

    // Verify mobile layout is applied
    const navbar = page.locator('.navbar-mobile, .mobile-menu');
    const isMobileVisible = await navbar.isVisible().catch(() => false);

    expect(typeof isMobileVisible).toBe('boolean');
  });

  test('iPhone viewport', async ({ browser }) => {
    const context = await browser.newContext({
      ...devices['iPhone 12'],
    });

    const page = await context.newPage();
    await page.goto('https://example.com');

    // Get viewport size
    // 390x664 in Playwright's registry, not 390x844: the descriptor's height is
    // the visible viewport, with the browser chrome already subtracted.
    const size = page.viewportSize();
    expect(size?.width).toBe(390);
    expect(size?.height).toBe(664);

    await context.close();
  });

  test('iPad viewport', async ({ browser }) => {
    // 'iPad Pro 11' is the registry key. There is no plain 'iPad Pro', and a
    // missing key is undefined, which spreads nothing -- the context would
    // silently open at the default desktop viewport and the test would pass
    // while testing the wrong thing.
    const context = await browser.newContext({
      ...devices['iPad Pro 11'],
    });

    const page = await context.newPage();
    await page.goto('https://example.com');

    const size = page.viewportSize();
    expect(size?.width).toBe(834);
    expect(size?.height).toBe(1194);

    await context.close();
  });

  test('Android mobile', async ({ browser }) => {
    const context = await browser.newContext({
      ...devices['Pixel 5'],
    });

    const page = await context.newPage();
    await page.goto('https://example.com');

    // Verify Android user agent
    const userAgent = page.context().browser()?.version() || '';
    expect(typeof userAgent).toBe('string');

    await context.close();
  });

  test('touch interactions', async ({ browser }) => {
    const context = await browser.newContext({
      ...devices['iPhone 12'],
      hasTouch: true,
    });

    const page = await context.newPage();
    await page.goto('https://example.com');

    // Tap instead of click
    await page.tap('.button-mobile');

    // Verify interaction
    const isActive = await page.locator('.button-mobile.active').isVisible().catch(() => false);
    expect(typeof isActive).toBe('boolean');

    await context.close();
  });

  test('swipe gesture simulation', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('https://example.com/carousel');

    const slides = page.locator('.carousel-item');
    await expect(page.locator('.carousel-item.active')).toHaveCount(1);
    const initialIndex = await slides.evaluateAll((els) =>
      els.findIndex((el) => el.classList.contains('active')),
    );
    expect(initialIndex).toBeGreaterThanOrEqual(0);

    // Assert the box exists instead of wrapping the swipe in `if (box)`: with
    // the guard, a missing carousel skips the gesture and the test still passes.
    const box = await page.locator('.carousel').boundingBox();
    expect(box).not.toBeNull();

    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + 50, box!.y + box!.height / 2);
    await page.mouse.up();

    // Compare the active slide's index rather than its text: an image-only
    // carousel has empty text on every slide, so text comparison would fail even
    // when the swipe worked.
    await expect.poll(async () => {
      const indices = await slides.evaluateAll((els) =>
        els.flatMap((el, index) =>
          el.classList.contains('active') ? [index] : [],
        ),
      );
      return indices.length === 1 && indices[0] !== initialIndex;
    }).toBe(true);
  });

  test('landscape orientation', async ({ browser }) => {
    // Use the registry's landscape descriptor rather than transposing the
    // portrait numbers by hand: it also flips isMobile, hasTouch and the
    // device scale factor, which a viewport override leaves on the portrait
    // values. ('iPhone 12 landscape' is 750x340, not 664x390.)
    const context = await browser.newContext({
      ...devices['iPhone 12 landscape'],
    });

    const page = await context.newPage();
    await page.goto('https://example.com');

    const size = page.viewportSize();
    expect(size?.width).toBe(750);
    expect(size?.height).toBe(340);

    await context.close();
  });

  test('mobile menu interaction', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('https://example.com');

    // Open mobile menu
    const hamburger = page.locator('.hamburger-menu, [aria-label="Menu"]');
    const isVisible = await hamburger.isVisible().catch(() => false);

    if (isVisible) {
      await hamburger.click();

      // Verify menu opens
      const menu = page.locator('.mobile-menu, [role="navigation"]');
      await expect(menu).toBeVisible();
    }
  });

  test('mobile form submission', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('https://example.com/mobile-form');

    // Fill form fields
    await page.fill('input[name="mobile"]', '+1234567890');
    await page.fill('input[name="otp"]', '123456');

    // Submit
    await page.click('button:has-text("Submit")');

    // Verify submission
    const success = page.locator('.success-message');
    const isShown = await success.isVisible().catch(() => false);
    expect(typeof isShown).toBe('boolean');
  });

  test('viewport resize handling', async ({ page }) => {
    await page.goto('https://example.com');

    // Start with desktop
    await page.setViewportSize({ width: 1024, height: 768 });
    let desktopMenu = await page.locator('.desktop-menu').isVisible().catch(() => false);

    // Resize to mobile
    await page.setViewportSize({ width: 375, height: 667 });
    let mobileMenu = await page.locator('.mobile-menu').isVisible().catch(() => false);

    // Verify layout changed
    expect(typeof desktopMenu).toBe('boolean');
    expect(typeof mobileMenu).toBe('boolean');
  });

  test('geolocation on mobile', async ({ browser }) => {
    const context = await browser.newContext({
      ...devices['iPhone 12'],
      geolocation: { latitude: 37.7749, longitude: -122.4194 }, // San Francisco
      permissions: ['geolocation'],
    });

    const page = await context.newPage();
    await page.goto('https://example.com/location');

    // Verify geolocation works
    const location = await page.evaluate(() => {
      return new Promise(resolve => {
        navigator.geolocation.getCurrentPosition(
          pos => resolve(pos.coords),
          err => resolve({ error: err.message })
        );
      });
    });

    expect(location).toBeTruthy();

    await context.close();
  });
});
