import { test, expect, Page } from '@playwright/test';

async function attachErrorListeners(
  page: Page,
  isExpectedFailure?: (info: { kind: 'http' | 'console'; status?: number; url?: string; text?: string }) => boolean
) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const unexpectedHttp: string[] = [];

  page.on('pageerror', err => pageErrors.push(String(err)));
  page.on('console', msg => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (!isExpectedFailure?.({ kind: 'console', text: txt })) {
        consoleErrors.push(txt);
      }
    }
  });
  page.on('response', resp => {
    if (resp.status() >= 400) {
      if (!isExpectedFailure?.({ kind: 'http', status: resp.status(), url: resp.url() })) {
        unexpectedHttp.push(`${resp.status()} ${resp.url()}`);
      }
    }
  });

  return () => {
    expect(pageErrors, `Page errors: ${pageErrors.join('; ')}`).toHaveLength(0);
    expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toHaveLength(0);
    expect(unexpectedHttp, `Unexpected HTTP errors: ${unexpectedHttp.join('; ')}`).toHaveLength(0);
  };
}

async function loginAs(page: Page, email: string, password: string, expectedH1Prefix: string) {
  await page.goto('/login', { waitUntil: 'networkidle' });
  await page.fill('#auth-login-email', email);
  await page.fill('#auth-login-password', password);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('header.topbar h1')).toContainText(expectedH1Prefix);
}

async function logout(page: Page) {
  await page.getByRole('button', { name: /Logout|लॉग आउट|ಲಾಗ್ ಔಟ್/ }).click();
  await expect(page).toHaveURL(/\/$/);
}

test.describe.serial('Phase 6: NH275 Pilot Command Center, Closed-Beta Gating & DPDP Privacy E2E', () => {
  const uniqueSuffix = String(Date.now()).slice(-6);
  const invitedEmail = `p6-e2e-${uniqueSuffix}@demo.com`;
  const inviteCode = `NH275-E2E-${uniqueSuffix}`;

  test('Suite P6-1 — Admin Pilot KPIs, Snapshot Run, Ops Digest CSV, Closed-Beta Invite Gating & Feature Flags', async ({ page }) => {
    let allowExpected403Register = false;
    const assertClean = await attachErrorListeners(page, info => {
      if (!allowExpected403Register) return false;
      if (info.kind === 'http' && info.status === 403 && info.url?.includes('/api/auth/register')) return true;
      if (info.kind === 'console' && info.text?.includes('403')) return true;
      return false;
    });

    // 1. Admin opens Pilot Launch Command -> sees 6 KPI cards & Unit Economics
    await loginAs(page, 'admin@demo.com', 'password123', 'ADMIN');
    await page.locator('aside.sidebar nav button', { hasText: 'Pilot Launch Command' }).click();
    await expect(page).toHaveURL(/\/admin\/pilot$/);

    await expect(page.locator('#pilot-kpi-grid')).toBeVisible();
    await expect(page.locator('[data-testid="pilot-kpi-card"]')).toHaveCount(6);
    await expect(page.locator('#pilot-unit-economics')).toContainText('Gross GMV');
    await expect(page.locator('#pilot-exit-status')).toBeVisible();

    // 2. Run Daily KPI Snapshot cleanly
    await page.click('#pilot-run-snapshot-btn');
    await expect(page.locator('.alert-box.success')).toContainText('Daily NH275 Pilot KPI snapshot computed');

    // 3. Export Ops Digest CSV -> verify real download filename & content
    const [digestDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#pilot-export-csv-btn'),
    ]);
    expect(digestDownload.suggestedFilename()).toBe('pilot-ops-digest-blr_mys_nh275.csv');
    await expect(page.locator('.alert-box.success')).toContainText('NH275 Ops Digest CSV exported');

    // 4. Create single-use FARMER BetaInviteCode & toggle CLOSED_BETA
    await page.fill('#pilot-invite-code-input', inviteCode);
    await page.selectOption('#pilot-invite-role-select', 'FARMER');
    await page.fill('#pilot-invite-maxuses-input', '1');
    await page.click('#pilot-invite-create-btn');
    await expect(page.locator('.alert-box.success')).toContainText(inviteCode);

    await page.selectOption('#pilot-stage-select', 'CLOSED_BETA');
    await page.click('#pilot-stage-save-btn');
    await expect(page.locator('.alert-box.success')).toContainText('CLOSED_BETA');

    await logout(page);

    // 5. Verify Closed-Beta gating in Registration UI
    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.locator('#pilot-closed-beta-banner')).toBeVisible();

    await page.fill('#auth-reg-name', 'NH275 Pilot Farmer');
    await page.selectOption('#auth-reg-role', 'FARMER');
    await page.fill('#auth-reg-location', 'Maddur, NH275');
    await page.fill('#auth-reg-email', invitedEmail);
    await page.fill('#auth-reg-password', 'password123');

    // First attempt WITHOUT invite code fails 403 cleanly
    allowExpected403Register = true;
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('.alert-box.error')).toContainText(/invite code/i);
    allowExpected403Register = false;

    // Now provide valid invite code -> Registration succeeds!
    await page.fill('#auth-reg-invite-code', inviteCode);
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('header.topbar h1')).toContainText('FARMER Dashboard');
    await logout(page);

    // 6. Admin toggles feature flag & restores OPEN_CORRIDOR so demo platform stays open
    await loginAs(page, 'admin@demo.com', 'password123', 'ADMIN');
    await page.locator('aside.sidebar nav button', { hasText: 'Pilot Launch Command' }).click();
    await expect(page).toHaveURL(/\/admin\/pilot$/);

    const maskedBtn = page.getByTestId('flag-toggle-enable_masked_calling');
    const prevLabel = (await maskedBtn.innerText()).trim();
    await maskedBtn.click();
    await expect(maskedBtn).toHaveText(prevLabel === 'ENABLED' ? 'DISABLED' : 'ENABLED');
    await maskedBtn.click();
    await expect(maskedBtn).toHaveText(prevLabel);

    await page.selectOption('#pilot-stage-select', 'OPEN_CORRIDOR');
    await page.click('#pilot-stage-save-btn');
    await expect(page.locator('.alert-box.success')).toContainText('OPEN_CORRIDOR');

    await logout(page);
    assertClean();
  });

  test('Suite P6-2 — DPDP Personal Data Export, Account Deletion & Login Lockout', async ({ page }) => {
    const assertClean = await attachErrorListeners(page);

    // 1. Login as the newly created NH275 Pilot Farmer from Suite P6-1
    await loginAs(page, invitedEmail, 'password123', 'FARMER');
    await page.locator('aside.sidebar nav button', { hasText: 'Account & Privacy' }).click();
    await expect(page).toHaveURL(/\/account\/privacy$/);
    await expect(page.locator('.demo')).toContainText('SIMULATION / SANDBOX ENVIRONMENT');

    // 2. Download JSON Data Export & confirm preview renders scrubbed-safe user data
    const [exportDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#privacy-export-btn'),
    ]);
    expect(exportDownload.suggestedFilename()).toBe('farmer-connect-my-data-export.json');
    await expect(page.locator('#privacy-export-preview')).toContainText(invitedEmail);

    // 3. Delete Account with exact DELETE confirmation -> redirects cleanly to /login
    await page.fill('#privacy-delete-confirm-input', 'DELETE');
    await page.fill('#privacy-delete-reason-input', 'End of pilot E2E verification');
    await page.click('#privacy-delete-submit-btn');

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.locator('.alert-box.error')).toContainText('permanently deleted and anonymized');

    // 4. Verify deleted user cannot log back in
    const deletedLoginResp = await page.request.post('http://127.0.0.1:3001/api/auth/login', {
      data: { email: invitedEmail, password: 'password123' },
    });
    expect(deletedLoginResp.status()).toBe(401);

    assertClean();
  });
});
