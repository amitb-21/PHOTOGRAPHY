import { phoneLayout, scan } from '../app';
import { collectErrors } from '../helpers';
import { button, expect, notice, test } from './fixtures';

type Settings = Record<string, unknown>;

test.describe('payments and bookings settings', () => {
  test('loads from its own address, passes the scan, no console errors', async ({ page, api, isMobile }) => {
    void api; // signs in
    const errors = collectErrors(page);
    await page.goto('/admin/payments');
    await expect(page.getByRole('heading', { level: 1, name: 'Payments and bookings' })).toBeVisible();
    await expect(page.getByText('Loading…')).toHaveCount(0);
    await expect(page).toHaveTitle('Payments and bookings — Studio admin');
    await expect(page.getByText(/Next receipt: AS\/\d\d-\d\d\/\d{4}/)).toBeVisible();
    await phoneLayout(page, isMobile, 'payments settings');
    await scan(page, 'payments settings');
    expect(errors).toEqual([]);
  });

  test('turn bank transfer off, change a hold and a refund tier, save, reload: it stays; then put it back', async ({
    page,
    api,
  }) => {
    const before = await api<Settings>('GET', '/payment-settings');
    const original = { ...before } as Settings;
    for (const k of ['documentType', 'nextReceiptNumber', 'nextRefundNumber']) delete original[k];
    try {
      await page.goto('/admin/payments');
      await expect(page.getByLabel('Account number')).toBeVisible();
      await page.getByRole('checkbox', { name: 'Bank transfer' }).uncheck();
      await expect(page.getByLabel('Account number')).toHaveCount(0);
      await page.getByLabel('UPI (hours)').fill('12');
      await page.getByLabel('Tier 2: percent refunded').fill('40');
      await button(page, 'Save').click();
      await expect(notice(page).first()).toContainText(/Saved/);
      await page.reload();
      await expect(page.getByRole('checkbox', { name: 'Bank transfer' })).not.toBeChecked();
      await expect(page.getByLabel('UPI (hours)')).toHaveValue('12');
      await expect(page.getByLabel('Tier 2: percent refunded')).toHaveValue('40');
      // the booking page's view of it (live, no account numbers)
      const options = await (await page.request.get('/api/payment-options')).json();
      expect(options.methods).toEqual(['upi', 'cash']);
      expect(options.holdHours.upi).toBe(12);
      expect(JSON.stringify(options)).not.toContain('000000000000');
    } finally {
      await api('PUT', '/payment-settings', original);
    }
  });

  test('says what is missing, and a bad refund policy is explained, nothing is saved', async ({
    page,
    api,
  }) => {
    void api;
    await page.goto('/admin/payments');
    await page.getByLabel('UPI ID').fill('');
    await button(page, 'Save').click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'Add your UPI ID, or turn UPI off' }),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('UPI ID')).not.toHaveValue(''); // not saved
    await page.getByLabel('Tier 1: percent refunded').fill('10'); // a longer wait may not refund less than a shorter one
    await button(page, 'Save').click();
    await expect(page.getByRole('alert').filter({ hasText: /bigger refund/ })).toBeVisible();
  });

  test('a GSTIN turns the documents into tax invoices; clearing it turns them back', async ({
    page,
    api,
  }) => {
    const before = await api<Settings>('GET', '/payment-settings');
    const original = { ...before } as Settings;
    for (const k of ['documentType', 'nextReceiptNumber', 'nextRefundNumber']) delete original[k];
    try {
      await page.goto('/admin/payments');
      await expect(page.getByText('Your documents are now: Payment receipts.')).toBeVisible();
      await page.getByLabel('GSTIN').fill('21abcde1234f1z5');
      await button(page, 'Save').click();
      await expect(page.getByText('Your documents are now: Tax invoices.')).toBeVisible();
      await page.getByLabel('GSTIN').fill('');
      await button(page, 'Save').click();
      await expect(page.getByText('Your documents are now: Payment receipts.')).toBeVisible();
    } finally {
      await api('PUT', '/payment-settings', original);
    }
  });
});
