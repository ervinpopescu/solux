import { expect, test, type Page } from '@playwright/test';
import { mockNetwork } from './helpers';

const box = (page: Page) => page.getByRole('combobox', { name: 'Search for a place' });
const options = (page: Page) => page.getByRole('listbox').getByRole('option');
const storedPin = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('solux:prefs:v1') ?? '{}').pin);

let otherSearches: number;

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
  otherSearches = 0;
  page.on('request', (r) => {
    const { hostname } = new URL(r.url());
    if (/nominatim|geocod/.test(hostname)) otherSearches++;
  });
  await page.goto('/');
});

test('arrow keys and Enter open a place', async ({ page }) => {
  await box(page).fill('lond');
  await expect(options(page)).toHaveCount(2);
  await box(page).press('ArrowDown');
  await expect(options(page).nth(0)).toHaveAttribute('aria-selected', 'true');
  await box(page).press('ArrowDown');
  await box(page).press('Enter');
  await expect.poll(() => storedPin(page)).toEqual({ lat: -42.9, lng: 147.3 });
  await expect(options(page)).toHaveCount(0);
  await expect(box(page)).toHaveValue('London Lookout');
  expect(otherSearches).toBe(0);
});

test('a fast Enter opens the first result when it arrives', async ({ page }) => {
  await box(page).fill('london');
  await box(page).press('Enter');
  await expect.poll(() => storedPin(page)).toEqual({ lat: 51.5074, lng: -0.1278 });
});

test('Escape closes the list and the clear button empties the box', async ({ page }) => {
  await box(page).fill('lond');
  await expect(options(page)).toHaveCount(2);
  await box(page).press('Escape');
  await expect(options(page)).toHaveCount(0);
  await expect(box(page)).toHaveValue('lond');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(box(page)).toHaveValue('');
  await expect(box(page)).toBeFocused();
});

for (const cancel of ['Escape', 'Tab']) {
  test(`${cancel} cancels a selection that waits for the answer`, async ({ page }) => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/photon.komoot.io/**', async (route) => {
      await held;
      await route.fallback();
    });
    const asked = page.waitForRequest('**/photon.komoot.io/**');
    await box(page).fill('london');
    await box(page).press('Enter');
    await box(page).press(cancel);
    await asked;
    const answered = page.waitForResponse('**/photon.komoot.io/**');
    answer();
    await answered;
    await page.waitForTimeout(300);
    expect(await storedPin(page)).toBeNull();
    // Tab goes to the clear button of the box, so only Escape closes the list.
    await expect(options(page)).toHaveCount(cancel === 'Escape' ? 0 : 2);
  });
}

test('the arrow keys keep the selected place in view', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.route('**/photon.komoot.io/**', (route) =>
    route.fulfill({
      json: {
        features: [1, 2, 3, 4, 5, 6].map((n) => ({
          properties: { osm_type: 'N', osm_id: n, osm_value: 'park', name: `Park ${n}` },
          geometry: { coordinates: [n, n] },
        })),
      },
    }),
  );
  await box(page).fill('park');
  await expect(options(page)).toHaveCount(6);
  await box(page).press('ArrowUp');
  await expect(options(page).last()).toHaveAttribute('aria-selected', 'true');
  await expect(options(page).last()).toBeInViewport({ ratio: 0.9 });
  await box(page).press('ArrowDown');
  await expect(options(page).first()).toBeInViewport({ ratio: 0.9 });
});

test('says what the place search sends, before the user types', async ({ page }) => {
  await box(page).click();
  await expect(
    page.getByText(/Search text and the approximate map position go to Photon/),
  ).toBeVisible();
});

test('says when no place is found', async ({ page }) => {
  await page.route('**/photon.komoot.io/**', (route) => route.fulfill({ json: { features: [] } }));
  await box(page).fill('zzzz');
  await expect(page.getByText('No places found')).toBeVisible();
});

test('says when Photon fails, and asks it again on Enter', async ({ page }) => {
  await page.route('**/photon.komoot.io/**', (route) => route.abort());
  await box(page).fill('london');
  const failed = page.getByText('Place search is not available. Press Enter to try again.');
  await expect(failed).toBeVisible();
  await page.unroute('**/photon.komoot.io/**');
  await mockNetwork(page);
  await box(page).press('Enter');
  await expect(options(page)).toHaveCount(2);
  expect(otherSearches).toBe(0);
});

test('remembers the last places on this device', async ({ page }) => {
  await box(page).fill('lond');
  await options(page).nth(1).click();
  await expect.poll(() => storedPin(page)).toEqual({ lat: -42.9, lng: 147.3 });
  await page.reload();
  await box(page).focus();
  await expect(options(page)).toHaveText([/London Lookout/]);
  await page.getByRole('button', { name: 'Clear recent places' }).click();
  await expect(options(page)).toHaveCount(0);
  await page.reload();
  await box(page).focus();
  await expect(options(page)).toHaveCount(0);
});

test('keeps the last places when the storage is full and the phone is turned', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'solux:recent:v1') throw new DOMException('full', 'QuotaExceededError');
      save.call(this, key, value);
    };
  });
  await box(page).fill('lond');
  await options(page).nth(1).click();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(box(page)).toHaveValue('');
  await box(page).focus();
  await expect(options(page)).toHaveText([/London Lookout/]);
});

test('takes pasted coordinates', async ({ page }) => {
  await box(page).fill('33.9 S, 18.4 E');
  await box(page).press('Enter');
  await expect.poll(() => storedPin(page)).toEqual({ lat: -33.9, lng: 18.4 });
});

test('says when the location is not available', async ({ page, context }) => {
  await context.clearPermissions();
  await page.getByRole('button', { name: 'Use my current location' }).click();
  await expect(page.getByText(/Location is not available/)).toBeVisible();
});
