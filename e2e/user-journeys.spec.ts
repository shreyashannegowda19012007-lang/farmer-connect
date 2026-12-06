import { test, expect, Page } from '@playwright/test';

const API_URL = 'http://127.0.0.1:3001/api';

async function attachErrorListeners(page: Page, allow401 = () => false) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const unexpectedHttp: string[] = [];

  page.on('pageerror', err => pageErrors.push(String(err)));
  page.on('console', msg => {
    if (msg.type() === 'error') {
      if (allow401() && msg.text().includes('401')) return;
      consoleErrors.push(msg.text());
    }
  });
  page.on('response', resp => {
    if (resp.status() >= 400) {
      if (allow401() && resp.status() === 401) return;
      unexpectedHttp.push(`${resp.status()} ${resp.url()}`);
    }
  });

  return () => {
    expect(pageErrors, `Page errors: ${pageErrors.join('; ')}`).toHaveLength(0);
    expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toHaveLength(0);
    expect(unexpectedHttp, `Unexpected HTTP errors: ${unexpectedHttp.join('; ')}`).toHaveLength(0);
  };
}

async function loginAs(page: Page, email: string, expectedH1: string) {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Sign In / Register' }).click();
  await page.fill('#auth-login-email', email);
  await page.fill('#auth-login-password', 'password123');
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('header.topbar h1')).toHaveText(expectedH1);
}

async function logout(page: Page) {
  await page.getByRole('button', { name: 'Logout' }).click();
  await expect(page.getByText('From Farm Demand to Smart Delivery.')).toBeVisible();
}

test.describe.serial('Farmer Connect End-to-End User Journeys', () => {
  test('1. Farmer/FPO Listing Flow: create and edit produce listing', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    await loginAs(page, 'farmer@demo.com', 'FARMER Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'My Produce' }).click();
    await expect(page.locator('header.topbar h1')).toHaveText('My Produce');

    // Create Carrot listing
    await page.selectOption('select[name="crop"]', 'Carrot');
    await page.fill('input[name="qty"]', '120');
    await page.fill('input[name="loc"]', 'Mysuru');
    await page.selectOption('select[name="qual"]', 'Grade A');
    await page.fill('input[name="price"]', '45');
    await page.getByRole('button', { name: 'List Produce' }).click();

    await expect(page.locator('.alert-box.success')).toContainText('Produce listing added successfully!');
    const carrotRow = page.locator('table.table tbody tr', { hasText: 'Carrot' });
    await expect(carrotRow).toContainText('120 kg');
    await expect(carrotRow).toContainText('₹45/kg');

    // Edit Carrot listing
    await carrotRow.getByRole('button', { name: 'Edit' }).click();
    const modal = page.locator('.modal-box');
    await expect(modal).toBeVisible();
    const qtyInput = modal.locator('input[type="number"]').nth(0);
    const priceInput = modal.locator('input[type="number"]').nth(1);
    await qtyInput.fill('150');
    await priceInput.fill('48');
    await modal.getByRole('button', { name: 'Save Changes' }).click();

    await expect(page.locator('.alert-box.success')).toContainText('Produce updated successfully!');
    await expect(carrotRow).toContainText('150 kg');
    await expect(carrotRow).toContainText('₹48/kg');

    await logout(page);
    assertClean();
  });

  test('2. Buyer Requirement & Case-Insensitive Match-to-Order Flow', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    await loginAs(page, 'buyer@demo.com', 'BUYER Dashboard');
    const buyerToken = await page.evaluate(() => localStorage.getItem('token'));
    expect(buyerToken).toBeTruthy();

    // Post a lowercase crop + short grade requirement ("carrot" / "A") via API to verify case-insensitive & grade-normalized matching
    const apiReqRes = await page.request.post(`${API_URL}/requirements`, {
      headers: { Authorization: `Bearer ${buyerToken}` },
      data: {
        crop: 'carrot',
        quantity: 60,
        qualityGrade: 'A',
        deliveryLocation: 'Bengaluru Hub',
      },
    });
    expect(apiReqRes.status()).toBe(201);

    // Also post a requirement via the UI form
    await page.locator('aside.sidebar nav button', { hasText: 'Requirements & Matches' }).click();
    await page.selectOption('select[name="crop"]', 'Carrot');
    await page.fill('input[name="qty"]', '40');
    await page.selectOption('select[name="qual"]', 'Grade A');
    await page.fill('input[name="deliv"]', 'Bengaluru Central Market');
    await page.getByRole('button', { name: 'Post Requirement' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Requirement posted!');

    // Both requirements should match the Farmer's Carrot (Grade A) listing
    const lowercaseMatchCard = page.locator('div', { hasText: 'Requirement: carrot (A) · 60 kg' }).first();
    await expect(lowercaseMatchCard).toBeVisible();

    // Purchase match on the 60 kg requirement -> should mark it FULFILLED
    await lowercaseMatchCard.getByRole('button', { name: 'Purchase Match (60 kg)' }).click();
    await expect(page.locator('header.topbar h1')).toHaveText('Orders & Tracking');
    await expect(page.locator('.alert-box.success')).toContainText('Order placed successfully for 60 kg!');

    // Verify requirement is now FULFILLED in Requirements & Matches
    await page.locator('aside.sidebar nav button', { hasText: 'Requirements & Matches' }).click();
    const fulfilledRow = page.locator('table.table tbody tr', { hasText: 'FULFILLED' }).filter({ hasText: 'carrot' });
    await expect(fulfilledRow).toContainText('0 kg');
    await expect(fulfilledRow).toContainText('FULFILLED');

    await logout(page);
    assertClean();
  });

  test('3. Payment, Escrow & Fulfillment Lifecycle (Buyer -> Farmer -> Buyer -> Admin)', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    // Buyer initiates payment, simulates success, and locks escrow
    await loginAs(page, 'buyer@demo.com', 'BUYER Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();

    const carrotOrderCard = page.locator('.card > div', { hasText: 'Carrot · 60 kg @ ₹48/kg' }).first();
    await expect(carrotOrderCard).toBeVisible();
    await carrotOrderCard.getByRole('button', { name: 'Initialize Payment Intent' }).click();
    await expect(carrotOrderCard).toContainText('Payment: PENDING');

    await carrotOrderCard.getByRole('button', { name: 'Simulate Bank Success' }).click();
    await expect(carrotOrderCard).toContainText('Payment: CAPTURED');

    await carrotOrderCard.getByRole('button', { name: 'Lock Funds in Escrow' }).click();
    await expect(carrotOrderCard).toContainText('Ledger: ESCROW_LOCKED');
    await logout(page);

    // Farmer advances order PENDING -> CONFIRMED -> PROCESSING -> PICKUP -> IN_TRANSIT
    await loginAs(page, 'farmer@demo.com', 'FARMER Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();
    const farmerOrderCard = page.locator('.card > div', { hasText: 'Carrot · 60 kg @ ₹48/kg' }).first();
    for (const expectedStatus of ['CONFIRMED', 'PROCESSING', 'PICKUP', 'IN_TRANSIT']) {
      await farmerOrderCard.getByRole('button', { name: 'Advance Fulfillment Step' }).click();
      await expect(farmerOrderCard).toContainText(expectedStatus);
    }
    await logout(page);

    // Buyer confirms receipt -> DELIVERED
    await loginAs(page, 'buyer@demo.com', 'BUYER Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();
    const buyerDeliveredCard = page.locator('.card > div', { hasText: 'Carrot · 60 kg @ ₹48/kg' }).first();
    await buyerDeliveredCard.getByRole('button', { name: 'Confirm Receipt (Delivered)' }).click();
    await expect(buyerDeliveredCard).toContainText('DELIVERED');
    await logout(page);

    // Admin releases escrow & verifies Escrow Ledger
    await loginAs(page, 'admin@demo.com', 'ADMIN Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'All Orders' }).click();
    const adminOrderCard = page.locator('.card > div', { hasText: 'Carrot · 60 kg @ ₹48/kg' }).first();
    await expect(adminOrderCard).toContainText('ELIGIBLE FOR RELEASE');
    await adminOrderCard.getByRole('button', { name: 'Release Escrow to Supplier' }).click();
    await expect(adminOrderCard).toContainText('Ledger: ESCROW_RELEASED');

    await page.locator('aside.sidebar nav button', { hasText: 'Escrow Ledger' }).click();
    await expect(page.locator('table.table tbody')).toContainText('ESCROW_RELEASED');
    await expect(page.locator('table.table tbody')).toContainText('Carrot');

    await logout(page);
    assertClean();
  });

  test('4. Cancellation & Refund Flow: restocks inventory and shows ESCROW_CANCELLED', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    await loginAs(page, 'buyer@demo.com', 'BUYER Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'Find Produce' }).click();

    // Remaining Carrot stock is 90 kg; order 30 kg directly
    const carrotMarketCard = page.locator('.produce-card', { hasText: 'Carrot' });
    await expect(carrotMarketCard).toContainText('90 kg');
    await carrotMarketCard.getByRole('button', { name: 'Order Produce' }).click();

    const orderModal = page.locator('.modal-box');
    await orderModal.locator('input[type="number"]').fill('30');
    await orderModal.getByRole('button', { name: 'Confirm Order' }).click();
    await expect(page.locator('header.topbar h1')).toHaveText('Orders & Tracking');

    // Pay and lock escrow
    const orderCard = page.locator('.card > div', { hasText: 'Carrot · 30 kg @ ₹48/kg' }).first();
    await orderCard.getByRole('button', { name: 'Initialize Payment Intent' }).click();
    await expect(orderCard).toContainText('Payment: PENDING');
    await orderCard.getByRole('button', { name: 'Simulate Bank Success' }).click();
    await expect(orderCard).toContainText('Payment: CAPTURED');
    await orderCard.getByRole('button', { name: 'Lock Funds in Escrow' }).click();
    await expect(orderCard).toContainText('Ledger: ESCROW_LOCKED');

    // Cancel order via ConfirmModal
    await orderCard.getByRole('button', { name: 'Cancel Order' }).click();
    const confirmBox = page.locator('.modal-box');
    await expect(confirmBox).toContainText('Cancel Order');
    await confirmBox.getByRole('button', { name: 'Cancel Order' }).click();

    await expect(orderCard).toContainText('CANCELLED');
    await expect(orderCard).toContainText('Payment: REFUNDED');
    await expect(orderCard).toContainText('Ledger: ESCROW_CANCELLED');

    // Verify Carrot inventory restored back to 90 kg in Find Produce
    await page.locator('aside.sidebar nav button', { hasText: 'Find Produce' }).click();
    await expect(page.locator('.produce-card', { hasText: 'Carrot' })).toContainText('90 kg');

    await logout(page);
    assertClean();
  });

  test('5. Role Guardrails & Expired Session Redirect', async ({ page }) => {
    let allow401 = false;
    const assertClean = await attachErrorListeners(page, () => allow401);

    // Buyer places a 10 kg order on Carrot
    await loginAs(page, 'buyer@demo.com', 'BUYER Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'Find Produce' }).click();
    await page.locator('.produce-card', { hasText: 'Carrot' }).getByRole('button', { name: 'Order Produce' }).click();
    await page.locator('.modal-box input[type="number"]').fill('10');
    await page.locator('.modal-box').getByRole('button', { name: 'Confirm Order' }).click();
    await expect(page.locator('header.topbar h1')).toHaveText('Orders & Tracking');

    const buyerCard = page.locator('.card > div', { hasText: 'Carrot · 10 kg @ ₹48/kg' }).first();
    // Buyer must NOT see supplier Advance Fulfillment Step button
    await expect(buyerCard.getByRole('button', { name: 'Advance Fulfillment Step' })).toHaveCount(0);

    // Verify backend rejects Buyer self-confirmation with 403
    const buyerToken = await page.evaluate(() => localStorage.getItem('token'));
    const ordersRes = await page.request.get(`${API_URL}/orders/mine`, {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    const ordersData = await ordersRes.json();
    const targetOrder = ordersData.data.orders.find((o: any) => o.agreedQuantity === 10 && o.produce?.crop === 'Carrot');
    expect(targetOrder).toBeTruthy();

    const selfConfirmRes = await page.request.patch(`${API_URL}/orders/${targetOrder.id}/status`, {
      headers: { Authorization: `Bearer ${buyerToken}` },
      data: { status: 'CONFIRMED' },
    });
    expect(selfConfirmRes.status()).toBe(403);
    await logout(page);

    // Farmer advances to IN_TRANSIT and must NOT be able to mark DELIVERED
    await loginAs(page, 'farmer@demo.com', 'FARMER Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();
    const farmerCard = page.locator('.card > div', { hasText: 'Carrot · 10 kg @ ₹48/kg' }).first();
    for (const st of ['CONFIRMED', 'PROCESSING', 'PICKUP', 'IN_TRANSIT']) {
      await farmerCard.getByRole('button', { name: 'Advance Fulfillment Step' }).click();
      await expect(farmerCard).toContainText(st);
    }
    await expect(farmerCard.getByRole('button', { name: 'Confirm Receipt (Delivered)' })).toHaveCount(0);
    await expect(farmerCard.getByRole('button', { name: 'Advance Fulfillment Step' })).toHaveCount(0);

    const farmerToken = await page.evaluate(() => localStorage.getItem('token'));
    const farmerDeliverRes = await page.request.patch(`${API_URL}/orders/${targetOrder.id}/status`, {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: { status: 'DELIVERED' },
    });
    expect(farmerDeliverRes.status()).toBe(403);

    // Expired/corrupt session redirects cleanly out of protected dashboard on next API action
    allow401 = true;
    await page.locator('aside.sidebar nav button', { hasText: 'My Produce' }).click();
    await page.evaluate(() => localStorage.setItem('token', 'expired.invalid.jwt'));
    await page.getByRole('button', { name: 'List Produce' }).click();
    await expect(page.locator('#auth-login-email')).toBeVisible();
    await expect(page.locator('.alert-box.error')).toContainText('session expired');
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
    allow401 = false;

    assertClean();
  });
});
