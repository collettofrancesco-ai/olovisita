// @ts-check
const { test, expect } = require('@playwright/test');

// Coda delle visite programmate su Firestore, contro il database reale.
// Il percorso dei documenti dipende da un Codice Stanza casuale di questa sola esecuzione, quindi
// non tocca dati di produzione. I dati sono sintetici e cifrati; i documenti non si possono cancellare
// (le regole non lo consentono), restano pochi byte per esecuzione.
//
// Scenario: Palermo (struttura2) programma una visita e pubblica la coda. Tunisi (struttura1) la legge
// e la riceve, poi conferma. Palermo legge la conferma e toglie la visita dalla sua coda.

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

// Il test scrive sul database Firestore reale, e le regole non permettono di cancellare i documenti.
// Quindi gira solo se esplicitamente richiesto (TV_FIRESTORE_TEST=1), e idealmente contro un database
// di prova, mai in produzione senza una pulizia pianificata.
const FIRESTORE_TEST_OK = process.env.TV_FIRESTORE_TEST === '1';

test.skip(!FIRESTORE_TEST_OK, 'Scrive su Firestore reale: impostare TV_FIRESTORE_TEST=1 per eseguirlo');

test('una visita programmata da Struttura 2 arriva a Struttura 1 via Firestore, e la coda si svuota dopo la conferma', async ({ browser }) => {
  test.setTimeout(120000);
  const runId = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const code = `outbox-e2e-${runId}-${Math.random().toString(36).slice(2)}`;
  const idVisita = 'tv_outbox_' + runId.replace(/[^A-Za-z0-9_]/g, '');
  const paziente = 'Paziente Prova ' + runId.slice(-6);

  const palermo = await apriStruttura(browser, 'struttura2', code);
  const tunisi = await apriStruttura(browser, 'struttura1', code);
  try {
    // 1) Palermo programma la visita e pubblica la coda su Firestore.
    await palermo.page.evaluate(({ idVisita, paziente }) => {
      S.televisite.unshift({
        id: idVisita, patient: paziente, date: '2026-12-20', time: '10:30', status: 'programmata',
        visitMode: 'network', scheduledBy: 'struttura2', type: 'programmata', createdByName: 'Test'
      });
      return publishOutbox();
    }, { idVisita, paziente });

    // Il documento sul database è cifrato: il nome del paziente non deve comparire in chiaro.
    const grezzo = await palermo.page.evaluate(() => firestoreRead('outbox', outboxDocId('struttura2')));
    expect(grezzo).not.toBeNull();
    expect(JSON.stringify(grezzo)).not.toContain(paziente);
    expect(JSON.stringify(grezzo)).not.toContain(idVisita);

    // 2) Tunisi legge la coda di Palermo: la visita deve comparire.
    await tunisi.page.evaluate(() => pullOutboxFromOther());
    const trovata = await tunisi.page.evaluate(id => S.televisite.some(tv => tv.id === id), idVisita);
    expect(trovata).toBe(true);

    // 3) Palermo legge la conferma di Tunisi: la visita esce dalla coda.
    await palermo.page.evaluate(() => pullAcksFromOther());
    const inCoda = await palermo.page.evaluate(id => outboxVisits().some(v => v.id === id), idVisita);
    expect(inCoda).toBe(false);

    // 3b) Tunisi accetta la visita (genera la stanza video): Palermo deve vedere l'accettazione e la stanza.
    await tunisi.page.evaluate(id => {
      const tv = S.televisite.find(t => t.id === id);
      tv.status = 'accettata';
      tv.room = 'stanza-test-' + id;
      return publishOutbox();
    }, idVisita);
    await palermo.page.evaluate(() => pullOutboxFromOther());
    const accettata = await palermo.page.evaluate(id => {
      const tv = S.televisite.find(t => t.id === id);
      return tv && tv.status === 'accettata' && tv.room === 'stanza-test-' + id;
    }, idVisita);
    expect(accettata).toBe(true);
    await tunisi.page.evaluate(() => pullAcksFromOther());
    const accettataAncora = await tunisi.page.evaluate(id => outboxVisits().some(v => v.id === id), idVisita);
    expect(accettataAncora).toBe(false);

    // 4) Palermo annulla la visita dopo la conferma: la modifica deve arrivare comunque a Tunisi,
    //    che la applica sulla visita che ha già, e la conferma di nuovo.
    await palermo.page.evaluate(id => {
      S.televisite.find(tv => tv.id === id).status = 'annullata';
      return publishOutbox();
    }, idVisita);
    const di_nuovo = await palermo.page.evaluate(id => outboxVisits().some(v => v.id === id), idVisita);
    expect(di_nuovo).toBe(true);
    await tunisi.page.evaluate(() => pullOutboxFromOther());
    const stato = await tunisi.page.evaluate(id => S.televisite.find(tv => tv.id === id).status, idVisita);
    expect(stato).toBe('annullata');
    await palermo.page.evaluate(() => pullAcksFromOther());
    const svuotata = await palermo.page.evaluate(id => outboxVisits().some(v => v.id === id), idVisita);
    expect(svuotata).toBe(false);

    // 5) Palermo corregge il nome del paziente: arriva a Tunisi. Tunisi non può correggerlo sulla visita di Palermo.
    const idB = idVisita + '_b';
    const nomeCorretto = paziente + ' corretto';
    await palermo.page.evaluate(({ id, paziente }) => {
      S.televisite.unshift({
        id, patient: paziente, date: '2026-12-21', time: '09:00', status: 'programmata',
        visitMode: 'network', scheduledBy: 'struttura2', type: 'programmata', createdByName: 'Test'
      });
      return publishOutbox();
    }, { id: idB, paziente });
    await tunisi.page.evaluate(() => pullOutboxFromOther());
    await palermo.page.evaluate(({ id, nome }) => {
      S.televisite.find(t => t.id === id).patient = nome;
      return publishOutbox();
    }, { id: idB, nome: nomeCorretto });
    await tunisi.page.evaluate(() => pullOutboxFromOther());
    const nomeArrivato = await tunisi.page.evaluate(id => S.televisite.find(tv => tv.id === id).patient, idB);
    expect(nomeArrivato).toBe(nomeCorretto);
    // Tunisi non può aprire la correzione su una visita creata da Palermo.
    await tunisi.page.evaluate(id => editVisitPatientName(id), idB);
    const modaleTunisi = await tunisi.page.evaluate(() => !!document.getElementById('visit-patient-modal'));
    expect(modaleTunisi).toBe(false);
  } finally {
    await palermo.context.close();
    await tunisi.context.close();
  }
});
