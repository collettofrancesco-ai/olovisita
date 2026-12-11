# Scheda per il DPO: coda delle visite programmate su Firebase Firestore

## Scopo
Una visita Network programmata da una struttura deve arrivare all'altra anche se chi l'ha creata
chiude il PC subito dopo. Il broker MQTT pubblico non conserva i messaggi retained, quindi la coda
sta su un database. Lo scambio in tempo reale resta su MQTT, come prima.

## Dati nel database
- `outbox/{topicId}_{struttura}`: la coda di una struttura, cioè le visite Network non ancora confermate.
  Campi: `payload` (testo cifrato AES-GCM con il Codice Stanza), `updatedAt` (data di scrittura).
- `ack/{topicId}_{struttura}`: le conferme di ricezione, cifrate con il Codice Stanza.
  Campi: `payload`, `updatedAt`.
- Nel database non compaiono in chiaro né nomi, né date, né note dei pazienti. Il `topicId` è un hash
  (SHA-256) del Codice Stanza.
- Le visite Centro non escono mai dal dispositivo e quindi non entrano nella coda.

## Fornitore e luogo
- Firebase (Google), progetto `olovisita`, piano Spark (gratuito).
- Database Firestore in regione `europe-west3` (Francoforte). La località è fissa e non si può cambiare.
- Gemini in Firebase e Google Analytics sono disattivati.
- I backup programmati non sono attivi: richiedono il piano Blaze.
- Da verificare: l'accordo sul trattamento dei dati (DPA) con Google per Firebase, a cura del titolare.

## Accesso
- Nessun login. Il client legge e scrive senza identità.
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

## Decisioni richieste al titolare
- Accettare il rischio 1 per la fase attuale, oppure chiedere l'autenticazione per struttura.
- Decidere la procedura di pulizia dei documenti confermati (rischio 2).
- Confermare il piano Spark o passare a Blaze, con il costo mensile.
