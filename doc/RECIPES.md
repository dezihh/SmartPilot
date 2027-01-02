# Praxisrezepte

Diese Sammlung zeigt zwei Dinge: wie du die **mitgelieferten
Installationspakete** nutzt und wie du darauf eigene **Funktionen** aufbaust.
Die vollständigen Gegenseiten-Anleitungen stehen in den Paket-READMEs, nicht
hier.

## Pakete installieren

Fertige Erweiterungen liegen als **Installationspakete** bereit (Tab
**Paketmanagement**). Der Tab zeigt zwei Kachel-Bereiche: **„Installiert"**
und **„Verfügbar"**, oben Suche und der Filter **„Updates (n)"**. Ein Paket
legt Registry-Einträge, Index-Quellen und/oder Funktionen an — teils mit
Parameterformular (Host/Port/Token) und Vorschau. Die Registry wird aus
`packages/<lang>/` im Repository geladen; das Setting `registry_language`
(Standard `de`, auch `en`) wählt den Sprachkanal. Antwort- und UI-Sprache
(`assistant_language`, `ui_language`) sind davon getrennt; installierte Pakete
und Trigger werden nicht automatisch übersetzt (siehe
[Konfiguration](CONFIGURATION.md#antwort--und-ui-sprache-assistant_language-ui_language)).
Grundgedanke, Parametrierung und Vertrauensmodell stehen in
[`packages/README.md`](../packages/README.md), der englische Kanal in
[`packages/README.en.md`](../packages/README.en.md).

| Paket | Liefert | Gegenseite nötig |
|---|---|---|
| `home-assistant` | HA-MCP-Registry, Standard-Index, Schalten-Kaskade | Home Assistant + `ha-mcp` |
| `music-assistant` | MA-Registry, Wiedergabe-Kaskade + ASR-Falscherkennung, `ma_players` | Music Assistant + MCP-Plugin |
| `searxng` | SearXNG-Brücke (stdio) + Such-Allowlist | SearXNG-Instanz |
| `mqtt` | MQTT-Broker (stdio, interner Server) + `mqtt_get`/`mqtt_snapshot`/`mqtt_set` | MQTT-Broker (z. B. Mosquitto) |
| `brave-search` | Brave-Brücke (stdio) + `recherche` | Brave-API-Key |
| `open-meteo-wetter` (Wetter (Open-Meteo), 1.3.0) | Funktion `${cap}_run` (Wetter + Vorhersage, deterministisch, hybrid oder LLM) und Vorgang `${cap}` mit Auslöser (`mode_from_rules`, `confirm` standardmäßig aus; Beispiele „Wetter heute“/„Wettervorhersage“, Quellenangabe CC BY 4.0) | öffentliche Open-Meteo-API (Free API ohne Key nur nicht-kommerziell; kommerziell Paid-Plan mit Key); Internetzugang des Gateway-Containers |
| `strompreis` (1.1.0) | `${cap}` (aktueller Börsenpreis + günstigster/teuerster Slot 24 h, lokale Zeit; deterministisch, hybrid oder LLM per `mode_from_rules`) | keine (öffentliche API) |
| `victoriametrics-telegraf` (1.3.0) | `${cap}` (CPU, RAM, Disk, Uptime; Profil `telegraf` mit `host` oder `node-exporter` mit `job`/optional `instance`/`mountpoint`; fehlende Werte einzeln; `metrics_url` als URL-Feld über `${cap}_api`; Beispiel `playground`; deterministisch, hybrid oder LLM) | VictoriaMetrics/Prometheus mit Telegraf- oder node-exporter-Metriken |
| `aufgabenliste` | `${cap}` (LLM-Vorgang für HA-Todo-Listen; schreibend mit Bestätigung) | `home-assistant` + Todo-Liste |
| `portainer` (1.5.0) | `${cap}_system`, `${cap}_endpoints`, `${cap}_containers`, `${cap}_stacks`, `${cap}_images`, `${cap}_container_inspect` sowie LLM-Vorgang `${cap}` (fest `mode: "llm"`, nur lesend, ohne Bestätigung; beantwortet freie Fragen wie „Welche Container laufen?“ ausschließlich über die sechs Funktionen); `base_url`, `api_key`, `endpoint_id` und `triggers` (Auslöser kommagetrennt) sind Fähigkeits-Parameter (URL-Feld mit LAN-Haken + Bestätigung bzw. Loopback-Sperre); Vorlage speichert keine Verbindungsdaten; Beispiele `system-status`, `containers`, `container-details`, `images` (ohne Secrets/`params`; Endpoint-Hinweis für offline/Edge) | Portainer + API-Key |
| `shell-command` (Shell-Aufrufe, 1.3.0) | `${cap}_run` (frei wählbarer Shell-Befehl; Beispiele Uptime, CPU-Typ, Speicherplatz; gefährlich, `shell()`) und Vorgang `${cap}` mit Auslöser (deterministisch, hybrid oder LLM mit Sicherheits-Prompt; Beispiele ohne Rückfrage, eigene Befehle mit Rückfrage) | keine |
| `beispiel-home-assistant` (1.1.0) | `${cap}` (deterministisch, hybrid oder LLM per `mode_from_rules`; `sun.sun` + `zone.home`; Name aus dem Fähigkeits-Titel abgeleitet) | `home-assistant` |
| `beispiel-http` (HTTP-Abruf, 1.2.0) | `${cap}_meine_ip` und `${cap}_luftqualitaet` (jeweils deterministisch, hybrid oder LLM per `mode_from_rules`), `${cap}_posts` (GET), `${cap}_neuer_post` (POST, Demo-API speichert nicht), `${cap}_abruf` (eigene URL als Text) — alle über benannte Verbindungen mit freien URL-Feldern und Beispielen | keine (öffentliche API) |
| `beispiel-llm` | `${cap}` (reiner LLM-Vorgang, ohne Tools; Name aus dem Fähigkeits-Titel abgeleitet) | keine |

**Hinweis zu `victoriametrics-telegraf` (1.3.0, `minGatewayVersion: 0.19.0`):**
`metrics_url` ist Pflicht-URL-Parameter (`type: "url"`, `scope: "capability"`,
kein Default) und wird über die benannte Verbindung `${cap}_api`
(`http.request`) aufgerufen; die URL wird nicht mehr aus der Paket-Konfiguration
geerbt. Das Profil `profile` wählt `telegraf` (Standard, Telegraf-Metriken mit
`host`, Standard `hotel`, nicht mehr Pflicht) oder `node-exporter` (Prometheus/
node_exporter-Metriken mit `job`, optional `instance` – leer = Aggregat – und
`mountpoint`); unbekannte Profile fallen auf `telegraf` zurück. Das Beispiel
`playground` nutzt die öffentliche VictoriaMetrics-Playground-Demo
(`https://play.victoriametrics.com/select/0/prometheus`, HTTPS, keine Auth,
kein LAN-Ack). Parameterwerte sind Admin-Eingaben für die PromQL-Abfrage.
Loopback-/Metadaten-Ziele sind immer gesperrt (auch mit LAN-Haken/Ack),
private LAN-Ziele nur per Checkbox „Ziel liegt im lokalen Netz“ + Bestätigung.
Bestehende Fähigkeiten mit älterem Snapshot (literale `http()`-URL) laufen
weiter, sind aber ungehärtet; zum Härten neu anlegen.

**Hinweis zu `portainer` (1.5.0):** Die Vorlage bringt einen LLM-Vorgang
`${cap}` mit (fest `mode: "llm"`, keine Moduswahl pro Fähigkeit; nur lesend,
ohne Bestätigung), der freie Fragen zu Systemstatus, Umgebungen, Containern,
Stacks und Images ausschließlich über die sechs freigegebenen Funktionen
`fn_${cap}_*` beantwortet (Standard-Endpoint `${endpoint_id}`; Beispielanfragen
„Welche Container laufen?“, „Welche Images gibt es?“, „Wie ist der
Portainer-Status?“ / „Ask Portainer which containers are running“). Die
Auslöser sind pro Fähigkeit über den Pflicht-Parameter `triggers`
(`scope: "capability"`, einzeilig, kommagetrennt) konfigurierbar; Standard sind
die bisherigen festen Auslöser je Sprache. Eine zweite Portainer-Instanz ist
mit eigenen, disjunkten Auslösern möglich; exakt gleiche Auslöser einer anderen
Fähigkeit verhindern das Anlegen (409). Die Fallback-Texte der Funktionen
nennen mögliche Ursachen (Portainer antwortet nicht oder verweigert den
Zugriff; URL, LAN-Haken und API-Key prüfen) ohne URLs oder Keys. Die
KI-Ausfüllhilfe unterstützt Portainer und schlägt Titel, Auslöser und eine
Funktionsauswahl aus der Vorlage vor (ungeprüft; optional begrenzte lesende
GET-Tests mit den manuell eingetragenen Verbindungsdaten, die nie an das
Modell gehen); URL, API-Key und Endpoint-ID bleiben manuelle Eingaben (keine
Verbindungsdaten im Vorschlag). Hinweis und Knopf „Zu den manuellen Feldern“
im Assist-Flow führen zum ersten sichtbaren manuellen Pflichtfeld (auch nach
der Übernahme). Im Vorschau-Bereich des Fähigkeiten-Dialogs
führt der Knopf **„Vorschau“** die komplette ungespeicherte Fähigkeit aus
(erst `/preview`, dann `/preview/execute` mit identischem Payload; ohne
Persistenz, ohne DB-Verbindung, LAN-Haken/Ack bzw. KI-Test nötig) und zeigt
die tatsächliche Ausgabe inline in derselben Karte. Ein Testziel-Auswahlfeld
oder ein Einzel-Verbindungstest existiert nicht mehr; die Alt-Endpunkte
`/preview/function` und `/preview/run` bestehen nur zur Kompatibilität. Bestehende Fähigkeiten und Snapshots bleiben unverändert; für die
konfigurierbaren Auslöser die Vorlage aktualisieren und eine neue Fähigkeit
anlegen. Nach dem Anlegen lassen sich Funktionen der Fähigkeit in der
Experten-Sicht abwählen (mindestens eine bleibt; nicht geteilte abgewählte
Funktionen werden aus der Fähigkeit entfernt) und die HTTP-Verbindung inline
bearbeiten.

**Hinweis zu `web_url_read`:** Das Lesen konkreter Seiten/Feeds läuft über das
MCP-Werkzeug `web_url_read`. Es gehört zur `searxng`-Brücke (`mcp-searxng`) und
existiert nur, wenn das SearXNG-Paket installiert ist — die Brave-Funktion
`recherche` nutzt es für das Feed-Lesen, die reine Websuche (`brave_web_search`)
funktioniert auch ohne. **SSRF-Hinweis:** Der Gateway-`http()`-SSRF-Schutz gilt
für dieses MCP-Werkzeug **nicht**: Die stdio-Brücke ruft URLs aus
LLM-/Nutzerkontext direkt im Gateway-Container ab (interne/LAN-Ziele sowie
Prompt-Injection-/Fremdinhalt-Risiken). Abhilfen: `web_url_read` aus
`allowTools` entfernen, den Container-Egress per Firewall/Docker-Netzwerk
beschränken oder Paket/Werkzeug weglassen (Details: `packages/de|en/searxng`
1.0.5 und `packages/de|en/brave-search` 1.1.5). Der `searxng`-Health-Check
prüft nur den Sidecar-MCP-Handshake, nicht die HTTP-Erreichbarkeit der
SearXNG-Instanz.

Vorgehen:

1. **Paketmanagement** → Kachel unter „Verfügbar" anklicken → Beschreibung,
   „Enthält", Sicherheits-/Gefahrenhinweise und Parameter prüfen. Ein **Treiber**
   mit `shell()`/stdio verlangt eine ausdrückliche Bestätigung per Checkbox;
   bis dahin bleibt „Installieren" gesperrt. Eine **Vorlage** (z. B.
   `shell-command`, `beispiel-http`) wird ohne Installationsbestätigung
   installiert; die Bestätigung mit vollständiger Befehlsanzeige erfolgt erst
   beim Anlegen einer Fähigkeit.
2. Die Gegenseiten-Schritte aus `packages/<lang>/<id>/README.md` ausführen
   (Standard `de`; im englischen Kanal `packages/en/<id>/README.md`).
3. Betroffene Artefakte prüfen: **Tool-Registry** → **Tools abfragen**,
   **Index-Quellen** → Probe, **Funktionen** → **Ausführen**.
4. Erst danach einen **Vorgang** oder Trigger darauf setzen.

Die Kachel einer Installation öffnet den Detail-Dialog: Übersicht,
Leitlinien/Hinweise (falls im Manifest hinterlegt), Parameter-Konfiguration,
**Testen** (nur bei Paketen mit MCP-Server), **Deaktivieren/Aktivieren**,
**Update prüfen/aktualisieren** mit Klartext-Vorschau (neu, geändert, entfernt,
wiederhergestellt, lokal behalten, von anderen Paketen genutzt), Konflikt-
Entscheidung keep/take (Standard: keep), Neustart-Hinweis und ausdrückliche
Bestätigung. Nach dem Update nennt der Hinweis die installierte Version und
lokal abweichende Elemente. **„Neu installieren"** steht bei gleicher Version
im Detail-Dialog und arbeitet als Upsert: lokal geänderte Zeilen werden
erkannt und pro Element zur Entscheidung angezeigt. Steht der Update-Status
wegen nicht erreichbarer Registry auf „unbekannt", wird nie „aktuell" gemeldet.

**Deaktivieren ist weich, Entfernen ist hart:** Ein deaktiviertes Paket bleibt
konfiguriert und lässt sich mit einem Klick wieder aktivieren; seine Tools,
Funktionen, Vorgänge und Indizes stehen dem Agenten so lange nicht zur
Verfügung (geteilte Items anderer aktiver Pakete bleiben aktiv, ein
deaktivierter Trigger fällt gegebenenfalls an den Agenten durch). Vor dem
Deaktivieren warnt die UI mit den betroffenen Elementen und verlangt eine
Bestätigung. „Entfernen" löscht die Konfiguration dagegen endgültig — den
Rückweg bildet die Sicherung. Ältere Gateways ohne Deaktivierungs-Feld stellen
deaktivierte Pakete beim Restore wieder als aktiv her.

## Vorlagen und Fähigkeiten

Die Pakete gliedern sich in **Treiber** (verbinden SmartPilot mit einem
System) und **Vorlagen** (Rezepte für Fähigkeiten). Beide erscheinen im Tab
**Paketmanagement** in den Bereichen „Installiert“/„Verfügbar“ und lassen
sich über die Chips **Alle / Treiber / Vorlagen** filtern. Eine Vorlage
aktualisierst du in ihrer Kachel („Vorlage auf v… aktualisieren“) — bestehende
Fähigkeiten bleiben dabei unverändert, weil sie ihren gespeicherten Stand
behalten.

Im Tab **Fähigkeiten** verwaltest du, was SmartPilot tatsächlich tut:

1. **Neue Fähigkeit** → Vorlage wählen (fehlt eine: zuerst im Tab „Paketmanagement“ laden).
2. Im Abschnitt **„Vorlage ausfüllen“** per Radio wählen: **„Beispiel der
   Vorlage“** (füllt Titel, Parameter, Regeln und die Funktionsauswahl vor;
   die UI zeigt „Beispiel – vor dem Anlegen prüfen“), **„Mit der KI
   vorschlagen“** (nur bei bestandenem KI-Akzeptanztest; Vorschlag ungeprüft,
   ausdrücklich übernehmen oder verwerfen, Hinweis „KI-Vorschlag, ungeprüft –
   bitte lesen“) oder **„Selbst entwerfen“** (Handeingabe). Die KI füllt die
   Felder der jeweiligen Vorlage vor (Shell: Titel, Beschreibung, Befehl,
   Auslöser; Wetter: zusätzlich Koordinaten, Zeitzone und Quellenangabe;
   Koordinaten sind geschätzt, Warnung beachten; ein Open-Meteo-Geocoding ist
   in 0.15.0 nicht eingebunden, Folgepunkt). Nur der gewählte
   Weg zeigt sein Panel, der erste verfügbare Weg ist voreingestellt; alles
   bleibt änderbar, und wirksam wird nur, was beim Anlegen im Formular steht.
   Ein Beispielwechsel setzt das Formular zurück und leert die Vorschau;
   Paketwerte (z. B. abweichende Koordinaten) bleiben dabei erhalten.
3. Formular ausfüllen: **Titel** (z. B. „Wetter Berlin“), bei mehreren
   Funktionen die **Funktionen** (Checkboxen, Vorgabe alle), Fragen/Parameter
   der Vorlage (nur Felder angewählter Funktionen), **Regeln** als Schalter,
   **Arbeitsweise** als exklusive Radio-Auswahl mit drei Slots
   (deterministisch, hybrid, LLM); nicht erlaubte Modi sind sichtbar
   deaktiviert, das `?` daneben erklärt die Begriffe. Erlaubt die Vorlage nur
   einen Modus, zeigt der Dialog einen sichtbaren Festmodus mit Begründung; bei
   Alt-Snapshots ohne `mode_from_rules`/mit gemischten festen Modi erscheint
   ein Hinweis statt eines Schein-Radios. Bei Vorlagen mit
   `mode_from_rules`-Vorgang (z. B. `shell-command`) steuert die gewählte
   Arbeitsweise den Vorgang tatsächlich (`deterministic`, `hybrid` oder `llm`);
   ohne solchen Vorgang erscheint der Hinweis „Die Arbeitsweise legt die
   Vorlage je Vorgang fest.“ Parameter wie **Auslöser** (`triggers`),
   **Hybrid-Prompt** (`hybrid_prompt`, `showWhenMode: "hybrid"`) und
   **LLM-Prompt** (`llm_prompt`, `showWhenMode: "llm"`) gehören zur Fähigkeit;
   beide Prompts sind nur im passenden Modus sichtbar, mehrzeilig und auf 2000
   Zeichen begrenzt (leer = Standardprompt), und ihre Werte bleiben beim
   Umschalten erhalten. Bei Hybrid/LLM gehen Ausgabe und Anfrage an den
   LLM-Anbieter — keine Secrets in Befehl, Ausgabe oder Prompt; bei Shell mit
   LLM warnt die UI vor der KI-gesteuerten Ausführung des festen Befehls
   (Sicherheitsvorgaben im Standard-LLM-Prompt, nach etwaiger Rückfrage keine
   weitere Einzelbestätigung).
   Die Leitlinien der Vorlage zeigt ein standardmäßig eingeklappter Abschnitt
   **„Leitlinien / Hinweise“** als reine UI-Hinweise. Die Vorlage legt fest,
   was erlaubt ist und was voreingestellt ist; du kannst nur enger
   einschränken. Gesperrte Schalter nennen den Grund. Kommando/Shell ist
   kein sichtbarer Listenschalter; erlaubt die Vorlage Shell, verlangt die
   Risiko-Warnbox einen Bestätigungshaken. „Darf auch schalten“ startet bei
   neuen `shell-command`-Fähigkeiten aus (einschaltbar, wenn die Vorlage es
   erlaubt).
4. Bei **URL-Feldern** (`type: "url"`, z. B. in `beispiel-http`) eine
   öffentliche http(s)-Basis-URL ohne Query/Fragment/Zugangsdaten eintragen.
   Für Ziele im lokalen Netz die Checkbox „Ziel liegt im lokalen Netz“ setzen
   — das verlangt eine Bestätigung (Ack) mit Anzeige der URL. Loopback- und
   Metadaten-Adressen werden immer abgelehnt.
5. **Vorschau** zeigt, was entsteht (Funktionen, Vorgänge mit Modus und
   Auslösern — z. B. `Vorgang „speicherplatz“ (Modus: deterministisch) —
   Auslöser: „speicherplatz“, „festplatte“` —, bei nichtleeren Regeln eine
   Regelübersicht inkl. `confirm`/`ssml`, Verbindungen inkl. URL und
   „LAN“, Nachschlagelisten). Jede Änderung an Beispiel, Funktionen, URL oder
   Haken leert die Vorschau. Ist ein Name schon vergeben, erscheint eine
   Fehlermeldung; bei sehr ähnlichen Namen hilft ein Bestätigungshaken.
   Exakte/ähnliche Kollisionen werden auch beim Bearbeiten (PATCH) mit HTTP 409
   abgelehnt (Codes `name_conflict_exact`/`name_conflict_similar`), ohne etwas
   zu ändern; vorbestehende Kollisionen bleiben per Großvater erlaubt.
6. **Fähigkeit anlegen** → die Kachel erscheint in der Übersicht.

In der Kachel öffnet der Dialog **Bearbeiten**: Titel umbenennen (der feste
Name bleibt), Fragen ändern, Regeln anpassen, URL-Felder mit denselben
Prüfungen wie beim Anlegen ändern (neues Ziel im LAN verlangt Haken und Ack;
Ack zeigt alt → neu), „bitte prüfen“ mit **Erledigt** bestätigen.
**Deaktivieren** ist weich (bleibt gespeichert, Reaktivieren ist ein Klick);
**Entfernen** ist endgültig, die Vorlage bleibt installiert und lokal
geänderte Elemente werden gemeldet (Rückweg: Sicherung). Fähigkeiten sind
Snapshots: Vorlagen-Updates ändern sie nicht; installierte Altvorlagen
(`system-info`, `beispiel-http-verbindung`) bleiben lokal, bis du sie
entfernst.

Ändert, deaktiviert oder entfernst du einen Treiber, nennen die Dialoge die
betroffenen Fähigkeiten: **Achtung — betroffen**, **Bleibt nutzbar** oder
**Hinweis**. Betroffene Fähigkeiten tragen danach „bitte prüfen“, bis du sie
im Dialog mit **Erledigt** bestätigst.

## Shell-Fähigkeit mit Auslöser und LLM-Guards

Die Vorlage `shell-command` 1.3.0 („Shell-Aufrufe“) legt pro Fähigkeit genau
einen Befehl `${cap}_run` und **einen** Vorgang `${cap}` an. Der Ablauf:

1. **Neue Fähigkeit** → Vorlage „Shell-Aufrufe“ wählen (die Vorlage ist ohne
   Bestätigung installiert).
2. **Auslöser** (Pflicht) eintragen: spezifische Wörter oder kurze Sätze,
   kommagetrennt (z. B. `speicherplatz, festplatte`); ein Stichwort trifft
   jeden Satz, der es enthält. Phrasen mit „und“ greifen nicht, weil
   kombinierte Fragen an den Assistenten gehen. Die Beispiele **Uptime**,
   **CPU-Typ** und **Speicherplatz** füllen Beschreibung, Auslöser und Befehl
   vor; „Mit der KI vorschlagen“ füllt zusätzlich den Auslöser.
3. **Antwortart:** „Deterministisch“ liefert die Befehlsausgabe direkt
   (schnell, kein LLM). „Hybrid“ lässt die KI die Ausgabe anhand des
   **Hybrid-Prompts** formulieren (`hybrid_prompt`, nur bei Hybrid sichtbar,
   mehrzeilig, max. 2000 Zeichen, mit Standardprompt vorbelegt, leer =
   Default). „LLM“ nutzt die KI als Werkzeug-Schleife mit
   **LLM-Prompt** (`llm_prompt`, nur bei LLM sichtbar, mehrzeilig, max. 2000
   Zeichen, Standardprompt mit Sicherheitsvorgaben); die KI entscheidet, ob
   der feste Befehl ausgeführt wird, behandelt die Ausgabe als untrusted
   Daten, nutzt ausschließlich `fn_${cap}_run` und antwortet als JSON. Die UI
   warnt bei Shell mit LLM-Modus; nach einer etwaigen Vorgangsrückfrage gibt
   es keine weitere Einzelbestätigung (keine Sandbox, fester Befehl,
   `side_effect: "write"`, `rules.confirm: true`). Beide Prompt-Werte bleiben
   beim Umschalten erhalten. Bei Hybrid/LLM gehen Befehlsausgabe und Anfrage
   an den LLM-Anbieter — keine Secrets in Befehl, Ausgabe oder Prompt.
4. **Rückfrage und Schalten:** Eigene Befehle erben `confirm: true`
   („Vorher nachfragen“) und fragen bei einem Vorgangs-Treffer nach; die
   Beispiele setzen `confirm: false` (ohne Rückfrage). „Darf auch schalten“
   ist voreingestellt aus und bei erlaubter Vorlage einschaltbar. Ein
   LLM-Tool-Aufruf von `${cap}_run` läuft ohne Rückfrage.
5. **Vorschau** prüfen: der Knopf **„Vorschau“** zeigt den Vorgang mit
   Modus und Auslösern sowie den vollständigen Befehl und führt danach die
   komplette ungespeicherte Fähigkeit aus; die tatsächliche Ausgabe
   (deterministische Rohausgabe, Hybrid- oder LLM-Antwort) erscheint inline
   in derselben Karte mit Modus, Werkzeugen und Dauer. Bei Gefahr-/Shell-
   oder LAN-Fällen ist der Bestätigungshaken nötig; bei `hybrid`/`llm` muss
   der KI-Akzeptanztest bestanden sein. Funktionsausgabe und Anfrage gehen
   dann an den LLM-Anbieter — keine Secrets. Die reine Vorschau (`/preview`)
   führt nichts aus und ruft nie das LLM. Ein Testziel-Auswahlfeld oder ein
   separater Einzel-Befehlslauf existiert nicht mehr.
6. **Freie oder kombinierte Fragen** (z. B. „Speicherplatz und Uptime“)
   beantwortet der Assistent über `${cap}_run`, auch bei deterministischer
   Antwortart.

## Wetter-Fähigkeit (Open-Meteo)

Die Vorlage `open-meteo-wetter` 1.3.0 („Wetter (Open-Meteo)“,
`minGatewayVersion: 0.19.0`) legt pro Fähigkeit
die Funktion **`${cap}_run`** und den Vorgang **`${cap}`** an (deterministisch,
hybrid oder LLM, `side_effect: read`, `internet: true`, `shell: false`,
`write: false`; `confirm` standardmäßig aus). Der Standardort ist **Berlin**
(`52.52`/`13.405`, Zeitzone `auto`), änderbar in den Grundeinstellungen des
Pakets (nicht rückwirkend) oder je Fähigkeit über Breitengrad, Längengrad und
Zeitzone (Dezimal mit Punkt; München z. B. `48.137`/`11.575`). Der Ablauf:

1. **Neue Fähigkeit** → Vorlage „Wetter (Open-Meteo)“ wählen.
2. **Beispiel** wählen: **„Wetter heute“** (`forecast_days: 1`) oder
   **„Wettervorhersage“** (`forecast_days: 3`; 2 = heute + morgen, ganze Zahl
   1–3; ungültige Werte/Änderungen lehnt der Server mit HTTP 400 ab, kein
   stilles Begrenzen). Die Beispiele füllen Titel, Beschreibung,
   Auslöser und Vorhersagetage vor; sie setzen `confirm: false` und
   `write: false`, eigene Auslöser/Koordinaten bleiben änderbar.
   „Mit der KI vorschlagen“ füllt zusätzlich Koordinaten, Zeitzone und
   Quellenangabe; **die Koordinaten sind in 0.15.0 vom LLM geschätzt** (keine
   Geocoding-Abfrage), die Warnung „Koordinaten … geschätzt“ erscheint im
   Formular — bitte prüfen und bei Bedarf korrigieren. Gib den Ort im Wunsch
   ausdrücklich an (z. B. „Wetter für München“). Ein Open-Meteo-Geocoding ist
   in 0.15.0 nicht eingebunden (Folgepunkt).
3. **Antwortart:** „Deterministisch“ liefert die fertige Wetterantwort
   (schnell, ohne LLM); „Hybrid“ lässt die Wetterdaten vom LLM mit dem
   Hybrid-Prompt formulieren; „LLM“ nutzt die Wetterfunktion als Werkzeug mit
   eigenem LLM-Prompt (`llm_prompt`, `showWhenMode: "llm"`, Sicherheits- und
   JSON-Vorgaben). Anfrage und Wetterdaten gehen bei Hybrid/LLM an den
   LLM-Anbieter, keine Secrets; beide Prompt-Werte bleiben beim Umschalten
   erhalten.
4. **Mehrere Orte und Auslöser:** Für jeden weiteren Ort eine weitere
   Fähigkeit aus derselben Vorlage anlegen (eigener Titel wie „Wetter München“,
   eigene Koordinaten, **disjunkte Auslöser**, z. B. `wetter münchen, wetter in
   münchen`). Auslöser werden als Wortfolge (Phrase) erkannt — ganze Wörter in
   dieser Reihenfolge, Groß-/Kleinschreibung und Satzzeichen egal; `wetter
   münchen` trifft „Wie ist das Wetter in München?“ **nicht** (dazwischen liegt
   „in“), dafür `wetter in münchen` (oder eine andere passende Phrase)
   hinterlegen. Die KI-Ausfüllhilfe schlägt passende Auslöser vor. Kombinierte
   Fragen mit „und“ gehen an den Assistenten. Die Vorschau zeigt
   Trigger-Kollisionen mit vorhandenen Auslösern; exakt gleiche Auslöser lehnt
   das Anlegen ab, sehr ähnliche brauchen eine ausdrückliche Bestätigung.
5. **Quellenangabe (CC BY 4.0):** `attribution` steht standardmäßig auf
   `Quelle: Open-Meteo.com (CC BY 4.0)` und erscheint als eigene Zeile am Ende.
   Feld leeren blendet die Zeile aus — dann die Quelle anderweitig nennen
   (z. B. im Hybrid-Prompt/System). Der Standard-Hybrid-Prompt nennt die
   Quelle, wenn sie in den Daten steht; die Quellenangabe nicht löschen, wenn
   die Quelle nicht anderweitig im Hybrid-Prompt/System gesichert ist. Lizenz:
   <https://creativecommons.org/licenses/by/4.0/>.
6. **Prüfen:** Tab **Funktionen** → `${cap}_run` → **Ausführen**; optional im
   Fähigkeiten-Dialog mit **Vorschau** die komplette Ausführung ansehen oder den
   Vorgang `${cap}` mit `wetter heute` bzw. `wettervorhersage` testen.

**Grenzen der Vorlage:** Server und Formular prüfen `latitude` (−90..90),
`longitude` (−180..180) und `forecast_days` (ganze Zahl 1–3) auf
Punkt-Dezimalformat und Bereich; ungültige Werte oder Änderungen werden mit
HTTP 400 (`code: "invalid_param_value"`, `param`) abgelehnt (nie still
begrenzt); UI-Number-Felder setzen `min`/`max`/`step`. Unveränderte Altwerte
(z. B. `forecast_days=9`) bleiben per Großvater beim Bearbeiten erlaubt; eine
echte Änderung auf ungültig wird abgelehnt. Die Template-Klemmung auf 1–3
bleibt für Alt-Snapshots harmlos. Zeitzonen- und Attributionsregeln prüft nur
der KI-Assistent; Formular und Server validieren `timezone` und `attribution`
außerhalb des Assists nicht. Ein unbekannter
WMO-Code wird als „wechselhaft“ ausgegeben; das Paket liefert nur die
Regenwahrscheinlichkeit, keine Niederschlagsmenge, UV oder weitere Größen;
`null`/fehlende Werte werden „nicht verfügbar“, `0` bleibt `0`.

**Open-Meteo-Nutzung:** Die Free API (`api.open-meteo.com`, DWD-ICON-Modell)
ist **ohne Key nur für nicht-kommerzielle Nutzung** (inklusive Home Automation)
innerhalb der Limits (< 10.000 Anfragen/Tag, 5.000/Stunde, 600/Minute pro
IP/Anwendung) gedacht. **Kommerzielle Nutzung** erfordert einen **Paid-Plan mit
Key** (`customer-api.open-meteo.com`) — nicht Teil des Pakets. Self-Hosting ist
möglich. Der Gateway-Container braucht Internetzugang; die Vorlage ist eine
Vorlage mit `minGatewayVersion: 0.19.0` (Wetterpaket 1.3.0; Release-Hinweis:
beim Gateway-Release 0.20.0 auf `0.20.0` heben und den Registry-Index neu
erzeugen; bestehende 1.2.0-Fähigkeiten behalten ihren Snapshot ohne `llm`).

## Eigene Funktionen erweitern

Die Pakete sind der Ausgangspunkt, nicht die Grenze. Eine Funktion ist ein
Jinja/Nunjucks-Template (Bausteine: [Referenz](REFERENCE.md#template-bausteine));
ein Vorgang ordnet Trigger einem Modus zu
([Grundbegriffe](CONCEPTS.md#vorgang)). Drei Grundmuster genügen für die
meisten Erweiterungen.

### Deterministisch: fester Messwert

Ergebnis: „Ist die Sonne schon untergegangen?" — feste Antwort, kein LLM.

Funktion `sonnenstand`, Vorgang Modus `deterministic`, Trigger
`sonne,sonnenstand`:

```jinja
Die Sonne ist gerade {{ 'über' if index.state('sun.sun') == 'above_horizon' else 'unter' }} dem Horizont.
```

Variante „ist jemand zuhause?" über `zone.home`:

```jinja
{%- set n = index.state('zone.home') | int -%}
{{ 'Niemand ist zuhause.' if n == 0 else ('Eine Person ist zuhause.' if n == 1 else n ~ ' Personen sind zuhause.') }}
```

Beides zusammen (`sun.sun` + `zone.home`) ergibt einen generischen
**Hausstatus** — beide Entities gibt es in jeder Home-Assistant-Installation.

### HTTP ohne Key: öffentliche IP

Ergebnis: „Wie ist meine IP?" — Abruf über einen öffentlichen Dienst.

Funktion `meine_ip`, Vorgang Modus `deterministic`, Trigger
`meine ip,öffentliche ip`:

```jinja
{%- set d = http('https://ifconfig.me/all.json') -%}
{%- set ip = d.ip_addr if d and d.ip_addr else '' -%}
{%- if ip -%}Deine öffentliche IP-Adresse ist {{ ip }}.{%- else -%}Die öffentliche IP-Adresse konnte ich gerade nicht ermitteln.{%- endif -%}
```

> **Fertige Variante:** Das Paket `beispiel-http` liefert das als Beispiel
> „IP“ (`${cap}_meine_ip`) über die benannte Verbindung `${cap}_ip` mit dem
> frei änderbaren URL-Feld `ip_url`; freie URL-Felder gehören immer in
> `httpConnections[].baseUrl`, nie als Literal ins Template.

### Hybrid: Daten plus Formulierung

Ergebnis: Die Zahl kommt aus der Funktion, das LLM formuliert die Einordnung.

Funktion `aussen_temperatur` — ein Attribut (`temperature`), das nicht im
Index-Pipe-Format steht:

```jinja
Aussentemperatur: {{ mcp.call('ha_eval_template', {'template': "states.weather.home.attributes.temperature"}) }} Grad.
```

Vorgang Modus `hybrid`, Trigger `wie warm draußen,außentemperatur`,
Funktion `aussen_temperatur`; System-Prompt leer lassen (dann gilt das
allgemeine System-Prompt) oder eigenen Hybrid-Prompt setzen. Daten und Anfrage
gehen an den LLM-Anbieter (keine Secrets). Wirft der LLM-Aufruf, liefert das
Gateway die Funktionsausgabe direkt zurück, wenn sie höchstens 500 Zeichen lang
und kein JSON ist (Trace `hybrid.fallback`) — kein erneuter Datenabruf.

> **Hinweis:** `mcp.call`-Argumente müssen ein flaches JSON-Literal in einer
> Zeile sein (keine verschachtelten `{}`). Also nie ein Jinja-Template mit
> `{% %}` als Argument übergeben — solche Aufrufe kommen ohne Argument an.
> Fertige Hybrid-Vorlage: Paket `beispiel-http` (Vorgang `${cap}_luftqualitaet`,
> Funktion `${cap}_luftqualitaet` über die Verbindung `${cap}_luft`; das
> URL-Feld `air_url` ist frei änderbar).

### Kaskade: Ersatzquelle bei leerem Ergebnis

Ergebnis: primär eine lokale/private Quelle, das Ersatz-Tool nur, wenn die
nichts liefert — so bleibt z. B. das Brave-Kontingent unangetastet, solange die
eigene SearXNG-Instanz Treffer liefert.

```jinja
{%- set s = mcp.call('searxng_web_search', {'query': args.query}, { fallback: 'brave_web_search' }) -%}
{{ s }}
```

Ein optionales drittes Argument `{ fallback: 'ersatz_tool' }` am `mcp.call`
richtet die Kaskade ein: Bleibt der Primär-Aufruf leer (fehlendes Tool, Fehler
oder leere Ausgabe), wird das Ersatz-Tool automatisch mit denselben Argumenten
aufgerufen; der Rückgabewert ist dann dessen Ergebnis. Beide Tools müssen über
die Tool-Registry angebunden sein.

### LLM: Der Agent wählt das Werkzeug

Ergebnis: „Wie hell ist es im Wohnzimmer?" — kein Trigger deckt diese
Phrasenvielfalt ab.

Nur Werkzeuge und Allowlist nötig; die Basis-Lesetools `fn_find_entities` /
`fn_get_entity` sind im Gateway eingebaut. Regel im Agent-Inventory-Prompt des
HA-MCP-Servers (Tab **Tool-Registry**): zuerst `fn_find_entities` mit
Stichworten, dann sofort aus dem Treffer antworten (höchstens ein Aufruf);
ohne Treffer ehrlich sagen, nichts erfinden.

### LLM-Vorgang: eigener System-Prompt

Ergebnis: „erklär mir, warum ist der himmel blau" — reine Wissensfrage ohne
Datenabruf.

Vorgang Modus `llm`, `tools: []`, eigener System-Prompt (knapp, sachlich,
Allgemeinwissen; keine Quellen erfinden). Fertige Vorlage: Paket
`beispiel-llm` (Vorgang `${cap}`). Die drei Modi liefern die Beispiel-Pakete:
`deterministic` (`beispiel-home-assistant` `${cap}`, `beispiel-http`
`${cap}_meine_ip`), `hybrid` (`beispiel-http` `${cap}_luftqualitaet`), `llm`
(`beispiel-llm` `${cap}`). `beispiel-http` („HTTP-Abruf“) enthält zusätzlich
die Demo-API-Funktionen `${cap}_posts`/`${cap}_neuer_post` und
`${cap}_abruf` für eine eigene URL; die Antwort von `${cap}_abruf` ist
Fremdinhalt an das LLM (Prompt-Injection-Restrisiko).

## Bewährte Agent-Regeln

- **Niemals raten**: IDs und URIs nur aus Tool-Ergebnissen übernehmen; bei
  Mehrdeutigkeit im Echo nachfragen.
- **Sofort antworten**: Treffer enthalten den Zustand — keine Prüf-Runden.
- **BEVOR-Regeln** (Falscherkennungen, Schalt-Kaskaden) an ihrer Quelle
  (MCP-Server-Prompt) pflegen, damit sie vor dem ersten Tool-Call wirken.
- **Zahlformate**: `| round(n) | replace('.', ',')` für gesprochene Zahlen.
- **Unbelegte Sensoren**: `unknown`/`unavailable` in Makros abfangen und
  „unbekannt" sprechen.

Weiter: [Grundbegriffe](CONCEPTS.md), [Konfiguration](CONFIGURATION.md),
[Referenz](REFERENCE.md).
