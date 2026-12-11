# Scheda per il DPO: coda delle visite programmate su Firebase Firestore

## Scopo
Una visita Network programmata da una struttura deve arrivare all'altra anche se chi l'ha creata
chiude il PC subito dopo. Il broker MQTT pubblico non conserva i messaggi retained, quindi la coda
sta su un database. Lo scambio in tempo reale resta su MQTT: il database è una copia di sicurezza per gli stessi dati.

## Dati nel database
- `pwreq/{topicId}_{struttura}_{username}`: l'ultima richiesta di cambio o reset password di un medico. È
  cifrata con la chiave pubblica dell'amministratore: il database non la può leggere in chiaro. Le regole
  permettono di leggere un documento solo se se ne conosce l'id, non di elencare la raccolta.
- `ctl/{topicId}_{struttura}`: le modifiche di controllo dell'amministratore (attivazione account, nome
  e specializzazione, email dei medici, configurazione). Sono cifrate con il Codice Stanza e firmate
  ECDSA. Le strutture le leggono al login e ogni minuto.
- `outbox/{topicId}_{struttura}`: la coda di una struttura, cioè le visite Network non ancora confermate.
  Campi: `payload` (testo cifrato AES-GCM con il Codice Stanza), `updatedAt` (data di scrittura).
- `ack/{topicId}_{struttura}`: le conferme di ricezione, cifrate con il Codice Stanza.
  Campi: `payload`, `updatedAt`.
- `consent/{topicId}_{tvId}`: la conferma di consenso del paziente (OTP e firma), cifrata con la chiave
  della singola visita. Il paziente la scrive, il medico la rilegge se il broker non l'ha consegnata.
  Campi: `payload`, `updatedAt`. Un documento per visita.
- `selfbackup/{topicId}_{struttura}`: lo stato completo della struttura, visite Centro comprese, cifrato con
  il Codice Stanza. Un solo documento per struttura, sovrascritto a ogni salvataggio (al massimo una volta al
  minuto). Serve a ripristinare un dispositivo nuovo.
- `urgent/{topicId}_{struttura}`: l'ultimo evento di seconda opinione urgente (richiesta, annullamento,
  accettazione, rifiuto), cifrato. Il ricevente lo applica solo se ha meno di 5 minuti e non lo ha già visto.
- Le regole non permettono né di elencare le raccolte né di cancellare un documento dal client. Per questo
  i documenti di `consent` si accumulano, uno per visita. Una procedura di pulizia è ancora da fare.
- Nel database non compaiono in chiaro né nomi, né date, né note dei pazienti. Il `topicId` è un hash
  (SHA-256) del Codice Stanza.
- Le visite Centro non escono mai dal dispositivo e quindi non entrano nella coda.

## Notifiche via e-mail all'amministratore (dal 11/12/2026)
- Quando un medico chiede un cambio o un reset password, il suo browser invia una e-mail
  all'amministratore tramite EmailJS (fornitore esterno, già usato per le e-mail ai pazienti).
- Il testo contiene: nome del medico, username, struttura, data e ora. Non contiene la password.
- L'indirizzo dell'amministratore sta nel canale di controllo cifrato (`adminNotifyEmail`), non nel sorgente.
- Dato da trattare: nome e username del medico passano a EmailJS. Va inserito nell'elenco dei fornitori
  e verificato l'accordo con EmailJS, a cura del titolare.
- Le richieste già gestite vengono ricordate nel browser dell'amministratore (`tv_admin_pw_handled`):
  senza questo elenco, una richiesta chiusa potrebbe tornare in lista.

## Autenticazione dei medici (Firebase Authentication)
- Dal 11/12/2026 le password dei medici sono gestite da Firebase Authentication (email e password).
  Firebase conserva l'hash della password, non la password in chiaro.
- Le email dei medici non sono nel sorgente. Viaggiano cifrate nella raccolta `ctl` e vengono
  inserite dall'amministratore dal pannello "Gestione utenti".
- Per la transizione, il vecchio controllo (hash PBKDF2 nel sorgente pubblico) resta attivo finché
  ogni medico non ha effettuato un accesso Firebase. Alla prima connessione riuscita l'account viene
  creato con la stessa password.
- Il recupero password è via email, con il link inviato da Firebase all'indirizzo del medico.
- Le chiamate a Firebase Authentication da browser usano la chiave web pubblica del progetto, che
  da sola non permette di leggere o modificare dati.

## Fornitore e luogo
- Firebase (Google), progetto `olovisita`, piano Spark (gratuito).
- Database Firestore in regione `europe-west3` (Francoforte). La località è fissa e non si può cambiare.
- Gemini in Firebase e Google Analytics sono disattivati.
- I backup programmati non sono attivi: richiedono il piano Blaze.
- Da verificare: l'accordo sul trattamento dei dati (DPA) con Google per Firebase, a cura del titolare.
- Firebase Authentication attivato con il solo metodo email e password.

## Accesso
- Le visite e le modifiche di controllo non richiedono identità: il client legge e scrive con il Codice
  Stanza, come descritto sopra.
- I medici accedono con Firebase Authentication (vedi sezione dedicata). L'accesso al sistema resta
  comunque legato alla conoscenza del Codice Stanza.
- Le regole (`firebase/firestore.rules`) accettano solo i percorsi `outbox`/`ack` con un ID nel formato
  atteso, e solo le operazioni di lettura per documento e di scrittura. Non è possibile elencare le
  collezioni, né cancellare, né leggere altri percorsi.
- Chi conosce il Codice Stanza può calcolare il percorso. Chi non lo conosce non lo trova, perché
  l'ID è un hash del codice. La chiave web del progetto è pubblica nel sorgente, come previsto da
  Firebase: da sola non permette di leggere nulla.

## Rischi residui
1. **Nessuna identità per struttura.** Un utente con il Codice Stanza può scrivere nella coda di
   entrambe le strutture. È la stessa soglia del canale MQTT.
2. **Documenti non cancellabili.** Le regole non permettono la cancellazione. Le visite confermate
   restano nel database come testo cifrato. Serve una procedura di pulizia, da fare con privilegi
   amministrativi, oppure una regola di scadenza.
3. **Piano gratuito.** Le quote Spark vanno verificate sulla pagina prezzi ufficiale prima del
   deploy in produzione. Non sono state misurate sul volume reale.
4. **Polling.** Ogni struttura legge la coda dell'altra ogni 60 secondi quando è aperta. Le letture
   crescono con il numero di schede aperte.

## Rischi residui sull'autenticazione
5. **Registrazioni libere.** Chiunque conosca la chiave web del progetto può creare un account Firebase
   con un'email qualsiasi. Non dà accesso ai dati, perché l'app controlla comunque username e Codice
   Stanza. Va comunque eliminato dal lato del titolare con il passaggio a un modello in cui gli account
   sono creati solo dall'amministratore.
6. **Email nel database.** Le email dei medici sono dati personali. Sono cifrate con il Codice Stanza,
   ma chi conosce il Codice Stanza può leggerle.
7. **Password di partenza ancora valida.** Un medico che ha cambiato la password via email può ancora accedere
   con la vecchia password di partenza finché il vecchio controllo non viene rimosso.
8. **Transizione.** Finché il vecchio controllo è attivo, le password restano anche nel sorgente
   pubblico sotto forma di hash PBKDF2. Vanno rimosse quando tutti i medici hanno migrato.

## Decisioni richieste al titolare
- Accettare il rischio 1 per la fase attuale, oppure chiedere l'autenticazione per struttura.
- Decidere la procedura di pulizia dei documenti confermati (rischio 2).
- Confermare il piano Spark o passare a Blaze, con il costo mensile.
- Decidere quando rimuovere il vecchio controllo delle password (rischio 7).
- Confermare EmailJS come fornitore per le notifiche di richiesta password, con il trattamento di
  nome e username dei medici (vedi sezione Notifiche).
- Decidere se limitare la creazione degli account a un intervento dell'amministratore (rischio 5).
