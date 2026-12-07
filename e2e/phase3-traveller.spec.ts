import { test, expect, Page } from '@playwright/test';

async function attachErrorListeners(
  page: Page,
  isExpectedHttpStatus: (status: number, url: string) => boolean = () => false
) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const unexpectedHttp: string[] = [];

  page.on('pageerror', err => pageErrors.push(String(err)));
  page.on('console', msg => {
    if (msg.type() === 'error') {
      const text = msg.text();
      const match = text.match(/status of (\d{3})/);
      if (match && isExpectedHttpStatus(Number(match[1]), '')) {
        return;
      }
      consoleErrors.push(text);
    }
  });
  page.on('response', resp => {
    if (resp.status() >= 400) {
      if (isExpectedHttpStatus(resp.status(), resp.url())) return;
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

test.describe.serial('Phase 3: Highway Traveller Trips, Corridor Search, Cart Reservation, OTP Handover & Cancellation E2E', () => {
  const ts = Date.now();
  const travellerEmail = `phase3-trav-${ts}@test.com`;

  test('Suite P3-1 — Fresh Traveller Registration + Demo Login + NH275 Trip & Corridor Search + Pickup Slot Cart Reserve', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    // 1. Register new TRAVELLER via Create Account toggle
    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Create Account' }).click();
    await page.fill('#auth-reg-name', 'Rohan Highway Traveller');
    await page.check('#auth-reg-traveller-toggle');
    await expect(page.locator('#auth-reg-role')).toBeDisabled();
    await page.fill('#auth-reg-location', 'Bengaluru');
    await page.fill('#auth-reg-email', travellerEmail);
    await page.fill('#auth-reg-password', 'password123');
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('header.topbar h1')).toContainText('TRAVELLER Dashboard');
    await logout(page);

    // 2. Demo Login via Traveller Demo quick-fill
    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Traveller Demo' }).click();
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('header.topbar h1')).toContainText('TRAVELLER Dashboard');

    // 3. Navigate to My Trips & Route Search (/trips)
    await page.locator('aside.sidebar nav button', { hasText: 'My Trips & Route Search' }).click();
    await expect(page.locator('header.topbar h1')).toHaveText('My Trips & Route Search');

    // Fill NH275 preset and create new trip
    await page.getByRole('button', { name: 'Fill NH275 Preset' }).click();
    await page.getByRole('button', { name: 'Create Trip & Search Corridor' }).click();
    await expect(page.getByText(/Produce Along Route: Bengaluru → Mysuru/i)).toBeVisible();
    await expect(page.getByText(/Directions Provider:/i)).toBeVisible();
    await expect(page.getByText(/Simulated Corridor Engine/i)).toBeVisible();

    // Filter corridor results for Mango and verify Verified Farmer + detour chip
    await page.getByLabel('Filter corridor produce by crop').fill('Mango');
    await page.getByRole('button', { name: 'Filter Route Results' }).click();
    await expect(page.getByText('Channapatna Highway Toll Layby')).toBeVisible();
    await expect(page.getByText(/Verified Farmer/i).first()).toBeVisible();
    await expect(page.getByText(/min detour/i).first()).toBeVisible();

    // Select qty and add Mango to Route Cart
    const qtyInput = page.getByLabel('Quantity for Mango');
    await qtyInput.fill('4');
    await page.getByRole('button', { name: 'Add to Route Cart' }).first().click();
    await expect(page.getByText(/Added 4 kg of Mango to Route Cart/i)).toBeVisible();

    // Go to Route Cart and lock stock via Redis reservation
    await page.getByRole('button', { name: 'Open Route Cart' }).click();
    await expect(page.locator('header.topbar h1')).toHaveText('Route Cart & Booking');
    await expect(page.getByText('Mango')).toBeVisible();

    await page.getByRole('button', { name: /Reserve Stock/i }).click();
    await expect(page.getByTestId('reservation-countdown')).toBeVisible();
    await expect(page.getByText('LOCKED', { exact: true })).toBeVisible();

    // Checkout to create ROUTE_PICKUP RESERVED order
    await page.getByRole('button', { name: 'Checkout & Create Pickup Bookings' }).click();
    await expect(page.locator('header.topbar h1')).toHaveText('Orders & Tracking');
    await expect(page.getByText('ROUTE PICKUP').first()).toBeVisible();
    await expect(page.getByText('RESERVED').first()).toBeVisible();

    await logout(page);
    assertClean();
  });

  test('Suite P3-2 — Traveller Payment -> Auto-Confirmed Pickup Pass OTP -> Farmer Handover PICKED_UP -> Admin Escrow Release', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    // 1. Traveller initializes payment, simulates bank success, locks escrow, and retrieves OTP pass
    await loginAs(page, 'traveller@demo.com', 'TRAVELLER');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();

    const mangoOrderCard = page.getByTestId('order-card').filter({ hasText: 'Mango' }).first();
    await expect(mangoOrderCard).toBeVisible();
    await mangoOrderCard.getByRole('button', { name: 'Initialize Payment Intent' }).click();
    await mangoOrderCard.getByRole('button', { name: 'Simulate Bank Success' }).click();
    await expect(mangoOrderCard.getByText('Payment: CAPTURED')).toBeVisible();

    await mangoOrderCard.getByRole('button', { name: 'Lock Funds in Escrow' }).click();
    await expect(mangoOrderCard.getByText('Ledger: ESCROW_LOCKED')).toBeVisible();
    await expect(mangoOrderCard.getByText('CONFIRMED').first()).toBeVisible();

    await mangoOrderCard.getByRole('button', { name: 'Show Pickup Pass (OTP & QR)' }).click();
    const otpLocator = mangoOrderCard.getByTestId('handover-otp-code');
    await expect(otpLocator).toBeVisible();
    const otpCode = (await otpLocator.innerText()).trim();
    expect(otpCode).toMatch(/^\d{6}$/);

    await logout(page);

    // 2. Corridor Farmer marks Ready for Pickup and verifies Traveller's 6-digit OTP
    await loginAs(page, 'farmer-corridor@demo.com', 'FARMER');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();

    const farmerMangoCard = page.getByTestId('order-card').filter({ hasText: 'Mango' }).first();
    await farmerMangoCard.getByRole('button', { name: 'Mark Ready for Pickup' }).click();
    await expect(farmerMangoCard.getByText('READY_FOR_PICKUP').first()).toBeVisible();

    await farmerMangoCard.getByRole('button', { name: 'Confirm Pickup Handover' }).click();
    await farmerMangoCard.getByPlaceholder('Enter Traveller 6-digit OTP or QR token').fill(otpCode);
    await farmerMangoCard.getByRole('button', { name: 'Verify Handover' }).click();
    await expect(page.getByText(/Handover verified! Order marked as PICKED_UP/i)).toBeVisible();
    await expect(farmerMangoCard.getByText('PICKED_UP').first()).toBeVisible();

    await logout(page);

    // 3. Admin releases Escrow on PICKED_UP order
    await loginAs(page, 'admin@demo.com', 'ADMIN');
    await page.locator('aside.sidebar nav button', { hasText: 'All Orders' }).click();
    const adminMangoCard = page.getByTestId('order-card').filter({ hasText: 'Mango' }).first();
    await expect(adminMangoCard.getByText('ELIGIBLE FOR RELEASE')).toBeVisible();
    await adminMangoCard.getByRole('button', { name: 'Release Escrow to Supplier' }).click();
    await expect(adminMangoCard.getByText('Ledger: ESCROW_RELEASED')).toBeVisible();

    await logout(page);
    assertClean();
  });

  test('Suite P3-3 — Produce Pickup Slots Manager & Traveller Free Cancellation with Escrow Refund', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    // 1. Corridor Farmer creates an extra pickup slot on Guava listing
    await loginAs(page, 'farmer-corridor@demo.com', 'FARMER');
    await page.locator('aside.sidebar nav button', { hasText: 'My Produce' }).click();
    const guavaRow = page.locator('tbody tr', { hasText: 'Guava' });
    await expect(guavaRow).toBeVisible();
    await guavaRow.getByRole('button', { name: 'Slots' }).click();
    await expect(page.getByText('Pickup Slots: Guava')).toBeVisible();
    const beforeCount = await page.locator('.modal-box .badge.blue').count();
    await page.getByRole('button', { name: 'Add Pickup Slot' }).click();
    await expect(page.locator('.modal-box .badge.blue')).toHaveCount(beforeCount + 1);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await logout(page);

    // 2. Traveller creates a second Guava booking, pays & locks escrow, then cancels cleanly
    await loginAs(page, 'traveller@demo.com', 'TRAVELLER');
    await page.locator('aside.sidebar nav button', { hasText: 'My Trips & Route Search' }).click();
    await page.getByLabel('Filter corridor produce by crop').fill('Guava');
    await page.getByRole('button', { name: 'Filter Route Results' }).click();
    await expect(page.getByText('Maddur Tender Coconut Hub')).toBeVisible();

    await page.getByLabel('Quantity for Guava').fill('3');
    await page.getByRole('button', { name: 'Add to Route Cart' }).first().click();
    await page.getByRole('button', { name: 'Open Route Cart' }).click();
    await page.getByRole('button', { name: 'Checkout & Create Pickup Bookings' }).click();
    await expect(page.locator('header.topbar h1')).toHaveText('Orders & Tracking');

    // Find the Guava order card -> Pay & Lock Escrow -> Cancel Order
    const guavaOrderCard = page.getByTestId('order-card').filter({ hasText: 'Guava' }).first();
    await guavaOrderCard.getByRole('button', { name: 'Initialize Payment Intent' }).click();
    await guavaOrderCard.getByRole('button', { name: 'Simulate Bank Success' }).click();
    await guavaOrderCard.getByRole('button', { name: 'Lock Funds in Escrow' }).click();
    await expect(guavaOrderCard.getByText('Ledger: ESCROW_LOCKED')).toBeVisible();

    await guavaOrderCard.getByRole('button', { name: 'Cancel Order' }).click();
    await page.locator('.modal-box').getByRole('button', { name: 'Cancel Order' }).click();
    await expect(guavaOrderCard.getByText('CANCELLED').first()).toBeVisible();
    await expect(guavaOrderCard.getByText('Ledger: ESCROW_CANCELLED')).toBeVisible();

    await logout(page);
    assertClean();
  });
});
