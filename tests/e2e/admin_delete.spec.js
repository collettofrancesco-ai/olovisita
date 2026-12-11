// @ts-check
const { test, expect } = require('@playwright/test');
const { loginBypass } = require('./helpers');

// Eliminazione di una visita da parte dell'amministratore. Firestore è sostituito da una memoria
// locale della pagina; le firme sono vere (ECDSA P-256), con chiavi di prova al posto di quella di produzione.
// Dati sintetici: nessun paziente reale.

const visit = (over) => ({
  id: 'TVX', patient: 'Paziente Sintetico', date: '2026-12-20', time: '10:00',
  status: 'programmata', visitMode: 'network', scheduledBy: 'struttura2', type: 'programmata',
  consentStatus: 'firmato', ...over
});

test.describe('Eliminazione di una visita (solo amministratore)', () => {

  test('un comando firmato elimina la visita, e la lapide impedisce che torni', async ({ page }) => {
    await loginBypass(page, 'struttura2');
    const esito = await page.evaluate(async (v) => {
      // Firestore finto: stesso formato di firestoreRead/firestoreWrite (il payload è già cifrato).
      const archivio = {};
      window.firestoreWrite = async (collezione, id, cifrato) => { archivio[collezione + '/' + id] = JSON.parse(JSON.stringify(cifrato)); };
      window.firestoreRead = async (collezione, id) => archivio[collezione + '/' + id] || null;

      currentTopicId = await deriveTopicId(currentGroupCode);
      const kpAdmin = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      const kpAltro = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      const privAdmin = await crypto.subtle.exportKey('jwk', kpAdmin.privateKey);
      const pubAdmin = await crypto.subtle.exportKey('jwk', kpAdmin.publicKey);
      const privAltro = await crypto.subtle.exportKey('jwk', kpAltro.privateKey);

      S.televisite = [
        { ...v, id: 'TVA', patient: 'Da eliminare' },
        { ...v, id: 'TVB', patient: 'Da tenere' }
      ];

      // 1) Comando firmato con la chiave giusta: TVA deve sparire.
      await adminDeleteVisit('TVA', privAdmin);
      await processAdminDeleteCommands(pubAdmin);
      const dopoPrimo = S.televisite.map(t => t.id);

      // 2) Una copia vecchia di TVA (es. da un'altra struttura) non deve rientrare.
      const aggiunte = addMissingVisitsFromSelfBackup({ televisite: [{ ...v, id: 'TVA', patient: 'Copia vecchia' }] });

      // 3) Comando firmato con la chiave sbagliata: TVB deve restare.
      await adminDeleteVisit('TVB', privAltro);
      await processAdminDeleteCommands(pubAdmin);
      const dopoFalso = S.televisite.map(t => t.id);

      // 4) Stesso comando elaborato due volte: nessun errore, nessun effetto nuovo.
      await processAdminDeleteCommands(pubAdmin);
      const dopoRipetizione = S.televisite.map(t => t.id);

      // 5) ID non valido: rifiutato prima di firmare.
      let rifiutato = false;
      try { await adminDeleteVisit('../x', privAdmin); } catch (_) { rifiutato = true; }

      const lapidi = JSON.parse(localStorage.getItem('tv_deleted_visit_ids') || '[]');
      return { dopoPrimo, aggiunte, dopoFalso, dopoRipetizione, rifiutato, lapidi };
    }, visit({}));

    expect(esito.dopoPrimo).toEqual(['TVB']);
    expect(esito.aggiunte).toBe(0);
    expect(esito.dopoFalso).toEqual(['TVB']);
    expect(esito.dopoRipetizione).toEqual(['TVB']);
    expect(esito.rifiutato).toBe(true);
    expect(esito.lapidi).toContain('TVA');
    expect(esito.lapidi).not.toContain('TVB');
  });

  test('il pulsante Elimina compare nella scheda solo con la chiave, mai per le visite Centro', async ({ page }) => {
    await loginBypass(page, 'struttura2');
    const esito = await page.evaluate(async (v) => {
      S.televisite = [
        { ...v, id: 'TVN', patient: 'Rete' },
        { ...v, id: 'TVC', patient: 'Centro', visitMode: 'centro', scheduledBy: 'struttura2' }
      ];
      const conta = () => [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Elimina').length;
      adminControlPrivateCryptoKey = null;
      renderAll();
      const senzaChiave = conta();
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      adminControlPrivateCryptoKey = kp.privateKey;
      renderAll();
      const bottoni = [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Elimina').map(b => b.getAttribute('onclick') || '');
      adminControlPrivateCryptoKey = null;
      return { senzaChiave, bottoni };
    }, visit({}));
    expect(esito.senzaChiave).toBe(0);
    // La visita Network può comparire più volte nella pagina; la Centro mai.
    expect(esito.bottoni.length).toBeGreaterThan(0);
    expect(esito.bottoni.every(o => o.includes("'TVN'"))).toBe(true);
  });

  test('il riquadro admin compare solo con sessione Amministratore Sistema; una chiave sbagliata viene rifiutata', async ({ page }) => {
    await page.route('**/*emailjs*/**', route => route.abort());
    await page.route('**/*.mqtt*/**', route => route.abort());
    await page.route('**/firestore.googleapis.com/**', route => route.abort());
    await page.goto('/');
    const medico = await page.evaluate(() => {
      S.currentDoctor = { name: 'Medico', username: 'aurelio.maggio', loginAt: Date.now() };
      mountSysAdminLoginBox();
      return !!document.getElementById('sysadmin-box');
    });
    expect(medico).toBe(false);
    const admin = await page.evaluate(async () => {
      S.currentDoctor = { name: 'Dati Integrazione', username: 'francesco.colletto', loginAt: Date.now() };
      activeFacilityId = 'struttura2';
      mountSysAdminLoginBox();
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      document.getElementById('sysadmin-key-input').value = JSON.stringify(await crypto.subtle.exportKey('jwk', kp.privateKey));
      await sysAdminLogin();
      return { presente: true, attivo: !!adminControlPrivateCryptoKey, errore: document.getElementById('sysadmin-key-error').textContent };
    });
    expect(admin.presente).toBe(true);
    expect(admin.attivo).toBe(false);
    expect(admin.errore).toContain('non valida');
  });

  test('nel pannello aperto dentro l app, Codice Stanza e attiva/disattiva account sono nascosti', async ({ page }) => {
    await page.route('**/*emailjs*/**', route => route.abort());
    await page.route('**/*.mqtt*/**', route => route.abort());
    await page.route('**/firestore.googleapis.com/**', route => route.abort());
    await page.goto('/?admin=1&embedded=1');
    const esito = await page.evaluate(() => {
      const elementi = [...document.querySelectorAll('.admin-sensitive')];
      return { n: elementi.length, visibili: elementi.filter(e => getComputedStyle(e).display !== 'none').length };
    });
    expect(esito.n).toBeGreaterThan(0);
    expect(esito.visibili).toBe(0);
  });

  test('eliminando una visita se ne vanno i suoi consensi ed email, non quelli di altre visite', async ({ page }) => {
    await loginBypass(page, 'struttura2');
    const esito = await page.evaluate((v) => {
      localStorage.removeItem('tv_deleted_visit_ids');
      S.televisite = [{ ...v, id: 'TVA' }, { ...v, id: 'TVB' }];
      S.docs = [
        { id: 'dA', tvId: 'TVA', category: 'consenso', isConsentDocument: true, name: 'Consenso A' },
        { id: 'dAltro', tvId: 'TVA', category: 'referto', name: 'Referto A' },
        { id: 'dB', tvId: 'TVB', category: 'consenso', isConsentDocument: true, name: 'Consenso B' }
      ];
      S.emails = [{ id: 'eA', tvId: 'TVA' }, { id: 'eB', tvId: 'TVB' }];
      const lapidi = new Set(['TVA']);
      localStorage.setItem('tv_deleted_visit_ids', JSON.stringify([...lapidi]));
      applyVisitTombstones();
      return {
        visite: S.televisite.map(t => t.id),
        documenti: S.docs.map(d => d.id),
        email: S.emails.map(e => e.id)
      };
    }, visit({}));
    expect(esito.visite).toEqual(['TVB']);
    expect(esito.documenti.sort()).toEqual(['dAltro', 'dB']);
    expect(esito.email).toEqual(['eB']);
  });

  test('il pannello incorporato riceve la chiave di controllo dall app, in memoria, e ignora messaggi di altro tipo', async ({ page }) => {
    await page.route('**/*emailjs*/**', route => route.abort());
    await page.route('**/*.mqtt*/**', route => route.abort());
    await page.route('**/firestore.googleapis.com/**', route => route.abort());
    await page.goto('/?admin=1&embedded=1');
    const esito = await page.evaluate(async () => {
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      window.postMessage({ type: 'altro', key: kp.privateKey }, location.origin);
      await new Promise(r => setTimeout(r, 100));
      const prima = !!adminControlPrivateCryptoKey;
      window.postMessage({ type: 'tv-sysadmin-control-key', key: kp.publicKey }, location.origin);
      await new Promise(r => setTimeout(r, 100));
      const conChiavePubblica = !!adminControlPrivateCryptoKey;
      window.postMessage({ type: 'tv-sysadmin-control-key', key: kp.privateKey }, location.origin);
      await new Promise(r => setTimeout(r, 100));
      return { prima, conChiavePubblica, dopo: !!adminControlPrivateCryptoKey };
    });
    expect(esito.prima).toBe(false);
    expect(esito.conChiavePubblica).toBe(false);
    expect(esito.dopo).toBe(true);
  });

  test('Gestione utenti nell app: elenco utenti dentro la finestra, Disattiva/Riattiva disponibile, chiusura ripristina', async ({ page }) => {
    await page.route('**/*emailjs*/**', route => route.abort());
    await page.route('**/*.mqtt*/**', route => route.abort());
    await page.route('**/firestore.googleapis.com/**', route => route.abort());
    await page.goto('/');
    const esito = await page.evaluate(() => {
      S.currentDoctor = { name: 'Dati Integrazione', username: 'francesco.colletto', loginAt: Date.now() };
      activeFacilityId = 'struttura2';
      const padre = document.getElementById('admin-users-struttura2').parentNode;
      openAdminUsersInApp();
      const wrap = document.getElementById('admin-users-wrap');
      const lista = document.getElementById('admin-users-struttura2');
      const dentro = wrap.contains(lista);
      const disattiva = [...wrap.querySelectorAll('button')].filter(b => /Disattiva|Riattiva/.test(b.textContent));
      const utenti = lista.innerText.includes('Maggio');
      closeAdminUsersInApp();
      const ripristinato = document.getElementById('admin-users-struttura2').parentNode === padre && !document.getElementById('admin-users-wrap');
      return { dentro, utenti, disattiva: disattiva.length, ripristinato };
    });
    expect(esito.dentro).toBe(true);
    expect(esito.utenti).toBe(true);
    expect(esito.disattiva).toBeGreaterThan(0);
    expect(esito.ripristinato).toBe(true);
  });

  test('le modifiche di controllo passano dal database: scritte cifrate; firma non valida = ignorate', async ({ page }) => {
    await loginBypass(page, 'struttura2');
    const esito = await page.evaluate(async () => {
      const archivio = {};
      window.firestoreWrite = async (c, id, cifrato) => { archivio[c + '/' + id] = JSON.parse(JSON.stringify(cifrato)); };
      window.firestoreRead = async (c, id) => archivio[c + '/' + id] || null;
      currentTopicId = await deriveTopicId(currentGroupCode);
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      adminControlPrivateCryptoKey = kp.privateKey;
      const scritto = await publishAdminControl('struttura2', { users: { utenteDiProva: { active: false } } });
      const chiavi = Object.keys(archivio);
      const cifrato = !JSON.stringify(archivio[chiavi[0]]).includes('utenteDiProva');
      await pullControlFromDb('struttura2');
      const applicato = !!(pendingLoginOverride && pendingLoginOverride.users && pendingLoginOverride.users.utenteDiProva);
      adminControlPrivateCryptoKey = null;
      return { scritto, chiavi, cifrato, applicato };
    });
    expect(esito.scritto).toBe(true);
    expect(esito.chiavi.some(k => k.startsWith('ctl/') && k.endsWith('_struttura2'))).toBe(true);
    expect(esito.cifrato).toBe(true);
    // La firma non è quella di produzione: il messaggio non deve essere applicato.
    expect(esito.applicato).toBe(false);
  });

  test('Firebase Auth: la password impostata dall\'admin supera quella Firebase precedente', async ({ page }) => {
    await loginBypass(page, 'struttura2');
    const fbCon = async (passwordUpdatedAt) => {
      await page.unroute('**/identitytoolkit.googleapis.com/**');
      await page.route('**/identitytoolkit.googleapis.com/**', r => {
        const body = r.request().url().includes('signInWithPassword') ? { idToken: 't' } : { users: [{ passwordUpdatedAt: String(passwordUpdatedAt) }] };
        r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      });
    };
    const decide = (ov, entered) => page.evaluate(([ov, entered]) => decideLoginAccess({ username: 'x' }, ov, entered, 'HASH_ADMIN', 'm@x.it', 'pw'), [ov, entered]);
    // Password Firebase cambiata PRIMA dell'intervento dell'admin: la vecchia non deve più entrare.
    await fbCon(1000);
    expect(await decide({ passwordHash: 'HASH_ADMIN', pwdSetAt: 2000 }, 'HASH_VECCHIO')).toBe(false);
    // Password Firebase cambiata DOPO (reset via email): vale.
    await fbCon(3000);
    expect(await decide({ passwordHash: 'HASH_ADMIN', pwdSetAt: 2000 }, 'HASH_VECCHIO')).toBe(true);
    // Password dell'admin digitata: vale sempre.
    expect(await decide({ passwordHash: 'HASH_ADMIN', pwdSetAt: 2000 }, 'HASH_ADMIN')).toBe(true);
    // Override senza data: fail-safe, Firebase non basta.
    await fbCon(3000);
    expect(await decide({ passwordHash: 'HASH_ADMIN' }, 'HASH_VECCHIO')).toBe(false);
    // Senza override: password di partenza oppure Firebase.
    await fbCon(1000);
    expect(await decide(null, 'HASH_ADMIN')).toBe(true);
    expect(await decide(null, 'ALTRO')).toBe(true);
    const email = await page.evaluate(() => {
      pendingLoginOverride = { users: { mnoto: { email: 'm.noto@villasofia.it' }, errato: { email: 'non-una-email' } } };
      return [doctorEmailFor('mnoto'), doctorEmailFor('errato'), doctorEmailFor('nessuno')];
    });
    expect(email).toEqual(['m.noto@villasofia.it', null, null]);
  });

  test('Gestione utenti in-app mostra anche le richieste di password, e le ripristina alla chiusura', async ({ page }) => {
    await page.route('**/*emailjs*/**', route => route.abort());
    await page.route('**/*.mqtt*/**', route => route.abort());
    await page.route('**/firestore.googleapis.com/**', route => route.abort());
    await page.goto('/');
    const esito = await page.evaluate(() => {
      S.currentDoctor = { name: 'Dati Integrazione', username: 'francesco.colletto', loginAt: Date.now() };
      activeFacilityId = 'struttura2';
      adminPwRequests = [{ reqId: 'pwreq_test_1', username: 'mnoto', role: 'struttura2', receivedAt: Date.now() }];
      const wrapPrima = document.getElementById('admin-pw-requests-card') && document.getElementById('admin-pw-requests-card').parentNode.id;
      openAdminUsersInApp();
      const dentro = !!document.querySelector('#app-requests-host #admin-pw-requests-card');
      closeAdminUsersInApp();
      const dopo = document.getElementById('admin-pw-requests-card').parentNode.id === wrapPrima;
      adminPwRequests = [];
      return { dentro, dopo };
    });
    expect(esito.dentro).toBe(true);
    expect(esito.dopo).toBe(true);
  });

  test('Richiesta password gestita: non torna in lista, una nuova richiesta sì', async ({ page }) => {
    await page.route('**/*emailjs*/**', route => route.abort());
    await page.route('**/*.mqtt*/**', route => route.abort());
    await page.route('**/firestore.googleapis.com/**', route => route.abort());
    await page.goto('/');
    const esito = await page.evaluate(() => {
      localStorage.removeItem('tv_admin_pw_handled');
      persistAdminPwRequest('pwreq_gestita_1', '{}');
      forgetPersistedAdminPw('pwreq_gestita_1');
      const dopoChiusura = isPwRequestHandled('pwreq_gestita_1');
      const nuova = isPwRequestHandled('pwreq_nuova_2');
      const inPending = loadPersistedAdminPw().some(e => e.reqId === 'pwreq_gestita_1');
      return { dopoChiusura, nuova, inPending };
    });
    expect(esito.dopoChiusura).toBe(true);
    expect(esito.nuova).toBe(false);
    expect(esito.inPending).toBe(false);
  });

  test('Notifica all admin per richiesta password: indirizzo dal canale firmato, nessuna password nel testo', async ({ page }) => {
    await loginBypass(page, 'struttura2');
    const esito = await page.evaluate(() => {
      const inviati = [];
      const originale = window.sendAcrossEmailJsAccounts;
      window.sendAcrossEmailJsAccounts = (cfg, params) => { inviati.push(params); return Promise.resolve(); };
      pendingLoginOverride = { adminNotifyEmail: 'admin@esempio.it' };
      notifyAdminPwRequest('struttura2', 'mnoto', 'Dott.ssa Noto');
      pendingLoginOverride = {};
      notifyAdminPwRequest('struttura2', 'mnoto', 'Dott.ssa Noto');
      window.sendAcrossEmailJsAccounts = originale;
      return { n: inviati.length, to: inviati[0] && inviati[0].to_email, testo: inviati[0] ? inviati[0].message : '' };
    });
    expect(esito.n).toBe(1);
    expect(esito.to).toBe('admin@esempio.it');
    expect(esito.testo).toContain('mnoto');
    expect(esito.testo).not.toMatch(/password temporanea|passwordHash/i);
  });

  test('Richieste password: il documento pwreq rispetta la regola per tutti i medici e viene scritto nel database', async ({ page }) => {
    await loginBypass(page, 'struttura2');
    const esito = await page.evaluate(async () => {
      const regola = /^[a-f0-9]{8,64}_struttura[12]_[a-z0-9.]{2,40}$/;
      const utenti = [];
      Object.keys(FACILITIES).forEach(r => (FACILITIES[r].users || []).forEach(u => utenti.push([r, u.username])));
      const scritti = [];
      const originale = window.firestoreWrite;
      window.firestoreWrite = async (col, id, enc) => { scritti.push([col, id, enc]); };
      const ok = await savePwRequestToDb('struttura2', 'mnoto', { ciphertext: 'x' });
      window.firestoreWrite = originale;
      const id = await pwRequestDocId('struttura2', 'mnoto');
      const fuori = [];
      for (const [r, u] of utenti) { const d = await pwRequestDocId(r, u); if (!regola.test(d)) fuori.push(d); }
      return { tutti: fuori.length === 0 && utenti.length > 0, fuori, ok, scritti, id, regola: regola.test(id) };
    });
    expect(esito.ok).toBe(true);
    expect(esito.scritti[0][0]).toBe('pwreq');
    expect(esito.scritti[0][1]).toBe(esito.id);
    expect(esito.regola).toBe(true);
    expect(esito.fuori).toEqual([]);
    expect(esito.tutti).toBe(true);
  });

  test('senza chiave di controllo nessun comando può partire', async ({ page }) => {
    await loginBypass(page, 'struttura2');
    const rifiuto = await page.evaluate(async () => {
      adminControlPrivateCryptoKey = null;
      try { await adminDeleteVisit('TVA'); return 'inviato'; } catch (e) { return e.message; }
    });
    expect(rifiuto).toContain('chiave di controllo');
  });
});
