import { test, expect, type Page } from '@playwright/test';
const password = 'Correct synthetic password 123';
async function ready(page: Page) {
  await expect(page.getByRole('combobox', { name: 'Select project' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Select project' })).not.toHaveValue('');
}
async function demo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Explore the live demo', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Service overview', exact: true })).toBeVisible();
  await ready(page);
}
async function navigate(page: Page, view: string) {
  await page.goto('/app/' + view);
  await ready(page);
}
async function data(page: Page) {
  return (await page.request.get('/api/data')).json();
}
async function createKey(page: Page) {
  await navigate(page, 'keys');
  await page.getByRole('button', { name: 'Create key', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('E2E ingestion');
  await page.getByRole('dialog').getByRole('button', { name: 'Save changes', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Copy your ingestion key' });
  const secret = await modal.getByLabel('New ingestion key').inputValue();
  await modal.getByRole('button', { name: 'I saved the key' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  return secret;
}
const event = () => ({
  eventId: crypto.randomUUID(),
  timestamp: new Date().toISOString(),
  method: 'POST',
  route: '/e2e/checkout/:id',
  status: 503,
  durationMs: 432.5,
  errorCode: 'E2E_UPSTREAM_FAILURE',
  errorMessage: 'Synthetic failure token=hidden owner@example.test',
  traceId: 'a'.repeat(32),
  spanId: 'b'.repeat(16),
});
async function send(page: Page, key: string, events: ReturnType<typeof event>[]) {
  return page.request.post('/api/ingest', {
    headers: { Authorization: 'Bearer ' + key },
    data: { events },
  });
}
test('all product views, chart data, command navigation, themes and mobile layout', async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await demo(page);
  for (const view of [
    'monitors',
    'requests',
    'errors',
    'incidents',
    'alerts',
    'keys',
    'docs',
    'settings',
  ])
    await navigate(page, view);
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('textbox', { name: 'Search workspace pages' }).fill('Overview');
  await page.getByRole('dialog').getByRole('link', { name: 'Overview', exact: true }).click();
  await ready(page);
  await page.getByRole('button', { name: 'Use light theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await ready(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Use dark theme' }).click();
  await page.locator('.heatmap button').first().click();
  await expect(page.getByRole('dialog', { name: 'Hourly signal' })).toContainText(
    'Recorded requests',
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Close dialog' }).click();
  await page.getByText('View request volume data', { exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'UTC hour', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Date range' }).selectOption('7d');
  await expect(
    page.getByRole('img', { name: 'Hourly request volume and server errors' }),
  ).toBeVisible();
  if (info.project.name === 'mobile') {
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page
      .getByRole('navigation', { name: 'Workspace navigation' })
      .getByRole('link', { name: 'Monitors', exact: true })
      .click();
    await expect(page.getByRole('heading', { name: 'Monitors', exact: true })).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
  expect(errors).toEqual([]);
  await navigate(page, 'overview');
  await expect(
    page.getByRole('img', { name: 'Hourly request volume and server errors' }),
  ).toBeVisible();
  await page.screenshot({
    path: `public/screenshots/${info.project.name}-overview.png`,
    fullPage: true,
    animations: 'disabled',
  });
});
test('project keys ingest persistent, idempotent events with safe error and trace inspection', async ({
  page,
}) => {
  await demo(page);
  const before = await data(page);
  const key = await createKey(page);
  expect(key).toMatch(/^po_/);
  const input = event();
  const accepted = await send(page, key, [input]);
  expect(accepted.status()).toBe(202);
  expect(await accepted.json()).toEqual({ accepted: 1, duplicates: 0 });
  expect(await (await send(page, key, [input])).json()).toEqual({ accepted: 0, duplicates: 1 });
  await navigate(page, 'requests');
  await page.getByRole('textbox', { name: 'Search request routes' }).fill('/e2e/checkout');
  await page.getByRole('textbox', { name: 'Filter trace ID' }).fill('a'.repeat(32));
  await expect(page.getByRole('button', { name: 'Inspect event ' + input.eventId })).toHaveCount(1);
  await page.getByRole('button', { name: 'Inspect event ' + input.eventId }).click();
  const dialog = page.getByRole('dialog', { name: 'Request inspection' });
  await expect(dialog).toContainText('E2E_UPSTREAM_FAILURE');
  await expect(dialog).not.toContainText('token=hidden');
  await expect(dialog).not.toContainText('owner@example.test');
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await page.reload();
  await ready(page);
  const after = await data(page);
  expect(after.stats.summary.total).toBe(before.stats.summary.total + 1);
  expect(JSON.stringify(after)).not.toContain(key);
  expect((await send(page, 'po_invalid', [input])).status()).toBe(401);
});
test('key rotation atomically revokes old credentials and revocation rejects replacement', async ({
  page,
}) => {
  await demo(page);
  const old = await createKey(page);
  await page.getByRole('button', { name: 'Rotate', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Copy your ingestion key' });
  const replacement = await modal.getByLabel('New ingestion key').inputValue();
  expect(replacement).not.toBe(old);
  await modal.getByRole('button', { name: 'I saved the key' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await send(page, old, [event()])).status()).toBe(401);
  expect((await send(page, replacement, [event()])).status()).toBe(202);
  await page.getByRole('button', { name: 'Revoke', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await send(page, replacement, [event()])).status()).toBe(401);
});
test('real endpoint checks persist an honest success or network failure, and unsafe targets are rejected', async ({
  page,
}) => {
  await demo(page);
  await navigate(page, 'monitors');
  await page.getByRole('button', { name: 'Add monitor', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('E2E public endpoint');
  await dialog.getByLabel('Public endpoint URL').fill('http://127.0.0.1');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog.getByRole('alert')).toContainText('public');
  await dialog.getByLabel('Public endpoint URL').fill('https://1.1.1.1');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toHaveCount(0);
  const monitor = page
    .locator('.monitor-card')
    .filter({ has: page.getByRole('heading', { name: 'E2E public endpoint', exact: true }) });
  await monitor.getByRole('button', { name: 'Run check', exact: true }).click();
  await expect(page.getByRole('status')).toBeVisible({ timeout: 20000 });
  const stored = (await data(page)).monitors.find(
    (m: { name: string }) => m.name === 'E2E public endpoint',
  );
  expect(stored.checks).toHaveLength(1);
  expect(stored.checks[0].source).toBe('PROBE');
  expect(typeof stored.checks[0].ok).toBe('boolean');
  expect(stored.lastCheckedAt).toBeTruthy();
  await monitor.getByRole('button', { name: 'Pause E2E public endpoint' }).click();
  await expect(monitor.locator('.pill')).toHaveText('paused');
  await monitor.getByRole('button', { name: 'Delete E2E public endpoint' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(monitor).toHaveCount(0);
});
test('manual incident lifecycle and opt-in public status preserve boundaries', async ({
  page,
  browser,
}) => {
  await demo(page);
  const d = await data(page);
  const statusUrl = '/status/' + d.project.slug;
  expect((await page.request.get(statusUrl)).status()).toBe(404);
  await navigate(page, 'incidents');
  await page.getByRole('button', { name: 'Open incident', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Incident title').fill('E2E checkout degradation');
  await page
    .getByRole('dialog')
    .getByLabel('Update message')
    .fill('Synthetic investigation has started.');
  await page.getByRole('dialog').getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /E2E checkout degradation/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Post update', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Incident state').selectOption('IDENTIFIED');
  await page
    .getByRole('dialog')
    .getByLabel('Update message')
    .fill('Synthetic cause has been identified.');
  await page.getByRole('dialog').getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await navigate(page, 'settings');
  await page.getByRole('checkbox', { name: 'Enable public status page' }).check();
  await page.getByRole('button', { name: 'Save settings', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open public status page' })).toBeVisible();
  const guest = await browser.newContext();
  const publicPage = await guest.newPage();
  await publicPage.goto('http://127.0.0.1:3203' + statusUrl);
  await expect(
    publicPage.getByRole('heading', {
      name: 'Service disruption under investigation',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    publicPage.getByRole('heading', { name: 'E2E checkout degradation', exact: true }),
  ).toBeVisible();
  const html = await publicPage.content();
  expect(html).not.toContain('example.invalid/health');
  expect(html).not.toContain('errorMessage');
  expect((await guest.request.get('http://127.0.0.1:3203/api/data')).status()).toBe(401);
  await guest.close();
  await navigate(page, 'incidents');
  await page.getByRole('button', { name: /E2E checkout degradation/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Post update', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Incident state').selectOption('RESOLVED');
  await page.getByRole('dialog').getByLabel('Update message').fill('Synthetic recovery verified.');
  await page.getByRole('dialog').getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const saved = (await data(page)).incidents.find(
    (i: { title: string }) => i.title === 'E2E checkout degradation',
  );
  expect(saved.state).toBe('RESOLVED');
  expect(saved.updates).toHaveLength(3);
});
test('alert rules evaluate synthetic traffic once and demo reset is scoped', async ({
  page,
  browser,
}) => {
  await demo(page);
  const first = await data(page);
  await navigate(page, 'alerts');
  await page.getByRole('button', { name: 'New rule', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('E2E latency threshold');
  await page.getByRole('dialog').getByLabel('Metric').selectOption('P95');
  await page.getByRole('dialog').getByLabel('Threshold').fill('1000');
  await page.getByRole('dialog').getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Inject slow', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('20 synthetic events');
  await page.getByRole('button', { name: 'Evaluate now', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Evaluation complete');
  const after = await data(page);
  expect(
    after.incidents.filter(
      (i: { title: string; state: string }) =>
        i.title === 'E2E latency threshold' && i.state !== 'RESOLVED',
    ),
  ).toHaveLength(1);
  const isolated = await browser.newContext();
  const other = await isolated.newPage();
  await demo(other);
  const foreign = await data(other);
  expect(foreign.workspace.id).not.toBe(first.workspace.id);
  expect((await other.request.get('/api/data?project=' + first.project.id)).status()).toBe(404);
  await isolated.close();
  await navigate(page, 'settings');
  await page.getByRole('button', { name: 'Reset demo', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('restored');
  const reset = await data(page);
  expect(reset.workspace.id).toBe(first.workspace.id);
  expect(reset.projects).toHaveLength(3);
  expect(reset.stats.summary.total).toBe(1440);
});
test('private registration, project persistence, login and CSRF boundaries', async ({ page }) => {
  const email = 'pulse-' + crypto.randomUUID() + '@example.test';
  await page.goto('/register');
  await page.getByLabel('Your name').fill('Synthetic owner');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create workspace', exact: true }).click();
  await expect(page.getByText('Your first signal starts here', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('E2E private API');
  await page.getByRole('dialog').getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await ready(page);
  await expect(page.getByRole('combobox', { name: 'Select project' })).toContainText(
    'E2E private API',
  );
  expect((await data(page)).stats.summary.total).toBe(0);
  expect(
    (await page.request.post('/api/actions', { data: { action: 'demo.reset' } })).status(),
  ).toBe(403);
  expect(
    (
      await page.request.post('/api/actions', {
        headers: { origin: 'https://untrusted.example' },
        data: { action: 'project.create', name: 'Forbidden' },
      })
    ).status(),
  ).toBe(403);
  const openNavigation = page.getByRole('button', { name: 'Open navigation' });
  if (await openNavigation.isVisible()) await openNavigation.click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL('http://127.0.0.1:3203/');
  await page.goto('/app/overview');
  await expect(page).toHaveURL(/sign-in/);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await ready(page);
  await page.reload();
  await ready(page);
  expect((await data(page)).projects).toHaveLength(1);
});
