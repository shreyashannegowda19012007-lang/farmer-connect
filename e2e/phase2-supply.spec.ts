import { test, expect, Page } from '@playwright/test';

// Valid 1x1 green PNG binary for E2E uploads
const PNG_1X1_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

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

test.describe.serial('Phase 2: Supply Side Onboarding, Rich Produce, Photos, FPO & i18n E2E', () => {
  const ts = Date.now();
  const kycEmail = `phase2-kyc-${ts}@test.com`;

  test('Suite P2-1 — Multilingual EN -> HI -> KN -> EN Switcher & Voice Guide', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    await loginAs(page, 'farmer@demo.com', 'FARMER');

    const langSelect = page.getByLabel('Language', { exact: true });
    await langSelect.selectOption('hi');
    await expect(page.locator('nav')).toContainText('मेरी उपज');

    await langSelect.selectOption('kn');
    await expect(page.locator('nav')).toContainText('ನನ್ನ ಬೆಳೆಗಳು');
    await page.getByRole('button', { name: 'ಪರಿಶೀಲನೆ ಮತ್ತು KYC' }).click();
    await page.getByRole('button', { name: 'ಧ್ವನಿ ಮಾರ್ಗದರ್ಶಿ' }).first().click();

    await langSelect.selectOption('en');
    await expect(page.locator('nav')).toContainText('My Produce');

    await logout(page);
    assertClean();
  });

  test('Suite P2-2 — Farmer 4-Step KYC Onboarding -> Admin Private Preview & Reject -> Resubmit -> Approve', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    // Register a fresh UNVERIFIED Farmer via UI
    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Create Account' }).click();
    await page.fill('#auth-reg-name', 'Lakshmi Devi');
    await page.fill('#auth-reg-email', kycEmail);
    await page.fill('#auth-reg-password', 'password123');
    await page.selectOption('#auth-reg-role', 'FARMER');
    await page.fill('#auth-reg-location', 'Pandavapura');
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('header.topbar h1')).toContainText('FARMER Dashboard');

    // Open Verification & KYC route
    await page.locator('aside.sidebar nav button', { hasText: 'Verification & KYC' }).click();
    await expect(page.locator('header.topbar h1')).toHaveText('Verification & KYC');

    // Test Voice Guide click executes with 0 console/page errors
    await page.getByRole('button', { name: 'Voice Guide' }).first().click();

    // Step 2: Profile & Payout
    await page.fill('#onb-village', 'Pandavapura');
    await page.fill('#onb-district', 'Mandya');
    await page.fill('#onb-state', 'Karnataka');
    await page.fill('#onb-pincode', '571434');
    await page.fill('#onb-upi', 'lakshmi@okicici');
    await page.fill('#onb-bank', '987654321098');
    await page.fill('#onb-ifsc', 'ICIC0004321');
    await page.getByRole('button', { name: 'Save Profile & Payout' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Farmer profile & payout details saved');

    // Step 3: Map Farm Plot
    await page.fill('#onb-farmName', 'Cauvery Channel Plot');
    await page.fill('#onb-farmAddr', 'Pandavapura Hobli');
    await page.getByRole('button', { name: 'Save Farm Plot' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Farm plot mapped');

    // Step 4: Upload 1 Identity Doc + 1 Supporting Doc to Private Bucket
    await page.selectOption('#onb-docType', 'AADHAAR_FRONT');
    await page.setInputFiles('#onb-docFile', {
      name: 'aadhaar.png',
      mimeType: 'image/png',
      buffer: PNG_1X1_BUFFER,
    });
    await page.getByRole('button', { name: 'Upload Private KYC Document' }).click();
    await expect(page.locator('table.table tbody')).toContainText('AADHAAR_FRONT');

    await page.selectOption('#onb-docType', 'BANK_PASSBOOK');
    await page.setInputFiles('#onb-docFile', {
      name: 'passbook.png',
      mimeType: 'image/png',
      buffer: PNG_1X1_BUFFER,
    });
    await page.getByRole('button', { name: 'Upload Private KYC Document' }).click();
    await expect(page.locator('table.table tbody')).toContainText('BANK_PASSBOOK');

    // Submit KYC
    await page.getByRole('button', { name: 'Submit KYC for Admin Review' }).click();
    await expect(page.getByText('Status: PENDING')).toBeVisible();
    await logout(page);

    // Admin reviews queue, inspects 5-min signed URL, then rejects
    await loginAs(page, 'admin@demo.com', 'ADMIN');
    await page.locator('aside.sidebar nav button', { hasText: 'Farmer KYC Queue' }).click();
    await expect(page.locator('h4', { hasText: 'Lakshmi Devi' })).toBeVisible();

    // Inspect Aadhaar doc via signed URL preview modal
    const lakshmiCard = page.locator('.kyc-farmer-card', { hasText: 'Lakshmi Devi' }).first();
    await lakshmiCard.getByRole('button', { name: /AADHAAR_FRONT/ }).click();
    await expect(page.locator('#kyc-preview-title')).toContainText('Lakshmi Devi');
    await page.getByRole('button', { name: 'Close document preview' }).click();

    // Reject with reason
    await lakshmiCard.getByRole('button', { name: 'Reject with Reason' }).click();
    await page.fill('#kyc-reject-reason', 'Aadhaar border cropped slightly');
    await page.getByRole('button', { name: 'Confirm Rejection' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('KYC rejected');
    await logout(page);

    // Farmer sees rejection reason & resubmits
    await loginAs(page, kycEmail, 'FARMER');
    await page.locator('aside.sidebar nav button', { hasText: 'Verification & KYC' }).click();
    await expect(page.getByText('Aadhaar border cropped slightly')).toBeVisible();
    await page.getByRole('button', { name: 'Submit KYC for Admin Review' }).click();
    await expect(page.getByText('Status: PENDING')).toBeVisible();
    await logout(page);

    // Admin approves
    await loginAs(page, 'admin@demo.com', 'ADMIN');
    await page.locator('aside.sidebar nav button', { hasText: 'Farmer KYC Queue' }).click();
    const approveCard = page.locator('.kyc-farmer-card', { hasText: 'Lakshmi Devi' }).first();
    await approveCard.getByRole('button', { name: 'Approve Farmer' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('VERIFIED');
    await page.getByRole('button', { name: 'VERIFIED', exact: true }).click();
    await expect(page.locator('h4', { hasText: 'Lakshmi Devi' })).toBeVisible();
    await logout(page);

    assertClean();
  });

  test('Suite P2-3 — Rich Produce + WebP Photo Upload, Buyer Tier/Verified Filter & Min Order Qty', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    // Login as our freshly verified farmer (Lakshmi Devi) to keep farmer@demo.com clean for Suite 2
    await loginAs(page, kycEmail, 'FARMER');
    await page.locator('aside.sidebar nav button', { hasText: 'My Produce' }).click();

    await page.selectOption('#prod-crop', 'Banana');
    await page.fill('#prod-qty', '40');
    await page.selectOption('#prod-unit', 'CRATE');
    await page.selectOption('#prod-tier', 'RETAIL_SMALL');
    await page.fill('#prod-price', '420');
    await page.fill('#prod-min-order', '5');
    await page.fill('#prod-max-order', '15');
    await page.fill('#prod-pickup-name', 'Mandya APMC Gate 2');
    await page.fill('#prod-pickup-inst', '6 AM - 11 AM pickup');
    await page.setInputFiles('#prod-photos', {
      name: 'banana-crate.png',
      mimeType: 'image/png',
      buffer: PNG_1X1_BUFFER,
    });
    await page.getByRole('button', { name: 'List Produce' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Produce listing added successfully');

    const row = page.locator('tbody tr', { hasText: 'Banana' }).first();
    await expect(row).toContainText('40 crate');
    await expect(row).toContainText('1/5');
    await logout(page);

    // Buyer filters Verified Farmers + Retail Small + CRATE and orders respecting minOrderQty
    await loginAs(page, 'buyer@demo.com', 'BUYER');
    await page.locator('aside.sidebar nav button', { hasText: 'Find Produce' }).click();
    await page.getByLabel('Filter by selling tier').selectOption('RETAIL_SMALL');
    await page.getByLabel('Filter by unit').selectOption('CRATE');
    await page.getByLabel('Verified Farmers Only').check();

    const bananaCard = page.locator('.produce-card', { hasText: 'Banana' }).first();
    await expect(bananaCard).toContainText('Verified');
    await expect(bananaCard).toContainText('Pickup: Mandya APMC Gate 2');

    await bananaCard.getByRole('button', { name: 'Order Produce' }).click();
    const modal = page.locator('.modal-box');
    await expect(modal).toContainText('Min: 5 crate');
    // Setting below min shows validation hint & disables submit
    await modal.locator('input[type="number"]').fill('2');
    await expect(modal.getByRole('button', { name: 'Confirm Order' })).toBeDisabled();
    // Setting valid quantity inside bounds enables & places order
    await modal.locator('input[type="number"]').fill('6');
    await expect(modal.getByRole('button', { name: 'Confirm Order' })).toBeEnabled();
    await modal.getByRole('button', { name: 'Confirm Order' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Order placed successfully');
    await logout(page);

    assertClean();
  });

  test('Suite P2-4 — FPO Sub-Account Onboarding & Delegated Listing Flow', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    await loginAs(page, 'fpo@demo.com', 'FPO');
    await page.locator('aside.sidebar nav button', { hasText: 'FPO Members & Payouts' }).click();
    await expect(page.getByText('SIMULATION NOTICE:')).toBeVisible();

    const uniquePhone = `+919${String(Date.now()).slice(-9)}`;
    await page.fill('#fpo-member-name', 'E2E Member Shivanna');
    await page.fill('#fpo-member-phone', uniquePhone);
    await page.fill('#fpo-member-loc', 'Maddur');
    await page.getByRole('button', { name: 'Add Member Farmer' }).click();
    await expect(page.locator('.alert-box.success')).toContainText('Member farmer linked');
    await expect(page.locator('tbody', { hasText: 'E2E Member Shivanna' })).toBeVisible();

    // Publish delegated listing for E2E Member Shivanna
    await page.locator('aside.sidebar nav button', { hasText: 'My Produce' }).click();
    await page.locator('#prod-delegated-farmer option', { hasText: 'E2E Member Shivanna' }).waitFor({ state: 'attached' });
    const memberOptValue = await page
      .locator('#prod-delegated-farmer option', { hasText: 'E2E Member Shivanna' })
      .getAttribute('value');
    expect(memberOptValue).toBeTruthy();

    await page.selectOption('#prod-delegated-farmer', memberOptValue!);
    await page.selectOption('#prod-crop', 'Ragi');
    await page.fill('#prod-qty', '80');
    await page.selectOption('#prod-unit', 'QUINTAL');
    await page.fill('#prod-price', '3100');
    await page.getByRole('button', { name: 'List Produce' }).click();
    await expect(page.locator('tbody tr', { hasText: 'Ragi' }).first()).toContainText('Member: E2E Member Shivanna');
    await logout(page);

    assertClean();
  });
});
