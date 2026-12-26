import { expect, test, type Locator, type Page } from '@playwright/test';
import { mockNetwork } from './helpers';

type Box = { x: number; y: number; width: number; height: number };

const PIN = { lat: 44.4094, lng: 26.105 };

async function box(locator: Locator): Promise<Box> {
  const b = await locator.boundingBox();
  if (!b) throw new Error('not visible');
  return b;
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const parts = (page: Page) => ({
  search: page.getByRole('combobox', { name: 'Search for a place' }),
  locate: page.getByRole('button', { name: 'Use my current location' }),
  time: page.getByRole('group', { name: 'Time of day at the pin' }),
  panel: page.getByRole('complementary', { name: /^Solar times/ }),
  zoomIn: page.getByRole('button', { name: 'Zoom in' }),
  attribution: page.locator('.maplibregl-ctrl-attrib'),
  pin: page.getByTestId('map-pin'),
  sheetHandle: page.getByRole('button', { name: /^(Expand|Collapse) panel$/ }),
});

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
  await page.route('**/tiles.openfreemap.org/styles/**', (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: {
          openmaptiles: { type: 'vector', tiles: [], attribution: '© OpenStreetMap' },
        },
        layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#889' } }],
      },
    }),
  );
  await page.addInitScript((pin) => {
    localStorage.setItem('solux:prefs:v1', JSON.stringify({ pin, date: '', displayMode: 'popup' }));
  }, PIN);
});

const VIEWPORTS = [
  [1280, 800],
  [768, 1024],
  [844, 390],
  [390, 844],
  [360, 640],
] as const;

for (const [width, height] of VIEWPORTS) {
  const isPhone = width <= 640;

  test(`nothing overlaps at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const ui = parts(page);
    await expect(ui.pin).toBeVisible();

    for (const open of isPhone ? [false, true] : [true]) {
      if (isPhone && open) await ui.sheetHandle.click();
      // Let the camera settle.
      let last = '';
      await expect
        .poll(
          async () => {
            const now = JSON.stringify(await ui.pin.boundingBox());
            const settled = now === last;
            last = now;
            return settled;
          },
          { intervals: [300] },
        )
        .toBe(true);

      const search = await box(ui.search);
      const time = await box(ui.time);
      const panel = await box(ui.panel);
      const zoomIn = await box(ui.zoomIn);
      const pin = await box(ui.pin);
      expect(overlaps(search, time)).toBe(false);
      expect(overlaps(await box(ui.locate), search)).toBe(false);
      expect(overlaps(await box(ui.locate), time)).toBe(false);
      expect(overlaps(zoomIn, panel)).toBe(false);
      expect(overlaps(zoomIn, search)).toBe(false);
      expect(overlaps(await box(ui.attribution), panel)).toBe(false);
      expect(overlaps(pin, panel)).toBe(false);

      // The pin is in the middle of the map area that is not covered.
      const left = isPhone ? 0 : panel.x + panel.width;
      const top = isPhone ? search.y + search.height : 0;
      const bottom = isPhone ? panel.y : height;
      expect(Math.abs(pin.x + pin.width / 2 - (left + width) / 2)).toBeLessThan(12);
      expect(Math.abs(pin.y + pin.height / 2 - (top + bottom) / 2)).toBeLessThan(30);
      expect(panel.x).toBeGreaterThanOrEqual(0);
      expect(panel.x + panel.width).toBeLessThanOrEqual(width);
      expect(panel.y + panel.height).toBeLessThanOrEqual(height);
    }
    // No element is wider than the page.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('phone controls are large enough to touch', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await parts(page).sheetHandle.click();
  await expect(page.getByRole('button', { name: /^Go to Sunrise/ })).toBeVisible();
  await expect(parts(page).zoomIn).toBeVisible();
  const small = await page
    .locator('button:visible, input:visible')
    .evaluateAll((els) =>
      els
        .filter((e) => e.getBoundingClientRect().height < 36)
        .map((e) => e.getAttribute('aria-label') ?? e.textContent),
    );
  expect(small).toEqual([]);
});

test('the closed sheet shows the sun times, the time and the day strip', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const ui = parts(page);
  const strip = page.getByRole('slider', { name: 'Time of day' });
  await expect(ui.sheetHandle).toHaveText(/☀ \d{2}:\d{2}·☾ \d{2}:\d{2}/);
  await expect(page.getByLabel('Time, 24-hour')).toBeVisible();
  expect((await box(strip)).width).toBeGreaterThanOrEqual(280);
  await expect(page.getByTestId('time-ruler')).toHaveCount(0);
  await expect(page.getByTestId('phase-now')).toBeHidden();

  await ui.sheetHandle.click();
  await expect(page.getByTestId('time-ruler')).toBeVisible();
  await expect(page.getByTestId('phase-now')).toBeVisible();
  expect((await box(ui.panel)).height).toBeLessThanOrEqual(844 * 0.6 + 1);
});

test('a phone with no pin asks for one', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.clear());
  await page.goto('/');
  await expect(page.getByText('Tap the map to pick a place')).toBeVisible();
  await expect(page.getByRole('slider')).toHaveCount(0);
});

test('the open sheet scrolls as one, so a small phone has room for the phases', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/');
  const ui = parts(page);
  await ui.sheetHandle.click();
  await expect(page.getByTestId('time-ruler')).toBeVisible();
  const last = page.getByRole('button', { name: /^Go to Astronomical dusk/ });
  await last.scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: /^Go to Sunset/ })).toBeInViewport();
  await expect(last).toBeInViewport();
});

test.describe('when the visible part of the map changes', () => {
  const settle = async (page: Page) => {
    let last = '';
    await expect
      .poll(
        async () => {
          const now = JSON.stringify(await page.getByTestId('map-pin').boundingBox());
          const settled = now === last;
          last = now;
          return settled;
        },
        { intervals: [400] },
      )
      .toBe(true);
  };
  const drag = async (page: Page, dx: number) => {
    await page.mouse.move(580, 195);
    await page.mouse.down();
    await page.mouse.move(580 + dx, 195, { steps: 8 });
    // Hold still, so the map does not glide on.
    await page.waitForTimeout(300);
    await page.mouse.up();
    await settle(page);
  };
  /** Opens a phone on its side and drags the map by `dx`. */
  const start = async (page: Page, dx: number) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/');
    await expect(parts(page).pin).toBeVisible();
    await settle(page);
    await drag(page, dx);
  };
  const pinX = async (page: Page) => {
    const b = await box(parts(page).pin);
    return b.x + b.width / 2;
  };

  test('a visible pin stays visible', async ({ page }) => {
    await start(page, 220);
    expect(await pinX(page)).toBeGreaterThan(780);
    await page.setViewportSize({ width: 390, height: 844 });
    await settle(page);
    const pin = await box(parts(page).pin);
    expect(pin.x).toBeGreaterThanOrEqual(0);
    expect(pin.x + pin.width).toBeLessThanOrEqual(390);
    expect(pin.y + pin.height).toBeLessThanOrEqual((await box(parts(page).panel)).y);
  });

  test('a pin that stays in view is not moved to the center', async ({ page }) => {
    await start(page, 80);
    await page.setViewportSize({ width: 390, height: 844 });
    await settle(page);
    expect(await pinX(page)).toBeGreaterThan(390 / 2 + 40);
  });

  test('a pin that the user moved out of view stays out of view', async ({ page }) => {
    await start(page, 200);
    await drag(page, 200);
    expect(await pinX(page)).toBeGreaterThan(844);
    await page.setViewportSize({ width: 390, height: 844 });
    await settle(page);
    expect(await pinX(page)).toBeGreaterThan(390);
  });
});
