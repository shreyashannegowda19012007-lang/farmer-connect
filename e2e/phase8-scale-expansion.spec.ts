import { test, expect, Page } from '@playwright/test';

async function attachErrorListeners(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const unexpectedHttp: string[] = [];

  page.on('pageerror', err => pageErrors.push(String(err)));
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('response', resp => {
    if (resp.status() >= 400) {
      unexpectedHttp.push(`${resp.status()} ${resp.url()}`);
    }
  });

  return () => {
    expect(pageErrors, `Page errors: ${pageErrors.join('; ')}`).toHaveLength(0);
    expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toHaveLength(0);
    expect(unexpectedHttp, `Unexpected HTTP errors: ${unexpectedHttp.join('; ')}`).toHaveLength(0);
  };
}

async function loginAs(page: Page, email: string, expectedH1Prefix: string) {
  await page.goto('/login', { waitUntil: 'networkidle' });
  await page.fill('#auth-login-email', email);
  await page.fill('#auth-login-password', 'password123');
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('header.topbar h1')).toContainText(expectedH1Prefix);
}

async function logout(page: Page) {
  await page.getByRole('button', { name: /Logout|लॉग आउट|ಲಾಗ್ ಔಟ್/ }).click();
  await expect(page).toHaveURL(/\/$/);
}

test.describe.serial('Phase 8: Multi-Corridor Scale, Maps Cost Telemetry, Partner GPS Logistics & B2B Standing Orders E2E', () => {
  test('Suite P8-1 — Buyer Creates & Executes B2B Standing Order -> Farmer Dispatches Logistics & Records Live GPS Ping -> Buyer Views Tracking', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    // 1. Buyer creates a standing order on Tumakuru NH48 Onion and executes a cycle cleanly
    await loginAs(page, 'buyer@demo.com', 'BUYER');
    await page.locator('aside.sidebar nav button', { hasText: 'B2B Standing Orders' }).click();
    await expect(page).toHaveURL(/\/b2b\/contracts$/);

    const targetSelect = page.locator('#standing-produce-select');
    await expect(targetSelect).toBeVisible();
    const onionVal = await targetSelect.locator('option', { hasText: 'Tumakuru NH48 Hub' }).first().getAttribute('value');
    expect(onionVal).toBeTruthy();
    await targetSelect.selectOption(onionVal!);
    await page.fill('#standing-qty-input', '100');
    await page.fill('#standing-max-price-input', '35');
    await page.selectOption('#standing-cadence-select', 'WEEKLY');
    await page.selectOption('#standing-corridor-select', 'BLR_TMK_NH48');
    await page.click('#create-standing-order-btn');
    await expect(page.locator('.alert-box.success')).toContainText('Standing order created');

    const newRow = page.locator('[data-testid="standing-orders-table"] tbody tr').first();
    await newRow.getByRole('button', { name: 'Execute Cycle Now' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Cycle #1 executed', { timeout: 10000 });

    // Confirm resulting bulk-discounted B2B Order appears in Orders & Tracking
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();
    await expect(page).toHaveURL(/\/orders$/);
    const createdCard = page.locator('[data-testid="order-card"]', { hasText: 'Onion' }).filter({ hasText: '100 kg' }).first();
    await expect(createdCard).toBeVisible();
    await expect(createdCard).toContainText('5.0% bulk tier discount applied');
    await logout(page);

    // 2. Farmer confirms B2B Order, dispatches Mock Logistics Shipment, and records live GPS tracking ping
    await loginAs(page, 'farmer-corridor@demo.com', 'FARMER');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();
    await expect(page).toHaveURL(/\/orders$/);

    const farmerOrderCard = page.locator('[data-testid="order-card"]', { hasText: 'Onion' }).filter({ hasText: '100 kg' }).first();
    await expect(farmerOrderCard).toBeVisible();
    await farmerOrderCard.getByRole('button', { name: 'Advance Fulfillment Step' }).click();
    await expect(farmerOrderCard).toContainText('CONFIRMED');

    await farmerOrderCard.getByRole('button', { name: 'Dispatch Logistics Shipment' }).click();
    await expect(farmerOrderCard).toContainText('MOCK LOGISTICS · SIMULATED GPS');
    await expect(farmerOrderCard).toContainText('ASSIGNED');

    await farmerOrderCard.getByRole('button', { name: 'Record GPS Ping' }).click();
    await expect(farmerOrderCard).toContainText('IN_TRANSIT');
    await expect(farmerOrderCard).toContainText('12.7409, 77.2797');
    await logout(page);

    // 3. Buyer inspects live shipment tracking & GPS coordinates on OrdersView
    await loginAs(page, 'buyer@demo.com', 'BUYER');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();
    const buyerOrderCard = page.locator('[data-testid="order-card"]', { hasText: 'Onion' }).filter({ hasText: '100 kg' }).first();
    await expect(buyerOrderCard).toContainText('IN_TRANSIT');
    await expect(buyerOrderCard).toContainText('12.7409, 77.2797');
    await buyerOrderCard.getByRole('button', { name: 'Refresh GPS Tracking' }).click();
    await expect(buyerOrderCard).toContainText('MOCK LOGISTICS · SIMULATED GPS');
    await logout(page);

    assertClean();
  });

  test('Suite P8-2 — Traveller Selects Expansion Corridor BLR_TMK_NH48 in TravellerTripsView & Searches Corridor Produce', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    await loginAs(page, 'traveller@demo.com', 'TRAVELLER');
    await page.locator('aside.sidebar nav button', { hasText: 'My Trips & Route Search' }).click();
    await expect(page).toHaveURL(/\/trips$/);

    await expect(page.locator('#trip-corridor-select')).toBeVisible();
    await page.selectOption('#trip-corridor-select', 'BLR_TMK_NH48');
    await expect(page.locator('#trip-dest-name')).toHaveValue('Tumakuru');

    await page.getByRole('button', { name: 'Create Trip & Search Corridor' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Trip created: Bengaluru → Tumakuru');
    await expect(page.locator('text=Onion').first()).toBeVisible();

    await logout(page);
    assertClean();
  });

  test('Suite P8-3 — Admin Views Scale & FinOps Readiness, Switches Maps Provider & Launches Expansion Corridor', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    await loginAs(page, 'admin@demo.com', 'ADMIN');
    await page.locator('aside.sidebar nav button', { hasText: 'Scale & FinOps' }).click();
    await expect(page).toHaveURL(/\/admin\/scale$/);

    await expect(page.getByTestId('maps-telemetry-panel')).toBeVisible();
    await expect(page.getByTestId('scale-readiness-panel')).toContainText('MONOLITH_OPTIMAL');

    // Switch Maps provider to OSRM then verify persistence
    await page.selectOption('#scale-maps-provider-select', 'OSRM');
    await page.click('#scale-switch-maps-btn');
    await expect(page.getByTestId('maps-telemetry-panel')).toContainText('ACTIVE GLOBAL: OSRM');

    // Reset back to MOCK cleanly for downstream suites
    await page.selectOption('#scale-maps-provider-select', 'MOCK');
    await page.click('#scale-switch-maps-btn');
    await expect(page.getByTestId('maps-telemetry-panel')).toContainText('ACTIVE GLOBAL: MOCK');

    // Launch a new expansion corridor
    const uniqueCode = `MYS_OTY_${Date.now().toString().slice(-4)}`;
    await page.fill('#cor-code', uniqueCode);
    await page.fill('#cor-name', 'Mysuru-Ooty Hill Corridor');
    await page.fill('#cor-origin', 'Mysuru');
    await page.fill('#cor-dest', 'Ooty');
    await page.fill('#cor-state', 'Karnataka');
    await page.fill('#cor-highway', 'NH766');
    await page.fill('#cor-lat', '11.8687');
    await page.fill('#cor-lng', '76.6873');
    await page.fill('#cor-radius', '30');
    await page.click('#scale-create-corridor-btn');

    await expect(page.locator('.alert-box.success')).toContainText(`Expansion corridor ${uniqueCode} launched`);
    await expect(page.getByTestId('scale-corridors-panel')).toContainText(uniqueCode);

    // Trigger FinOps budget check
    await page.click('#scale-finops-check-btn');
    await expect(page.locator('.alert-box.success')).toContainText('FinOps budget & system split-readiness audit recorded');

    await logout(page);
    assertClean();
  });
});
