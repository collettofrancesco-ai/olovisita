// @ts-check
const { test, expect } = require('@playwright/test');
const { loginBypass } = require('./helpers');

// Logout automatico dopo 15 minuti di inattività del medico. Il tempo è simulato con il clock
// di Playwright, così il test non aspetta davvero 15 minuti.

test.describe('Logout automatico per inattività', () => {
  test('dopo 15 minuti senza attività il medico viene disconnesso e vede il messaggio', async ({ page }) => {
    await page.clock.install();
    await loginBypass(page, 'struttura2');

    await page.clock.runFor(16 * 1000); // primo controllo: il conteggio parte da qui
    await page.clock.runFor(14 * 60 * 1000);
    expect(await page.evaluate(() => isDoctorAuthenticated)).toBe(true);

    await page.clock.runFor(2 * 60 * 1000); // ora oltre i 15 minuti
    expect(await page.evaluate(() => isDoctorAuthenticated)).toBe(false);
    await expect(page.locator('#login-overlay')).toBeVisible();
    await expect(page.locator('#session-timeout-msg')).toBeVisible();
    await expect(page.locator('#session-timeout-msg')).toContainText('15 minuti');
    expect(await page.evaluate(() => localStorage.getItem('tv_session'))).toBeNull();
  });

  test('un movimento del mouse rinnova il conteggio', async ({ page }) => {
    await page.clock.install();
    await loginBypass(page, 'struttura2');

    await page.clock.runFor(16 * 1000);
    await page.clock.runFor(14 * 60 * 1000);
    await page.mouse.move(100, 100);
    await page.clock.runFor(14 * 60 * 1000);
    expect(await page.evaluate(() => isDoctorAuthenticated)).toBe(true);
  });

  test('durante una videochiamata attiva non scatta il logout', async ({ page }) => {
    await page.clock.install();
    await loginBypass(page, 'struttura2');
    await page.evaluate(() => { S.jitsiApi = { dispose() { } }; });

    await page.clock.runFor(16 * 1000);
    await page.clock.runFor(30 * 60 * 1000);
    expect(await page.evaluate(() => isDoctorAuthenticated)).toBe(true);
  });
});
