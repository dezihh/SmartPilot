# Portainer

Rezept für das Lesen von Containern, Stacks, Images und Systemstatus direkt
aus Portainer — ohne MCP-Sidecar. Beim Anlegen einer Fähigkeit werden
Portainer-URL, API-Key, Endpoint-ID und Auslöser pro Fähigkeit gesetzt und die
benannte HTTP-Verbindung `${cap}_api` erzeugt; alle Funktionen sind lesend,
die LLM-Abfrage ist fest im LLM-Modus (keine Moduswahl pro Fähigkeit). Jede
Fähigkeit kann ihre eigene Portainer-Instanz ansprechen. Die Vorlage trägt
Version 1.5.1.

## Fragen bei der Vorlagen-Installation

Die Vorlage speichert keine Verbindungsdaten. Bei der Installation der
Vorlage werden keine Portainer-Parameter abgefragt.

## Fragen beim Anlegen einer Fähigkeit

| Frage | Bedeutung |
|---|---|
| `base_url` | Portainer-URL ohne `/api`, z. B. `http://192.168.10.3:9000`; URL-Feld der Fähigkeit (kein Standardwert) |
| `api_key` | API-Key aus Portainer (My account → Access tokens); maskiert pro Fähigkeit gespeichert |
| `endpoint_id` | Umgebungs-ID der Fähigkeit, Standard `1` (in Portainer unter „Environments“/Endpunkte nachsehen) |
| `triggers` | Kommagetrennte Auslöser/Wortfolgen für die LLM-Abfrage, z. B. `portainer, welche container laufen`; Standard sind die bisherigen festen Portainer-Auslöser (Einzeilen-Textfeld) |

## Sicherheit

- Der API-Key wird pro Fähigkeit maskiert gespeichert und nur an die
  Verbindung gesendet. Beim Bearbeiten der Fähigkeit leer lassen = das
  gespeicherte Secret bleibt unverändert.
- `base_url` ist ein URL-Feld der Fähigkeit (`type: "url"`): Der Haken „Ziel
  liegt im lokalen Netz“ und eine Bestätigung sind pro Fähigkeit nötig, wenn
  Portainer im LAN läuft; das Manifest setzt kein `allowPrivate`. Loopback-
  und Metadaten-Adressen (`localhost`, `127.0.0.1`, `::1`, `169.254.169.254`)
  sind immer gesperrt.
- Die Verbindung darf nur die konfigurierte Base-URL erreichen; Pfade können
  den Host nicht verlassen.
- Die Auslöser sind pro Fähigkeit im Feld `triggers` konfigurierbar
  (kommagetrennt; Standard = die bisherigen festen Auslöser). Eine exakte
  Kollision mit den Auslösern einer anderen Fähigkeit verhindert das Anlegen.
  Für eine zweite Portainer-Instanz eigene, disjunkte Auslöser vergeben (z. B.
  `portainer zwei, container labor`), eine eigene URL und einen eigenen
  API-Key eintragen.
- Bei einer Rotation den Key in Portainer erneuern und die Fähigkeit mit dem
  neuen Parameter bearbeiten oder neu anlegen.

## Funktionen

| Funktion | Inhalt |
|---|---|
| `${cap}_system` | Version und Erreichbarkeit |
| `${cap}_endpoints` | Umgebungen mit Name, URL, Status |
| `${cap}_containers` | Container inkl. gestoppter |
| `${cap}_stacks` | Stacks mit Status |
| `${cap}_images` | Docker-Images |
| `${cap}_container_inspect` | Details zu einem Container (`id`) |

## KI-Abfrage

Die Vorlage bringt einen eigenen Vorgang `${cap}` (`mode: "llm"`, nur
lesend, ohne Bestätigung) mit: Er beantwortet freie Fragen zu Systemstatus,
Umgebungen (Endpoints), Containern, Stacks und Images ausschließlich über die
freigegebenen Portainer-Funktionen (siehe Werkzeugliste); die Werkzeugliste
des Vorgangs ist fest auf die Portainer-Funktionen begrenzt. Die Arbeitsweise ist fest `llm` (keine
Moduswahl pro Fähigkeit); die Auslöser kommen aus dem Feld `triggers`
(kommagetrennt, Standard = bisherige feste Auslöser, z. B.
`portainer, welche container laufen`). Ohne genannte Endpoint-ID nutzt er die
in der Fähigkeit konfigurierte `${endpoint_id}`. Bei fehlender Verbindung oder
Zugriffsfehler antwortet er ehrlich statt zu raten und gibt keine API-Keys,
Tokens oder internen URLs aus. Beispielanfragen: „Welche Container laufen?“,
„Wie ist der Portainer-Status?“, „Welche Images gibt es?“, „Welche Stacks gibt
es?“. Die KI-Ausfüllhilfe schlägt beim Anlegen Titel und Auslöser vor
(ungeprüfter Vorschlag, im Formular prüfen und übernehmen).

## Beispiele

| ID | Titel | Funktionen | Auslöser (`params.triggers`) |
|---|---|---|---|
| `system-status` | Portainer-Status | `${cap}_system`, `${cap}_endpoints` | Portainer-Status und Umgebungen |
| `containers` | Container-Übersicht | `${cap}_containers` | Container-Liste und -Status |
| `container-details` | Container-Details | `${cap}_containers`, `${cap}_container_inspect` | Details zu einem Container |
| `images` | Images | `${cap}_images` | Image-Liste |

Die Beispiele sind Client-Voreinstellungen und enthalten keine Secrets sowie
keine `base_url`/`api_key` und keine `endpoint_id`; jedes Beispiel bringt
eigene, untereinander disjunkte `params.triggers` passend zu seinem
Funktionsumfang mit. Alle Felder (auch `triggers`, `base_url`, `api_key` und
`endpoint_id`) lassen sich vor dem Anlegen im Formular bearbeiten; die
Fähigkeit nutzt sonst die beim Anlegen angegebenen Werte (Standard-Endpoint
`1`). Für eine zweite Portainer-Instanz eigene, disjunkte Auslöser eintragen.

## Endpoint-Hinweis

Offline- oder Edge-Endpoints können Fehler liefern (z. B. „No Edge agent
registered“ bei Edge-Endpoints ohne Agent). Die Endpoint-ID in Portainer unter
„Environments“ (Endpunkte) prüfen; nach dem Anlegen der Fähigkeit lässt sich
die Liste auch über die Funktion `${cap}_endpoints` abfragen.

## Vorlagen-Update

Bestehende Fähigkeiten und Snapshots bleiben unverändert. Für die
konfigurierbaren Auslöser und die feste LLM-Abfrage die Vorlage aktualisieren
und danach eine neue Fähigkeit aus der Vorlage anlegen (oder die Fähigkeit aus
der aktualisierten Vorlage neu erstellen); nur so erhält die Fähigkeit den
Vorgang `${cap}` mit den freigegebenen Portainer-Werkzeugen und dem Feld
`triggers`.

## Vorschau/Ausführung prüfen

Im Vorschau-Bereich des Fähigkeiten-Dialogs führt **„Vorschau“** die komplette
ungespeicherte Fähigkeit aus (erst `/preview`, dann `/preview/execute` mit
identischem Payload) und zeigt die tatsächliche Ausgabe inline in derselben
Karte (Eingabe, Modus, Werkzeuge, Dauer) mit den aktuellen Formularwerten
(z. B. `base_url`, `api_key`, `endpoint_id`): Es wird nichts gespeichert, keine
DB-Verbindung verwendet und der HTTP-Cache der Vorschau-Verbindungen nicht
genutzt; weder Trace noch Secrets werden ausgegeben. Bei `llm`/`hybrid` muss
der KI-Akzeptanztest bestanden sein (`llm_check_required`). Ein LAN-Ziel
braucht den Haken „Ziel liegt im lokalen Netz“ und die Bestätigung; bei
Gefahren-/Schreib-/Shell-/MCP-Fällen ist der Bestätigungshaken nötig
(`dangerous_ack`). Ein Testziel-Auswahlfeld oder ein separater
Einzel-Befehlslauf existiert nicht mehr.

## Nach dem Anlegen der Fähigkeit

1. Beim Anlegen der Fähigkeit `base_url`, `api_key`, die passende
   `endpoint_id` (in Portainer unter „Environments“, meist `1`) und die
   `triggers` eintragen/prüfen (für eine zweite Portainer-Instanz eigene
   Auslöser); ein LAN-Ziel braucht den Haken „Ziel liegt im lokalen Netz“ und
   die Bestätigung. Nach dem Anlegen optional `${cap}_endpoints` ausführen.
2. `${cap}_containers` oder `${cap}_stacks` abfragen oder direkt die
   KI-Abfrage `${cap}` nutzen (z. B. „Welche Container laufen?“).
3. Bei Bedarf die Parameter (z. B. `base_url`, `endpoint_id`, `triggers`) in
   der Fähigkeit bearbeiten; `api_key` leer lassen behält das gespeicherte
   Secret.
