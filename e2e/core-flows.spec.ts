import { test, expect, type Page } from '@playwright/test';
import { mockNetwork, setRange } from './helpers';

// Core user flows for Solux, run against the production build with all external
// network mocked (see helpers.ts). Assertions target the DOM only, so the map's
// WebGL rendering is never on the critical path.

// Drop a pin by searching for the mocked place and selecting the single hit.
// Shared by the flows that need a pin already on the map.
async function placePin(page: Page): Promise<void> {
  await page.getByRole('combobox', { name: 'Search for a place' }).fill('London');
  await page
    .getByRole('listbox')
    .getByRole('option', { name: /England/ })
    .click();
  await expect(page.getByTestId('map-pin')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
  await page.goto('/');
});

test('search selects a place and drops a pin', async ({ page }) => {
  await page.getByRole('combobox', { name: 'Search for a place' }).fill('L');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0);
  await placePin(page);
});

test('time-of-day slider updates the reflected instant', async ({ page }) => {
  await placePin(page);

  const slider = page.getByRole('slider');
  const label = page.getByLabel('Time, 24-hour');

  await setRange(slider, 0);
  await expect(label).toHaveValue('00:00');

  await setRange(slider, 720);
  await expect(label).toHaveValue('12:00');

  await setRange(slider, 1439);
  await expect(label).toHaveValue('23:59');
});

test('exposure badge reflects the computed sun/shadow state', async ({ page }) => {
  await placePin(page);

  // Pin the date so the sun geometry is deterministic regardless of run date.
  // 2024-06-20 is midsummer: London noon sun is high, midnight is well down.
  await page.getByLabel('Date').fill('2024-06-20');

  const slider = page.getByRole('slider');
  const badge = page.getByTestId('exposure-badge');

  // Local midnight → sun below the horizon.
  await setRange(slider, 0);
  await expect(badge).toHaveText('☾ Sun down');

  // Local noon → sun well above the (empty) building horizon → sunlit.
  await setRange(slider, 720);
  await expect(badge).toHaveText('☀ In sun');
});

test('selected time stays after a minute passes', async ({ page }) => {
  await placePin(page);
  await page.clock.install({ time: new Date('2026-06-20T08:30:00Z') });
  await page.goto('/');
  const slider = page.getByRole('slider');
  const label = page.getByLabel('Time, 24-hour');

  await setRange(slider, 720);
  await page.clock.runFor(120_000);
  await expect(label).toHaveValue('12:00');

  await page.getByRole('button', { name: 'Now', exact: true }).click();
  await expect(label).not.toHaveValue('12:00');
  await expect(page.getByRole('button', { name: 'Now', exact: true })).toHaveCount(0);
});

test('live mode does not name a phase before it starts', async ({ page }) => {
  await placePin(page);
  // On this day the golden hour starts at 19:27:07 UTC.
  await page.clock.setFixedTime(new Date('2026-06-20T19:27:00Z'));
  await page.goto('/');
  const phase = page.getByTestId('phase-now');
  const slider = page.getByRole('slider');
  await expect(phase).toContainText('Now: Soft light (PM)');
  await expect(slider).toHaveAttribute('aria-valuetext', '20:27, soft light');

  await page.clock.setFixedTime(new Date('2026-06-20T19:27:15Z'));
  await expect(phase).toContainText('Now: Golden hour (PM)');
  await expect(slider).toHaveAttribute('aria-valuetext', '20:27, golden hour');
});

test('a date is stored only when the user selects one', async ({ page }) => {
  const storedDate = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('solux:prefs:v1') ?? '{}').date);

  await expect.poll(storedDate).toBe('');
  await expect(page.getByLabel('Date')).not.toHaveValue('');
  await page.getByRole('button', { name: /Tomorrow/ }).click();
  await expect.poll(storedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await page.getByRole('button', { name: /Today/ }).click();
  await expect.poll(storedDate).toBe('');
});

test('the time field takes a typed time and refuses a bad one', async ({ page }) => {
  await placePin(page);
  const field = page.getByLabel('Time, 24-hour');
  const strip = page.getByRole('slider');

  await field.fill('1830');
  await field.press('Enter');
  await expect(field).toHaveValue('18:30');
  await expect(strip).toHaveValue('1110');

  await field.fill('99:99');
  await field.press('Enter');
  await expect(field).toHaveValue('18:30');

  await field.fill('07:00');
  await field.press('Escape');
  await expect(field).toHaveValue('18:30');

  await page.getByRole('button', { name: '1 minute later' }).click();
  await expect(field).toHaveValue('18:31');
  await strip.focus();
  await strip.press('ArrowRight');
  await expect(field).toHaveValue('18:32');
});

test('the ruler moves one minute for each pixel and snaps to a phase edge', async ({ page }) => {
  await placePin(page);
  // London, midsummer: golden hour (PM) starts at 20:29.
  await page.getByLabel('Date').fill('2099-06-20');
  const field = page.getByLabel('Time, 24-hour');
  const strip = page.getByRole('slider');
  const ruler = page.getByTestId('time-ruler');

  const drag = async (dx: number) => {
    const box = (await ruler.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y);
    await page.mouse.move(x + dx, y);
    await page.mouse.up();
  };

  await setRange(strip, 720);
  await drag(-60);
  await expect(field).toHaveValue('13:00');
  await drag(30);
  await expect(field).toHaveValue('12:30');

  const start = await page
    .getByRole('button', { name: /^Go to Golden hour \(PM\)/ })
    .getAttribute('data-minute');
  await setRange(strip, Number(start) - 42);
  await drag(-40);
  await expect(strip).toHaveValue(start!);
});

test('the ruler stays on an exact phase edge when another edge is one minute away', async ({
  page,
}) => {
  const search = page.getByRole('combobox', { name: 'Search for a place' });
  await search.fill('65.73, 20');
  await search.press('Enter');
  await expect(page.getByTestId('map-pin')).toBeVisible();
  await page.getByLabel('Date').fill('2026-06-22');
  const field = page.getByLabel('Time, 24-hour');
  const strip = page.getByRole('slider');
  const ruler = page.getByTestId('time-ruler');

  await setRange(strip, 32);
  const box = (await ruler.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 5, y);
  await page.mouse.move(x - 10, y);
  await expect(field).toHaveValue('00:42');
  await expect(page.getByTestId('phase-now')).toContainText('Golden hour');
  await page.mouse.up();
  await expect(field).toHaveValue('00:42');
  await expect(page.getByTestId('phase-now')).toContainText('Golden hour');
});

test('a tap on a phase goes to its start', async ({ page }) => {
  await placePin(page);
  await page.getByLabel('Date').fill('2099-06-20');
  const row = page.getByRole('button', { name: /^Go to Golden hour \(PM\)/ });
  await row.click();
  await expect(page.getByLabel('Time, 24-hour')).toHaveValue(
    (await row.textContent())!.match(/\d{2}:\d{2}/)![0],
  );
  await expect(page.getByTestId('phase-now')).toContainText('Golden hour (PM). Next: Sunset');
});

test.describe('on days when the clocks change in London', () => {
  const startAt = async (page: Page, time: string) => {
    await placePin(page);
    await page.clock.install({ time: new Date(time) });
    await page.goto('/');
    await expect(page.getByTestId('exposure-badge')).toBeVisible();
  };

  test('a time that the clocks skip moves to one that they show', async ({ page }) => {
    await startAt(page, '2026-03-20T12:00:00Z');
    await page.getByLabel('Date').fill('2026-03-29');
    const field = page.getByLabel('Time, 24-hour');
    const says = (time: string) =>
      expect(page.getByTestId('phase-now')).toHaveText(new RegExp(`^At ${time}:`));

    await field.fill('01:30');
    await field.press('Enter');
    await expect(field).toHaveValue('02:00');
    await says('02:00');
    await page.getByRole('button', { name: '1 minute earlier' }).click();
    await expect(field).toHaveValue('00:59');
    await says('00:59');
    await page.getByRole('slider').press('ArrowRight');
    await expect(field).toHaveValue('02:00');
    await says('02:00');
  });

  test('the live time uses the hour that is now, not the repeated one', async ({ page }) => {
    // 01:30 occurs at 00:30 UTC and again at 01:30 UTC.
    await startAt(page, '2026-10-25T00:30:00Z');
    const field = page.getByLabel('Time, 24-hour');
    const badge = page.getByTestId('exposure-badge');
    await expect(field).toHaveValue('01:30');
    const live = await badge.getAttribute('title');

    await setRange(page.getByRole('slider'), 0);
    await setRange(page.getByRole('slider'), 90);
    await expect(field).toHaveValue('01:30');
    await expect(badge).not.toHaveAttribute('title', live!);
  });

  test('Tomorrow is the next calendar day at 23:30', async ({ page }) => {
    await startAt(page, '2026-03-28T23:30:00Z');
    await page.getByRole('button', { name: 'Tomorrow' }).click();
    await expect(page.getByLabel('Date')).toHaveValue('2026-03-29');
  });
});

test('Now goes back to today from another date', async ({ page }) => {
  await placePin(page);
  const today = await page.getByLabel('Date').inputValue();
  const now = page.getByRole('button', { name: 'Now', exact: true });
  await expect(now).toHaveCount(0);
  await page.getByRole('button', { name: '+7 days' }).click();
  await expect(page.getByLabel('Date')).not.toHaveValue(today);
  await now.click();
  await expect(page.getByLabel('Date')).toHaveValue(today);
  await expect(now).toHaveCount(0);
});

for (const [name, pin, date, time, text] of [
  [
    'after midnight in a late blue hour',
    [64.1466, -21.9426],
    '2099-05-13',
    '00:00',
    'Blue hour (PM)',
  ],
  ['with the sun up all night', [69.65, 18.96], '2099-06-21', '00:30', 'Golden hour'],
  ['with the sun up all day', [69.65, 18.96], '2099-06-21', '12:30', 'Daylight'],
] as const) {
  test(`names the light ${name}`, async ({ page }) => {
    const search = page.getByRole('combobox', { name: 'Search for a place' });
    await search.fill(`${pin[0]}, ${pin[1]}`);
    await search.press('Enter');
    await expect(page.getByTestId('map-pin')).toBeVisible();
    await page.getByLabel('Date').fill(date);
    const field = page.getByLabel('Time, 24-hour');
    await field.fill(time);
    await field.press('Enter');
    await expect(page.getByTestId('phase-now')).toContainText(`At ${time}: ${text}.`);
  });
}
