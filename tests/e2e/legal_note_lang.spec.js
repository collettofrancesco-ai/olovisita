// @ts-check
const { test, expect } = require('@playwright/test');
const { loginBypass } = require('./helpers');

// La nota legale della visita urgente deve seguire la lingua dell'interfaccia, anche per le
// note salvate prima (che contengono ancora il testo italiano con medico e data).

test.describe('Nota legale visita urgente nella lingua corrente', () => {
  test('nuova nota: testo francese con interfaccia FR, italiano con IT', async ({ page }) => {
    await loginBypass(page, 'struttura2');
    const out = await page.evaluate(() => {
      const tv = { legalNoteData: { doctor: 'Dott. Test', at: '2026-12-04T09:36:00.000Z' } };
      currentLang = 'fr';
      const fr = legalNoteText(tv);
      currentLang = 'it';
      const it = legalNoteText(tv);
      return { fr, it };
    });
    expect(out.fr).toContain('Consultation démarrée en régime d\'urgence');
    expect(out.fr).toContain('Médecin : Dott. Test');
    expect(out.fr).not.toContain('Visita avviata');
    expect(out.it).toContain('Visita avviata in regime d\'urgenza');
    expect(out.it).toContain('Medico: Dott. Test');
  });

  test('nota vecchia in italiano: ricostruita in francese, data leggibile', async ({ page }) => {
    await loginBypass(page, 'struttura2');
    const out = await page.evaluate(() => {
      const tv = { legalNote: "Visita avviata in regime d'urgenza — consenso presunto ai sensi dell'art. 54 c.p. e art. 8 L. 219/2017. Medico: Dr.ssa Simona Raso. 2026-12-04T09:36:00.314Z" };
      currentLang = 'fr';
      return legalNoteText(tv);
    });
    expect(out).toContain('Consultation démarrée');
    expect(out).toContain('Médecin : Dr.ssa Simona Raso.');
    expect(out).not.toContain('2026-12-04T09:36');
  });
});
