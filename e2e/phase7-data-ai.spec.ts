import { test, expect, Page } from '@playwright/test';

const SAMPLE_TOMATO_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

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

test.describe.serial('Phase 7: Data Analytics, AI Vision, Statistical Forecasting, Ranking, Grounded Assistant & Evaluations E2E', () => {
  test('Suite P7-1 — Farmer Recommendations, Vision Quality Upload/Fallback, Statistical Price/Demand Models & Grounded Chat', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    await loginAs(page, 'farmer@demo.com', 'FARMER');

    // 1. Personalised Recommendations visible on Farmer Dashboard
    const recoStrip = page.getByTestId('recommendations-strip');
    await expect(recoStrip).toBeVisible();
    await expect(recoStrip).toContainText('TAILORED FOR FARMER');

    // 2. Real Vision Quality Upload & Honest Fallback Disclosure + History Persistence
    await page.locator('aside.sidebar nav button', { hasText: 'Quality Check' }).click();
    await expect(page).toHaveURL(/\/quality$/);
    await page.selectOption('#quality-crop-hint', 'Tomato');
    await page.setInputFiles('#quality-file-input', {
      name: 'fresh-tomato.png',
      mimeType: 'image/png',
      buffer: SAMPLE_TOMATO_PNG,
    });
    await page.getByRole('button', { name: 'Analyze Produce' }).click();
    const reportCard = page.getByTestId('quality-report-card');
    await expect(reportCard).toBeVisible();
    await expect(reportCard).toContainText('Tomato');
    await expect(reportCard).toContainText('FALLBACK SIMULATION');
    await expect(page.locator('table.table tbody')).toContainText('sharp-heuristic-v1');

    // 3. Price Intelligence: Statistical Model on seeded DB history vs Fallback on unseen crop
    await page.locator('aside.sidebar nav button', { hasText: 'Price Intelligence' }).click();
    await expect(page).toHaveURL(/\/price$/);
    await expect(page.getByTestId('price-mode-badge')).toContainText('STATISTICAL MODEL');
    await expect(page.getByTestId('price-recommendation-heading')).toContainText(/RECOMMENDATION:/);

    await page.selectOption('#price-crop-select', 'Mango');
    await expect(page.getByTestId('price-mode-badge')).toContainText('STATISTICAL MODEL');

    await page.selectOption('#price-crop-select', 'UnseenExoticCrop');
    await expect(page.getByTestId('price-mode-badge')).toContainText('FALLBACK SIMULATION');

    // 4. Demand Forecast: Statistical OLS + Seasonality curve & Supply Gap
    await page.locator('aside.sidebar nav button', { hasText: 'AI Forecast' }).click();
    await expect(page).toHaveURL(/\/forecast$/);
    await expect(page.getByTestId('forecast-mode-badge')).toContainText('STATISTICAL MODEL');
    await expect(page.locator('text=Est. Corridor Supply Gap:')).toBeVisible();

    // 5. Grounded Context Chat Assistant
    await page.getByLabel('Ask Farmer Connect Assistant').fill('My active orders');
    await page.locator('.chatbody').getByRole('button', { name: 'Send' }).click();
    await expect(page.locator('.chatbody')).toContainText(/orders|Escrow/i);

    await logout(page);
    assertClean();
  });

  test('Suite P7-2 — Traveller Multi-Factor Corridor Ranking Score, Tags & Sort Switcher', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    await loginAs(page, 'traveller@demo.com', 'TRAVELLER');
    await page.locator('aside.sidebar nav button', { hasText: 'My Trips & Route Search' }).click();
    await expect(page).toHaveURL(/\/trips$/);

    // Ensure at least one NH275 trip exists
    await page.getByRole('button', { name: 'Fill NH275 Preset' }).click();
    await page.getByRole('button', { name: 'Create Trip & Search Corridor' }).click();
    await expect(page.getByTestId('corridor-ranking-score').first()).toBeVisible();

    await page.selectOption('#corridor-sort-select', 'price_asc');
    await expect(page.getByTestId('corridor-ranking-score').first()).toContainText('Score ');

    await logout(page);
    assertClean();
  });

  test('Suite P7-3 — Admin Event Funnels, AI Accuracy Evaluation Gate (All 5 Models PASS) & Warehouse NDJSON Export', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    await loginAs(page, 'admin@demo.com', 'ADMIN');
    await page.locator('aside.sidebar nav button', { hasText: 'AI & Data Analytics' }).click();
    await expect(page).toHaveURL(/\/admin\/analytics$/);

    await expect(page.getByTestId('supply-funnel-panel')).toContainText('Account Signups');
    await expect(page.getByTestId('demand-funnel-panel')).toContainText('Trips Planned');

    // Run AI Model Evaluation across all 5 features
    await page.click('#admin-ai-evaluate-btn');
    await expect(page.locator('.alert-box.success')).toContainText('all 5/5 models passed');

    const evalPanel = page.getByTestId('ai-evaluations-panel');
    for (const feat of ['PRICE_GUIDANCE', 'DEMAND_FORECAST', 'MATCH_RANKING', 'QUALITY_VISION', 'CHAT_ASSISTANT']) {
      await expect(evalPanel).toContainText(feat);
    }

    // Export PII-scrubbed BigQuery-ready NDJSON stream
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#wh-export-btn'),
    ]);
    expect(dl.suggestedFilename()).toBe('farmer-connect-events.ndjson');
    await expect(page.locator('.alert-box.success')).toContainText('Warehouse NDJSON export');

    await logout(page);
    assertClean();
  });
});
