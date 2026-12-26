import { expect, test, type Page } from '@playwright/test';
import { mockNetwork } from './helpers';

const box = (page: Page) => page.getByRole('combobox', { name: 'Search for a place' });
const options = (page: Page) => page.getByRole('listbox').getByRole('option');
const storedPin = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('solux:prefs:v1') ?? '{}').pin);

let nominatimCalls: number;

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
  nominatimCalls = 0;
  page.on('request', (r) => {
    if (new URL(r.url()).hostname === 'nominatim.openstreetmap.org') nominatimCalls++;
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
  expect(nominatimCalls).toBe(0);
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

test('says when no place is found', async ({ page }) => {
  await page.route('**/photon.komoot.io/**', (route) => route.fulfill({ json: { features: [] } }));
  await box(page).fill('zzzz');
  await expect(page.getByText('No places found')).toBeVisible();
});

test('falls back to an explicit Nominatim search', async ({ page }) => {
  await page.route('**/photon.komoot.io/**', (route) => route.abort());
  await box(page).fill('london');
  await expect(
    page.getByText('Suggestions are not available. Press Enter to search.'),
  ).toBeVisible();
  expect(nominatimCalls).toBe(0);
  await box(page).press('Enter');
  await expect(options(page)).toHaveCount(1);
  expect(nominatimCalls).toBe(1);
  await options(page).first().click();
  await expect.poll(() => storedPin(page)).toEqual({ lat: 51.5074, lng: -0.1278 });

  await page.route('**/nominatim.openstreetmap.org/**', (route) => route.abort());
  await box(page).fill('paris');
  await expect(page.getByText(/Press Enter to search/)).toBeVisible();
  await box(page).press('Enter');
  await expect(page.getByText('Search failed. Try again.')).toBeVisible();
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
