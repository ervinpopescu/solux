import { expect, test } from '@playwright/test';
import { mockNetwork } from './helpers';

const EXPECTED = '☀ 04:43·☾ 21:21';

function seedPrefs() {
  if (!localStorage.getItem('solux:prefs:v1')) {
    localStorage.setItem(
      'solux:prefs:v1',
      JSON.stringify({ pin: { lat: 51.5074, lng: -0.1278 }, date: '2099-06-21' }),
    );
  }
}

// Exercise the real precache from the production build. Block external hosts
// so a network reply cannot make an offline result look correct.
test.use({ viewport: { width: 390, height: 844 } });

test('shows saved solar times without the map and after an offline restart', async ({
  context,
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  await context.route(
    (url) => url.origin !== origin,
    (route) => route.abort(),
  );
  await page.addInitScript(seedPrefs);

  // Hold MapLibre to prove the answer does not depend on map code arriving.
  let releaseMap!: () => void;
  const mapGate = new Promise<void>((resolve) => (releaseMap = resolve));
  await page.route('**/assets/MapLibreView-*.js', async (route) => {
    await mapGate;
    await route.continue();
  });

  const peek = page.getByRole('button', { name: 'Expand panel' });
  try {
    await page.goto('/solux/', { waitUntil: 'domcontentloaded' });
    await expect(peek).toBeVisible();
    await expect(peek).toHaveText(EXPECTED);
    await expect(page.getByTestId('shadow-map')).toHaveCount(0);
  } finally {
    releaseMap();
  }
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.close();
  await context.setOffline(true);
  const offline = await context.newPage();
  await offline.goto('/solux/', { waitUntil: 'domcontentloaded' });
  await expect(offline.getByRole('button', { name: 'Expand panel' })).toHaveText(EXPECTED);
  await expect(offline.getByTestId('shadow-map')).toBeVisible();
});

test.describe('without the service worker', () => {
  test.use({ serviceWorkers: 'block' });

  test('keeps the sun times when the lazy chunks fail to load', async ({ page }) => {
    await mockNetwork(page);
    await page.addInitScript(seedPrefs);
    await page.route(/assets\/(MapLibreView|HorizonBridge)-.*\.js$/, (route) => route.abort());
    await page.goto('/solux/');
    await expect(page.getByText(/showing geometric times only/)).toBeAttached();
    await expect(page.getByRole('button', { name: 'Expand panel' })).toHaveText(EXPECTED);
  });

  test('never paints the previous date with building-adjusted times', async ({ page }) => {
    await mockNetwork(page);
    await page.addInitScript(seedPrefs);
    await page.goto('/solux/');
    await expect(page.getByText(/Adjusted for/)).toBeAttached();
    // The date is in the open sheet.
    await page.getByRole('button', { name: 'Expand panel' }).click();
    // Record every painted frame that shows the new date.
    await page.evaluate(() => {
      const w = window as unknown as { frames_: string[] };
      w.frames_ = [];
      const record = () => {
        const drawer = document.querySelector('aside[aria-label^="Solar times"]')!;
        const text = drawer.textContent ?? '';
        if (text.includes('2024-12-21'))
          w.frames_.push(drawer.querySelector('button')!.textContent!);
        requestAnimationFrame(() => setTimeout(record, 0));
      };
      record();
    });
    await page.getByLabel('Date').fill('2024-12-21');
    await expect(page.getByRole('button', { name: 'Collapse panel' })).toHaveText(/☀ 08:/);
    const frames = await page.evaluate(() => (window as unknown as { frames_: string[] }).frames_);
    expect(frames.filter((f) => !f.startsWith('☀ 08:'))).toEqual([]);
  });
});
