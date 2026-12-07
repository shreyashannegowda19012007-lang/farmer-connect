import { test, expect, Page } from '@playwright/test';

const API_URL = 'http://127.0.0.1:3001/api';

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
      // Ignore browser-logged 400/401/403 console lines ONLY when the caller explicitly marks the HTTP status expected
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

async function loginAs(page: Page, email: string, expectedH1: string) {
  await page.goto('/login', { waitUntil: 'networkidle' });
  await page.fill('#auth-login-email', email);
  await page.fill('#auth-login-password', 'password123');
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('header.topbar h1')).toHaveText(expectedH1);
}

async function logout(page: Page) {
  await page.getByRole('button', { name: 'Logout' }).click();
  await expect(page.getByText('From Farm Demand to Smart Delivery.')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
}

test.describe.serial('Farmer Connect Specification E2E Verification Suites', () => {
  test('Suite 1 — Landing, Auth, Registration, RBAC & Router Guards (C-1, C-2, N-5)', async ({ page }) => {
    let expectedStatus: number | null = null;
    const assertClean = await attachErrorListeners(page, status => expectedStatus !== null && status === expectedStatus);

    // 1. Mobile viewport landing check + simulation disclaimer
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByText('PROTOTYPE & SIMULATION DATA')).toBeVisible();
    const signInBtn = page.getByRole('button', { name: 'Sign In / Register' });
    await expect(signInBtn).toBeVisible();
    const signInBox = await signInBtn.boundingBox();
    expect(signInBox).not.toBeNull();
    expect(signInBox!.x + signInBox!.width).toBeLessThanOrEqual(390);
    await page.setViewportSize({ width: 1280, height: 800 });

    // 2. Protected routes redirect unauthenticated users cleanly to /login
    for (const protectedPath of ['/dashboard', '/produce', '/orders', '/escrow']) {
      await page.goto(protectedPath, { waitUntil: 'networkidle' });
      await expect(page).toHaveURL(/\/login$/);
    }

    // 3. Empty login & invalid credentials inline errors (no crash)
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('.alert-box.error')).toContainText('Please enter a valid email address and password.');

    expectedStatus = 401;
    await page.fill('#auth-login-email', 'farmer@demo.com');
    await page.fill('#auth-login-password', 'wrongpassword');
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('.alert-box.error')).toContainText('Invalid credentials');
    expectedStatus = null;

    // 4. Registration: ADMIN absent from UI, rejected by API (400), duplicate email rejected, FARMER/FPO/BUYER succeed
    const roleOptions = await page.locator('#auth-reg-role option').allInnerTexts().catch(() => []);
    expect(roleOptions).toHaveLength(0); // On login tab initially
    await page.getByRole('button', { name: 'Create Account' }).click();
    const regRoleValues = await page.locator('#auth-reg-role option').evaluateAll(opts => opts.map(o => (o as HTMLOptionElement).value));
    expect(regRoleValues).toEqual(['FARMER', 'BUYER', 'FPO']);

    const apiAdminReg = await page.request.post(`${API_URL}/auth/register`, {
      data: { email: `admin-block-${Date.now()}@test.com`, password: 'password123', name: 'Blocked Admin', role: 'ADMIN' },
    });
    expect(apiAdminReg.status()).toBe(400);

    // Duplicate registration inline error
    expectedStatus = 400;
    await page.fill('#auth-reg-name', 'Duplicate Farmer');
    await page.selectOption('#auth-reg-role', 'FARMER');
    await page.fill('#auth-reg-location', 'Kolar');
    await page.fill('#auth-reg-email', 'farmer@demo.com');
    await page.fill('#auth-reg-password', 'password123');
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('.alert-box.error')).toContainText('Registration failed');
    expectedStatus = null;

    // Register FARMER, FPO, BUYER and verify auto-login + location persistence + deep-link reload + Back/Forward
    const ts = Date.now();
    for (const [roleVal, emailPrefix, loc] of [
      ['FARMER', 'e2e-farmer', 'Tumakuru'],
      ['FPO', 'e2e-fpo', 'Mandya'],
      ['BUYER', 'e2e-buyer', 'Bengaluru'],
    ] as const) {
      await page.goto('/login', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Create Account' }).click();
      await page.fill('#auth-reg-name', `Test ${roleVal}`);
      await page.selectOption('#auth-reg-role', roleVal);
      await page.fill('#auth-reg-location', loc);
      await page.fill('#auth-reg-email', `${emailPrefix}-${ts}@test.com`);
      await page.fill('#auth-reg-password', 'password123');
      await page.locator('form button[type="submit"]').click();
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.locator('header.topbar h1')).toHaveText(`${roleVal} Dashboard`);

      const token = await page.evaluate(() => localStorage.getItem('token'));
      const meRes = await page.request.get(`${API_URL}/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const meJson = await meRes.json();
      expect(meJson.data.user.location).toBe(loc);

      if (roleVal === 'BUYER') {
        // Role guard: BUYER visiting /produce or /escrow redirects cleanly to /dashboard
        await page.goto('/produce', { waitUntil: 'networkidle' });
        await expect(page).toHaveURL(/\/dashboard$/);
        await page.goto('/escrow', { waitUntil: 'networkidle' });
        await expect(page).toHaveURL(/\/dashboard$/);

        // Deep-link navigation, reload persistence, and Back/Forward
        await page.locator('aside.sidebar nav button', { hasText: 'Requirements & Matches' }).click();
        await expect(page).toHaveURL(/\/matches$/);
        await page.reload({ waitUntil: 'networkidle' });
        await expect(page).toHaveURL(/\/matches$/);
        await expect(page.locator('header.topbar h1')).toHaveText('Requirements & Matches');

        await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();
        await expect(page).toHaveURL(/\/orders$/);
        await page.goBack();
        await expect(page).toHaveURL(/\/matches$/);
        await page.goForward();
        await expect(page).toHaveURL(/\/orders$/);
      }

      await logout(page);
    }

    // 5. Expired/corrupt JWT redirects cleanly to /login with notice on reload
    expectedStatus = 401;
    await page.context().clearCookies();
    await page.evaluate(() => {
      localStorage.setItem('token', 'corrupted.jwt.token');
      localStorage.removeItem('refreshToken');
    });
    await page.goto('/orders', { waitUntil: 'networkidle' });
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.locator('.alert-box.error')).toContainText('session expired');
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
    expectedStatus = null;

    assertClean();
  });

  test('Suite 2 — Farmer & FPO Supply Workflow, Filtering, Modals & AI Disclosures (C-3, C-12, C-13, C-14)', async ({ page }) => {
    let expectedStatus: number | null = null;
    const assertClean = await attachErrorListeners(page, status => expectedStatus !== null && status === expectedStatus);

    await loginAs(page, 'farmer@demo.com', 'FARMER Dashboard');
    await expect(page.getByText('Active Produce Listings')).toBeVisible();
    await expect(page.getByText('AI Supply Intelligence (Simulation)')).toBeVisible();

    await page.locator('aside.sidebar nav button', { hasText: 'My Produce' }).click();
    await expect(page).toHaveURL(/\/produce$/);

    // Create Carrot, Onion, and temporary Cabbage listings
    await page.selectOption('select[name="crop"]', 'Carrot');
    await page.fill('input[name="qty"]', '120');
    await page.fill('input[name="harvest"]', '2026-12-20');
    await page.fill('input[name="loc"]', 'Mysuru');
    await page.selectOption('select[name="qual"]', 'Grade A');
    await page.fill('input[name="price"]', '45');
    await page.getByRole('button', { name: 'List Produce' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Produce listing added successfully!');

    await page.selectOption('select[name="crop"]', 'Onion');
    await page.fill('input[name="qty"]', '80');
    await page.fill('input[name="harvest"]', '2026-12-25');
    await page.fill('input[name="loc"]', 'Kolar');
    await page.selectOption('select[name="qual"]', 'Grade B');
    await page.fill('input[name="price"]', '25');
    await page.getByRole('button', { name: 'List Produce' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Produce listing added successfully!');

    await page.selectOption('select[name="crop"]', 'Cabbage');
    await page.fill('input[name="qty"]', '50');
    await page.fill('input[name="harvest"]', '2026-12-28');
    await page.fill('input[name="loc"]', 'Hassan');
    await page.selectOption('select[name="qual"]', 'Grade B');
    await page.fill('input[name="price"]', '20');
    await page.getByRole('button', { name: 'List Produce' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Produce listing added successfully!');

    // Filter My Produce by crop, location, grade, minQty, maxPrice, harvestDate + Reset
    await page.getByLabel('Filter my produce by crop').fill('Carrot');
    await expect(page.locator('table.table tbody tr')).toHaveCount(1);
    await expect(page.locator('table.table tbody tr').first()).toContainText('Carrot');
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(page.locator('table.table tbody tr')).toHaveCount(4);

    await page.getByLabel('Filter my produce by location').fill('Kolar');
    await expect(page.locator('table.table tbody tr')).toHaveCount(1);
    await expect(page.locator('table.table tbody tr').first()).toContainText('Onion');
    await page.getByRole('button', { name: 'Reset' }).click();

    await page.getByLabel('Filter my produce by grade').selectOption('Grade B');
    await expect(page.locator('table.table tbody tr')).toHaveCount(2);
    await page.getByLabel('Filter my produce by min quantity').fill('70');
    await expect(page.locator('table.table tbody tr')).toHaveCount(1);
    await page.getByLabel('Filter my produce by max price').fill('30');
    await page.getByLabel('Filter my produce by harvest date').fill('2026-12-25');
    await expect(page.locator('table.table tbody tr')).toHaveCount(1);
    await expect(page.locator('table.table tbody tr').first()).toContainText('Onion');
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(page.locator('table.table tbody tr')).toHaveCount(4);

    // Edit Carrot via EditProduceModal and verify persistence after reload
    const carrotRow = page.locator('table.table tbody tr', { hasText: 'Carrot' });
    await carrotRow.getByRole('button', { name: 'Edit' }).click();
    const editModal = page.locator('.modal-box');
    await editModal.locator('input[type="number"]').nth(0).fill('150');
    await editModal.locator('input[type="number"]').nth(1).fill('48');
    await editModal.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Produce updated successfully!');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('table.table tbody tr', { hasText: 'Carrot' })).toContainText('150 kg');
    await expect(page.locator('table.table tbody tr', { hasText: 'Carrot' })).toContainText('₹48/kg');

    // ConfirmModal Cancel then Confirm Delete on unused Cabbage listing
    const cabbageRow = page.locator('table.table tbody tr', { hasText: 'Cabbage' });
    await cabbageRow.getByRole('button', { name: 'Delete Cabbage listing' }).click();
    await page.locator('.modal-box').getByRole('button', { name: 'Cancel' }).click();
    await expect(cabbageRow).toBeVisible();

    await cabbageRow.getByRole('button', { name: 'Delete Cabbage listing' }).click();
    await page.locator('.modal-box').getByRole('button', { name: 'Delete Listing' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Produce listing deleted.');
    await expect(page.locator('table.table tbody tr', { hasText: 'Cabbage' })).toHaveCount(0);

    // Blocked Delete and Blocked SOLD status on seeded Tomato (has active CONFIRMED order)
    expectedStatus = 400;
    const tomatoRow = page.locator('table.table tbody tr', { hasText: 'Tomato' });
    await tomatoRow.getByRole('button', { name: 'Delete Tomato listing' }).click();
    await page.locator('.modal-box').getByRole('button', { name: 'Delete Listing' }).click();
    await expect(page.locator('.alert-box.error')).toContainText('Cannot delete produce with existing orders');

    await tomatoRow.getByRole('button', { name: 'Edit' }).click();
    await page.locator('.modal-box select').selectOption('SOLD');
    await page.locator('.modal-box').getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.locator('.alert-box.error')).toContainText('Cannot mark produce as SOLD while active orders are pending');
    await page.locator('.modal-box').getByRole('button', { name: 'Cancel' }).click();
    expectedStatus = null;

    // QualityView: empty error -> upload real PNG -> analyze -> clear file resets state
    await page.locator('aside.sidebar nav button', { hasText: 'Quality Check' }).click();
    await expect(page).toHaveURL(/\/quality$/);
    await expect(page.getByText('IMAGE ANALYSIS FALLBACK · SIMULATED AI')).toBeVisible();
    await page.getByRole('button', { name: 'Analyze Produce' }).click();
    await expect(page.locator('.alert-box.error')).toContainText('Please choose an image file first.');
    await page.setInputFiles('#quality-file-input', {
      name: 'tomato-sample.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64'
      ),
    });
    await page.getByRole('button', { name: 'Analyze Produce' }).click();
    await expect(page.getByTestId('quality-report-card')).toContainText('AI VISION REPORT (FALLBACK SIMULATION)');
    await page.getByRole('button', { name: 'Clear File' }).click();
    await expect(page.getByTestId('quality-report-card')).toHaveCount(0);

    // PriceView & ForecastView live statistical model badges + Grounded ChatAssistant
    await page.locator('aside.sidebar nav button', { hasText: 'Price Intelligence' }).click();
    await expect(page.getByTestId('price-mode-badge')).toContainText('STATISTICAL MODEL');
    await expect(page.getByTestId('price-rec-eyebrow')).toContainText('Statistical Price Guidance');

    await page.locator('aside.sidebar nav button', { hasText: 'AI Forecast' }).click();
    await expect(page.getByTestId('forecast-mode-badge')).toContainText('STATISTICAL MODEL');

    await page.getByLabel('Ask Farmer Connect Assistant').fill('escrow settlement');
    await page.locator('.chatbody').getByRole('button', { name: 'Send' }).click();
    await expect(page.locator('.chatbody')).toContainText(/Escrow|orders/i);
    await logout(page);

    // FPO login + views + Potato listing creation
    await loginAs(page, 'fpo@demo.com', 'FPO Dashboard');
    for (const navLabel of ['My Produce', 'Market Demand (Matches)', 'Orders & Tracking', 'AI Forecast', 'Price Intelligence', 'Quality Check']) {
      await expect(page.locator('aside.sidebar nav button', { hasText: navLabel })).toBeVisible();
    }
    await page.locator('aside.sidebar nav button', { hasText: 'My Produce' }).click();
    await page.selectOption('select[name="crop"]', 'Potato');
    await page.fill('input[name="qty"]', '200');
    await page.fill('input[name="harvest"]', '2026-12-22');
    await page.fill('input[name="loc"]', 'Hubballi');
    await page.selectOption('select[name="qual"]', 'Grade A');
    await page.fill('input[name="price"]', '32');
    await page.getByRole('button', { name: 'List Produce' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Produce listing added successfully!');
    await logout(page);

    assertClean();
  });

  test('Suite 3 — Buyer Filtering, Direct Order SOLD Depletion, Match Acceptance & Isolation (C-3, C-4, C-5, C-6)', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    await loginAs(page, 'buyer@demo.com', 'BUYER Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'Find Produce' }).click();
    await expect(page).toHaveURL(/\/find-produce$/);

    // Filter FindProduceView by all 6 parameters + API query check
    await page.getByLabel('Filter by crop').fill('Onion');
    await page.getByLabel('Filter by location').fill('Kolar');
    await page.getByLabel('Filter by grade').selectOption('Grade B');
    await page.getByLabel('Filter by minimum quantity').fill('50');
    await page.getByLabel('Filter by maximum price').fill('30');
    await page.getByLabel('Filter by harvest date').fill('2026-12-25');
    await expect(page.locator('.produce-card')).toHaveCount(1);
    await expect(page.locator('.produce-card').first()).toContainText('Onion');
    await page.getByRole('button', { name: 'Reset Filters' }).click();
    await expect(page.locator('.produce-card', { hasText: 'Potato' })).toBeVisible();

    // Direct Order partial + exact depletion -> Potato becomes SOLD & disappears
    const potatoCard = page.locator('.produce-card', { hasText: 'Potato' });
    await potatoCard.getByRole('button', { name: 'Order Produce' }).click();
    await page.locator('.modal-box input[type="number"]').fill('100');
    await page.locator('.modal-box').getByRole('button', { name: 'Confirm Order' }).click();
    await expect(page).toHaveURL(/\/orders$/);

    await page.locator('aside.sidebar nav button', { hasText: 'Find Produce' }).click();
    await expect(page.locator('.produce-card', { hasText: 'Potato' })).toContainText('100 kg');
    await page.locator('.produce-card', { hasText: 'Potato' }).getByRole('button', { name: 'Order Produce' }).click();
    await page.locator('.modal-box input[type="number"]').fill('100');
    await page.locator('.modal-box').getByRole('button', { name: 'Confirm Order' }).click();
    await expect(page).toHaveURL(/\/orders$/);

    await page.locator('aside.sidebar nav button', { hasText: 'Find Produce' }).click();
    await expect(page.locator('.produce-card', { hasText: 'Potato' })).toHaveCount(0);

    // Post mixed-case / shorthand Requirement via API + Carrot Requirement via UI -> Accept Match -> FULFILLED
    const buyerToken = await page.evaluate(() => localStorage.getItem('token'));
    const apiReqRes = await page.request.post(`${API_URL}/requirements`, {
      headers: { Authorization: `Bearer ${buyerToken}` },
      data: { crop: 'carrot', quantity: 60, qualityGrade: 'A', deliveryLocation: 'Bengaluru Hub' },
    });
    expect(apiReqRes.status()).toBe(201);
    const createdReqId = (await apiReqRes.json()).data.requirement.id;

    await page.locator('aside.sidebar nav button', { hasText: 'Requirements & Matches' }).click();
    await expect(page).toHaveURL(/\/matches$/);
    await expect(page.getByText('MULTI-FACTOR RANKING ENGINE', { exact: true })).toBeVisible();

    await page.selectOption('select[name="crop"]', 'Carrot');
    await page.fill('input[name="qty"]', '40');
    await page.selectOption('select[name="qual"]', 'Grade A');
    await page.fill('input[name="deliv"]', 'Bengaluru Central Market');
    await page.getByRole('button', { name: 'Post Requirement' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Requirement posted!');

    const lowercaseMatchCard = page.locator('div', { hasText: 'Requirement: carrot (A) · 60 kg' }).first();
    await expect(lowercaseMatchCard).toBeVisible();
    await lowercaseMatchCard.getByRole('button', { name: 'Accept Match (60 kg)' }).click();
    await expect(page).toHaveURL(/\/orders$/);
    await expect(page.locator('.alert-box.success')).toContainText('Order placed successfully for 60 kg!');

    await page.locator('aside.sidebar nav button', { hasText: 'Requirements & Matches' }).click();
    const fulfilledRow = page.locator('table.table tbody tr', { hasText: 'FULFILLED' }).filter({ hasText: 'carrot' });
    await expect(fulfilledRow).toContainText('0 kg');
    await logout(page);

    // Second Buyer isolation check (UI & API)
    const buyer2Email = `e2e-iso-buyer-${Date.now()}@test.com`;
    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Create Account' }).click();
    await page.fill('#auth-reg-name', 'Isolated Buyer');
    await page.selectOption('#auth-reg-role', 'BUYER');
    await page.fill('#auth-reg-email', buyer2Email);
    await page.fill('#auth-reg-password', 'password123');
    await page.locator('form button[type="submit"]').click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.locator('aside.sidebar nav button', { hasText: 'Requirements & Matches' }).click();
    await expect(page.getByText('Requirement: carrot (A) · 60 kg')).toHaveCount(0);

    const b2Token = await page.evaluate(() => localStorage.getItem('token'));
    const b2ReqList = await page.request.get(`${API_URL}/requirements`, {
      headers: { Authorization: `Bearer ${b2Token}` },
    });
    expect((await b2ReqList.json()).data.requirements).toHaveLength(0);
    const b2ReqDetail = await page.request.get(`${API_URL}/requirements/${createdReqId}`, {
      headers: { Authorization: `Bearer ${b2Token}` },
    });
    expect(b2ReqDetail.status()).toBe(403);
    await logout(page);

    assertClean();
  });

  test('Suite 4 — Payment Failure/Retry, Paise-to-INR Escrow Lifecycle & All 3 Cancel Paths + Guardrails (C-7..C-11)', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    // 1. Payment failure -> locked simulation -> retry -> capture -> escrow lock
    await loginAs(page, 'buyer@demo.com', 'BUYER Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();
    const carrotOrderCard = page.locator('.card > div', { hasText: 'Carrot · 60 kg @ ₹48/kg' }).first();

    await carrotOrderCard.getByRole('button', { name: 'Initialize Payment Intent' }).click();
    await expect(carrotOrderCard).toContainText('Payment: PENDING');
    await expect(carrotOrderCard).toContainText('₹2,880.00');
    await expect(carrotOrderCard).toContainText('288000 paise');

    await carrotOrderCard.getByRole('button', { name: 'Simulate Bank Failure' }).click();
    await expect(carrotOrderCard).toContainText('Payment: FAILED');
    await expect(carrotOrderCard.getByRole('button', { name: 'Simulate Bank Success' })).toHaveCount(0);

    // Verify backend blocks simulating a FAILED payment
    const buyerToken = await page.evaluate(() => localStorage.getItem('token'));
    const buyerOrders = (await (await page.request.get(`${API_URL}/orders/mine`, { headers: { Authorization: `Bearer ${buyerToken}` } })).json()).data.orders;
    const carrot60Order = buyerOrders.find((o: any) => o.produce?.crop === 'Carrot' && o.agreedQuantity === 60 && o.status === 'PENDING');
    expect(carrot60Order).toBeTruthy();
    const failedPmt = (await (await page.request.get(`${API_URL}/orders/${carrot60Order.id}/payment`, { headers: { Authorization: `Bearer ${buyerToken}` } })).json()).data.payment;
    const reSimRes = await page.request.post(`${API_URL}/payments/${failedPmt.id}/simulate`, {
      headers: { Authorization: `Bearer ${buyerToken}` },
      data: { success: true },
    });
    expect(reSimRes.status()).toBe(400);

    // Retry payment via UI and succeed
    await carrotOrderCard.getByRole('button', { name: 'Retry Payment Intent' }).click();
    await expect(carrotOrderCard).toContainText('Payment: PENDING');
    await carrotOrderCard.getByRole('button', { name: 'Simulate Bank Success' }).click();
    await expect(carrotOrderCard).toContainText('Payment: CAPTURED');
    await carrotOrderCard.getByRole('button', { name: 'Lock Funds in Escrow' }).click();
    await expect(carrotOrderCard).toContainText('Ledger: ESCROW_LOCKED');

    // Role guardrail: Buyer cannot self-confirm or release escrow
    await expect(carrotOrderCard.getByRole('button', { name: 'Advance Fulfillment Step' })).toHaveCount(0);
    const buyerConfirmRes = await page.request.patch(`${API_URL}/orders/${carrot60Order.id}/status`, {
      headers: { Authorization: `Bearer ${buyerToken}` },
      data: { status: 'CONFIRMED' },
    });
    expect(buyerConfirmRes.status()).toBe(403);
    const capturedPmt = (await (await page.request.get(`${API_URL}/orders/${carrot60Order.id}/payment`, { headers: { Authorization: `Bearer ${buyerToken}` } })).json()).data.payment;
    const buyerReleaseRes = await page.request.post(`${API_URL}/escrow/release`, {
      headers: { Authorization: `Bearer ${buyerToken}` },
      data: { paymentId: capturedPmt.id, idempotencyKey: `buyer-rel-${Date.now()}` },
    });
    expect(buyerReleaseRes.status()).toBe(403);
    await logout(page);

    // 2. Farmer advances PENDING -> IN_TRANSIT; verify guardrails on PROCESSING cancel (Buyer 403), DELIVERED (Farmer 403), and IN_TRANSIT cancel (Farmer 403)
    await loginAs(page, 'farmer@demo.com', 'FARMER Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();
    const farmerCarrotCard = page.locator('.card > div', { hasText: 'Carrot · 60 kg @ ₹48/kg' }).first();
    for (const st of ['CONFIRMED', 'PROCESSING', 'PICKUP', 'IN_TRANSIT']) {
      await farmerCarrotCard.getByRole('button', { name: 'Advance Fulfillment Step' }).click();
      await expect(farmerCarrotCard).toContainText(st);
      if (st === 'PROCESSING') {
        const buyerLateCancel = await page.request.patch(`${API_URL}/orders/${carrot60Order.id}/status`, {
          headers: { Authorization: `Bearer ${buyerToken}` },
          data: { status: 'CANCELLED' },
        });
        expect(buyerLateCancel.status()).toBe(403);
      }
    }
    const farmerToken = await page.evaluate(() => localStorage.getItem('token'));
    expect((await page.request.patch(`${API_URL}/orders/${carrot60Order.id}/status`, {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: { status: 'DELIVERED' },
    })).status()).toBe(403);
    expect((await page.request.patch(`${API_URL}/orders/${carrot60Order.id}/status`, {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: { status: 'CANCELLED' },
    })).status()).toBe(403);
    await logout(page);

    // Verify Admin cannot release escrow BEFORE DELIVERED
    await loginAs(page, 'admin@demo.com', 'ADMIN Dashboard');
    const adminToken = await page.evaluate(() => localStorage.getItem('token'));
    expect((await page.request.post(`${API_URL}/escrow/release`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { paymentId: capturedPmt.id, idempotencyKey: `early-rel-${Date.now()}` },
    })).status()).toBe(400);
    await logout(page);

    // FPO confirms incoming Potato order to cover FPO fulfillment action in UI
    await loginAs(page, 'fpo@demo.com', 'FPO Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();
    const fpoOrderCard = page.locator('.card > div', { hasText: 'Potato · 100 kg' }).first();
    await fpoOrderCard.getByRole('button', { name: 'Advance Fulfillment Step' }).click();
    await expect(fpoOrderCard).toContainText('CONFIRMED');
    await logout(page);

    // 3. Buyer marks DELIVERED -> verify full chronological OrderEvent timeline -> Admin releases escrow
    await loginAs(page, 'buyer@demo.com', 'BUYER Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'Orders & Tracking' }).click();
    const buyerDeliverCard = page.locator('.card > div', { hasText: 'Carrot · 60 kg @ ₹48/kg' }).first();
    await buyerDeliverCard.getByRole('button', { name: 'Confirm Receipt (Delivered)' }).click();
    await expect(buyerDeliverCard).toContainText('DELIVERED');

    const evTexts = await buyerDeliverCard.locator('div', { hasText: 'Audit Timeline Events' }).last().locator('div').allInnerTexts();
    const joinedTimeline = evTexts.join(' | ');
    let lastPos = -1;
    for (const step of ['PENDING', 'CONFIRMED', 'PROCESSING', 'PICKUP', 'IN_TRANSIT', 'DELIVERED']) {
      const idx = joinedTimeline.indexOf(step, lastPos + 1);
      expect(idx).toBeGreaterThan(lastPos);
      lastPos = idx;
    }
    await logout(page);

    await loginAs(page, 'admin@demo.com', 'ADMIN Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'All Orders' }).click();
    const adminDeliverCard = page.locator('.card > div', { hasText: 'Carrot · 60 kg @ ₹48/kg' }).first();
    await expect(adminDeliverCard).toContainText('ELIGIBLE FOR RELEASE');
    await adminDeliverCard.getByRole('button', { name: 'Release Escrow to Supplier' }).click();
    await expect(adminDeliverCard).toContainText('Ledger: ESCROW_RELEASED');

    // Admin double release -> 400; Admin reopen DELIVERED -> 400
    expect((await page.request.post(`${API_URL}/escrow/release`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { paymentId: capturedPmt.id, idempotencyKey: `dup-rel-${Date.now()}` },
    })).status()).toBe(400);
    expect((await page.request.patch(`${API_URL}/orders/${carrot60Order.id}/status`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { status: 'CANCELLED' },
    })).status()).toBe(400);

    await page.locator('aside.sidebar nav button', { hasText: 'Escrow Ledger' }).click();
    await expect(page.locator('table.table tbody')).toContainText('ESCROW_LOCKED');
    await expect(page.locator('table.table tbody')).toContainText('ESCROW_RELEASED');
    await logout(page);

    // 4. All 3 Cancellation Paths (Unpaid PENDING, CAPTURED pre-escrow, ESCROW_LOCKED + Requirement restoration)
    await loginAs(page, 'buyer@demo.com', 'BUYER Dashboard');

    // Path A: Unpaid PENDING order (20 kg Carrot: 90 -> 70 -> 90)
    await page.locator('aside.sidebar nav button', { hasText: 'Find Produce' }).click();
    await expect(page.locator('.produce-card', { hasText: 'Carrot' })).toContainText('90 kg');
    await page.locator('.produce-card', { hasText: 'Carrot' }).getByRole('button', { name: 'Order Produce' }).click();
    await page.locator('.modal-box input[type="number"]').fill('20');
    await page.locator('.modal-box').getByRole('button', { name: 'Confirm Order' }).click();
    const cancelPendingCard = page.locator('.card > div', { hasText: 'Carrot · 20 kg @ ₹48/kg' }).first();
    await cancelPendingCard.getByRole('button', { name: 'Cancel Order' }).click();
    await page.locator('.modal-box').getByRole('button', { name: 'Cancel Order' }).click();
    await expect(cancelPendingCard).toContainText('CANCELLED');
    await page.locator('aside.sidebar nav button', { hasText: 'Find Produce' }).click();
    await expect(page.locator('.produce-card', { hasText: 'Carrot' })).toContainText('90 kg');

    // Path B: CAPTURED (pre-escrow) order -> REFUNDED + inventory restored
    await page.locator('.produce-card', { hasText: 'Carrot' }).getByRole('button', { name: 'Order Produce' }).click();
    await page.locator('.modal-box input[type="number"]').fill('25');
    await page.locator('.modal-box').getByRole('button', { name: 'Confirm Order' }).click();
    const cancelCapturedCard = page.locator('.card > div', { hasText: 'Carrot · 25 kg @ ₹48/kg' }).first();
    await cancelCapturedCard.getByRole('button', { name: 'Initialize Payment Intent' }).click();
    await expect(cancelCapturedCard).toContainText('Payment: PENDING');
    await cancelCapturedCard.getByRole('button', { name: 'Simulate Bank Success' }).click();
    await expect(cancelCapturedCard).toContainText('Payment: CAPTURED');
    await cancelCapturedCard.getByRole('button', { name: 'Cancel Order' }).click();
    await page.locator('.modal-box').getByRole('button', { name: 'Cancel Order' }).click();
    await expect(cancelCapturedCard).toContainText('CANCELLED');
    await expect(cancelCapturedCard).toContainText('Payment: REFUNDED');

    // Path C: ESCROW_LOCKED order linked to open 40 kg Carrot Requirement -> REFUNDED + ESCROW_CANCELLED + Requirement & Produce restored
    await page.locator('aside.sidebar nav button', { hasText: 'Requirements & Matches' }).click();
    const openCarrotMatch = page.locator('div', { hasText: 'Requirement: Carrot (Grade A) · 40 kg' }).first();
    await openCarrotMatch.getByRole('button', { name: 'Accept Match (40 kg)' }).click();
    await expect(page).toHaveURL(/\/orders$/);

    const cancelEscrowCard = page.locator('.card > div', { hasText: 'Carrot · 40 kg @ ₹48/kg' }).first();
    await cancelEscrowCard.getByRole('button', { name: 'Initialize Payment Intent' }).click();
    await expect(cancelEscrowCard).toContainText('Payment: PENDING');
    await cancelEscrowCard.getByRole('button', { name: 'Simulate Bank Success' }).click();
    await expect(cancelEscrowCard).toContainText('Payment: CAPTURED');
    await cancelEscrowCard.getByRole('button', { name: 'Lock Funds in Escrow' }).click();
    await expect(cancelEscrowCard).toContainText('Ledger: ESCROW_LOCKED');

    await cancelEscrowCard.getByRole('button', { name: 'Cancel Order' }).click();
    await page.locator('.modal-box').getByRole('button', { name: 'Cancel Order' }).click();
    await expect(cancelEscrowCard).toContainText('CANCELLED');
    await expect(cancelEscrowCard).toContainText('Payment: REFUNDED');
    await expect(cancelEscrowCard).toContainText('Ledger: ESCROW_CANCELLED');

    await page.locator('aside.sidebar nav button', { hasText: 'Find Produce' }).click();
    await expect(page.locator('.produce-card', { hasText: 'Carrot' })).toContainText('90 kg');
    await page.locator('aside.sidebar nav button', { hasText: 'Requirements & Matches' }).click();
    const restoredReqRow = page.locator('table.table tbody tr', { hasText: 'Carrot' }).filter({ hasText: 'OPEN' });
    await expect(restoredReqRow).toContainText('40 kg');
    await logout(page);

    assertClean();
  });

  test('Suite 5 — Admin Oversight, Disclosures, Keyboard Focus & Mobile Layout (C-2, C-11, C-15)', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    await loginAs(page, 'admin@demo.com', 'ADMIN Dashboard');
    await expect(page.getByText('PARTLY MOCK / SIMULATED ANALYTICS')).toBeVisible();
    await expect(page.getByText('Escrow Held Value')).toBeVisible();

    // Keyboard focus navigation on sidebar buttons (:focus-visible)
    const firstSideBtn = page.locator('aside.sidebar nav button').first();
    await firstSideBtn.focus();
    await page.keyboard.press('Tab');
    const focusedText = await page.evaluate(() => document.activeElement?.textContent?.trim());
    expect(focusedText).toBe('All Orders');
    const hasFocusVisible = await page.evaluate(() => document.activeElement?.matches(':focus-visible'));
    expect(hasFocusVisible).toBe(true);

    // Admin Orders, Matches, Escrow Ledger with mandatory disclosures
    await page.locator('aside.sidebar nav button', { hasText: 'All Orders' }).click();
    await expect(page.getByText('Manual order status progression')).toBeVisible();

    await page.locator('aside.sidebar nav button', { hasText: 'Matches' }).click();
    await expect(page.getByText('MULTI-FACTOR RANKING ENGINE', { exact: true })).toBeVisible();

    await page.locator('aside.sidebar nav button', { hasText: 'Escrow Ledger' }).click();
    await expect(page.getByText('SIMULATION ONLY · NO REAL FUNDS')).toBeVisible();
    await expect(page.locator('table.table tbody')).toContainText('ESCROW_CANCELLED');
    await expect(page.locator('table.table tbody')).toContainText('ESCROW_RELEASED');
    await logout(page);

    // Mobile viewport (390x844): verify chat assistant does not overlap primary buttons when scrolled
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAs(page, 'farmer@demo.com', 'FARMER Dashboard');
    await page.getByLabel('Open navigation menu').click();
    await page.locator('aside.sidebar nav button', { hasText: 'My Produce' }).click();
    const listBtn = page.getByRole('button', { name: 'List Produce' });
    await listBtn.scrollIntoViewIfNeeded();
    const btnBox = await listBtn.boundingBox();
    const chatBox = await page.locator('.chat').boundingBox();
    expect(btnBox).not.toBeNull();
    expect(chatBox).not.toBeNull();
    // Collapsed chat sits at bottom; scrolled List Produce button must be completely above chat top
    expect(btnBox!.y + btnBox!.height).toBeLessThanOrEqual(chatBox!.y);
    await listBtn.click();
    await expect(page.locator('.alert-box.success')).toContainText('Produce listing added successfully!');

    assertClean();
  });

  test('Suite 6 — Silent Token Refresh, Phone OTP UI & Infrastructure Readiness (Workstreams 3, 4, 6)', async ({ page }) => {
    let expectedStatus: number | null = null;
    const assertClean = await attachErrorListeners(page, status => expectedStatus !== null && status === expectedStatus);

    // 1. Verify /api/health/ready reports Postgres + PostGIS + Redis ready and /api/openapi.json serves OpenAPI 3.1
    const readyResp = await page.request.get(`${API_URL}/health/ready`);
    expect(readyResp.status()).toBe(200);
    const readyBody = await readyResp.json();
    expect(readyBody.checks.postgres.ok).toBe(true);
    expect(readyBody.checks.postgis.ok).toBe(true);
    expect(readyBody.checks.redis.ok).toBe(true);

    const specResp = await page.request.get(`${API_URL}/openapi.json`);
    expect(specResp.status()).toBe(200);
    expect((await specResp.json()).openapi).toBe('3.1.0');

    // 2. Verify Phone OTP UI flow renders sandbox label and sends OTP request cleanly
    const otpPhone = `+9196${String(Date.now()).slice(-8)}`;
    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Phone OTP' }).click();
    await expect(page.getByText('SANDBOX · MOCK OTP IN DEV/TEST')).toBeVisible();
    await page.fill('#auth-otp-phone', otpPhone);
    await page.getByRole('button', { name: 'Send 6-Digit OTP' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('OTP dispatched');

    // 3. Verify silent refresh on expired access JWT recovers session seamlessly without forcing logout
    await loginAs(page, 'farmer@demo.com', 'FARMER Dashboard');
    await page.locator('aside.sidebar nav button', { hasText: 'My Produce' }).click();
    // Replace access token with invalid/expired value while keeping valid refreshToken in localStorage + cookie
    expectedStatus = 401;
    await page.evaluate(() => localStorage.setItem('token', 'expired.access.token'));
    await page.getByRole('button', { name: 'List Produce' }).click();
    // Silent refresh should rotate token and let the produce POST succeed cleanly without redirecting to /login
    await expect(page.locator('.alert-box.success')).toContainText('Produce listing added successfully!');
    expectedStatus = null;
    await expect(page).toHaveURL(/\/produce$/);
    const refreshedAccess = await page.evaluate(() => localStorage.getItem('token'));
    expect(refreshedAccess).not.toBe('expired.access.token');

    await logout(page);
    assertClean();
  });
});
