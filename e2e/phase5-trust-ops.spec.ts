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

test.describe.serial('Phase 5: Order Chat, Masked Calling, Notifications, Reviews, Disputes & Admin Ops Console v2 E2E', () => {
  const uniqueEmail = `e2e-p5-suspend-${Date.now()}@demo.com`;
  let freshCompletedOrderId = '';
  let createdDisputeCode = '';

  test('Suite P5-1 — Order Chat + PII Masking + Masked Call, Notifications, Verified Rating, Raise Dispute & Support Ticket', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    // 0. Create a disposable user via /login -> Create Account so P5-2 can safely test Admin Suspension Lockout without affecting demo accounts
    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Create Account' }).click();
    await page.fill('#auth-reg-name', 'Phase5 E2E Account');
    await page.selectOption('#auth-reg-role', 'BUYER');
    await page.fill('#auth-reg-location', 'Bengaluru');
    await page.fill('#auth-reg-email', uniqueEmail);
    await page.fill('#auth-reg-password', 'password123');
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('header.topbar h1')).toContainText('BUYER Dashboard');
    await logout(page);

    // 1. Login as Demo Buyer (verified phone +919876543212 so Masked Calling bridge initiates cleanly)
    await loginAs(page, 'buyer@demo.com', 'BUYER');

    // Place a fresh direct order on Tomato (10 kg)
    await page.locator('aside.sidebar nav button', { hasText: 'Find Produce' }).click();
    await expect(page).toHaveURL(/\/find-produce$/);
    await page.getByLabel('Filter by crop').fill('Tomato');
    await expect(page.locator('.produce-card').first()).toContainText('Tomato');
    await page.locator('.produce-card').first().getByRole('button', { name: 'Order Produce' }).click();
    await page.locator('.modal-box input[type="number"]').fill('10');
    await page.locator('.modal-box button[type="submit"]').click();
    await expect(page).toHaveURL(/\/orders$/);

    // Identify the newest PENDING Tomato order card
    const buyerToken = await page.evaluate(() => localStorage.getItem('token') || '');
    const mineJson = await (
      await page.request.get('http://127.0.0.1:3001/api/orders/mine', {
        headers: { Authorization: `Bearer ${buyerToken}` },
      })
    ).json();
    const pendingTomato = mineJson.data.orders.find(
      (o: any) => o.produce?.crop === 'Tomato' && o.agreedQuantity === 10 && o.status === 'PENDING'
    );
    expect(pendingTomato).toBeTruthy();
    freshCompletedOrderId = pendingTomato.id;

    const targetCard = page.locator('[data-testid="order-card"]', {
      hasText: freshCompletedOrderId.slice(0, 8),
    });

    // 2. Order Chat: PII redaction + Masked Call virtual bridge number
    await targetCard.getByRole('button', { name: 'Order Chat' }).click();
    await expect(page.getByTestId('order-chat-modal')).toBeVisible();
    await expect(page.getByText(/Privacy protection active/i)).toBeVisible();

    await page
      .getByLabel('Order chat message input')
      .fill('Call me at +91 9876543210 or mail leak@buyer.com for gate entry');
    await page.getByTestId('order-chat-modal').getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('order-chat-modal')).toContainText('[contact hidden for privacy]');
    await expect(page.getByText(/Contact detail masked by privacy filter/i)).toBeVisible();

    await page.getByRole('button', { name: 'Call via Masked Number' }).click();
    await expect(page.getByTestId('order-chat-modal')).toContainText('Bridge Virtual Number: +91-');
    await page.getByLabel('Close chat').click();

    // 3. Pay, simulate success, and Lock Escrow
    await targetCard.getByRole('button', { name: 'Initialize Payment Intent' }).click();
    await targetCard.getByRole('button', { name: 'Simulate Bank Success' }).click();
    await targetCard.getByRole('button', { name: 'Lock Funds in Escrow' }).click();
    await expect(targetCard).toContainText('ESCROW_LOCKED');

    await logout(page);

    // 4. Demo Farmer advances B2B order PENDING -> CONFIRMED -> PROCESSING -> PICKUP -> IN_TRANSIT
    await loginAs(page, 'farmer@demo.com', 'FARMER');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();
    const farmerCard = page.locator('[data-testid="order-card"]', {
      hasText: freshCompletedOrderId.slice(0, 8),
    });
    await farmerCard.getByRole('button', { name: 'Advance Fulfillment Step' }).click();
    await expect(farmerCard).toContainText('CONFIRMED');
    await farmerCard.getByRole('button', { name: 'Advance Fulfillment Step' }).click();
    await expect(farmerCard).toContainText('PROCESSING');
    await farmerCard.getByRole('button', { name: 'Advance Fulfillment Step' }).click();
    await expect(farmerCard).toContainText('PICKUP');
    await farmerCard.getByRole('button', { name: 'Advance Fulfillment Step' }).click();
    await expect(farmerCard).toContainText('IN_TRANSIT');
    await logout(page);

    // 5. Buyer confirms Receipt (DELIVERED), submits 5-star review, inspects Notifications & Channels, raises Dispute
    await loginAs(page, 'buyer@demo.com', 'BUYER');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();
    const buyerDeliveredCard = page.locator('[data-testid="order-card"]', {
      hasText: freshCompletedOrderId.slice(0, 8),
    });
    await buyerDeliveredCard.getByRole('button', { name: 'Confirm Receipt (Delivered)' }).click();
    await expect(buyerDeliveredCard).toContainText('DELIVERED');

    // Rate Completed Order
    await buyerDeliveredCard.getByRole('button', { name: 'Rate Order' }).click();
    await page.getByLabel('Review comment').fill('Crisp fresh tomatoes packed cleanly.');
    await page.getByRole('button', { name: 'Submit Rating' }).click();
    await expect(page.locator('.alert-box.success', { hasText: 'Submitted 5-star verified review' })).toBeVisible();

    // Notification Bell drawer & Channels toggle
    await page.getByLabel('Notifications').click();
    await expect(page.getByTestId('notification-drawer')).toBeVisible();
    await page.getByTestId('notification-drawer').getByRole('button', { name: 'Channels' }).click();
    await page.getByTestId('notification-drawer').getByRole('button', { name: 'Save Preferences' }).click();
    await expect(page.getByTestId('notification-drawer')).toContainText('Preferences saved');
    await page.getByLabel('Notifications').click();

    // Raise Dispute on completed order
    await buyerDeliveredCard.getByRole('button', { name: 'Raise Dispute' }).click();
    await page.getByLabel('Dispute reason').selectOption('QUALITY_MISMATCH');
    await page.getByLabel('Requested refund INR').fill('100');
    await page.getByLabel('Dispute description').fill('Several crates had bruising damage upon arrival.');
    await page.getByRole('button', { name: 'Submit Dispute' }).click();
    await expect(page.locator('.alert-box.success', { hasText: /DSP-\d{4}-\d{5} opened/ })).toBeVisible();

    // Visit Disputes & Support -> verify DSP created and create a Support Ticket
    await page.locator('aside.sidebar nav button', { hasText: 'Disputes & Support' }).click();
    await expect(page).toHaveURL(/\/support$/);
    const matchingDisputeEyebrow = page
      .locator('[data-testid="my-dispute-card"]', { hasText: 'Several crates had bruising' })
      .locator('.eyebrow')
      .first();
    createdDisputeCode = (await matchingDisputeEyebrow.innerText()).trim();
    expect(createdDisputeCode).toMatch(/^DSP-\d{4}-\d{5}$/);

    await page.fill('#support-subject', 'Assistance with bruising claim');
    await page.fill('#support-body', 'Please verify photos attached on our tomato order claim.');
    await page.getByRole('button', { name: 'Submit Support Ticket' }).click();
    await expect(page.locator('.alert-box.success', { hasText: /SUP-\d{4}-\d{5}/ })).toBeVisible();

    await logout(page);
    assertClean();
  });

  test('Suite P5-2 — Admin Operations Console v2 Dispute Resolution, Reconciliation Verified & User Suspension Lockout', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    await loginAs(page, 'admin@demo.com', 'ADMIN');
    await page.locator('aside.sidebar nav button', { hasText: 'Operations Console' }).click();
    await expect(page).toHaveURL(/\/admin\/ops$/);
    await expect(page.getByText('Admin Operations Console v2')).toBeVisible();

    // 1. Inspect and resolve the freshly created dispute in Dispute Desk
    const disputeCard = page.getByTestId(`admin-dispute-${createdDisputeCode}`);
    await expect(disputeCard).toBeVisible();
    await disputeCard.getByRole('button', { name: 'Inspect & Resolve' }).click();

    const inspector = page.getByTestId('admin-dispute-inspector');
    await expect(inspector).toBeVisible();
    await inspector.getByLabel('Dispute resolution decision').selectOption('RESOLVED_REFUND_PARTIAL');
    await inspector.getByLabel('Partial refund amount in rupees').fill('100');
    await inspector
      .getByLabel('Dispute resolution rationale')
      .fill('Approved Rs 100 partial quality refund after inspection.');
    await inspector.getByRole('button', { name: 'Execute Dispute Resolution' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('RESOLVED_REFUND_PARTIAL');

    // Run Reconciliation Check -> confirm MATCHED & 0 paise discrepancy
    await page.getByRole('button', { name: 'Run Reconciliation Check' }).click();
    await expect(page.locator('.alert-box.success')).toContainText(/MATCHED.*0 paise/);

    // 2. Suspend disposable user via Users Tab -> verify 403 ACCOUNT_SUSPENDED lockout -> Reactivate cleanly
    await page.getByRole('button', { name: /Users \(/ }).click();
    const userRow = page.getByTestId(`admin-user-row-${uniqueEmail}`);
    await expect(userRow).toBeVisible();
    await userRow.locator('input[placeholder="Suspension reason..."]').fill('E2E suspension verification');
    await userRow.getByRole('button', { name: 'Suspend' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('User suspended');
    await expect(userRow).toContainText('SUSPENDED');

    // Verify API rejects login of suspended account with 403 ACCOUNT_SUSPENDED
    const suspendedLogin = await page.request.post('http://127.0.0.1:3001/api/auth/login', {
      data: { email: uniqueEmail, password: 'password123' },
    });
    expect(suspendedLogin.status()).toBe(403);
    const suspBody = await suspendedLogin.json();
    expect(suspBody.code).toBe('ACCOUNT_SUSPENDED');

    // Reactivate cleanly
    await userRow.getByRole('button', { name: 'Reactivate' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('User account reactivated');
    await expect(userRow).toContainText('ACTIVE');

    await logout(page);
    assertClean();
  });
});
