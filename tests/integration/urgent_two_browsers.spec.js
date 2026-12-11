// @ts-check
const { test, expect } = require('@playwright/test');

// Visite urgenti (seconda opinione) con due browser separati, su Firestore reale.
// Ogni esecuzione usa un Codice Stanza casuale: il percorso dei documenti non tocca la produzione.
// Il ricevente NON si collega al broker MQTT: simula un broker giù. L'evento deve arrivare dal database.
// Dati sintetici e cifrati. Le regole non permettono di cancellare: restano pochi byte per esecuzione.
// Gira solo con TV_FIRESTORE_TEST=1 (scrive su Firestore reale).

const FIRESTORE_TEST_OK = process.env.TV_FIRESTORE_TEST === '1';
test.skip(!FIRESTORE_TEST_OK, 'Scrive su Firestore reale: impostare TV_FIRESTORE_TEST=1 per eseguirlo');

// Due contesti del browser: storage e sessione separati, come due PC diversi.
async function apriStruttura(browser, role, code) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/');
  await page.evaluate(async ({ role, code }) => {
    document.getElementById('login-overlay').style.display = 'none';
    S.role = role;
    activeFacilityId = role;
    isDoctorAuthenticated = true;
    currentGroupCode = code;
    cachedCryptoKey = null;
    currentTopicId = await deriveTopicId(code);
    renderAll();
  }, { role, code });
  return { context, page };
}

test.describe('Visite urgenti tra due browser, con il broker non raggiungibile dal ricevente', () => {
  test.setTimeout(120000);

  test('la richiesta urgente arriva dal database e compare sul ricevente', async ({ browser }) => {
    const code = `urgent-e2e-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const palermo = await apriStruttura(browser, 'struttura2', code);
    const tunisi = await apriStruttura(browser, 'struttura1', code);
    try {
      // Palermo chiede una seconda opinione: stato locale + evento scritto nel database.
      await palermo.page.evaluate(() => {
        S.immReq = 'pending';
        S.immReqSender = 'struttura2';
        syncState({ kind: 'imm_request', sender: 'struttura2' });
        return urgentDbChain;
      });

      // Tunisi non è sul broker: legge solo dal database.
      await tunisi.page.evaluate(() => pullUrgentFromDb());
      const stato = await tunisi.page.evaluate(() => S.immReq);
      expect(stato).toBe('pending');
    } finally {
      await palermo.context.close();
      await tunisi.context.close();
    }
  });

  test('un evento urgente vecchio di più di 5 minuti non viene applicato', async ({ browser }) => {
    const code = `urgent-old-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const palermo = await apriStruttura(browser, 'struttura2', code);
    const tunisi = await apriStruttura(browser, 'struttura1', code);
    try {
      await palermo.page.evaluate(() => {
        const vecchio = { id: 'ev_old_' + Date.now(), kind: 'imm_request', sender: 'struttura2', at: Date.now() - 10 * 60 * 1000 };
        saveUrgentEventToDb({ shared: getShared(), event: vecchio });
        return urgentDbChain;
      });
      await tunisi.page.evaluate(() => pullUrgentFromDb());
      const stato = await tunisi.page.evaluate(() => S.immReq);
      expect(stato).not.toBe('pending');
    } finally {
      await palermo.context.close();
      await tunisi.context.close();
    }
  });

  test('un\'accettazione riletta dal database non avvia la videochiamata da sola', async ({ browser }) => {
    const code = `urgent-acc-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const palermo = await apriStruttura(browser, 'struttura2', code);
    const tunisi = await apriStruttura(browser, 'struttura1', code);
    try {
      // Palermo accetta una richiesta fatta da Tunisi.
      await palermo.page.evaluate(() => {
        const evento = { id: 'ev_acc_' + Date.now(), kind: 'imm_accepted', sender: 'struttura1', at: Date.now() };
        saveUrgentEventToDb({ shared: getShared(), event: evento });
        return urgentDbChain;
      });
      // Sul ricevente (Tunisi) joinVideo non deve partire.
      await tunisi.page.evaluate(() => {
        window.__joinChiamato = false;
        window.joinVideo = () => { window.__joinChiamato = true; };
      });
      await tunisi.page.evaluate(() => pullUrgentFromDb());
      await tunisi.page.waitForTimeout(1200);
      const chiamato = await tunisi.page.evaluate(() => window.__joinChiamato);
      expect(chiamato).toBe(false);
    } finally {
      await palermo.context.close();
      await tunisi.context.close();
    }
  });
});
