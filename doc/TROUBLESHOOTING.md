# Fehler beheben

Arbeite immer von innen nach außen: Funktion, Vorgang, Gateway, Lambda, Alexa.
Der Monitor spart bei der Fehlersuche mehrere externe Schichten.

## Admin-Oberfläche

### Inhalte laden nicht

1. Prüfe, ob der Gateway-Prozess läuft.
2. Prüfe Host und `PORT`.
3. Trage den exakten Wert aus `ADMIN_TOKEN` rechts oben ein.
4. Prüfe Browser-Netzwerkfehler und Gateway-Log.

### Login plötzlich für alle gesperrt (429)

Hinter einem Reverse-Proxy ohne `TRUST_PROXY` sieht das Gateway nur die
Proxy-IP. Dann teilen sich alle Clients ein Login-Limit (10/min), und ein
einziger Angreifer kann den Admin-Login sperren. Setze `TRUST_PROXY=1`
(ein Hop) und starte das Gateway neu.

### Konfigurieren meldet „Bestätigung erforderlich“

Das ist beabsichtigt: Ein Parameter fließt in `shell()`, `command`, `args`
oder `env`, und sein Wert hat sich geändert. Erst nach ausdrücklicher
Bestätigung wird gespeichert.

## Sprache

### Login erscheint in falscher Sprache

Die Login-Seite hat keinen Sprachumschalter; sie folgt der Basiseinstellung
`ui_language` (Tab **Basiseinstellungen**, „Sprache der Oberfläche“). Prüfe
dort den Wert: exakt `de` → deutscher Login, `en` → englischer Login. Fehlt der
Wert, ist er leer, ungültig oder die Datenbank nicht lesbar, zeigt der Login
**englisch** (statisches HTML/JS ist englisch; `GET /admin/login-config`
liefert dann 200 `en`). Eine frische Datenbank startet mit `ui_language=de`,
also deutsch. Die Login-Seite nutzt keinen `localStorage`; alte
Umschalter-/Cache-Hinweise sind überholt. Bei 401 auf `login-config`,
`js/i18n.js` oder einem `i18n-dict-*.js`-Modul prüfen, ob die öffentlichen
Login-Assets ohne Session ausgeliefert werden (siehe
[Referenz](REFERENCE.md#sprach-settings)); im Zweifel Browser-Cache leeren und
die Seite neu laden.

### Deutsche Paketnamen/-texte in englischer Oberfläche

Die Admin-UI ist englisch (`ui_language=en`), aber Paket-Kacheln, Dialoge oder
Hinweise zeigen deutsche Namen/Texte (z. B. „Shell-Aufrufe“ statt „Shell
Commands“).

**Ursache:** Die EN-Paketmanifeste sind übersetzt; angezeigt wird aber das
gespeicherte Manifest des installierten Snapshots, nicht der gerade aktive
Registry-Kanal. Deutsche Namen entstehen durch ein DE-installiertes Paket
und/oder `registry_language=de` (Standard). Fähigkeits- und Vorgangstitel sind
Nutzerdaten/Snapshots und werden nie automatisch übersetzt.

**Lösung:**

1. In den **Erweiterten Einstellungen** das Auswahlfeld `registry_language`
   (`de`/`en`) prüfen und auf `en` stellen. Ist die UI englisch und der Kanal
   noch deutsch, zeigt das Banner `#pkg-language-notice` unter der Statuszeile
   den Button „Registry auf EN/DE umstellen“; er setzt nur `registry_language`
   auf die aktuelle UI-Sprache, installierte Pakete bleiben unverändert.
2. Betroffene Pakete im **Paketdialog** einzeln neu installieren. Bei Mismatch
   zeigt die Kachel „Installiert: DE · Registry: EN“ (bzw. englisch
   „Installed: DE · Registry: EN“), der Dialog nennt installierte und
   Registry-Sprache und beschriftet den Button „Auf EN neu installieren“
   (`Reinstall in EN`). Der Reinstall derselben Version aus dem aktiven Kanal
   nutzt dessen Manifest; `keep` erhält lokale Änderungen, `take` übernimmt
   die Paketversion, `dangerousAck` bleibt unverändert.
3. **Fähigkeiten behalten ihre Snapshots** (Titel, Auslöser, Templates): Ein
   Reinstall der Vorlage ändert sie nicht. Für Englisch eine **neue** Fähigkeit
   aus der EN-Vorlage anlegen oder bestehende Texte bewusst von Hand anpassen;
   eine automatische Trigger-Übersetzung gibt es nicht.
4. Ist die Registry offline oder liefert Fehler, gibt es keinen Mismatch-Chip;
   ebenso nicht bei lokalen Paketen ohne Registry-Eintrag, Altbestand ohne
   bekannte Manifest-Sprache (`language: null`) oder gleicher Basissprache
   (`de-DE` vs. `de`).

### UI EN, Fähigkeitsantwort DE

Die UI-Sprache (`ui_language`) übersetzt nicht die installierten Fähigkeiten:
Titel, Auslöser, Templates/Beschreibungen in Fähigkeit-Snapshots bleiben in
der Sprache, in der sie angelegt wurden. Für Englisch `registry_language=en`
setzen (Auswahlfeld in den Erweiterten Einstellungen), die EN-Vorlage aus
`packages/en` installieren bzw. neu installieren („Auf EN neu installieren“)
und eine **neue** Fähigkeit aus der englischen Vorlage anlegen (bestehende
Fähigkeiten bleiben Snapshots; der Reinstall der Vorlage ändert sie nicht).
Eigene Prompts/Trigger von Hand anpassen; eine automatische Trigger-Übersetzung
gibt es nicht.

### EN-Vorlagen vollständig prüfen (Checkliste)

Für den finalen Test der englischen Vorlagen sind drei getrennte Schalter nötig:

1. **Paketkanal:** `registry_language=en` (Erweiterte Einstellungen) setzen und
   die Vorlage aus dem EN-Kanal installieren bzw. bei gleicher ID und Version
   neu installieren (Reinstall gleicher Version). Registry-Cache (60 s,
   „Registry prüfen“ umgeht ihn) und die CDN-Kopie von
   `raw.githubusercontent.com` (bis zu 5 min) beachten.
2. **Oberfläche:** `ui_language=en` speichern (lädt die Seite neu) und den
   Browser neu laden; dann Dialogtexte, Feldlabels, Titel-Platzhalter und den
   KI-Wunsch-Platzhalter prüfen.
3. **KI-Ausfüllhilfe:** zusätzlich `assistant_language=en` setzen und den
   **KI-Akzeptanztest erneut laufen lassen**. Der Fingerprint bindet
   `getAssistantLanguage()`; sonst bleibt das Ergebnis `stale` und der
   Assist-Aufruf wird mit `llm_check_required` (HTTP 422) abgelehnt.
4. **Neue Fähigkeit anlegen:** Bestehende Fähigkeiten sind Snapshots und bleiben
   deutsch; ein Reinstall der Vorlage ändert sie nicht. Die englischen Texte
   daher an einer neu aus der EN-Vorlage angelegten Fähigkeit prüfen.

### LLM-Check nach Sprachwechsel stale

Beabsichtigt: Der Fingerprint des KI-Akzeptanztests enthält Modellname,
Endpoint, Prüfversion und die aktive Antwortsprache (`assistant_language`).
Ein Wechsel `de`↔`en` macht das gespeicherte Ergebnis deshalb `stale` (DE bleibt
bitgleich, EN hat einen eigenen Hash); Alt-Ergebnisse ohne `language` gelten
als `de`. Einfach **KI-Akzeptanztest starten**.

### Alexa EN mit deutscher Stimme/Rahmen

Alexa bleibt bis Schritt 4 auf **`de-DE`** (Interaktionsmodell, Lambda-Texte
`STRINGS`, Stimme). Bei `assistant_language=en` liefert das Gateway zwar den
englischen Kern, die Lambda rahmt ihn aber weiter deutsch ein — beabsichtigter
Übergang. In 0.17.0 wird keine Locale an die Lambda weitergegeben; englische
Antworten über Monitor/API prüfen, nicht über Alexa.

### Eigenes Prompt mit harten DE-Formatregeln

Nutzereditierte Prompts und Beschreibungen werden nicht umgeschrieben. Im
EN-Modus hängt das Gateway eine englische Laufzeitinstruktion idempotent ans
Promptende an; harte eigene Regeln im Prompt (z. B. Dezimalkomma, deutsche
Begriffe/Feldnamen, feste Formatvorlagen) werden dadurch nicht automatisch
ersetzt. Betroffene Prompts (System-/Inventory-/Hybrid-Prompts der Aktionen)
auf Englisch anpassen; `seedPrompts` bleibt die deutsche Referenz.

### EN-UI zeigt generische EN-Fehlermeldung

Die EN-UI übersetzt API-Fehler clientseitig: zuerst über einen stabilen
`code` (13 Codes, u. a. `invalid_language`, `invalid_param_value`,
`name_conflict_exact`, `name_conflict_similar` und
`invalid_action_mode_for_rules`), dann
über verankerte bekannte Textmuster (inklusive häufiger Wrapper wie
`Vorlage: ...`,
`ruleDefaults: ...`, `Beispiel "...": ...`, `param "...": default ...` und
`Manifest nicht ladbar (...)`). Ein unbekannter oder mehrfach verschachtelter
Backend-Fehler (oder eine ungematchte Meldung) zeigt deshalb eine generische
EN-Statusmeldung statt deutschem Rohtext; der Originaltext bleibt in `rawText`
erhalten (z. B. für Browser-Konsole oder direkte API-Antwort). Die
Backend-API-Rohtexte bleiben deutsch; neue Backend-Fehler ab 0.17.0 tragen
einen stabilen `code`.

### HTTP 400 `invalid_language` / zulässige Werte

Zulässig sind nur exakt `de` oder `en` (kein `EN`, kein Whitespace, keine
anderen Sprachen). `PUT /admin/api/settings` prüft `assistant_language` und
`ui_language` vor allen Schreibvorgängen atomar: ein ungültiger Wert liefert
HTTP 400 mit `code: "invalid_language"` und speichert keinen Key desselben
Requests. `POST /admin/api/backup/restore` validiert die Sprach-Keys aus der
Sicherung genauso **vor** jeglicher Änderung: ungültige Werte (auch `null`,
Zahl, leer oder `EN`) → HTTP 400 `invalid_language`, keine Teilanwendung;
alte Sicherungen ohne die Keys bleiben erlaubt, gültige `de`/`en` werden
wiederhergestellt. `POST /api/query` lehnt ein ungültiges `language` ebenfalls
mit HTTP 400 `invalid_language` **vor** Engine-/LLM-/Tool-Aufrufen ab (keine
Ausführung). `POST /admin/api/settings/restore-defaults` setzt beide auf `de`
und erhält `seed_profile` sowie `entity_index*`. Fehlende oder gespeicherte
ungültige Werte in der DB (direkte DB-Manipulation/Altbestand) fallen in der
Admin-UI/KI auf `de` zurück, die Login-Seite zeigt dann Englisch; `language`
am `/api/query` hat Vorrang vor `assistant_language`.

## KI-Akzeptanztest

### Status ist unklar oder „veraltet“

Die Karte **KI-Akzeptanztest** (Tab **Basiseinstellungen**) zeigt einen von fünf
Zuständen: `missing` („Kein Modell konfiguriert“ — `LLM_MODEL`/`LLM_BASE_URL`
fehlen), `unchecked` (noch nicht geprüft), `passed`, `failed` oder `stale`
(„Veraltet“). „Veraltet“ bedeutet: Modellname, Endpoint, Prüfversion oder die
Antwortsprache (Fingerprint) haben sich seit dem letzten Lauf geändert — ein
Zeitablauf existiert nicht. Ein Sprachwechsel `de`↔`en` macht das Ergebnis
beabsichtigt `stale`; dann einfach **KI-Akzeptanztest starten**.

Im produktiven Betrieb (`NODE_ENV=production`) startet der Test beim Start
automatisch im Hintergrund; in dev/test nur auf Knopfdruck oder mit
`LLM_CHECK_ON_STARTUP=1` (`0` schaltet den Auto-Lauf ab). Zur Diagnose im
Gateway-Log: `llm_check_started`, `llm_check_result` (passed/score/detail) und
`llm_check_skipped` mit Grund; Logs enthalten keine Secrets und keine
Endpoint-URL.

## Tool-Registry

### „Tools abfragen“ liefert nichts

1. Prüfe, ob der MCP-Dienst aus der Gateway-Laufzeit erreichbar ist.
2. Verwende bei Docker keinen nur auf dem Host gültigen Namen wie `localhost`.
3. Prüfe Transport und URL einschließlich `/mcp` beziehungsweise `/mcp/v1`.
4. Prüfe Bearer-Token und dessen Rechte.
5. Bei stdio: Prüfe, ob Befehl und Paket im Gateway-Container vorhanden sind.
6. Lies den konkreten Fehler im Gateway-Log.

### Werkzeugname stimmt nicht

Toolnamen kommen vom MCP-Server und können sich zwischen Versionen ändern.
**Tools abfragen** ist die Quelle der Wahrheit. Passe Templates erst nach
dieser Prüfung an.

### SearXNG-/Music-Assistant-Health rot (Handshake steht)

- **`music-assistant` (1.1.10):** Der Health-Check prüft nach dem
  MCP-Handshake zusätzlich das Werkzeug `players_list_players`
  (`healthTool`). Ältere `ma-provider-mcp`-Plugin-Stände ohne dieses Werkzeug
  melden Health rot, obwohl der Handshake steht — dann das Plugin aktualisieren
  und erneut prüfen.
- **`searxng` (1.0.5):** Der Health-Check prüft **nur** den Sidecar-MCP-
  Handshake (`mcp-searxng`), **nicht** die HTTP-Erreichbarkeit der
  SearXNG-Instanz. Eine rote Suche bei grünem Health liegt deshalb meist an
  `searxng_url`/JSON-API (`search.formats` enthält `json`), nicht am Handshake.
- **`web_url_read`-SSRF:** Das MCP-Werkzeug `web_url_read` (`searxng` 1.0.5,
  `brave-search` 1.1.5) ruft URLs aus LLM-/Nutzerkontext direkt im
  Gateway-Container ab; der Gateway-`http()`-SSRF-Schutz gilt **nicht**
  (interne/LAN-Ziele, Prompt-Injection-/Fremdinhalt-Risiken). Abhilfen:
  `web_url_read` aus `allowTools` entfernen, den Container-Egress per
  Firewall/Docker-Netzwerk beschränken oder Paket/Werkzeug nicht einsetzen.

## Index

### Probe liefert keine Treffer

1. Prüfe zuerst, ob das konfigurierte MCP-Werkzeug existiert.
2. Prüfe das Ergebnis des Extraktions-Templates.
3. Jede Zeile muss dem Format `id|area|state|unit|name|extra` entsprechen.
4. Suche testweise nach einem Teil der bekannten ID.
5. Ergänze einen Alias, wenn gesprochener und technischer Begriff abweichen.
6. Speichere die Index-Quelle erneut, wenn ihre Konfiguration geändert wurde;
   dadurch wird der Index-Cache verworfen.

### Index wirkt veraltet

Prüfe `ttlMs`. Innerhalb dieses Fensters ist ein älterer Zustand beabsichtigt.
Für schreibende Aktionen darf der Index nur die Ziel-ID liefern; der Erfolg
des Service-Aufrufs kommt vom Werkzeug.

Es gibt kein regelmäßiges Polling: Nach TTL-Ablauf wird erst bei der nächsten
Indexnutzung neu geladen. Details und weitere Cachearten stehen unter
[Cache und Aktualität](CACHE.md).

## Funktionen

### „Ausführen“ bleibt leer

1. Prüfe den Trace auf einen fehlgeschlagenen Preheat-Aufruf.
2. Prüfe Toolnamen und Argumente.
3. Prüfe, ob alle `args.*`-Felder ein Parameter-Schema besitzen.
4. Beachte: Lokale Jinja-`set`-Variablen sind in dynamischen
   `mcp.call`-Argumentobjekten nicht verfügbar.
5. Prüfe verschachtelte `fn(...)`-Aufrufe auf Zyklus oder Tiefe über drei.

### `[object Object]` oder unlesbarer Text

Verwende strukturierte JSON-Felder bei `http()`. MCP-Helfer liefern Text; das
Template muss daraus eine sprechbare Ausgabe bilden.

## Vorgänge

### Falscher Vorgang wird gewählt

1. Prüfe Trigger-Phrasen beider Vorgänge.
2. Verwende natürliche vollständige Fragen.
3. Erhöhe den Fuzzy-Schwellwert bei zu vielen falschen Treffern.
4. Prüfe die tatsächlich gewählte Route im Monitor-Trace.

### Frage fällt immer an den Agenten

Mindestens eine Trigger-Phrase muss ausreichend ähnlich sein und der Vorgang
muss aktiv sein. Teste zunächst die Phrase wörtlich.

### Vorgang folgt Regeln: Arbeitsweise-Sync und Modusgrenzen

Bei einer Aktion einer Fähigkeit mit `mode_from_rules` (z. B. `shell-command`,
`open-meteo-wetter`) erlaubt `PUT /admin/api/actions/:id` die Modi
`deterministic`, `hybrid` und `llm`, begrenzt auf den Vorlagenrahmen des
gespeicherten Snapshots; ein nicht erlaubter Zielmodus (z. B. `llm` bei einem
Alt-Snapshot ohne `llm`) wird mit HTTP 400
`code: "invalid_action_mode_for_rules"` abgelehnt (kein Schreibvorgang). Ein
Moduswechsel synchronisiert `packages.rules.modes` der Fähigkeit atomar als
Singleton (`[zielmodus]`), zieht bei echtem Wechsel `mode`/`system_prompt`/
`tools` der Zielaktion aus der aufgelösten Snapshot-Aktion nach und
aktualisiert `package_items.content_hash` atomar (kein Schein-Konflikt);
andere Regeln und Snapshot-Manifest bleiben unverändert, Fehler rollen zurück.
Die Antwort enthält `rulesSynced: true`; der Aktionseditor zeigt
Modus-Sperre/Sync-Hinweis verständlich (DE/EN) an. Die Arbeitsweise-Auswahl
(Radio mit drei Slots, nicht erlaubte Modi deaktiviert) im Fähigkeitendialog
folgt damit dem Vorgangs-Editor; ein PATCH ohne `modes` erhält den
gespeicherten Modus. Rename der Aktion oder Aktionen ohne `mode_from_rules`
bleiben unverändert (`rulesSynced: false`).

## Agent

### Agent ruft kein Werkzeug auf

1. Prüfe, ob das Werkzeug in der globalen und gegebenenfalls
   vorgangsspezifischen Auswahl freigegeben ist.
2. Prüfe, ob **Tools abfragen** ein vollständiges JSON-Schema zeigt.
3. Beschreibe Zuständigkeit und Kaskade im richtigen Inventory-Prompt.
4. Prüfe, ob das Modell Tool-Calling unterstützt.

### Agent erfindet ID oder bestätigt ohne Ausführung

Schärfe die Systemregel: IDs nur aus aktuellen Tool-Ergebnissen übernehmen und
Aktionen erst nach erfolgreichem Aufruf bestätigen. Prüfe anschließend den
Trace, nicht nur den Antworttext.

### Agent antwortet leer oder ungültig

- Modell muss JSON zuverlässig liefern.
- Bei Reasoning-Modellen `llm_max_tokens` ausreichend groß wählen.
- Tool-Deadline und maximale Runden prüfen.
- Rohantwort und Validierungsfehler im Log ansehen.

## HTTP und Shell

### HTTP-Daten lassen sich nicht als JSON verwenden

Die Antwort kann größer als `http_body_cap` sein und wird dann als Rohtext
behandelt. Verwende einen schlankeren Endpoint oder erhöhe das Limit bewusst.

### Uptime ist zu klein

In Docker liest `/proc/uptime` möglicherweise die Container- statt der
Host-Laufzeit. Für Hostdaten ist eine ausdrücklich freigegebene externe Quelle
nötig.

### Portainer-Vorschau/Ausführung prüfen (Vorlage 1.5.0)

- Im Vorschau-Bereich des Fähigkeiten-Dialogs führt der Knopf **„Vorschau“**
  die komplette ungespeicherte Fähigkeit aus (erst `/preview`, dann
  `/preview/execute` mit identischem Payload) und zeigt die tatsächliche
  Ausgabe inline in derselben Karte (Eingabe, Modus, Werkzeuge, Dauer); es
  wird nichts gespeichert, keine DB-Verbindung verwendet und der HTTP-Cache
  der Vorschau-Verbindungen nicht genutzt. Bei `llm`/`hybrid` ist der
  bestandene KI-Akzeptanztest Voraussetzung (`llm_check_required`).
- Typische Fehlercodes: `dangerous_ack` (Bestätigungshaken bei
  Gefahren-/LAN-/Schreib-/Shell-/MCP-Fällen setzen), `llm_check_required`
  (KI-Test), `preview_rate_limited` (zu viele Ausführungen), `no_action`,
  `llm_error`, `llm_invalid_response`, `preview_timeout`,
  `preview_loop_limit`, `preview_execute_failed`; bei Funktionen z. B.
  `lan_or_ssrf_blocked` (LAN-Haken/Ack bzw. URL-Ziel prüfen), `auth_failed`
  (API-Key/Rechte), `not_found` (URL/Pfad), `dns_failed`, `unreachable`,
  `connection_not_bound`.
- Die Alt-Endpunkte `/preview/function` und `/preview/run` sowie die früheren
  Blöcke „Verbindung testen“/„Testziel (Funktion)“/„Befehl testweise
  ausführen“ sind nicht mehr Teil der UI und bestehen nur zur Kompatibilität.
- Die Portainer-Vorlage 1.5.0 bringt einen LLM-Vorgang `${cap}` (fest
  `mode: "llm"`, keine Moduswahl pro Fähigkeit; nur lesend, ohne Bestätigung)
  mit konfigurierbaren Auslösern mit: Pflicht-Parameter `triggers`
  (einzeilig, kommagetrennt, Standard = bisherige feste Auslöser). Eine zweite
  Portainer-Instanz braucht eigene, disjunkte Auslöser; exakt gleiche Auslöser
  einer anderen Fähigkeit verhindern das Anlegen (409). Die KI-Ausfüllhilfe
  unterstützt Portainer und schlägt Titel, Auslöser und optional eine
  Funktionsauswahl aus der Vorlage vor (ungeprüft; optional begrenzte
  lesende GET-Tests über das KI-Testwerkzeug, Verbindungsdaten bleiben
  serverseitig); URL, API-Key und Endpoint-ID bleiben manuelle Eingaben unter
  „Fragen der Vorlage“ — Hinweis und Knopf „Zu den manuellen Feldern“ im
  Assist-Flow führen dorthin (auch nach der Übernahme); keine Secrets an die
  KI.
  Bestehende Fähigkeiten bleiben nach einem Vorlagen-Update unverändert — für
  die konfigurierbaren Auslöser die Vorlage aktualisieren und eine neue
  Fähigkeit anlegen; die Fallback-Texte nennen mögliche Ursachen (URL,
  LAN-Haken, API-Key prüfen).

### VictoriaMetrics-Ziel abgelehnt (Loopback/LAN)

- `metrics_url` des Pakets `victoriametrics-telegraf` (1.3.0) ist ein
  URL-Feld (`type: "url"`, Pflicht, kein Default) über die benannte Verbindung
  `${cap}_api`; es wird nicht mehr aus der Paket-Konfiguration geerbt.
- Parameter `profile` wählt `telegraf` (Standard) oder `node-exporter`
  (`job`, optional `instance`, `mountpoint`).
- Loopback-/Metadaten-Ziele sind **immer** gesperrt — auch mit LAN-Haken/Ack.
  Private LAN-Ziele brauchen die Checkbox „Ziel liegt im lokalen Netz“ und
  eine Bestätigung (`allowPrivate` setzt der Nutzer im Fähigkeitsformular).
- Bestehende Fähigkeiten mit älterem Snapshot (literale `http()`-URL) laufen
  weiter, sind aber ungehärtet und werden nicht automatisch umgeschrieben;
  zum Härten eine neue Fähigkeit aus der Vorlage anlegen.

### Shell: Kindprozess läuft weiter oder hängt

`shell()` startet `/bin/sh -c` als eigene Prozessgruppe und beendet bei
Timeout (5 s) oder 1-MB-Bufferlimit die gesamte Gruppe per `SIGKILL`
(Fallback direkter Prozess-Kill); ein Hard-Timer bis Promise-Settle
verhindert Hänger durch Pipes von Hintergrundjobs. `setsid`- oder
daemonisierende Kommandos können sich der Gruppe entziehen und überleben den
Abbruch. Es bleibt **keine Sandbox** (Container-Rechte, minimale Umgebung,
keine Dateisystem-/Netz-Isolation).

## Paketmanagement

### Paketliste bleibt leer

Das Gateway lädt die Registry über `raw.githubusercontent.com`
(`packages/<lang>/…`) und braucht dafür Internetzugang.

1. Prüfe das Setting `registry_language` (Default `de`, Select `de`/`en` in den
   Erweiterten Einstellungen); ein Wert außerhalb des Musters
   `^[a-z]{2}(-[a-z]{2})?$` fällt auf `de` zurück.
2. „Registry prüfen" umgeht den 60-Sekunden-Registry-Cache; ein Neustart leert
   ihn.
3. Ist die Registry nicht erreichbar, bleibt der Bereich „Verfügbar" leer und
   installierte Pakete zeigen „Update-Status unbekannt" (nie „aktuell").
4. Ohne Internet das Manifest **offline importieren** (unter „Erweitert &
   Sicherung" → Vorschau → installieren).

### Englischer Paket-Kanal (`registry_language=en`)

- **404 für `packages/en/...`:** Der Kanal ist über die Default-URL erst nach
  dem Merge auf `main` erreichbar. Vorher bewusst eine Branch-URL setzen
  (`PACKAGES_REGISTRY_URL=…/pkg-next/packages` oder den Arbeitsbranch, Container
  neu erstellen) und prüfen, dass die URL auf `…/packages` endet (die Sprache
  hängt das Gateway an). Ein Wert außerhalb des Musters
  `^[a-z]{2}(-[a-z]{2})?$` fällt auf `de` zurück.
- **Kanal wirkt verzögert:** Das Gateway cacht den Registry-Index 60 Sekunden
  („Registry prüfen" umgeht den Cache, Neustart leert ihn); nach einem Push
  kann die CDN-Kopie von `raw.githubusercontent.com` bis zu 5 Minuten alt sein.
- **Auswahlfeld `de`/`en`:** `registry_language` steht in den **Erweiterten
  Einstellungen** als Select `de` (Deutsch, Standard) / `en` (English) und
  wählt den Sprachkanal `packages/<lang>/` (`de`/`en`). Das Backend liest
  tolerant (`^[a-z]{2}(-[a-z]{2})?$`, Leerraum entfernt, Kleinschreibung;
  sonst `de`); ein per API/DB gesetzter Fremdwert (z. B. `fr`) bleibt
  serverseitig aktiv, das Select zeigt `de` und speichert beim nächsten
  Speichern der erweiterten Einstellungen `de`.
- **Paket bleibt deutsch:** Ein Kanalwechsel ändert nur Registry-Liste,
  Manifest-Quelle und Vorschau/README-Link; installierte Pakete werden weder
  abgemeldet noch gelöscht und behalten ihr gespeichertes Manifest, bis du sie
  einzeln neu installierst. Bei gleicher Version wie im DE-Kanal gibt es kein
  Update-Badge — Reinstall nutzen.
- **Mismatch-Chip und Banner:** Weicht die gespeicherte Manifest-Sprache vom
  Registry-Eintrag des aktiven Kanals ab (Basissprache verschieden, z. B. `de`
  vs. `en`), zeigt die Paket-Kachel „Installiert: DE · Registry: EN“; der
  Detail-Dialog zeigt installierte vs. Registry-Sprache und beschriftet den
  Button „Auf EN neu installieren“ (`Reinstall in EN`). Bei `ui_language` ≠
  `registry_language` zeigt das Banner `#pkg-language-notice` den Button
  „Registry auf EN/DE umstellen“ (setzt nur `registry_language` auf die
  UI-Sprache, installierte Pakete bleiben unverändert); vorhandene Mismatches
  erscheinen als zusätzlicher Hinweis (Singular/Plural) mit Anleitung zum
  Neuinstallieren. Kein Chip bei Registry offline/Fehler, lokalem Paket ohne
  Eintrag, Altbestand `language: null` oder gleicher Basissprache.
- **Lokale Änderungen bei Reinstall:** Der Reinstall ist ein Upsert (Vorlagen:
  Manifest, Titel, Regeln; Treiber: Items) und nutzt das Manifest des aktiven
  Kanals; `expectedVersion`, `dangerousAck` und die Parameterprüfung bleiben
  unverändert, ein Reinstall gleicher Version ist möglich. Lokal geänderte
  Items werden pro Element gemeldet; `keep` behält die lokale Änderung, `take`
  übernimmt die Paket-Version — ohne `take` bleibt die lokale Änderung
  erhalten.
- **Frischer Erststart bleibt standardmäßig deutsch:** Der Seed liegt im
  Gateway-Image und ist unabhängig von `registry_language` (nur solange keine
  Datenbank existiert). `SEED_ASSISTANT_LANGUAGE=en` wählt die englische
  Beispielvorlage (Manifest `open-meteo-weather.manifest.json`) und setzt
  `assistant_language` für eine frische Datenbank auf `en`; bestehende
  Datenbanken behalten ihren Wert. Für einen englischen Start sonst eine
  EN-Vorlage installieren und die Fähigkeit daraus anlegen.
- **Rückwechsel stellt alte Fähigkeitstexte nicht wieder her:** Bestehende
  Fähigkeiten sind Snapshots und behalten ihre gespeicherten Titel, Auslöser
  und Templates. Gewünschte Texte von Hand anpassen oder eine neue Fähigkeit
  aus der passenden Vorlage anlegen. Trigger werden nicht automatisch
  übersetzt.
- **Admin-UI/Engine/KI ab 0.17.0 DE/EN:** `ui_language` steuert Admin-UI,
  KI-Ausfüllhilfe und Index-Assistent, `assistant_language` die Engine-Antworten
  und den KI-Akzeptanztest; `registry_language` bleibt der separate
  Paketkanal. System-Prompts/Seeds bleiben deutsch als Referenz (EN-Instruktion
  am Promptende), Alexa bleibt bis Schritt 4 `de-DE`. EN-Auslöser sind
  englische Wortfolgen (z. B. trifft `weather today` „what's the weather
  today“ nicht); die englische Engine unterstützt sprachabhängige
  Konjunktionen, konfigurierte Trigger bleiben aber unverändert.

### Installation wird abgelehnt

1. „benötigt Gateway >= x.y.z" — `minGatewayVersion` des Pakets ist höher als
   die installierte Version; Gateway aktualisieren.
2. „Parameter … ist erforderlich" — Pflichtwert im Formular fehlt.
3. „Platzhalter … hat keinen Wert" — das Manifest nutzt `${…}`, das nicht in
   den Parametern steht.
4. Ungültiges Manifest — der Validator nennt die betroffenen Felder im
   Klartext.
5. Treiber mit `shell()`/stdio verlangen eine ausdrückliche Bestätigung per
   Checkbox im Detail-Dialog (`dangerousAck`). Vorlagen werden ohne
   Installations-Ack installiert; ihre Bestätigung erfolgt erst beim Anlegen
   einer Fähigkeit (`dangerous_ack`).
6. `victoriametrics-telegraf` 1.3.0 und `open-meteo-wetter` 1.3.0 verlangen
   `minGatewayVersion 0.19.0` (beim Gateway-Release 0.20.0 auf `0.20.0` heben;
   Gateways mit 0.19.0 kennen die neuen `llm`-Modusfelder noch nicht);
   ältere Gateways aktualisieren.

### Wetter-Parameter abgelehnt (HTTP 400 `invalid_param_value`)

`latitude` (−90..90), `longitude` (−180..180) und `forecast_days` (ganze Zahl
1–3) werden von Server und Formular geprüft (Dezimal mit **Punkt**, kein
Komma/Exponent, kein stilles Begrenzen). Ungültige Werte oder Änderungen
liefern HTTP 400 mit `code: "invalid_param_value"` und `param`; die UI-Number-
Felder setzen `min`/`max`/`step`. Unveränderte Altwerte (z. B.
`forecast_days=9`) bleiben per Großvater bei PATCH/Paket-Update erlaubt; eine
echte Änderung auf ungültig wird abgelehnt. Zeitzonen- und
Attributionsregeln prüft weiterhin nur der KI-Assistent.

### Namens-/Trigger-Kollision beim Bearbeiten (PATCH)

`PATCH /admin/api/capabilities/:id` prüft das aufgelöste Manifest gegen fremde
Einträge und blockiert nur **neu hinzugekommene** exakte oder ähnliche
Kandidaten (eigene Einträge ausgeschlossen; vorbestehende Kollisionen bleiben
per Großvater erlaubt). Exakt → HTTP 409 `code: "name_conflict_exact"`,
ähnlich ohne `confirmSimilar: true` → HTTP 409
`code: "name_conflict_similar"` mit `needsConfirmation: true`; bei 409 wird
nichts gespeichert und keine Seiteneffekte ausgeführt. Die Codes stehen auch
additiv an der Create-409-Antwort.

### Backup-Zähler und Vorlagen-Update-Hinweis

- Beim Restore werden fehlende/ungültige `kind`-Werte je Paket abgeleitet
  (explizit gültig gewinnt; sonst `template_id`/`source === 'capability'` →
  capability; sonst lesbares Manifest → `derivePackageKind`; sonst `driver`).
  Die Antwort meldet additiv `kindFallbackCount` (Fallback auf `driver`) und
  `kindConflictCount` (explizites `kind` widerspricht den
  Fähigkeits-Indizien, wird aber nicht überschrieben); Altbackups mit
  Manifest als Text oder Objekt werden übernommen.
- `template_update_available` ist nur `true`, wenn das gespeicherte
  Snapshot-Manifest lesbar ist, `snapshot.version === row.version` gilt, beide
  Versionen SemVer sind und die installierte Vorlage echt neuer ist; sonst
  bleibt der Hinweis aus.

### Nach der Installation greift nichts

1. Registry-Änderungen verwerfen MCP-Katalog und Index-Cache; prüfe
   **Tools abfragen** und die Index-**Probe** neu.
2. HTTP-Server: URL und Token prüfen; stdio: Befehl und Paket im Container.
3. Ein Update oder „Neu installieren" im Detail-Dialog zeigt lokal geänderte
   Zeilen als Konflikt zur Entscheidung (Standard: lokal behalten).

### Aufgabenliste (Home Assistant) findet keine Listen

Der Vorgang `aufgabenliste` antwortet, ohne eine Liste zu nennen oder zu ändern.

1. Prüfe, ob das Paket `home-assistant` installiert und der `ha-mcp`-Server
   erreichbar ist (**Tools abfragen**).
2. Prüfe `ha_get_todo()` ohne Argument im MCP-Test: erscheint keine Liste, gibt
   es in Home Assistant keine Todo-Liste (z. B. Integration „Local To-do"
   hinzufügen) oder das Long-Lived-Token darf sie nicht sehen.
3. Kennt der Server `ha_get_todo`, `ha_set_todo_item` und
   `ha_remove_todo_item` nicht, ist `ha-mcp` zu alt. Die Werkzeuge gibt es seit
   mindestens **v7.9.0**; empfohlen ist **v9.1.0 oder neuer**. Ohne die
   Werkzeuge bleibt der Vorgang ohne Ergebnis — eine Fehlermeldung erscheint
   nicht.
4. Nach einem `ha-mcp`-Update die Caches neu laden (**Tools abfragen**,
   Index-**Probe**) — die Tool-Liste wird gecacht.

## Alexa

### Monitor funktioniert, Alexa nicht

1. Prüfe Lambda-`alexa_skill_id` gegen die tatsächliche Skill-ID.
2. Prüfe, ob das Skill-Manifest auf die richtige Lambda-ARN zeigt.
3. Prüfe, ob die Trigger-Permission der Lambda auf die tatsächliche Skill-ID
   beschränkt ist.
4. Prüfe öffentlichen HTTPS-Endpunkt und Zertifikat.
5. Prüfe Lambda-`gateway_url` und `api_token` (muss dem Gateway-`API_TOKEN` entsprechen).
6. Vergleiche Lambda- und Gateway-Logs anhand des Zeitpunkts.
7. Prüfe den Buildstatus des Interaction Model und des Manifests.

### Endpoint-Zertifikat wird abgelehnt (Wildcard)

Alexa akzeptiert am Skill-Endpoint kein **Wildcard-Zertifikat**
(`*.example.com`) — auch nicht in der Alexa-hosted-Variante. Der Endpoint
braucht ein Zertifikat, dessen Name exakt dem verwendeten Host
(`<gateway-host>`) entspricht. Prüfe, dass dieser Host als Subject/SAN im
Zertifikat steht und die vollständige Zertifikatskette ausgeliefert wird.

### Antwort kommt zu spät

1. Prüfe Tool-Laufzeiten im Trace.
2. Reduziere unnötige Tool-Runden.
3. Antworte nach einer URL-Leserunde sofort.
4. Verwende Indexdaten statt vieler Einzelaufrufe.
5. Prüfe Modelllatenz und Tool-Deadline.
6. Prüfe Lambda-Timeout und Warteton-Konfiguration.

Bei einer Alexa-hosted-Variante kann das Antwortfenster von ungefähr acht
Sekunden bei aufwendigeren Suchen oder Agent-Aufrufen erreicht werden. Alexa
bricht die Anfrage dann möglicherweise ab, auch wenn das Gateway später noch
eine Antwort erzeugt. Für produktive oder anspruchsvollere Abfragen ist eine
eigene AWS-Lambda als Alexa-Plattform daher meist robuster; die übrigen
Timeouts von Lambda, Reverse-Proxy und Gateway müssen trotzdem zusammenpassen.

## Diagnosebericht erstellen

Für einen reproduzierbaren Fehler notiere:

- genaue Frage
- erwartete und tatsächliche Antwort
- gewählte Route
- Trace-Schritte mit Laufzeiten
- verwendetes Modell
- betroffene Toolnamen
- relevante, anonymisierte Konfiguration
- ob Monitor, Alexa-Simulator oder echtes Echo betroffen ist

Tokens, interne Hosts und persönliche Entity-IDs gehören nicht in öffentliche
Fehlerberichte.
