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

test.describe.serial('Phase 4: Payments Fee Breakdown, Farmer Payouts, GST Invoices, CSV Settlement Batches & Reconciliation E2E', () => {
  test('Suite P4-1 — Order Payment Mode Disclosure, Fee Split & Route-Pickup Payout -> Farmer Invoices/Payouts -> Admin Settlement Batch & Reconciliation', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    // 1. Traveller creates a Route-Pickup booking on NH275 Mango, pays & locks escrow, gets OTP pass
    await loginAs(page, 'traveller@demo.com', 'TRAVELLER');
    await page.locator('aside.sidebar nav button', { hasText: 'My Trips & Route Search' }).click();
    await page.getByRole('button', { name: 'Fill NH275 Preset' }).click();
    await page.getByRole('button', { name: 'Create Trip & Search Corridor' }).click();
    await expect(page.getByRole('heading', { name: /Produce Along Route: Bengaluru → Mysuru/i })).toBeVisible();

    await page.getByLabel('Filter corridor produce by crop').fill('Mango');
    await page.getByRole('button', { name: 'Filter Route Results' }).click();
    await expect(page.getByLabel('Quantity for Mango')).toBeVisible();
    await page.getByLabel('Quantity for Mango').fill('10');
    await page.getByRole('button', { name: 'Add to Route Cart' }).first().click();
    await page.getByRole('button', { name: 'Open Route Cart' }).click();
    await page.getByRole('button', { name: 'Checkout & Create Pickup Bookings' }).click();
    await expect(page.locator('header.topbar h1')).toHaveText('Orders & Tracking');

    const mangoOrderCard = page.getByTestId('order-card').filter({ hasText: 'Mango' }).first();
    await expect(mangoOrderCard.getByTestId('payment-mode-label')).toContainText('SIMULATED PAYMENT GATEWAY');
    await expect(mangoOrderCard.getByTestId('payment-fee-breakdown')).toContainText('Commission ₹47.50');
    await expect(mangoOrderCard.getByTestId('payment-fee-breakdown')).toContainText('GST ₹8.55');

    await mangoOrderCard.getByRole('button', { name: 'Initialize Payment Intent' }).click();
    await mangoOrderCard.getByRole('button', { name: 'Simulate Bank Success' }).click();
    await expect(mangoOrderCard.getByText('Payment: CAPTURED')).toBeVisible();

    await mangoOrderCard.getByRole('button', { name: 'Lock Funds in Escrow' }).click();
    await expect(mangoOrderCard.getByText('Ledger: ESCROW_LOCKED')).toBeVisible();

    await mangoOrderCard.getByRole('button', { name: 'Show Pickup Pass (OTP & QR)' }).click();
    const otpCode = (await mangoOrderCard.getByTestId('handover-otp-code').innerText()).trim();
    expect(otpCode).toMatch(/^\d{6}$/);

    // Traveller checks BUYER_RECEIPT invoice under Invoices & Payouts
    await page.locator('aside.sidebar nav button', { hasText: 'Invoices & Payouts' }).click();
    await expect(page.getByText('BUYER_RECEIPT').first()).toBeVisible();
    await logout(page);

    // 2. Corridor Farmer confirms handover -> PICKED_UP
    await loginAs(page, 'farmer-corridor@demo.com', 'FARMER');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();
    const farmerMango = page.getByTestId('order-card').filter({ hasText: 'Mango' }).first();
    await farmerMango.getByRole('button', { name: 'Confirm Pickup Handover' }).click();
    await farmerMango.getByPlaceholder('Enter Traveller 6-digit OTP or QR token').fill(otpCode);
    await farmerMango.getByRole('button', { name: 'Verify Handover' }).click();
    await expect(farmerMango.getByText('PICKED_UP').first()).toBeVisible();
    await logout(page);

    // 3. Admin releases Escrow -> auto-schedules & transfers FarmerPayout + issues COMMISSION_TAX_INVOICE
    await loginAs(page, 'admin@demo.com', 'ADMIN');
    await page.locator('aside.sidebar nav button', { hasText: 'All Orders' }).click();
    const adminMango = page.getByTestId('order-card').filter({ hasText: 'Mango' }).first();
    await adminMango.getByRole('button', { name: 'Release Escrow to Supplier' }).click();
    await expect(adminMango.getByText('Ledger: ESCROW_RELEASED')).toBeVisible();
    await logout(page);

    // 4. Farmer verifies Payout & GST Commission Tax Invoice in Invoices & Payouts
    await loginAs(page, 'farmer-corridor@demo.com', 'FARMER');
    await page.locator('aside.sidebar nav button', { hasText: 'Invoices & Payouts' }).click();
    await expect(page.getByText('TRANSFERRED').first()).toBeVisible();
    await expect(page.getByText('₹893.95').first()).toBeVisible();
    await expect(page.getByText('COMMISSION_TAX_INVOICE').first()).toBeVisible();
    await logout(page);

    // 5. Admin opens Settlements & Reconciliation Console -> generates batch -> exports CSV -> runs Reconciliation
    await loginAs(page, 'admin@demo.com', 'ADMIN');
    await page.locator('aside.sidebar nav button', { hasText: 'Settlements & Reconciliation' }).click();
    await expect(page.locator('header.topbar h1')).toHaveText('Settlements & Reconciliation');

    await page.getByRole('button', { name: 'Generate Settlement Batch' }).click();
    await expect(page.getByText(/Generated Settlement Batch SB-/i)).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).first().click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^SB-.*\.csv$/);

    await page.getByRole('button', { name: 'Run Daily Reconciliation Now' }).click();
    await expect(page.getByTestId('reconciliation-status')).toHaveText('MATCHED');
    await expect(page.getByTestId('reconciliation-discrepancy')).toContainText('₹0.00 (0 paise)');

    await logout(page);
    assertClean();
  });

  test('Suite P4-2 — Admin Dispute Partial Refund & Paise-Exact Reconciliation Verification', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    // 1. Buyer places direct order for Guava (10 kg @ ₹55 = ₹550), pays & locks escrow
    await loginAs(page, 'buyer@demo.com', 'BUYER');
    await page.locator('aside.sidebar nav button', { hasText: 'Find Produce' }).click();
    const guavaCard = page.locator('.produce-card', { hasText: 'Guava' }).first();
    await guavaCard.getByRole('button', { name: 'Order Produce' }).click();
    await page.locator('.modal-box input[type="number"]').fill('10');
    await page.locator('.modal-box').getByRole('button', { name: 'Confirm Order' }).click();
    await expect(page.locator('header.topbar h1')).toHaveText('Orders & Tracking');

    const guavaOrder = page.getByTestId('order-card').filter({ hasText: 'Guava' }).first();
    await guavaOrder.getByRole('button', { name: 'Initialize Payment Intent' }).click();
    await guavaOrder.getByRole('button', { name: 'Simulate Bank Success' }).click();
    await expect(guavaOrder.getByText('Payment: CAPTURED')).toBeVisible();
    await guavaOrder.getByRole('button', { name: 'Lock Funds in Escrow' }).click();
    await expect(guavaOrder.getByText('Ledger: ESCROW_LOCKED')).toBeVisible();
    await logout(page);

    // 2. Admin issues ₹50 partial Dispute Refund via Settlements Console & confirms MATCHED reconciliation
    await loginAs(page, 'admin@demo.com', 'ADMIN');
    await page.locator('aside.sidebar nav button', { hasText: 'Settlements & Reconciliation' }).click();

    const orderOption = await page.locator('#dispute-order-select option', { hasText: '₹550.00' }).first().getAttribute('value');
    expect(orderOption).toBeTruthy();
    await page.selectOption('#dispute-order-select', orderOption!);
    await page.fill('#dispute-amount-inr', '50');
    await page.fill('#dispute-notes', 'E2E partial damaged box refund');
    await page.getByRole('button', { name: 'Process Dispute Refund' }).click();
    await expect(page.getByText(/Refund processed cleanly: ₹50\.00/i)).toBeVisible();

    await page.getByRole('button', { name: 'Run Daily Reconciliation Now' }).click();
    await expect(page.getByTestId('reconciliation-status')).toHaveText('MATCHED');
    await expect(page.getByTestId('reconciliation-discrepancy')).toContainText('₹0.00 (0 paise)');

    await logout(page);
    assertClean();
  });
});
