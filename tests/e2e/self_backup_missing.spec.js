// @ts-check
const { test, expect } = require('@playwright/test');
const { loginBypass } = require('./helpers');

// Dati sintetici: nessun paziente reale.
const visit = (over) => ({
  id: 'TVSYN1', patient: 'Paziente Sintetico', date: '2026-12-04', time: '10:00',
  status: 'programmata', visitMode: 'network', scheduledBy: 'struttura1', type: 'programmata',
  consentStatus: 'firmato', ...over
});

test.describe('Visite mancanti dal backup retained della propria struttura', () => {

  test('aggiunge la visita mancante senza toccare quelle già presenti', async ({ page }) => {
    await loginBypass(page, 'struttura2');
    const result = await page.evaluate((v) => {
      S.televisite = [{ ...v, id: 'TVLOCAL', status: 'accettata', patient: 'Locale' }];
      const shared = { televisite: [
        { ...v, id: 'TVLOCAL', status: 'programmata', patient: 'Versione vecchia' }, // stessa id: NON deve sovrascrivere
        { ...v, id: 'TVMANCANTE', patient: 'Mancante', status: 'completata', scheduledBy: 'struttura2' }
      ] };
      const added = addMissingVisitsFromSelfBackup(shared);
      return {
        added,
        ids: S.televisite.map(t => t.id),
        local: S.televisite.find(t => t.id === 'TVLOCAL'),
        missing: S.televisite.find(t => t.id === 'TVMANCANTE')
      };
    }, visit({}));
    expect(result.added).toBe(1);
    expect(result.ids.sort()).toEqual(['TVLOCAL', 'TVMANCANTE']);
    expect(result.local.status).toBe('accettata');
    expect(result.local.patient).toBe('Locale');
    expect(result.missing.status).toBe('completata');
  });

  test('esclude demo e visite Centro di un’altra struttura, mantiene le proprie Centro', async ({ page }) => {
    await loginBypass(page, 'struttura2');
    const ids = await page.evaluate((v) => {
      // loginBypass non imposta la struttura autenticata: come nel login reale la fissiamo qui.
      activeFacilityId = 'struttura2';
      S.televisite = [];
      addMissingVisitsFromSelfBackup({ televisite: [
        { ...v, id: 'TVDEMO', isDemo: true },
        { ...v, id: 'TVCENTROALTRA', visitMode: 'centro', scheduledBy: 'struttura1' },
        { ...v, id: 'TVCENTROPROPRIA', visitMode: 'centro', scheduledBy: 'struttura2' },
        { ...v, id: 'TVNETWORK', visitMode: 'network', scheduledBy: 'struttura1' }
      ] });
      return S.televisite.map(t => t.id).sort();
    }, visit({}));
    expect(ids).toEqual(['TVCENTROPROPRIA', 'TVNETWORK']);
  });

  test('in modalità demo non aggiunge nulla', async ({ page }) => {
    await loginBypass(page, 'struttura2');
    const added = await page.evaluate((v) => {
      S.televisite = [];
      S.demoMode = true;
      const n = addMissingVisitsFromSelfBackup({ televisite: [{ ...v, id: 'TVDEMOMODE' }] });
      S.demoMode = false;
      return n;
    }, visit({}));
    expect(added).toBe(0);
  });

  test('un backup senza lista visite non causa errori', async ({ page }) => {
    await loginBypass(page, 'struttura2');
    const added = await page.evaluate(() => {
      S.televisite = [];
      return addMissingVisitsFromSelfBackup(null) + addMissingVisitsFromSelfBackup({});
    });
    expect(added).toBe(0);
  });
});
