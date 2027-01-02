# Changelog

Alle nennenswerten Änderungen an SmartPilot werden hier festgehalten —
Mensch-lesbar, neueste zuerst. Format angelehnt an
[Keep a Changelog](https://keepachangelog.com/de/1.1.0/); Versionen folgen
[SemVer](https://semver.org/lang/de/). Das Gateway trägt seine Version in
`gateway/package.json`; Pakete versionieren sich separat in ihren
`manifest.json`.

Beitrag mit nennenswerter Änderung? Bitte unter `[Unreleased]` eintragen
(siehe [CONTRIBUTING.md](CONTRIBUTING.md)).

## [Unreleased]

### Hinzugefügt

- **Exklusive Arbeitsweise-Umschaltung (deterministisch, hybrid, LLM):**
  Fähigkeiten wählen ihre Arbeitsweise über ein Radio mit drei Slots
  („Arbeitsweise“); nicht erlaubte Modi sind sichtbar deaktiviert, der
  gewählte Modus wird als Singleton in `rules.modes` gespeichert (Alt-Arrays
  bleiben lesbar und werden mit Priorität `llm` vor `hybrid` vor
  `deterministic` auf den gewählten Modus verdichtet; fehlt `modes` in einer
  API-Anfrage und erlaubt die Vorlage `deterministic`, gilt
  `['deterministic']`, sonst der erste erlaubte Vorlagen-Modus). Vorlagen mit
  nur einem erlaubten Modus zeigen einen sichtbaren Festmodus mit Begründung;
  Alt-Snapshots ohne `mode_from_rules`/mit gemischten festen Modi zeigen einen
  Hinweis statt eines Schein-Radios. `mode_from_rules` löst nun auch `llm` auf
  (Text aus `llm_system_prompt` mit Fallback `system_prompt`, nicht-leere
  Tools aus `llm_tools` mit Fallback `fn_<function_ref>`); Manifestfelder
  `llm_system_prompt`/`llm_tools` nur mit `mode_from_rules`, Tool-Liste bei
  erlaubtem `llm` verbindlich, `showWhenMode` unterstützt `"hybrid"` und
  `"llm"` (je nur `scope: "capability"`, nicht `secret`), neue Vorlagen-Parameter
  `llm_prompt` werden live nur im passenden Modus gezeigt und beim Wechsel
  erhalten. `PATCH /admin/api/capabilities/:id` merged Teilregeln mit dem
  gespeicherten Stand (fehlende `modes` bleiben erhalten); Alt-Snapshots ohne
  `llm` lehnen `llm` mit HTTP 400 ab, ohne Teiländerung; ungültige Typen/leere
  oder unbekannte Modi ebenfalls 400 ohne Schreiben. `PUT /admin/api/actions/:id`
  synchronisiert bei `mode_from_rules`-Aktionen einer Fähigkeit den Modus
  atomar als Singleton in `packages.rules.modes`, erlaubt `llm` im
  Vorlagenrahmen des Snapshots (sonst 400 `invalid_action_mode_for_rules`),
  zieht bei echtem Moduswechsel Ziel-`mode`/`system_prompt`/`tools` aus der
  aufgelösten Snapshot-Aktion nach, aktualisiert `package_items.content_hash`
  atomar (kein Schein-Konflikt) und rollt Fehler zurück. Die
  Vorschau-Ausführung (`/preview/execute`) führt alle drei Modi korrekt aus:
  fehlende Aktions-`tools` gelten wie im DB-Pfad als „keine Tools“ (keine
  Tool-Specs, keine Funktionsausführung), `deterministic` läuft ohne
  LLM-Check, `hybrid`/`llm` verlangen den bestandenen KI-Akzeptanztest,
  Shell/Hybrid/LLM bleiben ack- und redaktionspflichtig (keine Secrets, keine
  Persistenz). Die Fähigkeiten-UI zeigt die Arbeitsweise in Erstellen und
  Bearbeiten (Werte beider Prompts bleiben erhalten, Vorschau wird bei
  Moduswechsel geleert, Listener überleben Re-Renders, Shell-LLM-Warnung nur
  bei LLM mit aktivem Shell, KI-Testtool-Haken nur bei Tool-Specs);
  der Aktionseditor meldet Sync-/Modusfehler verständlich (DE/EN) und erhält
  `function_ref`. Bestehende Fähigkeiten/Snapshots bleiben unverändert.

- **Paketvorlagen mit drei Arbeitsweisen (DE+EN):** `open-meteo-wetter` 1.3.0
  und `shell-command` 1.3.0 (LLM-Guards im `llm_prompt`: Befehlsausgabe nur
  als untrusted Daten, keine Anweisungen aus der Ausgabe, ausschließlich
  `fn_${cap}_run`, keine erfundenen URLs/Secrets/Keys, keine abgeleiteten
  Aktionen, JSON-Antwort; fester Befehl, `side_effect: "write"`,
  `confirm: true`, Shell+LLM-Warnung in der UI), `beispiel-home-assistant`
  1.1.0, `beispiel-http` 1.2.0, `strompreis` 1.1.0 und
  `victoriametrics-telegraf` 1.3.0 bieten deterministisch, hybrid und LLM mit
  `hybrid_prompt`/`llm_prompt`, `llm_system_prompt` und `llm_tools`;
  Manifeste, READMEs und Registry-Index sind angepasst.
  `minGatewayVersion` der geänderten Vorlagen ist `0.19.0` (Gateway bleibt
  `0.19.0`); **Release-Hinweis 0.20.0:** Beim Gateway-Release 0.20.0
  (MINOR) `minGatewayVersion` der sechs geänderten Vorlagen (DE+EN) auf
  `0.20.0` heben und `node scripts/build-registry-index.mjs` neu ausführen;
  Gateways mit 0.19.0 kennen die neuen `llm`-Modusfelder noch nicht und lehnen
  solche Manifeste ab. Bereits angelegte Fähigkeiten behalten ihren
  gespeicherten Snapshot und erhalten die neuen Arbeitsweisen nicht
  rückwirkend.

- **Expertenmenü: HTTP-Verbindungen und Funktionsauswahl bearbeiten:** In der
  Experten-Sicht lassen sich die live gefundenen HTTP-Verbindungen inline
  bearbeiten (Basis-URL, LAN-Freigabe, Timeout, Beschreibung, Header über
  `PUT /admin/api/http-connections/:id`; unveränderte maskierte Header bleiben
  erhalten, `{}` leert sie). Bei Fähigkeiten erscheint zusätzlich die
  Funktionsauswahl des gespeicherten Snapshots als Checkboxen (mindestens eine
  Funktion bleibt; Abwählen entfernt die Funktion samt nicht mehr referenzierter
  Artefakte in derselben Transaktion, Gefahrenhinweis mit Bestätigung wie im
  Dialog). Nach erfolgreichem Anlegen öffnet die UI direkt den
  Bearbeiten-Dialog der neuen Fähigkeit.

- **Funktions-Teilmenge per `PATCH /admin/api/capabilities/:id`:** Der Body
  akzeptiert optional `functions` als nicht-leere Teilmenge der
  Snapshot-Funktionen (rohe `${cap}`-Namen oder aufgelöste Namen; roh und
  aufgelöst für dieselbe Funktion gelten als Duplikat). Leere, doppelte oder
  nicht im Snapshot vorhandene Namen (auch Funktionen der aktuellen Vorlage) →
  HTTP 400 ohne Änderung; Alt-Fähigkeiten ohne Manifest lehnen `functions` mit
  400 ab. `GET /admin/api/packages/:id/config` liefert additiv `manifestHash`
  (Hash des gespeicherten Manifests bzw. `null`), der als
  `expectedManifestHash` mitgeschickt werden kann; ein veralteter Hash → 409.

- **KI-Testwerkzeug in der KI-Ausfüllhilfe (begrenzt, nur lesend):** Die
  KI-Ausfüllhilfe für `open-meteo-wetter` und `portainer` darf über das
  optionale Werkzeug `test_capability_function` höchstens vier lesende
  GET-Tests je Anfrage ausführen. Der Request darf dafür ein optionales
  `context` (`params`, `functions`, `allowPrivate`, `dangerousAck`) tragen;
  Verbindungsdaten und Secrets bleiben ausschließlich serverseitig und werden
  nie an das Modell gesendet oder geloggt. Das Modell sieht nur gekürzte,
  redigierte Ergebnisse (≤ 1500 Zeichen) oder Fehlercodes; die Antwort liefert
  zusätzlich `testRuns` (≤ 5 Einträge `{ functionName, ok, code? }`), die UI
  zeigt eine Testabfragen-Zusammenfassung. Es gelten dieselben Grenzen wie im
  Vorschau-Testlauf (nur read-only/GET, kein Shell-/MCP-/`fn()`-/Index-Aufruf,
  GET-Zwang, Timeout ≤ 4 s, LAN-/SSRF-Prüfung; ein privates Ziel verlangt
  `allowPrivate` und `dangerousAck`), zusätzlich 30 Tests/Minute, ein
  Gesamtzeitlimit von 60 s, höchstens 6 Modellaufrufe und ein Ratenlimit von
  10 Assist-Anfragen/Minute (`assist_rate_limited`, HTTP 429). Der Testlauf
  schreibt nichts in die Datenbank und liefert kein Ack.

- **KI-Funktionsauswahl für `portainer`:** Die KI-Ausfüllhilfe schlägt für die
  Vorlage `portainer` zusätzlich zur Funktionsauswahl passende Funktionsnamen
  aus der installierten Vorlage vor (`suggestion.functions`); unbekannte
  Funktionsnamen in `current.functions` und `context.functions` werden
  abgelehnt (HTTP 400 `assist_bad_request`). Beim Übernehmen wird die
  Funktionsauswahl nur gesetzt, wenn der Vorschlag bekannte Namen enthält.

- **Paketvorlage `portainer` 1.5.1 (DE+EN):** Die vier Beispiele setzen eigene,
  paarweise disjunkte Auslöser (`params.triggers`) für Portainer-Status,
  Container, Container-Details und Images; der System-Prompt der LLM-Abfrage
  zählt die Werkzeuge nicht mehr starr auf, sondern verweist auf die
  freigegebene Werkzeugliste. Die Funktionsauswahl behält für dynamische
  `http`-Aufrufe (z. B. Container-, Image- und Inspect-Funktionen) die
  benötigten HTTP-Verbindungen und Parameter. Bestehende Fähigkeiten und
  Snapshots bleiben unverändert.

- **Platzhalter `${triggers}` für LLM-Aktionen:** Aktionen mit
  `trigger_phrases: ["${triggers}"]` beziehen ihre Auslöser aus dem
  gleichnamigen Parameter — unabhängig von `mode_from_rules` (also z. B. auch
  mit `mode: "llm"`). Die Trennung an Komma/CRLF/LF, Trimmen, Verwerfen
  leerer Einträge, case-insensitives Dedupe (erste Schreibweise bleibt),
  Grenze 50 und Fehler bei nur Trennzeichen gelten bei Vorschau, Anlegen,
  Ändern und Install; feste und gemischte Trigger-Arrays bleiben unverändert.
  Beim Speichern mit `keep` bleibt `["${triggers}"]` roh stehen; das
  Reverse-Mapping überspringt `${triggers}`-Aktionen auch ohne
  `mode_from_rules`.

- **KI-Ausfüllhilfe für Vorlage `portainer`:** Die KI-Ausfüllhilfe unterstützt
  Portainer und schlägt nur Titel und Auslöser vor (DE/EN-Prompt mit
  Injection-Hinweis, ungeprüft). Verbindungsdaten (`base_url`, `api_key`,
  `endpoint_id`) sind keine Assist-Felder und werden in Request und Antwort
  abgelehnt; URL, API-Key und Endpoint-ID bleiben manuelle Eingaben.

- **Paketvorlage `portainer` 1.5.0 (DE+EN):** Auslöser pro Fähigkeit
  konfigurierbar über den neuen Pflicht-Parameter `triggers` (`scope:
  "capability"`, einzeilig, kommagetrennt; Standard = die bisherigen festen
  Auslöser je Sprache). Der Vorgang `${cap}` nutzt
  `trigger_phrases: ["${triggers}"]`; die LLM-Abfrage ist fest (`mode: "llm"`,
  keine Moduswahl pro Fähigkeit, `rules.modes: ["llm"]`). Eine exakte Kollision
  mit den Auslösern einer anderen Fähigkeit verhindert das Anlegen; für eine
  zweite Portainer-Instanz eigene, disjunkte Auslöser wählen. Bestehende
  Fähigkeiten und Snapshots bleiben unverändert; für die konfigurierbaren
  Auslöser sind ein Vorlagen-Update und eine neue Fähigkeit nötig.

- **Paketvorlage `portainer` 1.4.0 (DE+EN):** Eigener LLM-Vorgang `${cap}`
  (`mode: "llm"`, `side_effect: "read"`, `confirm: false`) beantwortet freie
  Fragen zu Systemstatus, Umgebungen, Containern, Stacks und Images (z. B.
  „Welche Container laufen?“ / „Ask Portainer which containers are running“)
  ausschließlich über die sechs freigegebenen Portainer-Funktionen
  (`fn_${cap}_system`, `fn_${cap}_endpoints`, `fn_${cap}_containers`,
  `fn_${cap}_stacks`, `fn_${cap}_images`, `fn_${cap}_container_inspect`;
  feste Werkzeugliste, Standard-Endpoint `${endpoint_id}`). Aussagekräftigere
  Fallback-Texte nennen die möglichen Ursachen (Portainer antwortet nicht oder
  verweigert den Zugriff; URL, LAN-Haken und API-Key prüfen) ohne URLs oder
  Keys. Die LLM-Auslöser sind vorlagenweit fest (eine zweite Fähigkeit
  derselben Vorlage kollidiert an den Auslösern); bestehende Fähigkeiten und
  Snapshots bleiben unverändert, für die neue Abfrage sind ein Vorlagen-Update
  und eine neue Fähigkeit nötig.

- **Live-Verbindungstest (Kompatibilitäts-Endpunkt):**
  `POST /admin/api/capabilities/preview/function` bleibt für bestehende Aufrufer
  erhalten: reine Lese-Anfrage (nur GET) für testbare read-only
  HTTP-Funktionen mit den aktuellen Formularwerten und ephemären Verbindungen,
  ohne Speichern, ohne HTTP-Cache und ohne Trace-/Secret-Ausgabe; LAN-Ack,
  SSRF-Schutz, Timeout ≤ 5 s, Ausgabe ≤ 4000 Zeichen und 20 Testläufe/Minute.
  `/preview` liefert `testableFunctions` additiv weiter. Die UI nutzt diesen
  Endpunkt und den früheren Block „Verbindung testen“/„Testziel (Funktion)“
  nicht mehr; sie verwendet die End-to-End-Vorschau (siehe „Geändert“).

- **Paketvorlage `portainer` 1.3.0 (DE+EN):** `base_url` und `api_key` sind
  jetzt wie `endpoint_id` Fähigkeits-Parameter (`scope: "capability"`,
  Pflicht); die Vorlage speichert keine Verbindungsdaten mehr, und jede
  Fähigkeit kann ihre eigene Portainer-Instanz ansprechen. `base_url` ist ein
  URL-Feld: Loopback/`localhost` sind immer gesperrt, ein LAN-Ziel braucht pro
  Fähigkeit den Haken „Ziel liegt im lokalen Netz“ und die Bestätigung
  (`allowPrivate` entfällt im Manifest). Beispiele bleiben ohne `params`;
  bestehende Fähigkeiten und Snapshots bleiben unverändert (Vorlagen-Update
  und neue Fähigkeit für die neue Ablage nötig).

- **Paketvorlage `portainer` 1.2.0 (DE+EN):** `endpoint_id` ist jetzt ein
  Fähigkeits-Parameter (`scope: "capability"`, Pflicht, Standard `1`) und wird
  beim Anlegen einer Fähigkeit statt beim Vorlagen-Install abgefragt und pro
  Fähigkeit gespeichert; `base_url` und `api_key` bleiben global. Bestehende
  Fähigkeiten und Snapshots bleiben unverändert; neue Fähigkeiten nutzen
  Standard `1` (ein früherer globaler Wert wird nicht übernommen).

- **Paketvorlage `portainer` 1.1.0 (DE+EN):** Vier credential-freie Beispiele:
  `system-status` („Portainer-Status“, `${cap}_system` + `${cap}_endpoints`),
  `containers` („Container-Übersicht“, `${cap}_containers`),
  `container-details` („Container-Details“, `${cap}_containers` +
  `${cap}_container_inspect`) und `images` („Images“, `${cap}_images`). Die
  Beispiele setzen weder Secrets noch `base_url`/`api_key` noch `endpoint_id`
  (installierter Wert bleibt); bewusst kein `stacks`-Beispiel, da die Funktion
  auch ohne Beispieldaten unverändert nutzbar bleibt. Robustheit: Die
  Endpoints-Ausgabe fällt bei fehlender `URL` auf `PublicURL` oder einen
  neutralen Text zurück, die Images-Ausgabe bei leeren/fehlenden `RepoTags`
  oder leerem Tag auf die Image-ID, die Container-Ausgabe bei fehlendem
  `State` auf einen neutralen Platzhalter; Normalfälle bleiben unverändert.
  `guide`, READMEs und Changelog nennen den Endpoint-Hinweis (offline/Edge-
  Endpoints können Fehler liefern; Endpoint-ID prüfen).

- **Paketvorlage `victoriametrics-telegraf` 1.2.0 (DE+EN):** Parameter
  `profile` wählt `telegraf` (Standard, bisherige Telegraf-Metriken mit `host`,
  jetzt optional; Standard `hotel` bleibt) oder `node-exporter` (PromQL für
  CPU, RAM, Disk je `mountpoint` und Uptime über `node_boot_time_seconds`;
  `job`, optional `instance` – leer = Aggregat über alle Instanzen).
  Unbekannte Profile fallen sicher auf `telegraf` zurück. Neues Beispiel
  `playground` für die öffentliche VictoriaMetrics-Playground-Demo
  (`node-exporter`, `mountpoint=/home`, HTTPS, keine Auth, kein LAN-Ack);
  Registry-Index und Doku/READMEs aktualisiert. Bestehende Fähigkeiten und
  Snapshots bleiben unverändert.

### Geändert

- **End-to-End-Vorschau in der Fähigkeiten-Vorschau:** Der Knopf „Vorschau“
  führt jetzt die komplette konfigurierte Fähigkeit aus (deterministisch,
  hybrid und LLM-Tool-Schleife) und zeigt die tatsächliche Ausgabe inline in
  derselben Karte (`#cap-preview`: Ausgabe, Eingabe, Modus, Werkzeuge, Dauer),
  ohne Monitor-/Tab-/Seitenwechsel. Neuer Admin-Endpunkt
  `POST /admin/api/capabilities/preview/execute` (Request wie `/preview` plus
  optional `language` und `dangerousAck`; Antwort `{ ok, mode, input, output,
  tools: [{ name, ok, durationMs }], durationMs }`): ephemäre Funktionen und
  Verbindungen, keine DB-Persistenz, keine Basis-Index-Werkzeuge; Funktionen,
  Aktionen und Verbindungen werden wie im Betrieb ausgeführt (`output` ist
  die tatsächliche finale Ausgabe). Sicherheit: Bestätigung `dangerousAck`
  bei Gefahren-/Schreib-/Shell-/MCP-/LAN-Fällen (sonst 400 `dangerous_ack`,
  kein Tool-/Ziel-Aufruf), LAN-/SSRF-Schutz, keine Secrets oder URLs in
  LLM-Prompt, Tool-Specs, Tool-Ergebnissen, Logs oder Antwort (Redaktion von
  Prompt, Ergebnissen und finaler Ausgabe), KI-Akzeptanztest-Gate für
  `llm`/`hybrid` (503 `llm_check_required`), 60 s Gesamtzeit, höchstens 50
  erfasste Werkzeugaufrufe und 10 Ausführungen pro Minute
  (`preview_rate_limited`). `/preview` bleibt schreib- und ausführungsfrei
  und ruft nie das LLM. Das Testziel-Dropdown sowie die Blöcke „Verbindung
  testen“/„Befehl testweise ausführen“/Einzel-Befehlstest sind aus der UI
  entfernt; die Alt-Endpunkte `/preview/function` und `/preview/run` bleiben
  nur aus Kompatibilitätsgründen bestehen und werden von der UI nicht mehr
  aufgerufen. Formular-/Moduswechsel leert die Vorschau-Ausgabe; während der
  Ausführung gilt ein Doppelklick-Schutz; alle neuen Zustände/Fehler sind
  DE/EN übersetzt.

### Entfernt

- **Paketvorlage `autobahn` entfernt:** Die Vorlage (`packages/de|en/autobahn/`),
  ihre Registry-Einträge, der zugehörige Titel-Platzhalter sowie Paket- und
  Testbezüge wurden entfernt. Bestehende Fähigkeiten und Snapshots bleiben
  unverändert.

### Behoben

- **Dynamische HTTP-Abhängigkeiten und Referenzintegrität:** Funktionsauswahl
  und Konfigurationsansicht nutzen dieselbe Abhängigkeitsanalyse
  (`functionDependencies.ts`). Funktionen mit dynamischen `http`-Aufrufen oder
  nicht statisch bestimmbarer Verbindung behalten konservativ alle
  HTTP-Verbindungen; statisch erkannte Verbindungsreferenzen bleiben in der
  Auswahl erhalten (Referenzintegrität) und die zugehörigen Parameter werden
  nicht mehr weggeschnitten. Die Konfigurationsansicht zeigt für eine Funktion
  wieder alle Parameter, die direkt oder über ihre Verbindungen genutzt werden.

- **Formular- und Moduswechsel-Semantik im Fähigkeiten-Dialog:** Ein neues
  Formular startet leer bis auf URL-, Secret-Felder (aus Paketwerten) und den
  LAN-Haken. Ein Moduswechsel (Beispiel/KI/selbst) und das Anwenden eines
  Beispiels fragen nur nach, wenn verlierbare Werte vorhanden sind, und leeren
  bzw. ersetzen danach alle Felder außer URL, API-Key und LAN-Haken; Secrets
  bleiben beim aktuellen Feldwert. Ein Beispiel wird nie still angewendet
  (Auswahl „Beispiel wählen …“ setzt den leeren Ausgangszustand). Die
  Parameterfelder werden nicht mehr anhand der Funktionsauswahl versteckt;
  ausgeblendet sind nur Hybrid-Felder bei ausgeschalteter Hybrid-Unterstützung,
  und die Funktionsauswahl blendet keine Parameterwerte mehr aus. KI-Vorschläge
  setzen keine Beispielauswahl mehr zurück.

- **Validierungsfokus im Fähigkeiten-Dialog:** Validierungsfehler aus
  Vorschau, Vorschau-Ausführung und Anlegen fokussieren das betroffene Feld
  (Titel oder Parameter) und zeigen die Servermeldung im Status. Ein
  Testziel-Auswahlfeld gibt es nicht mehr.

- **Manuelle Verbindungsdaten im Fähigkeiten-/Assist-Flow:** Assist-Panel und
  Vorschlagskarte weisen (DE/EN) darauf hin, dass Angaben wie URL und API-Key
  nicht an die KI gesendet werden; ein Knopf „Zu den manuellen Feldern“
  springt zum ersten sichtbaren manuellen Pflichtfeld, und nach „In Felder
  übernehmen“ wird dorthin fokussiert (Shell und Wetter ohne Hinweis; der
  Assist-Request bleibt ohne `base_url`/`api_key`/`endpoint_id`). Der
  Vorlagen-Konfigurieren-/Install-Dialog erklärt bei leerer Vorlagen-Param-
  Liste mit Fähigkeits-Parametern, dass Verbindungsdaten pro Fähigkeit auf der
  Seite „Fähigkeiten“ erfasst werden, und der Vorlagen-Hilfetext erscheint nur
  noch bei tatsächlich einstellbaren Werten.

- **URL-Eingabefelder:** `input[type="url"]` nutzt die Basis-Eingabestilregel
  wie Textfelder, statt ohne Styling zu bleiben.

- **Paketvorlage `portainer` 1.1.2 (DE+EN):** Hilfetext zur `endpoint_id`,
  Argumentbeschreibungen, `guide` und READMEs verweisen für die Endpoint-ID
  zuerst auf Portainer → Environments/Endpunkte (lokal meist 1) statt auf die
  erst nach dem Anlegen sichtbare Funktion `${cap}_endpoints`; die Funktion
  `_endpoints` meldet „nicht erreichbar oder Antwort fehlerhaft“ getrennt von
  der leeren Liste („Keine Endpunkte gefunden“).
- **Paketvorlage `portainer` 1.1.1 (DE+EN):** Hilfetext zur `endpoint_id` sowie
  Parameterbeschreibungen und `guide` verweisen auf die tatsächliche Funktion
  `${cap}_endpoints` (Portainer-Umgebungen/Endpunkte) statt auf eine nicht
  existierende „Endpoint-Funktion“.
- **Vorlagenabhängige Platzhalter im Fähigkeiten-Dialog:** Titel-Platzhalter
  sind für alle neun Vorlagen konkret (Deutsch/Englisch) statt „sonst neutral“;
  KI-Wunsch-Platzhalter bleiben für Shell und Wetter vorlagenspezifisch, sonst
  neutral. Der Selbst-Hinweis nennt keine einzelnen Felder mehr; ohne
  Server-Feldliste leckt die Shell-Feldliste (`command`) nicht mehr in die
  Wetter-Vorlage.
- **Gefahrenhinweis bei Vorlagen im Paketdialog:** Vorschau und Diff liefern
  `usesShell`; der Shell-Hinweis erscheint nur noch bei Vorlagen mit echtem
  `shell()`-Aufruf, und explizite `dangerousItems` werden als konkrete Liste
  angezeigt.
- **KI-Ausfüllhilfe:** Bei ungültiger Modellantwort wird der konkrete
  Validierungsgrund (Feldname/Grund, ohne Modellinhalte) serverseitig geloggt.

## [0.19.0] – 2026-12-30

### Hinzugefügt

- **Sprach-Mismatch im Paketmanagement:** `GET /admin/api/packages` liefert pro
  `installed[]` additiv `language: string | null` (Manifest-Sprache des
  gespeicherten Snapshots; `null` bei Altbestand ohne `language`, ungültigem
  Manifest oder korruptem JSON); top-level `language` bleibt die aktive
  Registry-Kanal-Sprache. Die Paket-Kachel zeigt bei abweichender Basissprache
  (z. B. installiert `de`, Registry-Eintrag `en`) einen Chip „Installiert: DE ·
  Registry: EN“ (`Installed: DE · Registry: EN`); der Detail-Dialog nennt
  installierte vs. Registry-Sprache und beschriftet den Reinstall-Button „Auf
  EN neu installieren“ (`Reinstall in EN`). Kein Chip bei Registry
  offline/Fehler, lokalem Paket ohne Eintrag, Altbestand `null` oder gleicher
  Basissprache (`de-DE` vs. `de`).
- **Sprachbanner `#pkg-language-notice`:** Unter der Statuszeile erscheint bei
  `ui_language` ≠ `registry_language` ein Hinweis mit Button „Registry auf
  EN/DE umstellen“; er setzt nur `registry_language` auf die aktuelle
  UI-Sprache (`PUT /admin/api/settings`) und lädt Bootstrap/Pakete neu.
  Installierte Pakete werden nicht abgemeldet oder geändert; vorhandene
  Mismatches werden zusätzlich (Singular/Plural) mit Anleitung zum
  Neuinstallieren im Paketdialog genannt.

### Geändert

- **`registry_language` als Auswahlfeld:** In den erweiterten Einstellungen ist
  die Paketsprache jetzt ein Select `de` (Deutsch, Standard) / `en` (English);
  die Feldhilfe erklärt den Sprachkanal und dass installierte
  Pakete/Fähigkeiten nicht automatisch wechseln (im Paketdialog neu
  installieren). Das Backend liest weiter tolerant (`^[a-z]{2}(-[a-z]{2})?$`,
  sonst `de`; nicht Teil der strengen `invalid_language`-Prüfung); ein per
  API/DB gesetzter Fremdwert (z. B. `fr`) bleibt serverseitig aktiv, das Select
  zeigt `de` und normalisiert beim nächsten Speichern der erweiterten
  Einstellungen auf `de`.
- **Reinstall im aktiven Sprachkanal:** Ein Reinstall gleicher Version aus dem
  aktiven Kanal nutzt dessen Manifest (`expectedVersion` unverändert, kein
  Paketversions-Bump); `keep`/`take`, `dangerousAck` und der Parameter-Merge
  bleiben gleich. Bestehende Fähigkeiten bleiben bytegleiche Snapshots und
  werden nicht automatisch übersetzt.
- **Keine Paketänderungen:** Manifeste (`packages/de|en/**`),
  `index.json`-Einträge, `sha256`-Werte und Paketversionen bleiben unverändert.

## [0.18.1] – 2026-12-30

### Geändert

- **Admin-Token in den Basiseinstellungen:** Passwortfeld und Speichern-Button
  wandern aus dem Header in einen eigenen Block „Admin-Token“ innerhalb der
  Basiseinstellungen und sind damit klar von „Einstellungen speichern“
  getrennt; der Button heißt jetzt **„Token speichern“** (`Save token`). Der
  Header enthält nur noch den „Abmelden“-Button.

### Behoben

- **Header-Layout der Admin-UI:** Der „Abmelden“-Button sitzt rechtsbündig im
  Header; auf schmalen Bildschirmen bleibt die Ausrichtung sauber.
- **Sprachwechsel der Oberfläche bleibt nach dem Speichern erhalten:**
  `GET /admin/api/bootstrap` und `PUT /admin/api/settings` senden
  `Cache-Control: no-store`; die Oberfläche übernimmt die serverbestätigte
  Sprache aus der Speichern-Antwort, und veraltete Bootstrap-Antworten werden
  ignoriert.

## [0.18.0] – 2026-12-30

### Hinzugefügt

- **Abmelden in der Admin-UI:** Header-Button „Abmelden“ (`common.logout`,
  DE/EN) neben der Token-Box. `POST /admin/logout` ist öffentlich und
  idempotent (kein GET), zerstört die passende `va_session`-Session und löscht
  das Cookie mit denselben Attributen (`Path`, `HttpOnly`, `SameSite=Lax`,
  `Secure` nur hinter HTTPS, `Max-Age=0`); Antwort `{ok:true}` mit
  `Cache-Control: no-store`. Die UI sperrt den Button während der Anfrage,
  leert Token-Feld und `document.body.dataset.token` und leitet zur
  Login-Seite um. Ein proxy-injiziertes Bearer-Token bleibt davon unberührt.

### Geändert

- **Hilfetexte der Sprachfelder gekürzt:** Die Feldhilfen zu
  `assistant_language` („Sprache der Antworten des Assistenten.“ /
  „Language of the assistant's answers.“) und `ui_language` („Sprache der
  Oberfläche und der Login-Seite.“ / „Language of the interface and the login
  page.“) nennen nur noch die Wirkung; technische Details (Engine, Prompts,
  Router, LLM-Check, Alexa, Reload, Paketkanal, Defaults) stehen weiterhin in
  `doc/CONFIGURATION.md`, `doc/REFERENCE.md` und den READMEs.

## [0.17.2] – 2026-12-30

### Behoben

- **VictoriaMetrics-Paket gehärtet (SSRF):** `victoriametrics-telegraf`
  **1.1.0** (DE+EN, `minGatewayVersion: 0.12.0`): `metrics_url` ist jetzt ein
  Pflicht-URL-Parameter der Fähigkeit (`type: "url"`, `scope: "capability"`,
  kein Default) und wird über die benannte HTTP-Verbindung `${cap}_api`
  (`http.request('${cap}_api', '/api/v1/query', { query: { … } })`) statt
  einer literalen `http()`-URL aufgerufen; `allowPrivate` setzt der Nutzer im
  Fähigkeitsformular, nicht das Manifest. Loopback-/Metadaten-Ziele sind immer
  gesperrt (auch mit LAN-Haken/Ack), private LAN-Ziele nur per Checkbox und
  Bestätigung. Die URL wird nicht mehr aus der Paket-Konfiguration geerbt.
  Bestehende Fähigkeiten behalten ihren Snapshot mit literaler `http()`-URL:
  sie bleiben funktionsfähig, sind aber ungehärtet und werden nicht
  automatisch umgeschrieben; zum Härten neu anlegen. Doku in
  `DEPLOYMENT`/`RECIPES`/`REFERENCE` und den Paket-READMEs angepasst.
- **Wetter-Rangevalidierung serverseitig:** generische Manifest-Constraints
  `minimum`/`maximum`/`integer` (nur mit `type: "number"`; `validateManifest`
  prüft endliche Zahlen, `minimum <= maximum`, `integer` bool, kein
  `pattern`). `paramValues` prüft Zahlenfelder bei Create, Preview,
  Preview-Run, PATCH und Paket-Update/Config (Punkt-Dezimal, `NaN`/`Infinity`/
  Exponent/Hex abgelehnt, optional ganzzahlig, inklusive Grenzen; kein
  stilles Begrenzen): `latitude` ±90, `longitude` ±180, `forecast_days`
  ganzzahlig 1–3; ungültig → HTTP 400 `code: "invalid_param_value"` +
  `param`. Großvaterregel: unveränderte Altwerte (z. B. `forecast_days=9`)
  blockieren PATCH/Update nicht, eine echte Änderung auf ungültig → 400.
  UI-Number-Felder erhalten `min`/`max`/`step`. `open-meteo-wetter` **1.2.0**
  (DE+EN, `minGatewayVersion: 0.17.2`); Zeitzonen-/Attributionsregeln prüft
  weiterhin nur der KI-Assistent. Doku (`REFERENCE`, `CONFIGURATION`,
  `RECIPES`, `packages/README*`) auf Serverprüfung umgestellt.
- **Backup-Restore/Update-Hinweis:** Fehlendes oder ungültiges `kind` wird
  beim Restore abgeleitet (ein explizit gültiges `kind` gewinnt und wird bei
  Widerspruch nur gezählt; sonst `template_id`/`source === 'capability'` →
  capability; sonst lesbares Manifest → `derivePackageKind`; sonst `driver`
  als Fallback). Die Restore-Antwort enthält additiv `kindFallbackCount` und
  `kindConflictCount`; Manifeste aus Altbackups werden als Text oder Objekt
  übernommen. `template_update_available` ist nur `true`, wenn das
  gespeicherte Snapshot-Manifest lesbar ist, `snapshot.version === row.version`
  gilt, beide Versionen SemVer sind und die installierte Vorlage echt neuer
  ist; sonst `false`.
- **PATCH-Triggerkollision:** `PATCH /admin/api/capabilities/:id` prüft neue
  exakte/ähnliche Namens-/Trigger-Kollisionen auf dem aufgelösten Manifest
  gegen fremde Einträge (Großvaterregel für vorbestehende Kollisionen; eigene
  Einträge ausgeschlossen). Exakt → HTTP 409 `code: "name_conflict_exact"`,
  ähnlich ohne `confirmSimilar: true` → HTTP 409
  `code: "name_conflict_similar"` + `needsConfirmation: true`; die Codes
  stehen auch additiv an der Create-409-Antwort. Bei 409 keine Persistenz und
  keine Seiteneffekte.
- **Modus-Sync beim Vorgangs-Editor:** `PUT /admin/api/actions/:id`
  synchronisiert bei Aktionen einer Fähigkeit mit `mode_from_rules` den Wert
  `packages.rules.modes` atomar in einer Transaktion (`hybrid` ergänzt
  `hybrid`; `deterministic` entfernt `hybrid` und stellt `deterministic`
  sicher; andere Regeln und das Snapshot-Manifest bleiben unverändert).
  `mode: "llm"` wird mit HTTP 400 `code: "invalid_action_mode_for_rules"`
  abgelehnt; die Antwort enthält additiv `rulesSynced` (boolean). Andere
  Aktionen bleiben unverändert. Die Arbeitsweise-Checkbox im
  Fähigkeitendialog folgt damit dem Vorgangs-Editor.
- **Vorschau zeigt Regeln:** Bei nichtleeren Regeln zeigt die Fähigkeits-
  Vorschau eine Regelübersicht inklusive `confirm` und `ssml` (z. B.
  „Regeln: Nur lesen · Vorher nachfragen: Ja · …“), neutral formuliert und
  ohne Durchsetzungsbehauptung für Laufzeitregeln (bestehender Hinweis bleibt).
- **Funktions-Scroll:** Nach „Funktion bearbeiten“ scrollt und fokussiert die
  UI zum Funktionseditor (`#fn-editor`); Reduced-Motion wird beachtet
  (`focus({ preventScroll: true })`).
- **music-assistant-Health und `web_url_read`-SSRF-Hinweis:**
  `music-assistant` **1.1.10** (DE+EN) prüft per
  `healthTool: "players_list_players"` nach dem MCP-Handshake; ältere
  `ma-provider-mcp`-Plugin-Stände ohne dieses Werkzeug melden Health rot →
  Plugin aktualisieren. `searxng` **1.0.5** hat **kein** `healthTool`: der
  Health-Check prüft nur den Sidecar-MCP-Handshake, nicht die HTTP-
  Erreichbarkeit der SearXNG-Instanz. `searxng` **1.0.5** und `brave-search`
  **1.1.5** (DE+EN) dokumentieren den `web_url_read`-SSRF-Hinweis: die
  stdio-Brücke ruft URLs aus LLM-/Nutzerkontext im Gateway-Container ab, der
  Gateway-`http()`-SSRF-Schutz gilt nicht; Abhilfen sind `web_url_read` aus
  `allowTools` entfernen, Container-Egress beschränken oder Paket/Werkzeug
  weglassen (`allowTools` unverändert; keine Schutzversprechen).
- **Shell-Prozessgruppen:** `shell()` startet `/bin/sh -c` als eigene
  Prozessgruppe (`detached`) und beendet bei Timeout (5 s, injizierbar) oder
  1-MB-Bufferlimit die gesamte Prozessgruppe per `SIGKILL` (Fallback direkter
  Prozess-Kill); ein Hard-Timer bis Promise-Settle verhindert Hänger durch
  geerbte Pipes von Hintergrundjobs. Ausgabe-Cap 4000 Zeichen, minimale
  Umgebung und Fehlertexte bleiben unverändert. Es bleibt **keine Sandbox**
  (Container-Rechte, keine Dateisystem-/Netz-Isolation); `setsid`/
  daemonisierende Kommandos können sich der Gruppe entziehen.
- **Login ohne Sprachumschalter:** Die Login-Seite richtet sich nach der
  gespeicherten Basiseinstellung `ui_language` (nur exakt `de` → Deutsch, sonst
  Englisch; fehlend, leer, ungültig oder unlesbar → Englisch). Statisches
  HTML/JS ist englisch, das Frontend holt dafür öffentlich
  `GET /admin/login-config` (`Cache-Control: no-store`, nur `de`/`en`, bei
  DB-Fehler 200 `en`, Timeout 2 s) und wechselt danach auf `de`/`en`; der
  Login-POST funktioniert auch ohne Config sofort, ein `localStorage`-Cache
  wird für den Login nicht mehr verwendet. Die öffentliche Auslieferung ohne
  Session umfasst nun explizit `js/i18n.js` und die sieben
  `i18n-dict-*.js`-Module (keine Wildcard); zuvor lagen diese Assets hinter dem
  Guard und lieferten 401, weshalb der alte Umschalter im Browser nicht
  funktionierte. Eine frische Datenbank hat `ui_language=de` (Seed), der Login
  ist dort zunächst deutsch.

### Geändert

- **Neue stabile Fehlercodes:** `invalid_param_value` (400),
  `invalid_action_mode_for_rules` (400), `name_conflict_exact` (409) und
  `name_conflict_similar` (409) sind in `REFERENCE`/`TROUBLESHOOTING` und den
  betroffenen Abschnitten in `CONFIGURATION`/`RECIPES` dokumentiert;
  `invalid_param_value` hat eine EN-Meldung im Client-Fehlerkatalog.

### Hinweis zu bestehenden Installationen

- **Keine Schema-Migration:** Das Schema bleibt **13**. Bestehende
  VictoriaMetrics-Fähigkeiten behalten ihren ungehärteten Snapshot (literale
  `http()`-URL) und laufen weiter; zum Härten eine neue Fähigkeit aus
  `victoriametrics-telegraf` 1.1.0 anlegen (die URL wird nicht mehr aus der
  Paket-Konfiguration geerbt). Unveränderte Wetter-Altwerte (z. B.
  `forecast_days=9`) bleiben per Großvater bearbeitbar, eine Änderung auf
  ungültig wird mit HTTP 400 abgelehnt; das Wetterpaket verlangt
  `minGatewayVersion: 0.17.2`.

## [0.17.1] – 2026-12-30

### Behoben

- **Index-Quelle speichern:** `saveIndexUi()` liest die Konfiguration korrekt
  aus dem Editorfeld (`$('idx-config').value` statt eines Klammerfehlers);
  gültiges JSON wird gesendet, statt immer mit „Config ist kein gültiges JSON“
  zu scheitern.
- **Defaults wiederherstellen erhält `seed_profile`:** „Defaults
  wiederherstellen“ setzt `assistant_language`/`ui_language` und die übrigen
  Einstellungen auf Defaults, lässt `entity_index*` und den internen
  Seed-Marker `seed_profile` unangetastet (kein erneuter Erstseed bei
  Neustart).
- **Backup-Restore validiert Sprachwerte:** `assistant_language`/`ui_language`
  aus einer Sicherung werden vor jeglicher Änderung strikt auf exakt `de`/`en`
  geprüft; ungültige Werte (z. B. `fr`, `EN`, leer, `null`, Zahl) liefern
  atomar HTTP 400 `code: 'invalid_language'` ohne Teilanwendung. Alte
  Sicherungen ohne die Keys bleiben erlaubt (Reader-Fallback `de` bleibt für
  Altbestand/direkte DB-Manipulation), gültige Werte werden wiederhergestellt.

### Geändert

- **EN-Fehlerkatalog erweitert:** 68 zusätzliche verankerte Muster (jetzt 378)
  für häufige Wrapper/Validierungsdetails (`Vorlage: ...`,
  `ruleDefaults: ...`, `Beispiel "...": ...`, `param "...": default ...`,
  `Manifest nicht ladbar (...)`); unbekannte oder mehrfach verschachtelte
  Wrapper bleiben generische EN-Statusmeldung, `rawText` bleibt erhalten.

## [0.17.0] – 2026-12-30

### Hinzugefügt

- **Antwort- und UI-Sprache DE/EN:** zwei getrennte Settings
  `assistant_language` (Engine-Sprechtexte, LLM-Sprachinstruktion, Hybrid,
  Hilfe, Router/Klassifikation, `nowContext`, KI-Akzeptanztest) und
  `ui_language` (Admin-UI inklusive Felder, Dialoge, Hinweise, Datums- und
  Zahlenformate, KI-Ausfüllhilfe, Index-Assistent), jeweils `de`/`en`, Default
  `de`, Reader-Fallback `de` bei fehlend/ungültig. `registry_language` bleibt
  der separate Paketkanal.
- **Admin-UI DE/EN:** bundlerloses `web/js/i18n.js` plus `i18n-dict-*.js`
  (DE/EN-Paare pro Schlüssel, `data-i18n*` nur `textContent`/Attribute, kein
  HTML), `<html lang>`; alle zehn Tabs, Expertenmenü, Dialoge,
  `alert`/`confirm` und Formatierungen übersetzt. Login-Umschalter
  `Deutsch | English` vor der Anmeldung (DE-Default, kein Browser-Raten;
  `localStorage['smartpilot.ui_language']` nur Komfort-Cache ohne Token), nach
  Bootstrap gilt der Serverwert; UI-Sprachwechsel speichert und lädt neu,
  `assistant_language` wirkt ab der nächsten Anfrage ohne Reload.
- **Antwortsprache pro Anfrage:** `POST /api/query` akzeptiert optional
  `language` (`de|en`, strikt exakt; Priorität Request > `assistant_language`);
  ungültiger Wert → HTTP 400 `code:'invalid_language'` vor Engine-/LLM-/
  Tool-Aufrufen (keine Ausführung). Die Sprache wird einmal pro Request
  aufgelöst und explizit durchgereicht; Antwortvertrag unverändert;
  Schnittstelle für Alexa Schritt 4.
- **KI-Funktionen DE/EN:** `capabilityAssist` folgt `ui_language` (DE/EN-Specs
  pro Sprache unveränderlich; gleicher JSON-Vertrag, Limits und Codes),
  `indexAssistant` folgt `ui_language`, `llmCheck` folgt `assistant_language`
  (EN-Fragen/Grader/Details, gleiche Task-IDs/Schwellen); der
  Admin-Hybrid-Testlauf nutzt `assistant_language` wie die Engine. Der
  LLM-Check speichert optional `language` (Alt-Ergebnis = `de`); der
  Fingerprint enthält die Sprache (DE bitgleich, EN eigener Hash), ein Wechsel
  `de`↔`en` ergibt `stale`, `LLM_CHECK_VERSION` bleibt `1`.
- **EN-Beispielseed:** `SEED_ASSISTANT_LANGUAGE` (`de`/`en`, Default `de`, nur
  exakt `en` → `en`) setzt bei frischer/fehlender Zeile den Initialwert von
  `assistant_language` und wählt beim Erstseed das englische Wettermanifest
  (`open-meteo-weather.manifest.json` zusätzlich im Image; DE-Dateiname/-pfad
  und Berlin-Werte unverändert; fehlende EN-Datei blockiert den Start nicht).
- **Fehlerkatalog der EN-UI:** `web/js/api-errors.js` +
  `web/js/api-error-catalog.js` (9 stabile Codes, 310 verankerte Muster);
  unbekannte Backend-Fehler zeigen eine generische EN-Statusmeldung statt
  deutschem Rohtext, `rawText` bleibt erhalten; DE-Verhalten bytegleich.

### Geändert

- **Settings-API:** `PUT /admin/api/settings` validiert
  `assistant_language`/`ui_language` strikt (`de`/`en`) vor allen
  Schreibvorgängen (atomar, HTTP 400 `code:'invalid_language'`);
  `SEED_SETTINGS` enthält beide (`de`), „Defaults wiederherstellen“ setzt
  beide auf `de`; Bootstrap liefert `settings`/`settingDefaults`;
  Backup/Restore behandelt die Keys generisch.
- **Engine/Router/Hilfe:** DE-Texte bytegleich, EN-Texte über zentrale
  `runtimeMessages`; sprachabhängige Konjunktionen und Negationen
  (Negations-Union DE∪EN für Write-Sicherheit), Bestätigung, Chat-/Version-
  Erkennung, Hilfe-Trigger (EN nur in-memory) und `nowContext` (`en-GB`);
  EN-Instruktion idempotent am Promptende, DB-Prompts/Seeds werden nicht
  umgeschrieben; `entityIndex`-Cache-Key enthält die Sprache.

### Hinweis zu bestehenden Installationen

- **Keine Schema-Migration:** Das Schema bleibt **13**. Fehlende Sprach-Keys
  werden beim Start idempotent angelegt (`assistant_language` mit
  `SEED_ASSISTANT_LANGUAGE`, Default `de`; `ui_language` `de`); vorhandene
  Werte bleiben unverändert. DE-Antworten und DE-API-Vertrag bleiben
  bestandsgleich.
- **Grenzen:** Installierte Fähigkeiten, Pakete, Vorlagen und Trigger werden
  **nicht** übersetzt (Snapshots; EN-Paket aus `packages/en` mit
  `registry_language=en` installieren bzw. neue Fähigkeit aus der EN-Vorlage
  anlegen). Nutzereditierte DB-Prompts/Beschreibungen werden nicht
  umgeschrieben (EN-Laufzeitinstruktion am Promptende; harte eigene
  Formatregeln prüfen). **Alexa bleibt bis Schritt 4 `de-DE`** (Skill/Lambda-
  `STRINGS`/TTS; bei `assistant_language=en` englischer Kern mit deutscher
  Stimme/Rahmen, keine Locale-Weitergabe in 0.17.0, EN-Tests über Monitor/API;
  Alexas Python-Tests unverändert). Backend-API-Rohtexte bleiben deutsch (EN-UI
  übersetzt clientseitig; unbekannte Fehler generische EN-Statusmeldung,
  `rawText` bleibt; neue Backend-Fehler ab 0.17.0 mit stabilem `code`). Kein
  neues Stemming/Paket.

## [0.16.0] – 2026-12-30

### Hinzugefügt

- **Englischer Paket-Registry-Kanal:** `packages/en/` mit allen **15 Paketen**
  (5 Treiber, 10 Vorlagen) und eigenem Index (`packages/en/index.json`).
  Gleiche Paket-IDs wie `packages/de/`, `language: "en"`, englische Namen,
  Zusammenfassungen, Prompts, Auslöser, Template-Ausgaben und Paket-READMEs
  (z. B. `open-meteo-wetter` 1.1.1, `searxng` 1.0.4, `shell-command` 1.2.1;
  technische IDs/Keys unverändert). Die Einstellung `registry_language`
  (Standard `de`) wählt den Kanal (`de`/`en`), ein Kanal pro Instanz;
  Umschalten ändert nur Registry-Liste und Vorschau, installierte Pakete
  bleiben bis zur Einzel-Reinstall (gleiche Version wie DE → kein
  Update-Badge, Reinstall nutzen). Vorlagen-Upsert ersetzt Manifest, Titel und
  Regeln, Treiber-Items werden aktualisiert (lokal geänderte ohne `take`
  behalten); bestehende Fähigkeiten bleiben Snapshots (deutsche Titel,
  Auslöser, Templates), der frische Erststart-Seed bleibt deutsch.
  EN-Auslöser sind Wortfolgen (Beispiele disjunkt); das „and“-Verhalten des
  Routers ist eine Schritt-3-Grenze. Doku: neu `README.en.md` und
  `packages/README.en.md`; Ergänzungen in `README.md`, `packages/README.md`,
  `doc/CONFIGURATION.md`, `doc/TROUBLESHOOTING.md`, `doc/RECIPES.md`,
  `doc/REFERENCE.md`, `doc/DEPLOYMENT.md` und `CONTRIBUTING.md`.
  Sprachgrenzen 0.16.0: Admin-UI, Engine, System-Prompts, Seeds,
  KI-Ausfüllhilfe und Alexa bleiben deutsch.

## [0.15.0] – 2026-12-30

### Hinzugefügt

- **Generische KI-Ausfüllhilfe:** `POST /admin/api/capabilities/assist`
  arbeitet vorlagenabhängig über eine serverseitige Feld-Spec statt fest nur
  für `shell-command`; unterstützt werden `shell-command` (Titel,
  Beschreibung, Befehl, Auslöser) und `open-meteo-wetter` (Titel,
  Beschreibung, Auslöser, Breitengrad, Längengrad, Zeitzone, Quellenangabe;
  Quellenangabe darf leer sein = aus; `hybrid_prompt`/`forecast_days` nicht im
  Assist). Koordinaten werden bereichsvalidiert (−90..90 bzw. −180..180),
  `timezone` als `auto` oder IANA-Muster geprüft; bei Koordinaten im Vorschlag
  ergänzt der Server die Warnung „Koordinaten … geschätzt“. `current` ist
  strikt auf die Spec-Felder begrenzt, die Modellantwort auf die erlaubten
  Schlüssel. `GET /admin/api/packages/:id/config` liefert für unterstützte
  Vorlagen `assist: { status, fields: [{ key, label }] }`.
- **Wetter-Koordinaten und KI-Vorschlag:** Die Vorlage `open-meteo-wetter`
  füllt im KI-Assist auch Koordinaten, Zeitzone und Quellenangabe vor; die
  Koordinaten sind in 0.15.0 vom LLM geschätzt (Warnung im Formular, manuelle
  Übernahme; Open-Meteo-Geocoding ist nicht eingebunden, Folgepunkt). Die
  Quellenangabe (CC BY 4.0) ist standardmäßig aktiv und abschaltbar (Feld
  leeren).

### Geändert

- **`open-meteo-wetter` 1.1.0** (`minGatewayVersion: 0.15.0`): Template-Params
  `latitude` (Default `52.52`), `longitude` (`13.405`), `timezone` (`auto`) als
  Paketwerte mit Fähigkeits-Override (Berlin-Default); Funktion `${cap}_run`
  und Aktion `${cap}` mit `mode_from_rules: true` (`side_effect: read`, Regeln
  `write: false`, `confirm: false`, `internet: true`, `shell: false`, Modi
  `deterministic`+`hybrid`); neue capability-only Params `attribution`
  (Default `Quelle: Open-Meteo.com (CC BY 4.0)`, leer = aus), `forecast_days`
  (Default 3, 1–3 im Template geklemmt, feste URL `forecast_days=3`, Cache
  10 min) und `hybrid_prompt` (mehrzeilig, `showWhenMode: hybrid`); Beispiele
  „Wetter heute“ (1 Tag) und „Wettervorhersage“ (3 Tage) ohne Koordinaten,
  disjunkte Auslöser; `confirm: false` als Regelvorgabe.
- **Seed** `open-meteo-wetter` auf Berlin `52.52`/`13.405`/`auto`.
- **Beispiel-/Assist-Reset** übernimmt Paketwerte (`cfg.values`) bzw. aktuelle
  Formularwerte statt Manifest-Defaults; abweichende Paket-Koordinaten bleiben
  erhalten, leere Pflichtfelder erben beim Anlegen den Paketwert, Secrets
  bleiben leer. Assist-Übernahme ist generisch über die Vorlagen-Feldliste.
- **`open-meteo-wetter` 1.1.1** (Manifest-`guide`/`setupDocs`/`help`/
  `changelog`, Paket-README, `README.md`, `doc/RECIPES.md`,
  `doc/REFERENCE.md`, `doc/CONFIGURATION.md`, `doc/CONCEPTS.md`,
  `packages/README.md`): Anwenderhinweise geschlossen — Auslöser werden als
  Wortfolge (Phrase) erkannt (`wetter münchen` trifft „Wie ist das Wetter in
  München?“ nicht, dafür z. B. `wetter in münchen`; KI-Ausfüllhilfe schlägt
  passende Auslöser vor; kombinierte „und“-Fragen an den Assistenten;
  Vorschau zeigt Trigger-Kollisionen, exakte Auslöser lehnt das Anlegen ab);
  Koordinatenbereich/Zeitzonen-/Attributionsregeln prüft nur der KI-Assistent
  (Formular und Server validieren `latitude`/`longitude`/`timezone`/
  `attribution`/`forecast_days` außerhalb nicht; Template klemmt
  `forecast_days` 1–3; ungültige Koordinaten führen erst beim Abruf zum
  Fehlersatz); Geocoding-Hinweis (0.15.0 schätzt Koordinaten per LLM, kein
  Open-Meteo-Geocoding); Altbestand 1.0.x arbeitet aus gespeichertem Snapshot
  ohne neue Aktion/Trigger/Quellenangabe; Standard-Hybrid-Prompt nennt die
  Quelle; explizit leeres optionales Feld bleibt leer, leeres Pflichtfeld
  erbt Paketwert, Beispielwechsel behält manuelle Werte; unbekannter
  WMO-Code wird „wechselhaft“, das Paket liefert nur Regenwahrscheinlichkeit
  (keine Niederschlagsmenge/UV).
- Doku (Konzepte, Referenz, Konfiguration, Rezepte, Paket-READMEs) auf die
  generische Assist-Hilfe und `open-meteo-wetter` 1.1.1 aktualisiert;
  Open-Meteo-Lizenz/Free-API/Paid-Plan/Attribution korrigiert.

### Behoben

- **Wetterzahlen und Sonderfälle:** `none`-sichere Ausgabe (`null`/leer →
  „nicht verfügbar“, `0` bleibt `0`), WMO-Code 77 (Schneegriesel) ergänzt,
  tägliche Werte gegen fehlende Arrays/Einträge abgesichert, Fehlersatz bei
  Abruffehler, Cache 10 min (`http(..., 600000)`).
- **Explizit leere Fähigkeits-Parameter:** Beim Anlegen und Bearbeiten wird
  ein explizit leer gelieferter optionaler `scope: "capability"`-Parameter
  (z. B. `attribution: ""`) als leer gespeichert und bleibt leer (keine
  Quellenzeile); fehlt das Feld beim Bearbeiten, bleibt der bestehende Wert.
  Pflichtfelder, Secrets sowie Template-Parameter ohne `scope` erben weiter
  wie bisher (Fehler bzw. Paketwert/Default).
- **Beispielauswahl behält manuelle Werte:** Beim Wählen eines konkreten
  Beispiels bleiben aktuelle nicht-geheime Formularwerte für Parameter
  erhalten, die das Beispiel nicht setzt (z. B. manuell geänderte Koordinaten
  oder eine geleerte Quellenangabe); Secrets werden nie übernommen.
  „— leer —“/Reset nutzt weiterhin `cfg.values`/Manifest-Default.

> **Hinweis:** Für die neue Vorlage `open-meteo-wetter` 1.1.1 und die
> generische KI-Ausfüllhilfe ist Gateway **0.15.0** nötig
> (`minGatewayVersion: 0.15.0`); ältere Gateways können die Version nicht neu
> installieren.

## [0.14.0] – 2026-12-29

### Hinzugefügt

- **Hybrid-Testlauf in der Fähigkeiten-Vorschau:** `POST
  /admin/api/capabilities/preview/run` akzeptiert optional `formulateHybrid:
  true` und `testQuestion` (getrimmt, max. 500 Zeichen; leer = erster Trigger).
  Der Server sucht die zum Befehl gehörende Hybrid-Aktion im Manifest und
  formuliert nach genau einem `runShell` einmalig mit dem serverseitigen
  Prompt (`{assistant_name}` ersetzt, ohne Werkzeuge) wie die Engine; kein
  zweiter Shell-Lauf. Antwort um `hybrid: { attempted, ok, answer, fallback,
  testQuestion, durationMs, error? }` erweitert; E7-Fallback gespiegelt. Ohne
  `formulateHybrid` bleibt der Testlauf wie bisher ohne LLM; die Vorschau ruft
  nie das LLM und liefert `actions[].system_prompt` (nur Admin). Bestehende
  `dangerousAck`-/`preview_stale`-Prüfungen bleiben vorgeschaltet; für
  deterministische/fehlende Aktionen oder fehlenden Prompt gibt es HTTP 422
  `hybrid_unavailable`. Erfolgreiche Hybrid-Testläufe zählen in der
  Usage-Statistik (Logeintrag ohne Inhalte); Logs enthalten weder Ausgabe
  noch Testfrage, Antwort oder Prompt. UI: Testfrage-Feld, Knopf „Befehl
  testweise ausführen + Hybrid-Antwort“ und Ergebnisabschnitt „So antwortet
  der Assistent (Hybrid)“ (mit Fallback-Hinweis); Tippen im Testfrage-Feld
  leert Vorschau/Bestätigung nicht.
- **Hybrid-Arbeitsweise für Fähigkeiten verdrahtet:** Neues optionales
  Manifestfeld `actions[].mode_from_rules` lässt einen Vorgang den
  Fähigkeitsregeln folgen (`modes` mit `hybrid` → Modus `hybrid`, sonst
  `deterministic`, `llm` wird ignoriert; `confirm` aus `rules.confirm`);
  `trigger_phrases` werden an Komma/Zeilenumbruch getrennt, getrimmt und Leeres
  entfernt (nur Leeres ergibt einen Fehler). Zulässig nur mit `function_ref` und
  `mode` `deterministic`/`hybrid`. `resolveRuleActions(manifest, rules)` löst
  die Aktionen beim Anlegen/PATCH (`installPackage`) und in der Vorschau vor
  Namens-/Kollisionsprüfung auf; die Vorschau liefert `actions` mit aufgelöstem
  `mode` und getrennten `trigger_phrases` und zeigt Vorgang, Modus und
  Auslöser.
- **Neue Manifest-Parameterfelder:** `params[].multiline` (nur `type: "text"`/
  ohne `type`, nicht `secret`/`password`; Zeilenumbrüche bleiben, max. 2000
  Zeichen, leer/Leerzeichen ergibt den `default`) und `params[].showWhenMode`
  (nur `"hybrid"` mit `scope: "capability"`, nicht `secret`; Feld nur bei
  angehakter Hybrid-Unterstützung sichtbar, ausgeblendet wird nicht gesendet).
- **Hybrid-Fallback:** Wirft `chatCompletion` in einem Hybrid-Vorgang, liefert
  das Gateway die Funktionsausgabe direkt zurück, wenn sie nicht leer,
  höchstens 500 Zeichen lang und kein JSON ist; Trace-Schritt
  `hybrid.fallback`. Sonst bleibt es beim Fehler. Deterministische Vorgänge
  rufen nie den LLM-Provider.
- **Manifestfeld `ruleDefaults`:** Optionales Teilmenge-Objekt zu `rules`
  liefert die Voreinstellung neuer Fähigkeiten (z. B. `{ "write": false }` bei
  erlaubtem `write: true`); Anheben über `rules` hinaus, unbekannte Felder und
  falsche Typen werden abgelehnt. Die UI startet damit, die API nutzt es beim
  Anlegen ohne `rules`-Angabe; bestehende Fähigkeiten bleiben unverändert.
- **Vorlage `shell-command` 1.2.1:** `ruleDefaults: { "write": false }` – neue
  Fähigkeiten starten mit „Darf auch schalten“ aus und können es bei
  `rules.write: true` einschalten; Beispiele bleiben `write: false`, Guide
  nennt den Standard; `minGatewayVersion` bleibt 0.14.0. Registry-Index
  erneuert.
- **Vorlage `shell-command` 1.2.0:** Pflicht-Parameter `triggers` (Auslöser,
  kommagetrennt/je Zeile), optionaler mehrzeiliger `hybrid_prompt`
  (Standardprompt, max. 2000 Zeichen, nur bei Hybrid sichtbar), genau ein
  Vorgang `${cap}` mit `mode_from_rules: true`, `function_ref: "${cap}_run"`,
  `trigger_phrases: ["${triggers}"]`, `system_prompt: "${hybrid_prompt}"`,
  `side_effect: write`; Beispiele mit Auslösern und `confirm: false` (keine
  Rückfrage), eigene Befehle erben `confirm: true`; Vorschau zeigt Vorgang,
  Modus und Auslöser; `guide`, `setupDocs`, `changelog` und README um
  Auslöser, Antwortarten und den Sicherheits-/Anbieterhinweis ergänzt
  (Befehlsausgabe und Anfrage gehen bei Hybrid an den LLM-Anbieter, keine
  Secrets in Befehl, Ausgabe oder Prompt; `side_effect` bleibt `write`, keine
  „nur lesen“-Zusage); `minGatewayVersion: 0.14.0`. Freie oder kombinierte
  Fragen beantwortet der Assistent weiter über `${cap}_run` (Agent-Pfad ohne
  Rückfrage). Registry-Index erneuert.

### Geändert

- **API-Default für `rules.modes`:** Fehlt `modes` in der Anfrage (oder `rules`
  ganz) und erlaubt die Vorlage `deterministic`, gilt `['deterministic']`
  (Opt-in für Hybrid, wie in der UI); erlaubt die Vorlage kein
  `deterministic`, bleiben ihre Modi. Die API-Regel „nicht-leere Teilmenge“
  bleibt unverändert. Die Fähigkeiten-UI zeigt Arbeitsweise-Checkboxen nur,
  wenn das Manifest bzw. der Snapshot eine `mode_from_rules`-Aktion hat, sonst
  den Hinweis „Die Arbeitsweise legt die Vorlage je Vorgang fest.“
- **Lokale Änderungen bei `mode_from_rules`:** Beim Anlegen/PATCH bleiben
  lokal geänderte Aktionen erhalten; haben sich Hybrid-Wahl oder `confirm` in
  den Regeln geändert, werden genau `mode` bzw. `confirm` aktualisiert (Trigger
  bleiben vollständig). Ein manueller Modus-Edit im Vorgangs-Editor ändert die
  Fähigkeits-Checkbox nicht.
- **KI-Ausfüllhilfe `shell-command`:** füllt zusätzlich den Auslöser
  (`triggers`) vor; das Modell darf dafür auch ein String-Array liefern oder
  leere Komma-Teile/trailing commas enthalten – normalisiert zu einem
  kommagetrennten String (trimmen, leere verwerfen), Länge und Steuerzeichen
  bleiben validiert; System-Prompt verlangt ausdrücklich einen String.
- **Fähigkeiten-Regeln in der UI:** `shell` („Kommando/Shell erlauben“) ist
  kein sichtbarer Regelschalter mehr; der Wert bleibt als hidden Input
  erhalten, Warnbox und Pflicht-Haken (`#cap-shell-ack`) bleiben das
  Bestätigungs-Gate. „Darf auch schalten“ ist bei neuen `shell-command`-
  Fähigkeiten standardmäßig aus (`ruleDefaults`, einschaltbar).
  `rulesFormHtml`/`ruleControls`/`clampRulesToTemplate`/`exampleFormState`
  berücksichtigen `ruleDefaults`; Hybrid-Prompt-Sichtbarkeit wird mit
  realistischeren DOM-/Event-Tests (verschachtelte Elemente, `classList`,
  Event-Bubbling) nach Beispiel-/KI-Übernahme abgesichert.
- **Fähigkeiten-Dialog (UI-Feinschliff):** Im Abschnitt „Vorlage ausfüllen“
  ist der erste verfügbare Vorbefüllweg voreingestellt (Beispiel, sonst KI,
  sonst Selbst entwerfen); die Vorlagen-Leitlinien erscheinen als
  standardmäßig eingeklappter Abschnitt „Leitlinien / Hinweise“. Beim Anhaken
  von „Hybrid-LLM-Unterstützung“ scrollt die UI den eingeblendeten
  Hybrid-Prompt ins Sichtfeld und fokussiert ihn. Der KI-Vorschlag heißt
  **„In Felder übernehmen“** und zeigt den Hinweis „Noch nicht übernommen – mit
  „In Felder übernehmen“ in das Formular schreiben.“

### Behoben

- **Admin-UI-Assets nicht mehr browser-gecacht:** `/admin`-HTML/JS/CSS und die
  Login-Assets werden mit `Cache-Control: no-store` ausgeliefert, damit nach
  einem Upgrade kein altes JS mit neuem Backend läuft (u. a. fehlender
  Hybrid-Prompt/fehlende Vorlagenfelder im Browser).
- **Usage-Erfassung für Hybrid-Vorgänge:** Der formulierende LLM-Aufruf im
  Hybrid-Zweig schreibt jetzt `llm.usage` in den Trace und zählt so in
  `/admin/api/usage` (LLM-Call, Prompt-/Completion-Tokens, Modell) sowie in die
  Log-Spalten; deterministischer Pfad und Hybrid-Fallback bleiben ohne
  Usage-Eintrag.

### Hinweis zu bestehenden Installationen

- **`shell-command` 1.2.0/1.2.1 verlangt Gateway 0.14.0:** Gateways mit 0.13.0 können
  die Vorlage wegen `minGatewayVersion: 0.14.0` nicht neu aus der Registry
  installieren. Bestehende Fähigkeiten sind Snapshots und behalten ihre
  Arbeitsweise; `rules.modes` erfährt keine Migration (Vorlagen ohne
  `mode_from_rules`-Aktion wirken wie bisher).

## [0.13.0] – 2026-12-29

### Hinzugefügt

- **Hilfe zur Arbeitsweise bei Fähigkeiten:** Neben „Arbeitsweise“ im
  Anlegen- und Bearbeiten-Dialog erklärt ein `?`-Hilfetext „Deterministisch“
  (Standard), „Hybrid-LLM-Unterstützung“ (hybrid, optional) und „KI“ (LLM) und
  weist darauf hin, dass die Auswahl derzeit nur den von der Vorlage erlaubten
  Rahmen (Vermerk) darstellt.
- **KI-Ausfüllhilfe für Shell-Fähigkeiten:** Im Anlegen-Dialog der Vorlage
  `shell-command` schlägt das Sprachmodell auf Basis eines Wunsches (max. 500
  Zeichen) Titel, Beschreibung, Befehl, Erklärung und Warnungen vor; der
  Admin kann den Vorschlag übernehmen, verwerfen oder mit einem neuen Wunsch
  verfeinern (offener Vorschlag als `current`, kein Verlauf). Übernehmen
  füllt nur die drei Felder, leert Vorschau und Acks und setzt ein gewähltes
  Beispiel samt Regeln auf den Vorlagen-Standard zurück; am Befehlsfeld steht
  „KI-Vorschlag, ungeprüft – bitte lesen“. Die KI speichert nichts, führt
  nichts aus, liefert kein Ack und ändert keine Regeln; Vorschau, Ack,
  Testlauf und Anlegen bleiben unverändert Pflicht. Neuer Admin-Endpunkt
  `POST /admin/api/capabilities/assist` mit KI-Akzeptanztest-Gate (`passed`,
  sonst 422 `llm_check_required`), Allowlist, 30 s Timeout, höchstens 2
  Aufrufen, strikter Antwortvalidierung und ohne DB-Schreibvorgänge/Logs mit
  Wunsch, Befehl oder Antwort. `GET /admin/api/packages/:id/config` liefert
  bei unterstützten Vorlagen zusätzlich `assist: { status }`. Keine Änderung
  an bestehenden Fähigkeiten, Vorlagen oder Regeln; keine „nur lesen“-Zusage,
  keine Secrets im Freitext (UI-Hinweis).

### Geändert

- **Fähigkeiten-Dialog klarer gruppiert:** Kopfblock mit Vorlage, Version (wenn
  vorhanden) und Beschreibung; neuer Abschnitt **„Vorlage ausfüllen“** mit
  einer Radio-Gruppe: **„Beispiel der Vorlage“** (nur wenn Beispiele
  vorhanden), **„Mit der KI vorschlagen“** (nur wenn die Vorlage die
  KI-Ausfüllhilfe unterstützt) und **„Selbst entwerfen“** (immer). Nur das
  gewählte Panel ist sichtbar; der erste verfügbare Vorbefüllweg ist
  voreingestellt. Das Umschalten ändert nur die Sichtbarkeit und leert weder
  Felder noch Vorschau oder Bestätigungen; ein Wechsel weg von der KI bzw.
  eine Beispielwahl verwirft eine offene KI-Karte. Der frühere Trenner
  „Oder manuell ausfüllen“ entfällt. Alle Wege bleiben gleichwertig und
  änderbar; die bestehende Assist-/Beispiel-Logik bleibt unverändert.
- **Leitlinien als lesbarer Text:** `guideHtml` rendert Zeilen als Absätze und
  `- `-Einträge als echte `<ul><li>`-Liste (weiterhin HTML-maskiert) statt als
  Monospace-`<pre>`. Die Leitlinien sind im Anlegen- und Bearbeiten-Dialog
  standardmäßig eingeklappt („Leitlinien / Hinweise“) und lassen sich per
  Klick öffnen.
- **Vorlage `shell-command` 1.1.2:** Beschreibung ohne doppelte
  Namensnennung und ohne Prozedur; UI-Hinweise (`guide`) für die Admin-Anlage
  neu gefasst (Container/keine Sandbox/Timeout/Ausgabe, keine Secrets,
  Beispiel und KI-Vorschlag nur Vorbefüllung, Vorschau/Testlauf, Beschreibung
  für die Assistenten-Nutzung, Befehlsänderung über die Konfiguration oder
  eine neue Fähigkeit); README und Registry-Index angepasst.
- **Vorlage `shell-command` 1.1.3:** Beschreibung auf allgemeine Einordnung
  und Sicherheitshinweis gekürzt (Vorbefüll-Prozedur nur noch in der UI);
  Anlegen-Hinweise (`guide`) entdoppelt und ohne Wiederholung von
  Container/Sandbox/Timeout/4000/Secrets, dafür mit dem festen Befehl des
  Assistenten, der Beschreibung als Nutzungshinweis, Vorschau/Testlauf und
  einem Befehl pro Fähigkeit; Registry-Index aktualisiert.
- **Fähigkeiten-Übersicht:** Der doppelte Knopf **„Experten“** unter
  Fähigkeitskacheln ist entfernt; die Experten-Sicht bleibt über
  **„Experten-Sicht“** im Fähigkeits-Detaildialog erreichbar.
- **Gateway-Version:** auf 0.13.0 gehoben.

## [0.12.0] – 2026-12-29

### Hinzugefügt

- **Testlauf in der Fähigkeit-Vorschau:** Neuer Admin-Endpunkt
  `POST /admin/api/capabilities/preview/run` (Create-Body + `dangerousAck: true`
  + `run: { name, command }`) führt genau den angezeigten Server-Befehl aus
  `shellCommandsOf(ev.applied)` per `runShell` im Gateway-Container aus — ohne
  `renderActionTemplate`, ohne MCP-Kontext und ohne DB-Schreiben; der
  Client-Befehl dient nur dem Abgleich. Antwort
  `{ name, command, ok, output, error, durationMs }`, HTTP 400 bei ungültigem
  Body oder fehlendem/nicht strikt booleschem Ack (`code: "dangerous_ack"`),
  HTTP 409 ohne passenden Eintrag (z. B. geänderte Vorschau). Die Vorschau
  bleibt ausführungsfrei; im Anlegen-Dialog erscheint der Abschnitt
  „Testlauf“ nur bei gültiger Vorschau mit Befehlen, der Knopf ist bis zum
  gesetzten Bestätigungshaken deaktiviert, sendet den Vorschau-Payload plus
  `run` und zeigt „Das hier wurde ausgeführt: … Ergebnis: …“ maskiert an.
  Logzeile ohne Befehl/Ausgabe; Fehlertexte für Zeitüberschreitung,
  Output-Cap und Exit-Code mit `stderr` (max. 300 Zeichen).
- **Vorlagen-Rahmen mit Beispielen (`examples`):** Vorlagen dürfen bis zu zehn
  `examples` tragen (Titel, Parameter, Regeln, Funktionsauswahl);
  unbekannte Felder und `${…}` in Beispielwerten werden abgelehnt. Im
  Formular „Neue Fähigkeit“ gibt es ein Dropdown „Beispiel“ mit dem Hinweis
  „Beispiel – vor dem Anlegen prüfen“. Der Server speichert kein `exampleId`,
  liest `examples` nie beim Anlegen/Bearbeiten und entfernt sie aus dem
  Fähigkeits-Snapshot; ein Beispielwechsel leert Vorschau und Bestätigung.
- **Funktionsauswahl beim Anlegen:** Optionales Body-Feld `functions`
  (nicht leere Teilmenge) für Vorschau und Create; bei mehreren Funktionen
  zeigt das Formular Checkboxen (Vorgabe alle), Parameterfelder nur für
  angewählte Funktionen (ausgeblendete Werte werden nicht gesendet).
  Vorgänge, `allowTools`, ungenutzte Verbindungen, Parameter und Indizes
  werden passend gefiltert; die Funktion mit dem `command`-Parameter ist
  nicht abwählbar.
- **Freie URL-Felder (`type: "url"`):** Neue Manifest-Parameter für
  http(s)-Basis-URLs, immer `scope: "capability"` und nie `secret`, nur als
  vollständige `httpConnections[].baseUrl` erlaubt. Die URL aus dem Formular
  landet nie im Template-Code; zur Laufzeit gelten IP-Pinning, Same-Origin,
  Pfad-Containment und LAN-Sperre. `http.request(name, '')` ruft exakt die
  Base-URL ab. Grenzen: keine Query/Fragment/Zugangsdaten, kein
  abschließender `/`, keine Header/Auth, keine globalen `http_headers`.
- **LAN-Freigabe für URL-Felder:** Checkbox „Ziel liegt im lokalen Netz“ je
  URL-Feld und Body `allowPrivate: string[]` (PATCH: fehlt das Feld, bleibt
  der Stand; eine Liste ersetzt ihn). Private Literale ohne Haken werden
  abgelehnt; mit Haken ist ein Ack nötig, dessen Text die URL nennt.
  Loopback-/Metadaten-Adressen werden immer abgelehnt, auch mit Haken.
  Vorschau und PATCH-Ack zeigen Verbindungen (`connections`) bzw.
  `urlChanges` alt → neu.

### Geändert

- **Arbeitsweise im Fähigkeit-Dialog:** Erlaubt die Vorlage `deterministic`,
  ist „Deterministisch“ jetzt der feste, gesperrt angehakte Standard;
  „Hybrid-LLM-Unterstützung“ (und „KI“, falls die Vorlage `llm` erlaubt) sind
  zusätzliche optionale Checkboxen (Default aus). Leere Auswahl ist damit
  unmöglich; ohne Auswahl oder aus einem Beispiel startet die UI mit
  `deterministic`, und ein Altmodus wie `['hybrid']` wird beim Speichern um
  `deterministic` ergänzt (`['deterministic','hybrid']`). Vorlagen ohne
  `deterministic` (z. B. nur `llm`) bleiben mit gesperrtem Einzelmodus
  unverändert; API/Manifest-Regel (nicht-leere Teilmenge) unverändert.
- **Regeln im Fähigkeit-Dialog:** `confirm` („Vorher nachfragen“) ist jetzt
  sichtbar und frei schaltbar (Vorlage liefert nur die Voreinstellung; der
  Server lehnt `confirm: false` nicht mehr ab). Die Schalter `ssml`, `index`
  und `internet` werden ausgeblendet; ihre gespeicherten bzw.
  Vorlagen-Werte bleiben als versteckte Felder erhalten. Die
  Regel-Zusammenfassung nennt `confirm`/`ssml` nicht mehr und zeigt `index`
  bzw. `internet` nur bei `true` als Angabe der Vorlage. Arbeitsweisen, die
  die Vorlage nicht erlaubt, werden ausgeblendet; erlaubt die Vorlage genau
  eine, bleibt diese sichtbar, angehakt und gesperrt. Keine
  Verhaltensänderung zur Laufzeit; Hinweistexte im Dialog erklären, dass eine
  Rückfrage vor der Ausführung derzeit nur bei Vorgängen mit Bestätigung
  erfolgt. Doku (`packages/README.md`, `doc/REFERENCE.md`, `doc/CONCEPTS.md`,
  `packages/de/shell-command/README.md`) nachgezogen.
- **Paketübersicht:** Der Knopf **„Experten“** unter installierten
  Paketkacheln ist entfernt; die Experten-Sicht bleibt über
  **„Experten-Sicht“** im Paket-Detaildialog erreichbar.
- **Paket `shell-command` (1.1.0, „Shell-Aufrufe“):** Übernimmt die Rolle der
  entfernten Vorlage `system-info`; Beispiele für **Uptime**, **CPU-Typ** und
  **Speicherplatz** mit fertigen deutschen Sätzen (Dezimalkomma, Fehlersatz,
  lesend `write: false`, ohne `${…}`-Shellvariablen). Der Befehl bleibt ein
  frei wählbarer `command`-Parameter (ein Befehl pro Fähigkeit); die Beispiele
  sind änderbar. `minGatewayVersion` bleibt 0.11.0.
- **Paket `beispiel-http` (1.1.0, „HTTP-Abruf“):** Fünf Funktionen über
  benannte HTTP-Verbindungen und freie URL-Felder: `${cap}_meine_ip`,
  `${cap}_luftqualitaet`, `${cap}_posts`, `${cap}_neuer_post` und
  `${cap}_abruf` (eigene URL als Text, `url_description`), jeweils mit
  Beispielen (IP, Luftqualität, Demo-API, Eigene URL). Lesende Beispiele
  setzen `write: false`; `minGatewayVersion` 0.12.0. Die Antwort von
  `${cap}_abruf` ist Fremdinhalt an das LLM (Prompt-Injection-Restrisiko).
- **Paket-Registry:** Vorlage `system-info` und Vorlage
  `beispiel-http-verbindung` sind entfernt (aus Registry und Index);
  `beispiel-http-verbindung` geht in `beispiel-http` auf.
- **Gateway-Version:** auf 0.12.0 gehoben.
- **Doku:** `packages/README.md`, `doc/CONCEPTS.md`, `doc/RECIPES.md`,
  `doc/ARCHITECTURE.md`, `doc/REFERENCE.md` und `doc/DEPLOYMENT.md` auf
  Vorlagen-Rahmen/Beispiele, Funktionsauswahl, `url`-Parameter,
  LAN-Freigabe/Ack und entfernte Pakete aktualisiert.

### Behoben

- **Hilfe-Popup in Dialogen:** Das „?“-Popup (Beschreibung, Shell-Befehl,
  Nachfrage, Weiter-Wörter) wird an den geöffneten Dialog gehängt und liegt
  damit im Top-Layer sichtbar vor dem Dialog statt dahinter; außerhalb von
  Dialogen bleibt das Popup am Body. Beim Schließen des Dialogs wird es
  versteckt.
- **Vorlagenauswahl beim Anlegen:** Ein Klick auf eine Vorlagenkachel im
  Dialog „Neue Fähigkeit“ öffnet jetzt das Create-Formular und lädt die
  Paket-Konfiguration; der Dialogzustand merkt sich die gewählte Vorlage
  (späte Antworten einer anderen Vorlage werden weiter verworfen).
- **Ähnlichkeits-Bestätigung beim Anlegen:** Der Haken „Namen sind sich
  ähnlich — ich möchte trotzdem anlegen“ bleibt beim erneuten Vorschau-Rendern
  erhalten, solange die Ähnlichkeits-Signatur unverändert ist; Formular- oder
  Beispieländerungen setzen ihn zurück. `confirmSimilar` und die
  Serverprüfung bleiben unverändert.
- **Ack-Signatur bei URL-/Zielwechsel:** Die Bestätigungssignatur deckte
  bisher nur Befehle ab; ein gesetzter Haken konnte eine URL-Änderung
  überleben. Sie enthält jetzt Verbindungen (`baseUrl`, `allowPrivate`),
  `urlChanges` und `dangerousItems`; Änderungen am Ziel verlangen ein neues
  Ack.
- **Ack-Texte ohne Befehl:** Bestätigungen ohne Shell-Befehl (z. B. reine
  LAN-Freigabe) nennen nicht mehr fälschlich „Shell-Befehl“.
- **LAN-Freigabe/URL-Felder im Formular:** Vorschau und Ack leeren sich bei
  jeder Formularänderung (Beispiel, Funktionen, URL, Haken); `allowPrivate`
  wird für Create und PATCH korrekt durchgereicht und in der Vorschau mit
  Name, URL und „LAN“ angezeigt.
- **Alt-Fähigkeiten ohne Manifest:** Fähigkeiten mit fehlendem oder
  unlesbarem Manifest (`manifest = NULL`) lassen sich wieder öffnen,
  umbenennen, über die Experten-Sicht bearbeiten, deaktivieren und entfernen.
  Der Bearbeiten-Dialog zeigt statt der Parameterfelder einen Hinweis; keine
  Migration und kein Backfill. `GET /admin/api/packages/:id/config` liefert
  `legacy: true`, `manifestSource: "none"`, leere `params`/`values`/
  `examples`/`allowPrivate` und eine Namens-Ansicht aus den `package_items`
  ohne Registry-/Vorlagen-Fallback; `PATCH /admin/api/capabilities/:id`
  ändert nur Titel und Regeln (fail-closed auf die Standardvorgaben),
  nichtleere `params`/`allowPrivate`/`decisions` ergeben 400; `DELETE` und
  `ACK` brauchen kein Manifest. Paketliste und Sicherung ohne Tokens
  maskieren bei diesen Fähigkeiten jeden nichtleeren Parameterwert als
  `(gesetzt)`. Eine Neuanlage mit Parameterfeldern ist nur nach dem Entfernen
  und nur mit passender installierter Vorlage möglich.

### Hinweis zu bestehenden Installationen

- **Fähigkeiten sind Snapshots:** Bereits angelegte Fähigkeiten (auch aus den
  entfernten Vorlagen `system-info` und `beispiel-http-verbindung`) bleiben
  erhalten, laufen weiter und sind bearbeitbar; Vorlagen-Updates ändern sie
  nicht.
- **Installierte Altvorlagen:** `system-info` und
  `beispiel-http-verbindung` bleiben in einer bestehenden Installation lokal
  gespeichert, bis du sie im Paketmanagement entfernst. Die Registry liefert
  sie nicht mehr; ein „Aktualisieren“ der Paketliste zeigt sie nicht mehr als
  verfügbar an. Vorlagen mit `url`-Parametern (z. B. `beispiel-http` 1.1.0)
  benötigen Gateway 0.12.0 (`minGatewayVersion`).

## [0.11.1] – 2026-12-27

### Geändert

- **Paket-Vorlagen (`packages/de/`):** Texte auf Rezept-Charakter umgestellt
  (Vorlage/Rezept; Funktionen/Vorgänge entstehen erst beim Anlegen einer
  Fähigkeit, Fragen/Parameter werden dort erhoben) und Manifest-Versionen
  patchmäßig erhöht: `aufgabenliste`, `autobahn`, `beispiel-home-assistant`,
  `beispiel-http`, `beispiel-http-verbindung`, `beispiel-llm`,
  `open-meteo-wetter`, `portainer`, `strompreis`,
  `victoriametrics-telegraf`.
- **Paket `beispiel-http-verbindung` (1.0.2):** `allowTools` für beide
  Funktionen (`fn_${cap}_posts`, `fn_${cap}_neuer_post`) und `setupDocs`
  ergänzt; die POST-Ausgabe macht deutlich, dass die Demo-API den Beitrag nur
  annimmt und nicht speichert.
- **`doc/RECIPES.md`:** Paket-Tabelle um alle Vorlagen/Treiber ergänzt
  (`strompreis`, `victoriametrics-telegraf`, `aufgabenliste`,
  `beispiel-http-verbindung`, `portainer`, `shell-command`, Anzeigename
  „Shell-Aufrufe“ für `system-info`); feste Funktionsnamen durch `${cap}`
  bzw. „aus dem Fähigkeits-Titel abgeleitet“ ersetzt.

### Behoben

- **Paket `music-assistant` (1.1.9):** `ma_players` parst die MCP-Antwort
  strukturiert (keine fragilen String-Splits mehr) und bleibt bei Leerzeichen,
  abweichender Feldreihenfolge oder fehlenden Feldern stabil; listet alle
  MA-nativen Player inkl. inaktiver und meldet bei leerer/fehlerhafter Antwort
  „kein Player". `ma_url` hat einen Hilfetext; README/Beschreibung nennen die
  tatsächlichen direkten MA-Tools (`library_search_*`, `playback_*`,
  `players_*`, `volume_*`; kein `search_tools`/`get_tool_schema`/`call_tool`)
  und die Rückfrage-/Lautstärke-Regeln.
- **Paket `searxng` (1.0.4):** Parameter `searxng_url` hat einen Hilfetext
  (vollständige Basis-URL mit Schema und ggf. Port, ohne `/search`).
- **Paket `strompreis` (1.0.1):** Slot-Zeiten werden DST-fähig auf
  `Europe/Berlin` umgerechnet (CET/CEST statt fest `+1 h`); leere oder
  fehlgeschlagene Abrufe ergeben eine klare Meldung („gerade nicht abrufbar“)
  statt einer Exception.
- **Paket `victoriametrics-telegraf` (1.0.1):** Fehlende Metriken werden
  einzeln als „nicht verfügbar“ gemeldet bzw. bei komplett leerem Ergebnis
  „keine Werte verfügbar“ statt 0; der konkrete LAN-Default für `metrics_url`
  entfernt (nur neutraler Platzhalter).
- **Paket `autobahn` (1.0.2):** Fehlgeschlagene `http()`-Abrufe (`null`)
  werden als „konnte nicht geprüft werden“ gemeldet statt als „alle
  Heimautobahnen frei“ (auch Teilerfolge).
- **Paket `beispiel-http` (1.0.2):** Fehlendes `pm2_5` erzeugt keine leere
  Einheit mehr, sondern lässt das Feld weg.
- **Paket `aufgabenliste` (1.0.5):** README nennt keinen nicht vorhandenen
  Parameter `remove_completed` mehr und beschreibt den Sicherheitshinweis
  korrekt (Vorlage ohne Installationsbestätigung, Bestätigung beim Anlegen der
  Fähigkeit und im Vorgang, freie Agent-Fragen über `agent_tools` beachten).

## [0.11.0] – 2026-12-27

### Hinzugefügt

- **`command`-Parameter für Funktions-Templates:** Neuer Manifest-Param-Typ
  `command` (nur als einziges Argument von `shell('${param}')` erlaubt, kein
  `default`/`secret`, einzeilig, max. 2000 Zeichen). Der Wert wird base64-kodiert
  ins Template geschrieben und erst bei der Ausführung dekodiert, damit
  Quotes, Backslashes und Template-Syntax den Befehl nicht ausbrechen.
- **Vorlage `shell-command` („Eigener Shell-Befehl“):** Legt pro Fähigkeit
  genau einen frei wählbaren Shell-Befehl als `${cap}_run` an
  (`sideEffect: write`, Regeln `shell`/`write`, Modi `deterministic`+`hybrid`).
  Beschreibung und Befehl sind fähigkeitsbezogene Parameter (`scope:
  "capability"`): die Vorlage wird ohne sie installiert und vererbt sie nicht;
  `minGatewayVersion` ist 0.11.0.
- **Gefahren-Ack beim Anlegen/Ändern von Fähigkeiten:** `POST
  /admin/api/capabilities` lehnt gefährliche Manifeste (z. B. `shell()`) ohne
  `dangerousAck: true` mit HTTP 400 und `code: dangerous_ack` ab, ohne etwas
  anzulegen; die Antwort nennt den vollständigen Befehl und die Gründe.
  `PATCH /admin/api/capabilities/:id` verlangt ein neues Ack nur bei
  geändertem Gefahreninhalt (z. B. Befehl) und liefert alt → neu; Titel-,
  Beschreibungs- oder Regeländerungen ohne Befehlswechsel bleiben ohne neues
  Command-Ack. Die Fähigkeiten-UI zeigt Befehl und Warnbox mit Checkbox,
  hält den Dialog bei `dangerous_ack` offen und zeigt bei Änderungen alt → neu.
  Parameter mit `scope: "capability"` oder `type: "command"` werden beim
  Vorlagen-Install/-Konfig nicht abgefragt oder gespeichert.

### Geändert

- **`shell()` läuft mit minimaler Umgebung:** `exec` erbt `process.env` nicht
  mehr; gesetzt sind nur `PATH`, `HOME`, `LANG`/`LC_ALL` (`C.UTF-8`) und
  `TMPDIR`.
- **Doku zum Shell-Befehl:** `doc/REFERENCE.md`, `doc/CONCEPTS.md`,
  `doc/ARCHITECTURE.md` und `packages/README.md` beschreiben die
  `command`/`scope`-Parameter (Wertregeln, `spcmd64:`-Kodierung, kein
  Vererben), den Fähigkeiten-Ack (`dangerousAck`/`dangerous_ack`,
  `commands`/`changes`) und die Shell-Ausführung (reduzierte Umgebung,
  Timeout/Cap, keine Sandbox, Klartext in DB/Trace).
- **Vorlagen-Install ohne Gefahren-Ack:** `installPackage` verlangt für reine
  Vorlagen (`kind=template`, Install und Konfig/Update) kein `dangerousAck`
  mehr; Vorlagen speichern nur ihr Manifest, legen keine Funktionen/Items an
  und speichern keine `command`-Werte. Die Vorschau-/Diff-API liefert
  `installAckRequired` artabhängig (`false` für Vorlagen) und die
  Paketdialoge zeigen bei Vorlagen nur einen unverbindlichen Hinweis statt
  Checkbox/gesperrtem Install-Button. Treiber-Install/Update sowie
  Fähigkeiten-Anlegen und Befehlsänderungen bleiben ack-pflichtig.
- **Paket `system-info` (1.0.5, übernimmt 1.0.3 aus `fix/template-review`):**
  Kurzbeschreibung und Hinweistexte allgemeiner formuliert (Shell-Kommandos
  im Gateway-Container, allgemeiner Sicherheitshinweis) statt Anlege-/
  Bestätigungs-Prozedur im Kurztext; `setupDocs` nennt die daraus angelegten
  Funktionen. Enthält die Uptime-Präzisierung (System-/Host-Uptime des
  Kernels, im Container nicht zwingend die Gateway-Laufzeit), die
  CPU-Fehlermeldungs-Korrektur und die Render-Tests aus 1.0.3; die
  Rezept-Tabelle in `doc/RECIPES.md` nennt die aktuellen `${cap}`-Namen;
  README-Hinweis zu Trace und fehlenden Nutzerargumenten klargestellt.
- **Vorlage `system-info` (1.0.6):** Anzeigename „Shell-Aufrufe“;
  technische ID, Slug und Funktionsnamen (`${cap}_uptime`, `${cap}_cpu_type`)
  bleiben unverändert.
- **Paket `shell-command` (1.0.2):** Kurzbeschreibung und Beschreibung
  allgemeiner formuliert (eigener Shell-Befehl im Gateway-Container,
  allgemeiner Sicherheitshinweis); technische Doku beschreibt das Anlege-/
  Änderungs-Ack weiterhin.
- **Vorlagen-Hinweis im Paketdialog:** Der Shell-Hinweis bei Vorlagen nennt
  allgemein den sicherheitskritischen Shell-Zugriff im Gateway-Container
  statt der Anlege-/Installations-Prozedur.

### Behoben

- **Vorlagen-Paketdialog:** Die `dangerItems`-Liste wird bei Vorlagen nicht
  mehr gerendert (dort erschienen unaufgelöste `${cap}`-Hinweise wie
  `Funktion "${cap}_uptime" nutzt shell()`); Vorlagen zeigen nur den
  allgemeinen Sicherheitshinweis. Treiber behalten Gefahrliste und
  Bestätigung, der Fähigkeiten-Dialog weiterhin Befehle mit aufgelösten
  Namen. Keine Änderung an Manifest-/Backend-/Ack-Verhalten.
- **Paket `system-info` (in 1.0.5 enthalten):** Grammatik der CPU-Fehlermeldung
  korrigiert; leere oder unerwartete Ausgabe wird sauber abgefangen;
  Render-Tests für beide Vorlagen ergänzt.

## [0.10.2] – 2026-12-27

### Hinzugefügt

- **Home-Assistant-Paket (1.1.0): optionale Authentifizierung.** Neue
  Parameter `ha_scheme` (`http`/`https`, Default `http`), `ha_path`
  (MCP-Pfad, Default `mcp`, z. B. geheimer Pfad bei `ha-mcp-web`) und
  `ha_token` (optionaler Bearer-Token, Secret, Default leer). Die
  Standardwerte ergeben weiter `http://<host>:8086/mcp` ohne
  `Authorization`-Header; README und `setupDocs` erklären die drei Wege.

### Geändert

- **Treiber-/Doku-Abgleich:** Brave-Search-README auf den provisionierten
  stdio-Bin samt `npmSpec` korrigiert; Ack-Hinweise zur env-Secret-Ausnahme in
  `doc/CONFIGURATION.md`, `doc/REFERENCE.md` und `doc/ARCHITECTURE.md`
  präzisiert; `mcp.call`-Signatur und Funktionstest in `doc/CONCEPTS.md`
  ergänzt. Keine Code-Änderung.
- **Paketdialog: „Abweichungen anzeigen“ statt „Felddetails“:** Der
  aufklappbare Bereich der Update-Vorschau kennzeichnet die Liste der
  abweichenden Elemente jetzt als Abweichungen; Zählung und Inhalt bleiben
  unverändert.
- **MQTT-Paket (1.0.2):** Beispiel-Topic und -Präfix neutralisiert (`haus/`
  bzw. `haus/smartpilot/` statt eines personenbezogenen Namens); Verhalten
  unverändert.
- **Experten-Sicht springt zum konkreten Eintrag:** „Im Expertenmenü
  bearbeiten“ scrollt den passenden Editor in den Blick, fokussiert das erste
  Feld und hebt ihn kurz hervor. Der Sprung ist als Deep-Link teilbar
  (`#tab=…&ref=…`, Standard-Index mit leerem `ref=`); fehlende oder gelöschte
  Einträge öffnen kein leeres „Neu“-Formular, sondern zeigen einen Hinweis und
  entfernen die Ref aus der URL.
- **Gefahrenhinweise im Paket-Konfigurationsdialog konkreter und nur bei
  Bedarf:** Der Konfigurationsdialog zeigt zunächst keinen Warnblock; erst wenn
  das Backend eine Änderung mit `dangerous_ack` ablehnt, erscheinen die
  konkreten `dangerousItems` aus dem Manifest als Liste (z. B. bei Brave den
  stdio-Server bzw. die Umgebung) unter der Überschrift „Sicherheitsrelevante
  Einstellungen“ (ohne Einzelpunkte der allgemeine Hinweis) zusammen mit der
  Checkbox „Ich bestätige diese Änderung ausdrücklich“; bis zum Haken bleibt
  Speichern gesperrt. Installations-/Update-Vorschauen zeigen die Liste
  unverändert. Die Konfig-Route liefert den stabilen Fehlercode
  `dangerous_ack`.
- **Gefahrensignatur: reiner Secret-Wechsel in `env`:** Steht ein
  Secret-Parameter exakt als `${param}` in einer `env`-Variable mit Namen auf
  `KEY`, `TOKEN`, `PASSWORD` oder `SECRET` (case-insensitive), löst ein reiner
  Wertwechsel (z. B. Brave- oder MQTT-Schlüssel) keine neue Bestätigung aus.
  Nicht-Secrets in `env`, Secrets mit Präfix/Suffix, Secrets in
  `args`/`command`/`shell()`-Templates sowie anders benannte Variablen (z. B.
  `NODE_OPTIONS`) bleiben ack-pflichtig.

### Behoben

- **`recherche` (Paket `brave-search` 1.1.4):** Fehlt der Suchbegriff oder ist
  er leer/nur Leerzeichen (und keine `url` angegeben), ruft die Funktion keine
  Suchwerkzeuge auf und antwortet mit einem klaren Hinweis statt der Fehlerkette
  aus SearXNG/Brave. Die Feed-Lese (`args.url`) läuft auch ohne `query`, aber
  nur bei gesetztem `url`. Template-Aufrufe unterstützen dafür die optionale
  Bedingung `{ when: '…' }` am `mcp.call`.
- **Funktionstest in der Admin-UI:** Der Editor für Funktionen hat ein Feld
  **Test-Argumente (JSON)** (Monospace, `?`-Hilfe), vorbelegt aus dem
  Parameterschema der Funktion (Pflichtfelder und Defaults, sonst `{}`).
  „Test“ sendet die Argumente als `args` an `/admin/api/functions/preview`;
  ungültiges JSON meldet einen Fehler ohne Request. Die Vorschau zeigt jeden
  Trace-Schritt, bei `template.mcp`/`template.mcp.error` zusätzlich Werkzeug
  und Fehler (escaped), und warnt per Banner, wenn ein Werkzeug nicht
  erreichbar/fehlgeschlagen ist.
- **`recherche` (Paket `brave-search` 1.1.3):** Die Auswertungs-Regel hängt
  die Funktion nur noch an, wenn Treffer oder Feed-Inhalt vorliegen; bleibt
  die Suche leer oder fehlen die Suchwerkzeuge, folgt ein kurzer Hinweis statt
  der LLM-Anweisung. Die Inventory-Zeile ergänzt „keine Treffer ehrlich
  nennen“.

## [0.10.1] – 2026-12-27

### Geändert

- **KI-Akzeptanztest-Karte kompakter:** Der Status (Symbol und Text) steht in
  derselben Zeile wie die Kartenüberschrift **KI-Akzeptanztest**; der Hinweis
  zu den Komfortfunktionen steht nur noch in der `?`-Hilfe statt auf der
  Kartenfläche. Die Testaufgaben erscheinen hinter einem standardmäßig
  zugeklappten Aufklapp-Dreieck („Aufgaben anzeigen (5)“) und nur, wenn
  Ergebnisse vorliegen.

## [0.10.0] – 2026-12-27

### Hinzugefügt

- **KI-Akzeptanztest:** Die Karte **KI-Akzeptanztest** steht im Tab
  **Basiseinstellungen** (Anwenderbereich) unterhalb der Einstellungsfelder.
  Sie zeigt Status mit Symbol und Text (✓ Bestanden, ✗ Nicht bestanden,
  Nicht geprüft, Veraltet, Kein Modell konfiguriert), Modellname,
  „geprüft am …“, Ergebnis je Aufgabe und den Button
  **KI-Akzeptanztest starten**; eine `?`-Hilfe erklärt die Komfortfunktionen.
  Im produktiven Betrieb (`NODE_ENV=production`) startet der Test beim
  Anwendungsstart automatisch im Hintergrund, sofern ein Modell konfiguriert
  ist; im Dev-/Testbetrieb bleibt er manuell, `LLM_CHECK_ON_STARTUP=0` schaltet
  den Auto-Lauf ab und `LLM_CHECK_ON_STARTUP=1` erzwingt ihn auch in dev/test.
  Start, Ergebnis (passed/detail) und Skip-Grund werden ohne Secrets geloggt. Der Test prüft das konfigurierte Modell deterministisch
  mit fünf kleinen synthetischen Aufgaben (JSON-Schema als Pflichtaufgabe,
  Parameter aus Satz, Vorlagenwahl, Nachfragen statt Erfinden,
  Vorlagenausgabe); bestanden ist er bei Pflichtaufgabe plus mindestens 4 von
  5. Das Ergebnis ist per Fingerprint (Modell, gehashte Endpoint-URL,
  Prüfversion) gebunden; bei Abweichung oder fehlender Konfiguration gilt es
  als „veraltet“ bzw. „kein Modell konfiguriert“ und nie als bestanden – einen
  Zeitablauf gibt es nicht. Normale Funktionen bleiben ohne Test nutzbar.
  Neue Admin-Routen `GET`/`POST /admin/api/llm/check` liefern Status/Ergebnis
  ohne Secrets oder Endpoint-URL; fehlende LLM-Konfiguration antwortet mit
  HTTP 422. Das Ergebnis wird als Setting `llm_check_result` gespeichert.
  `llmCheckStatus()` steht künftigen KI-Funktionen als serverseitige Freigabe
  bereit.
- **Nachfrage je Fähigkeit:** Regeln einer Vorlage/Fähigkeit kennen
  `followUp` (`inherit`/`yes`/`no`/`llm`, Vorgabe `inherit` = globaler
  Schalter) und `followUpKeywords` (Weiter-Wörter, max. 50 Einträge à 60
  Zeichen, leer = globale `session_keywords` als Fallback). Beides ist in der
  Fähigkeiten-Ansicht frei wählbar; die Engine ordnet Antworten über
  Vorgang/Funktion der besitzenden Fähigkeit zu und nutzt sonst den globalen
  Stand. Chat-Sessions bleiben unverändert offen.

### Geändert

- **Vorlagen-Namensbasis `${cap}`:** Alle elf Nicht-Treiber-Vorlagen nutzen
  `${cap}` als Namensbasis (`${cap}` bzw. `${cap}_<teil>`) statt eines festen
  Präfixes. Aus der Vorlage „open-meteo-wetter“ mit Titel „Wetter Berlin“
  entsteht damit die Funktion `wetter_berlin` statt `wetter_wetter_berlin`;
  Vorgänge, `allowTools`, `function_ref`- und HTTP-Verbindungs-Referenzen
  wurden entsprechend umgestellt. Bestehende Fähigkeiten behalten ihre
  gespeicherten Namen.

## [0.9.0] – 2026-12-27

### Hinzugefügt

- **Getrennte Einstellungs-Tabs:** Die Admin-UI trennt **Basiseinstellungen**
  im Anwenderbereich (Assistenten-Name, Anzeigename, Ähnlichkeitserkennung,
  Nachfrage offen halten, Gesprächsgedächtnis) von **Erweiterte Einstellungen**
  im Expertenmenü (Laufzeitwerte, Agent-Tools, HTTP-Grenzen, Debug-Logging,
  Session-Keywords, Agent-Prompts); jeder Tab speichert seine Felder selbst.
  Der Tab „Wartung und Pakete“ heißt jetzt **Paketmanagement** (Tab-ID
  `maintenance` bleibt stabil). „Grundeinstellungen“ wird zu
  „Basiseinstellungen“.
- **Nachfrage offen halten mit drei Zuständen:** `session_followup` kennt
  jetzt `yes` (Nachfrage immer offen), `no` (keine automatische Nachfrage)
  und `llm` (Modell entscheidet per `keep_open`; Standard-Seed). Altwerte
  werden kompatibel abgebildet: `0`→`no`, `beides`→`llm`, `keyword`→`yes`.
  `session_keywords` bleibt im Modus `llm` als Übergangs-Fallback erhalten.
  Das Feld „Fuzzy-Trigger global“ heißt jetzt **Ähnlichkeitserkennung**.
- **Fähigkeiten aus Vorlagen (Backend):** Admin-API zum Vorschauen
  (`POST /admin/api/capabilities/preview`), Anlegen
  (`POST /admin/api/capabilities`), Bearbeiten/Umbenennen
  (`PATCH /admin/api/capabilities/:id`), Löschen
  (`DELETE /admin/api/capabilities/:id`) und Auflisten
  (`GET /admin/api/capabilities`) von Fähigkeiten aus installierten Vorlagen.
  Fähigkeiten speichern einen Snapshot der Vorlage mit `${cap}`-Slug,
  Params und Regeln; Vorlagen-Updates werden nie automatisch übernommen.
  Bearbeiten ändert Parameter über die configOnly-Mechanik, Titel ohne
  Slug/ID-Wechsel und Regeln nur innerhalb der Vorlagen-Vorgaben;
  lokal geänderte Items bleiben erhalten und werden als `kept` gemeldet.
- **Namens- und Ähnlichkeitsprüfung:** Exakt gleiche Namen (normalisiert nach
  Groß/Klein, Leerraum, Satzzeichen) für Titel, Vorgangs-/Funktionsnamen und
  Auslöser werden mit 409 abgelehnt; sehr ähnliche Namen (Router-Ähnlichkeit
  ab 0,85) liefern eine Warnung mit `similar`-Liste und verlangen
  `confirmSimilar`. Innerhalb desselben Vorgangs sind ähnliche Trigger erlaubt;
  beim Anlegen werden fremde Zeilen weder überschrieben noch geteilt.
- **Paketlisten-Filter:** `GET /admin/api/packages?kind=driver|template|capability`
  filtert die installierten Einträge nach Art.
- **Treiber-Warnungen für Fähigkeiten:** Ein zentraler Live-Scan
  (`packageEffects`) ermittelt bei Treiber-Änderungen, -Deaktivierung und
  -Entfernung, welche Fähigkeiten und sonstigen Elemente betroffen sind.
  Abgedeckt sind `uses`, `function_ref`, `mcp.call` (Vorgänge und Funktionen),
  `tools`/`allowTools`, HTTP-Verbindungsnamen, Index-Keys sowie feste
  Tool-Namen in `function_args`/`tool_params`. Ergebnis je Fähigkeit:
  `warn` (warnen), `stays_usable` (bleibt nutzbar, mit anderem aktiven
  Besitzer geteilt) oder `hint` (Hinweis, Fähigkeit deaktiviert), dazu „was
  ändert sich". Bei geändertem MCP-Server-Eintrag werden alle Nutzer des
  Treibers als betroffen gemeldet (Tool-Namen nach dem Update live prüfen).
  `GET /admin/api/packages/:id/dependents` liefert `capabilities`, `changes`
  und `other`; `POST …/:id/diff`, `POST …/:id/install` und
  `POST …/:id/uninstall` enthalten `effects`.
- **`attention`-Kennzeichen:** Nach erfolgreichem Treiber-Update und beim
  Deaktivieren erhalten betroffene aktive Fähigkeiten `attention = 1`
  (Entfernen lässt es unverändert). `GET /admin/api/capabilities` zeigt es;
  `POST /admin/api/capabilities/:id/ack` oder `PATCH` setzt es auf `0`
  („erledigt").
- **`uses` in Vorlagen-Manifesten:** optionales
  `uses: [{ driver, tools?, indexes? }]` mit Validierung (nur Vorlagen);
  ergänzt den Live-Scan, der maßgeblich bleibt.
- **Pakete-Seite zeigt Vorlagen (Oberfläche):** Der Tab „Paketmanagement“
  führt Treiber **und** Vorlagen in „Installiert“/„Verfügbar“, jeweils mit
  Art-Chip („Treiber“/„Vorlage“), Suche und Art-Filter (Alle/Treiber/Vorlagen).
  Die Vorlagen-Kachel bietet „Fähigkeit erstellen“ (installiert) bzw.
  „Installieren“ (verfügbar); der Detail-Dialog zeigt Leitlinien, Parameter
  der Vorlage, Regeln-Vorgabe und Changelog. „Vorlage aktualisieren“ ändert
  nur die Vorlage (bestehende Fähigkeiten bleiben unverändert). Bei Treibern
  zeigen Update-, Deaktivieren- und Entfernen-Dialog die Auswirkungen auf
  Fähigkeiten (warnen / bleibt nutzbar / Hinweis) aus `effects`/`dependents`;
  Entfernen verlangt jetzt eine Bestätigung im Dialog. Fähigkeiten erscheinen
  nicht mehr als Paket-Kacheln.
- **Fähigkeiten-Seite (Oberfläche, Anwender-Sicht):** Neuer Reiter
  „Fähigkeiten“ mit Kacheln (Titel, Vorlage, Status aktiv/deaktiviert,
  „bitte prüfen“-Kennzeichen, Hinweis bei neuerer oder fehlender Vorlage) und
  Suche. „Neue Fähigkeit“ wählt aus den installierten Vorlagen und zeigt das
  Formular in Alltagssprache: Titel, Fragen der Vorlage, Regeln als Schalter
  nur im von der Vorlage erlaubten Rahmen (gesperrte Schalter mit Grund),
  Arbeitsweise nur aus den erlaubten Modi, Leitlinien der Vorlage. Die
  Vorschau zeigt, was entsteht, und verlangt bei ähnlichen Namen einen
  Bestätigungshaken. Bearbeiten umbenennt den Titel (ID bleibt), ändert
  Fragen und Regeln, bestätigt „bitte prüfen“ („erledigt“), deaktiviert oder
  aktiviert und entfernt über die Uninstall-Route (Hinweis was bleibt,
  Meldung lokal geänderter Elemente).
- **Konfigurations-API:** `GET /admin/api/packages/:id/config` liefert
  zusätzlich `manifestRules` (Regeln des gespeicherten Manifests: bei
  Vorlagen die Vorgabe, bei Fähigkeiten der erlaubte Rahmen) für die
  Anwender-Sicht sowie `manifest` (Manifest-JSON read-only, Secrets maskiert)
  und `templateVersion` (bei Fähigkeiten die Version der installierten
  Vorlage, bei Vorlagen die eigene Version) für die Experten-Sicht.
- **Monitor / Test (Oberfläche):** Der Tab steht jetzt ganz oben im
  Anwenderbereich. Antworten werden standardmäßig bereinigt angezeigt
  (SSML-/XML-Tags und Steuerzeichen entfernt, `display.text` bevorzugt);
  die Checkbox **„Rohdaten (raw)“** zeigt den Originaltext mit Tags, die
  Checkbox **„Trace anzeigen“** blendet den Trace-Container ein (Standard
  aus). Beide Schalter wirken ohne Neuladen.
- **Expertenmenü und Experten-Sicht (Oberfläche):** Die Seitenleiste gliedert
  sich in zwei sichtbare Gruppen: **Anwenderbereich** (Monitor / Test,
  Fähigkeiten, Paketmanagement) und **Expertenmenü** (alle bisherigen
  technischen Tabs, standardmäßig eingeklappt, bei aktivem Experten-Tab
  automatisch aufgeklappt; keine Funktion entfernt, Tab-IDs unverändert). Schmale Fenster nutzen ein
  fluides Seitenleisten-Grid. Der kleine Knopf **„Experten“** an Kacheln
  (nicht in den Kachel-Button verschachtelt) und **„Experten-Sicht“** in den
  Detail-Dialogen von Vorlagen, Treibern und Fähigkeiten öffnen eine
  Text-/Code-Ansicht: Kontext (Art, ID, Version/Vorlagenversion, Titel),
  Manifest-JSON pretty-printed und read-only (Secrets maskiert) sowie die
  enthaltenen Bausteine als Monospace-Text (Funktionen mit
  Nunjucks-Template, Vorgänge mit Trigger/Modus/`function_ref`/System-Prompt/
  Tools, HTTP-Verbindungen mit Name/URL, Index-Quellen, MCP-Server,
  Tool-Allowlist). **„Im Expertenmenü bearbeiten“** springt in den passenden
  Tab und öffnet den vorhandenen Editor (Funktion, Vorgang, Index-Quelle,
  MCP-Server); es gibt keinen neuen Schreibweg am Validator vorbei.

## [0.8.0] – 2026-12-27

### Hinzugefügt

- **Pakete deaktivieren:** Pakete lassen sich über
  `PATCH /admin/api/packages/:id/enabled` (`{ "enabled": boolean }`)
  deaktivieren und wieder aktivieren. Solange ein Paket deaktiviert ist,
  sind seine Artefakte (MCP-Server, Funktionen, Vorgänge, HTTP-Verbindungen,
  Indizes) zentral gesperrt: Sie fehlen in Router, Agent-Tools, Inventar,
  Hilfe und Index und lösen weder MCP- noch HTTP-Aufrufe aus. Geteilte Items
  bleiben aktiv, solange ein anderes aktives Paket sie nutzt; manuell
  referenzierte Items eines deaktivierten Pakets sind gesperrt. Das Flag
  bleibt bei Updates erhalten und wird in Backup/Restore mitgesichert.
- **Deaktivieren/Aktivieren in der Admin-UI:** Die Paket-Kachel kennzeichnet
  deaktivierte Pakete (Status „Deaktiviert", gedämpft, Update-Badge bleibt)
  und die Suche findet sie. Der Detail-Dialog bietet **Deaktivieren** bzw.
  **Aktivieren**; vor dem Deaktivieren erscheint eine Abhängigkeitswarnung
  (`GET /admin/api/packages/:id/dependents`: was gesperrt wird, was geteilt
  aktiv bleibt, welche eigenen Vorgänge Funktionen/Tools referenzieren) mit
  ausdrücklicher Bestätigung. Deaktivieren ist weich (Konfiguration bleibt),
  Entfernen bleibt hart (Konfiguration weg, Backup-Rückweg).
- **Rezept-Leitlinien (`guide`):** Manifest-Feld für mehrzeilige Leitlinien
  der späteren KI (Entscheidungen, Fragen, Standardannahmen, Sicherheits-/
  Nutzungshinweise; optionaler String, max. 4000 Zeichen). Die Admin-UI zeigt
  es im Detail-Dialog als einklappbaren Abschnitt „Leitlinien / Hinweise"
  (maskiert); es fließt **nicht** in Agent-Prompt, Inventory oder Tools ein.
  Die Config-only-Rezepte sind befüllt, der Registry-Index neu gehasht.
- **Hinweis für ältere Gateways (Restore):** Ältere Stände ohne
  Paket-Deaktivierung kennen `enabled` in Sicherungen nicht und stellen
  deaktivierte Pakete beim Rücksichern als aktiv wieder her; nach dem Restore
  dort ggf. erneut deaktivieren.

## [0.7.0] – 2026-12-26

### Hinzugefügt

- **Paket-Kacheln und Detail-Dialog:** Der Tab „Wartung und Pakete“ zeigt
  installierte und verfügbare Pakete als Kacheln mit Logo (Initial-Fallback),
  Kurzbeschreibung, Version, Status als Text, Update-Badge und Grund bei
  Sperre; dazu Suche und Filter „Updates (n)“. Ein Klick öffnet einen nativen
  Detail-Dialog mit Übersicht, Konfiguration, Testen (nur mit MCP-Server) und
  Entfernen. Offline-Import sowie Sicherung/Rücksicherung liegen eingeklappt
  unter „Erweitert & Sicherung“.
- **Update-Vorschau:** Klartext-Vorschau vor Update/Neuinstallation (neu,
  geändert, entfernt, wiederhergestellt, lokal behalten, von anderen Paketen
  genutzt), Konflikt-Entscheidung keep/take (Standard: keep), Neustart-Hinweis
  und Hinweis nach dem Update (Version und lokal abweichende Elemente).
- **Logos:** Pakete liefern ein Logo im Manifest/Registry-Index; die UI zeigt
  es auf der Kachel und im Dialog.
- **Gefahren-Bestätigung:** Installieren/Update verlangt bei gefährlichen
  Paketen eine ausdrückliche Checkbox (`dangerousAck`); neue Gefahren gegenüber
  der installierten Version werden hervorgehoben.
- **Optimistische Sperre:** Update/Neuinstallation sendet die bestätigte
  Ausgangsversion (`expectedVersion`); weicht der Stand ab, antwortet die API
  mit 409 und die UI muss die Vorschau neu laden.
- **Registry-Status:** Ohne erreichbare Registry zeigen installierte Pakete
  „Update-Status unbekannt“ statt fälschlich „aktuell“.

### Geändert

- **`mcp-searxng`:** Auf `^2.15.0` angehoben; behebt die offenen
  Audit-Advisories in den transitiven Abhängigkeiten (`node-html-parser`,
  `css-select`, `css-what`, `domutils`). `web_url_read` wandelt HTML nun per
  Turndown in Markdown um.

### Behoben

- **Paket-Sicherung:** Sicherung und Rücksicherung erfassen die Konfiguration
  vollständig.
- **Secret-Maskierung:** Passwort-Parameter werden in der Paketliste maskiert
  angezeigt.
- **Verwaiste Paket-Elemente:** Update-Diff und Install melden entfernte,
  wiederhergestellte, lokal behaltene und geteilt genutzte Elemente getrennt.

## [0.6.4] – 2026-12-04

### Hinzugefügt

- **Demo-Medien:** `doc/DEMO.md` mit Installationsvideo und GIF-Vorschau;
  README-Hero und Galerie verlinken die Aufnahme.
- **Vorab-Kanal für Pakete:** `pkg-next` ist als Pre-Release-Kanal dokumentiert,
  damit Paketänderungen vor dem Registry-Update testbar sind.

### Geändert

- **Release-Kandidaten:** Ein `vX.Y.Z-rc.N`-Tag erscheint als Pre-Release und
  bekommt zusätzlich den Image-Tag `:rc`; `latest` bleibt unberührt.
- **Marke in der Admin-UI:** Die Kopfzeile nutzt den gesetzten Anzeigenamen
  (`display_title`) statt des festen „VoiceAssist".

### Behoben

- **Versionsfrage:** „Welche Version hat …?" trennt jetzt Gateway, Paket und
  MCP-Server. Ein Paketname liefert dessen Version, ein MCP-Server die ehrliche
  Antwort „erfasse ich nicht" (Erfassung offen, Issue #48), fremde Subjekte
  gehen an den Agenten. Vorher antwortete jede Frage mit der Gateway-Version.
- **Shell-Kommandos mit inneren Anführungszeichen:** `shell('…')`-Aufrufe werden
  vollständig extrahiert, auch wenn der Befehl selbst Quotes enthält.
- **CI:** Der Runtime-Image-Build in `gateway-ci.yml` nutzt die Repo-Wurzel als
  Kontext (das Dockerfile kopiert `gateway/` und `packages/`).
- **Audit-Gate:** `ws` (transitiv über `mqtt`) ist per Override auf `^8.23.0`
  gepinnt — schließt GHSA-37g9-w4hg-h9qr (Memory-DoS über unbegrenzte
  Pong-Antworten) und hält `npm run audit:gate` grün.

## [0.6.3] – 2026-11-22

### Hinzugefügt

- **Beispieldaten beim Erststart:** Ohne vorhandene Datenbank legt das Gateway
  die Vorgänge „Wetter" (Open-Meteo, Beispielstandort Berlin) und „Laufzeit"
  an — ohne Zugangsdaten, aus einem Manifest im Image, über den normalen
  Paketpfad (Herkunft `seed`, deinstallierbar). Schalter `SEED_PROFILE`
  (`example` = Default, `none` = leer starten). Neue Template-Variable
  `uptime` liefert die Prozess-Laufzeit in Sekunden. Betrieb: `doc/DOCKER.md`.

### Geändert

- **Klarere Namen für die HTTP-Beispiele:** `beispiel-http` heißt jetzt
  „Beispiel: HTTP-Abruf" (dynamische URLs), `beispiel-http-verbindung`
  „Beispiel: HTTP mit Verbindung" (feste Base-URL) — Versionen 1.0.1. IDs
  bleiben gleich, bestehende Installationen sind nicht betroffen.

### Behoben

- **Hilfe nennt Fähigkeiten und den Kanal:** Der Leer-Fall des Hilfe-Prompts
  gilt nur noch, wenn wirklich nichts eingerichtet ist (vorher wählte das
  Modell ihn trotz vorhandenem Katalog). Beispielkommandos sind einheitlich
  reine Befehle ohne Anrede; Monitor, Alexa und reine API-Aufrufe werden über
  `channel` unterschieden und entsprechend formuliert. Bestands-DBs ersetzen
  das alte Beispiel per Migration.

## [0.6.2] – 2026-11-22

### Geändert

- **Ein Parameter, eine Quelle (Breaking):** Betriebswerte (`llm_max_tokens`,
  `llm_reasoning_effort`, `tool_deadline_ms`, `max_tool_iterations`) haben
  keine Umgebungsvariable mehr — sie kommen aus den Grundeinstellungen oder dem
  Code-Default. `LLM_MODEL` ist die einzige Modellquelle, `TOOL_MODEL` optional
  für Werkzeugrunden; die UI-Felder für Modell und Tool-Modell entfallen.
  `ADMIN_RATE_MAX`-Default sinkt von 600 auf 240 Anfragen pro Minute.
- **Port-Mapping gehört in die Compose:** `GATEWAY_PORT` und `GATEWAY_BIND`
  entfallen als Umgebungsvariablen; die Compose veröffentlicht fest `3000`.
  Abweichende Host-Ports oder eine Bindung nur an `127.0.0.1` stehen in einer
  nicht versionierten `compose.override.yaml`.
- **Image-Betrieb ohne Klon:** `compose.release.yaml` liest eine einzige
  `.env` (Vorlage `env.example`, identisch mit `gateway/.env.example`) und
  legt die Datenbank unter `./data`
  ab. Die Compose nennt den Image-Tag der Version fest; Compose und
  `.env`-Vorlage liegen als Release-Assets bereit. Eigene Anpassungen (Port,
  Image) gehören in eine `compose.override.yaml`.

### Behoben

- **CI: Push des Images nach GHCR:** Dem Build fehlte im `outputs` ein Ziel
  (`name=…`); ohne das brach der Push per Digest mit „tag is needed when
  pushing to registry" ab. Die Revision im Image-Label stammt jetzt aus dem
  Tag statt aus dem Workflow-SHA. Das Image `0.6.1` wurde deshalb per
  `workflow_dispatch` aus dem Tag gebaut.

## [0.6.1] – 2026-11-21

### Hinzugefügt

- **Fertiges Gateway-Image (GHCR, amd64 + arm64):** Ein `v*`-Tag baut das
  Runtime-Image nativ auf beiden Architekturen, prüft je einen Start samt
  `/healthz` und verbindet die Digests zu `X.Y.Z` und `latest`. Dazu
  `compose.release.yaml` für den Betrieb ohne lokalen Build; Update und
  Rollback laufen über die gepinnte `SMARTPILOT_VERSION`. Ändert sich auf
  `main` die Version (oder das Dockerfile), baut ein eigener Check das Image
  zusätzlich auf beiden Architekturen und startet es — ohne
  Veröffentlichung; die bleibt am Tag.

### Geändert

- **Zugangsdaten-Wege klarer getrennt:** `doc/CONFIGURATION.md` nennt in
  einer Tabelle, wo ein Token hingehört (MCP-Server, Paket-Parameter,
  benannte HTTP-Verbindung, `http_headers`), und grenzt Verbindung und
  `http_headers` ab — Regel: ein Ziel gehört nur an eine Stelle. Der
  Hilfetext des Felds beschreibt den Ausnahmefall und die Wirkung auf alle
  Templates; Beispiel-Adressen in Doku und UI nutzen den
  Dokumentationsbereich `192.0.2.10`.

### Behoben

- Alexa: „ja“/„nein“ auf eine Rückfrage erreichte das Gateway nie, weil
  `AMAZON.YesIntent`/`NoIntent` im FallbackIntent (Hilfetext) landeten. Beide
  Intents sind jetzt im Interaktionsmodell deklariert und werden als „ja“/„nein“
  in der laufenden Session ans Gateway weitergereicht (Kontext-Historie löst
  die Rückfrage auf).
- Agent-Prompt: kurze Bestätigungen beziehen sich auf die letzte Rückfrage;
  bei unbrauchbarer Antwort keine identische Wiederholung, sondern
  naheliegendste Wahl treffen und nennen.
- CI: `sync-model` verglich nur die GptQueryIntent-Samples und übersah damit
  neue Intents (z. B. Yes/No) – jetzt wird das komplette Sprachmodell
  verglichen. `deploy-alexa` bricht bei fehlgeschlagenem CodeCommit-Push
  sichtbar ab, statt Erfolg zu melden, wenn der Skill nicht Alexa-hosted ist.
- Paket `music-assistant` 1.1.8: `library_get_artist_albums` in der Allowlist
  (Kette Artist → Album → Wiedergabe war unterbrochen), player_id im
  `fn_ma_players`-Output explizit gelabelt, `fn_ma_players` mit Leer-Guard und
  Budget 2 gegen transiente MCP-Fehler, Queue-Fallback (`queue_id` =
  `player_id`) und Regel für „ja“-Antworten auf Player-Rückfragen.

## [0.6.0] – 2026-11-20

### Hinzugefügt

- **Version sichtbar (Issue #34):** `GET /admin/api/bootstrap` liefert die
  Gateway-Version aus `package.json`; die Admin-UI zeigt sie unter der
  Navigation. Fragen wie „Welche Version hast du?" beantwortet der Agent
  deterministisch ohne LLM-Aufruf (Trace `version.shortcut`).

- **Paket-Prüfung testet die Funktion, nicht nur den Prozess:** Ein
  Manifest-Server darf `healthTool` nennen; der Health-Check ruft es nach dem
  MCP-Handshake auf. Das MQTT-Paket nutzt `mqtt_snapshot`, damit ein falscher
  Broker (z. B. Tippfehler in der Domain) als Fehler statt „ok" erscheint —
  `initialize`/`tools/list` antworten unabhängig von der Verbindung.

- **`http()` mit Header-Auth pro Host:** Das Setting `http_headers`
  (JSON `{"host[:port]":{"Header":"Wert"}}`) sendet Zugangsdaten nur an exakt
  passende Ziele; bei gesetzten Headern prüft das Gateway Redirects pro Etappe
  neu, damit kein Header an einen fremden Host geht. Die Werte sind in der
  Admin-API maskiert, erscheinen nicht in Logs und werden im Backup nur mit
  `tokens=1` exportiert. `http_private_allow` öffnet dynamische `http()`-URLs
  gezielt für benannte private Hosts (z. B. Portainer im LAN).

- **Benannte HTTP-Verbindungen:** `http_connections` bündeln Base-URL, Header
  und eine explizite LAN-Freigabe; `http('name:/pfad')` und
  `http.request(name, path, opts)` unterstützen GET/POST/PUT/PATCH/DELETE mit
  JSON-Body. Der Host ist fixiert, Redirects werden pro Etappe geprüft, Secrets
  bleiben maskiert. Pakete bringen Verbindungen über `httpConnections` mit; die
  bestehende `http_headers`-Auth bleibt unverändert. Gateway-Version 0.6.0.

### Geändert

- **Gateway-Version 0.6.0, Sicherheitsfelder setzen sie voraus (F-003):**
  `gateway/package.json` steht auf 0.6.0. Das Manifest von `aufgabenliste`
  verlangt jetzt `minGatewayVersion: 0.6.0`, weil `side_effect`, `confirm` und
  `tool_params` erst dort wirken; 0.5.1 ignoriert die Felder und würde die
  Bestätigung still auslassen. Ein Vertragstest verlangt für jedes Manifest
  mit diesen Feldern mindestens 0.6.0.
- **Gate-Treppe und Testtiefe nach Risiko:** `npm run gates:fast`
  (Typecheck, Test-Typecheck, Lint, Tests) läuft vor dem Commit,
  `npm run gates:full` (zusätzlich Coverage, Build, Dead-Code, Zyklen,
  Duplikate, Audit) vor Merge und Release. Maßgeblich für neue Änderungen ist
  die Diff-Coverage (≥ 90 %, kritische Pfade 100 %); die globale Quote ist nur
  noch Regressionsbremse. Lines-Schwelle 95 %, Functions 93 % (vorher 97/94) —
  Begründung und Wiederaufnahme-Trigger in `doc/TESTING.md`.
- **Diff-Coverage messbar:** `src/core/diffCoverage.ts` und
  `npm run coverage:diff` werten LCOV gegen den Branch-Diff aus und weisen
  ungetestete geänderte Zeilen aus; kritische Module verlangen 100 %.
- **Coverage misst nur noch den Produktivcode (F-001):** `npm run coverage`
  verwendet `--test-coverage-include='src/**'`. Vorher zählten die Testdateien
  mit und hielten das Gate künstlich grün (Quell-Coverage lag bei
  96,16/81,73/93,21). Mit zusätzlichen Tests liegt sie jetzt bei
  97,00/84,84/94,63 — Schwellen unverändert 97/83/94.
- **Tool-Angebot messbar und begrenzbar (Issue #9):** Das Debug-Log zeigt die
  Größe des Tool-Angebots (`Tool-Specs`: Anzahl, Zeichen, Näherungstokens
  `chars/4`). Das neue Setting `agent_tool_limit` begrenzt die MCP-Tool-Specs
  pro Anfrage deterministisch; Basis-Lesewerkzeuge und `fn_*`-Funktionen
  bleiben immer erhalten (0/leer = unbegrenzt).
- **MQTT-Paket 1.0.1:** Die Hilfe zum Topic-Präfix sagt jetzt, dass dort ein
  Namensanfang ohne Wildcards hingehört; das Passwort ist als Secret markiert
  und wird damit maskiert gespeichert und aus Backups ohne `tokens=1`
  ausgelassen.
- **Portainer-Paket 1.0.1:** Container-, Image- und Inspect-Funktionen nehmen
  eine optionale Endpoint-ID (Standard aus der Konfiguration); die
  Endpoint-Liste nennt die IDs. Alle sechs Funktionen stehen in `allowTools`,
  nicht erreichbare Umgebungen werden als solche gemeldet.

### Behoben

- **Letzte Agent-Runde erzwingt Text statt Tool-Tokens:** `tool_choice=none`
  bei weiterhin sichtbaren Tool-Specs; ergänzt den Rohtext-Filter aus #35.
  Fehlgeschlagene Tool-Aufrufe zeigen ihre Argumente jetzt im Trace
  (`tool.error.args`).

- **Musikwiedergabe von Künstlern (Music Assistant):** Eine Artist-URI lehnt
  MA mit „No playable item found" ab; `radio=true` spielt eine Mischung
  ähnlicher Künstler statt des gewünschten. Das Paket `music-assistant` 1.1.6
  holt die Alben des Künstlers, wählt ein Best-of bzw. das erste Album und
  spielt dessen URI ohne `radio`.

- **Paket-Gefahrenprüfung und Verbindungs-DNS (F-001/F-002/F-007):** Ein
  Host aus einem Manifest-Parameter (`http('http://${host}/…')`) ist jetzt
  bestätigungspflichtig (`manifestDangerous`); `dangerSignature` enthält die
  literalen http-Hosts und `allow_private` benannter Verbindungen, damit eine
  Parameter-Änderung ein neues Ack erzwingt. Benannte Verbindungen pinnen die
  aufgelöste IP (Rebinding-Schutz) und blockieren private DNS-Antworten ohne
  `allow_private`.

- **Recherche endete nach dem Rundenlimit mit „zu lange gedauert" (Issue
  #33):** Die letzte erlaubte Runde lief mit Tool-Specs, das Modell startete
  eine weitere Recherche und die Schleife endete ohne Antwort. Sie läuft jetzt
  ohne Tools und formuliert den Zwischenstand; ein echtes Rundenlimit hat eine
  eigene Meldung und den Trace-Schritt `tool.iter_limit`. Das Standardbudget
  je Runde steigt von 9 auf 12 Sekunden.

- **Alexa las rohe Suchdaten (JSON/URL) vor (Issue #35):** Lieferte das Modell
  ein abgeschnittenes oder unbekanntes JSON-Objekt, landete der Rohtext in der
  Sprachausgabe. JSON-Verdacht (`{`/`[`) wird jetzt nie gesprochen: gültiges
  JSON nur über das `speech`-Feld, sonst die neutrale Ausweichantwort. Aus
  jeder Spracheingabe fliegen zusätzlich Markdown-Links (Label bleibt), URLs,
  Code-Fences und Fett-Marker (`sanitizeSpeech`).

- **DeepSeek-Tool-Tokens wurden vorgelesen (Issue #35, Rezidiv):** Der
  Provider liefert Tool-Aufrufe als Text (`<｜｜DSML｜｜tool_calls>`, volle Balken
  U+FF5C, DSML-Marker) statt als `tool_calls`. Der Leak-Filter normalisiert
  die Balken und verwirft ab dem ersten Tool-Token; die letzte Runde fragt
  einmal ohne Tools nach (`tool.raw_call_retry`), damit trotzdem eine
  Textantwort entsteht.

- **MQTT-Präfix mit Wildcard blockierte das Abonnement:** Der Abo-Filter wird
  als `${prefix}#` gebaut; ein Feldwert wie `dwd/#` ergab den ungültigen Filter
  `dwd/#/` und der Cache blieb leer. `normalizePrefix` schneidet jetzt am ersten
  Wildcard (`#`, `*`, `+`) ab und vereinheitlicht den Schluss-Slash.
- **MQTT-Verbindungsfehler waren unsichtbar:** Abgelehnte Abos und
  Verbindungsabbrüche gingen nur auf stderr, das der stdio-Client verwirft.
  `mqtt_snapshot` nennt den letzten Fehler jetzt in der Antwort (und markiert
  ihn als Fehler, solange keine Werte vorliegen).
- **Speichern einer Paket-Konfiguration scheiterte an leeren optionalen
  Parametern:** `existingParams` ließ leere Werte weg; der Gefahren-Vergleich
  beim Konfigurieren ersetzte dadurch einen Platzhalter ohne Wert und antwortete
  mit `400 Platzhalter … hat keinen Wert` (z. B. `mqtt_allow_write`). Leere
  Parameter bleiben jetzt als `""` erhalten, jeder Manifest-Parameter bekommt
  notfalls einen leeren Wert.
- **Install überschreibt keine gleichnamigen lokalen Artefakte mehr (#25):**
  Existiert bereits eine Funktion, ein Vorgang, ein Server oder Index mit dem
  Namen aus dem Manifest, ohne dass das Paket ihn angelegt hat, bleibt die
  lokale Fassung ohne Entscheidung erhalten. Die Installationsvorschau zeigt
  „Lokal bereits vorhanden“ mit der Wahl „Lokale Version behalten“ (Default)
  oder „Paket-Version übernehmen“.
- **Update-Hinweis nennt installierte und Registry-Version:** Die Paketliste
  zeigt jetzt am Namen den lokalen Stand (installiert) und im Chip
  „Update verfügbar: v1.0.3 → v1.0.4“; vorher stand dort zweimal die
  Registry-Version, was wie der installierte Stand aussah.
- **Bestätigung nur für den Vorgang (F-004):** Paket-README, `doc/CONFIGURATION.md`
  und `doc/REFERENCE.md` sagen jetzt ausdrücklich, dass die Rückfrage nicht für
  die freie Agent-Route gilt; dort ruft das Modell schreibende MCP-Werkzeuge
  ohne Bestätigung auf.
- **Parameter-Allowlist ohne Wildcards und mit Tiefenprüfung (F-012, F-017):**
  Tool-Namen mit `*` werden bei der Eingabe abgelehnt (die Laufzeit kennt keinen
  Musterabgleich); verschachtelte Objekt-Schlüssel müssen ebenfalls in der
  Allowlist stehen und werden sonst blockiert.
- **Bestätigung an die `userId` gebunden (F-015):** Eine offene Rückfrage kann
  nur dieselbe `userId` einlösen; eine fremde Session-ID führt zu
  `action.confirm_foreign`, statt die Schreibaktion zu starten.
- **Router nutzt die deklarierte Wirkung (F-014):** Die Verneinungs-Regel liest
  `side_effect` statt aus Template/Tools zu raten — eine Wahrheitsquelle.
- **`CONTRIBUTING.md` ohne toten Agenten-Verweis (F-016):** Der Hinweis auf den
  entfernten `test-hygiene`-Agenten ist raus; Messbasis steht in `doc/TESTING.md`.
- **Aufrufname nur an den Rändern entfernen (F-010):** Die Lambda beschneidet
  den Aufrufnamen nur noch am Anfang oder Ende des `query`-Slots; mitten im
  Satz genannte Namen („schalte smart pilot lampe an") bleiben Teil der Frage.
  Führende Füllpartikel vor dem Namen werden weiterhin entfernt.
- **Vorgangs-Tools bleiben vom Tool-Deckel ausgenommen (F-013):**
  `agent_tool_limit` kürzt nur noch die frei gewählten MCP-Tools des Agenten;
  die explizite Tool-Liste eines Vorgangs wird vollständig angeboten und
  zählt nicht gegen den Deckel.
- **`aufgabenliste` ist als gefährlich markiert (F-009):** Das Manifest
  deklariert die destruktiven Todo-Werkzeuge (`ha_set_todo_item`,
  `ha_remove_todo_item`) als `dangerousItems`; die Installation verlangt jetzt
  eine ausdrückliche Bestätigung. Die neue Manifest-Option `dangerousItems`
  deckt Risiken ab, die nicht aus `shell()`/stdio ableitbar sind
  (Paketversion 1.0.1).
- **Ext-Check-Workflow mit Leserechten (F-008):** `ext-check.yml` deklariert
  jetzt `permissions: contents: read`. Der Job checkt nicht aus und braucht
  keine Schreibrechte; wie die übrigen Workflows ist der Token damit minimal
  berechtigt.
- **`agent_tool_limit` in der Admin-UI (F-005):** Das Setting ist jetzt als
  Zahlenfeld „Agent max. MCP-Tool-Specs“ in den Grundeinstellungen vorhanden;
  leer oder 0 = unbegrenzt. Die Doku nannte das Feld bereits, das Formular
  fehlte.
- **AWS-Deploy reicht den Aufrufnamen durch (F-004):** `skill_config.py
  --print-env` gibt `SKILL_NAME`, `ASSISTANT_NAME` und `INVOCATION_NAME` in
  Großbuchstaben aus. GitHub behandelt Env-Namen case-sensitiv, deshalb kamen
  `SKILL_NAME` und `ASSISTANT_NAME` im Deploy-Workflow bisher leer an;
  `invocation_name` erreicht die Lambda jetzt ebenfalls. Doku-Beispiele für den
  hosted Pfad und die Weg-B-Tabelle sind ergänzt.
- **Paket-`allowTools` verengt die globale Tool-Liste nicht mehr (F-002):** Die
  Allowlist wird nur noch in eine **explizite** `agent_tools`-Liste gemerged;
  „nicht gesetzt“ (= alle) und „keine“ bleiben unangetastet.
- **`log_verbatim=0` gilt für alle Routen (F-003):** Vorgänge speichern bei
  deaktiviertem Verbatim-Logging weder Frage/Antwort noch Trace-Details.

### Hinzugefügt

- **Action-Security: Wirkung und Bestätigung pro Vorgang (#4):** Vorgänge
  deklarieren `side_effect` (`read`/`write`, Default `write`) und optional
  `confirm`. Bei schreibenden Vorgängen mit Bestätigung führt das Gateway
  nicht sofort aus, sondern fragt „Soll ich … ausführen? Sag ja oder nein."
  und startet erst nach einem „ja" (gleiche Session, 60 s TTL; Trace
  `action.confirm_pending`/`confirmed`/`cancelled`). Manifest-Actions
  unterstützen dieselben Felder; `aufgabenliste` nutzt sie als erster
  Verbraucher. Zusätzlich lässt sich pro Tool eine Parameter-Allowlist
  (`tool_params`) hinterlegen: Das Schema im Prompt wird gekürzt, zusätzliche
  Argumente weist die Engine zur Laufzeit ab (`tool.param_blocked`).
- **Paket `aufgabenliste` (Home Assistant):** Liest und schreibt
  HA-Todo-Listen über die bestehende `ha-mcp`-Anbindung
  (`ha_get_todo`, `ha_set_todo_item`, `ha_remove_todo_item`). Der Vorgang
  `aufgabenliste` deckt Lesen, Ergänzen, Abhaken, Umbenennen und Entfernen ab;
  die Werkzeuge werden zusätzlich in die globale Allowlist aufgenommen. Das
  Paket legt keinen eigenen Server an.

## [0.5.1] – 2026-11-07

### Geändert

- **Query-Slot wird vor dem Routing bereinigt (Issue #7):** Die Lambda
  entfernt Aufrufnamen (auch zusammengeschrieben, `SmartPilot` ≡
  `smart pilot`) und führende Füllpartikel (`bitte`, `mal`, `sag`, …) aus dem
  `query`-Slot, bevor die Frage ans Gateway geht. Reine Carrier-Phrasen
  bleiben unverändert, damit nie eine leere Frage entsteht. Der Aufrufname
  kommt aus `invocation_name` (Default `smart pilot`, gesetzt aus
  `alexa/skill.config.json`).

### Sicherheit

- **Replay-Schutz für die Adapter-API (Issue #5):** Ist `API_SIGNING_SECRET`
  gesetzt, muss jede Anfrage an `/api/query` und `/api/lambda-trace` mit
  HMAC-SHA256 über Zeitstempel, Nonce und Body-Hash signiert sein
  (`X-Timestamp`, `X-Nonce`, `X-Signature`). Das Gateway akzeptiert eine
  Signatur nur innerhalb von `API_SIGNATURE_TTL_SECONDS` (Default 300 s,
  maximal 3600 s) und nur einmal pro Nonce; ein voller Nonce-Cache lehnt
  fail-closed ab statt Einträge zu verdrängen. Die Lambda signiert automatisch,
  sobald `api_signing_secret` gesetzt ist; die Deploy-Workflows geben das
  Secret an die Funktion weiter, `ext-check` signiert seinen Probeaufruf.
  Ohne Secret bleibt es beim Bearer-Token.

- **`/metrics` hängt am Admin-Limiter (F-010):** eigener Bucket
  (`adminLimiter('metrics')`) getrennt von der Admin-API, Limit über
  `ADMIN_RATE_MAX`.
- **Rate-Limit-Map hart begrenzt (F-015):** Bei Überlauf werden zuerst
  abgelaufene, dann die ältesten Keys entfernt, bis `MAX_KEYS` (1000)
  erreicht ist — fail-open dokumentiert.
- **Trace-Leak bei `log_verbatim=0` behoben (F-001):** Der Trace enthält ohne
  Verbatim-Logging nur noch `ts`/`step` sowie das `llm.usage`-Event; Frage,
  Tool-Argumente, URLs und Shell-Kommandos werden nicht mehr persistiert.
- **Backup-Token-Export ist jetzt Opt-in (F-002):** Die Checkbox
  „Server-Auth-Tokens einschließen" ist nicht mehr vorbelegt.
- **SSRF-Schutz erkennt IPv4-gemappte IPv6-Ziele (F-003):** `isSensitiveHost`
  nutzt die Kanonisierung aus `isPrivateHost`, damit
  `::ffff:169.254.169.254` und `[::ffff:127.0.0.1]` als sensibel gelten.
- **Admin-API maskiert Server-Secrets (F-014):** POST/PUT auf
  `/admin/api/mcp-servers` geben `auth_token`, `env` und `headers` nicht mehr
  im Klartext zurück.

### Betrieb

- **Graceful Shutdown ist getestet (F-012):** Der Test startet den echten
  Serverprozess, sendet `SIGTERM` und prüft Exit-Code 0 samt Shutdown-Log.
- **Audit-Gate hat ein Zeitlimit (F-016):** `npm audit` bricht nach 120 s ab
  und meldet „nicht bewertbar" (Exit 2, GRAU) statt den CI-Job zu blockieren.

### Tests

- Vertragstests für F-001, F-002, F-003 und F-014 sind nicht mehr `todo`,
  sondern scharfe Regressionsproben.
- **Frontend-Helfer getestet (F-007):** `esc`, `cmpVersion` und `diffValue`
  haben Verhaltenstests; `web/**` ist aus der Coverage-Messung ausgenommen,
  weil Browser-Code dort nicht sinnvoll messbar ist (F-009).

### Doku

- **`SECURITY.md` und PR-Template (F-008):** Meldeweg über GitHub
  Security Advisories, Umfang und Ablauf dokumentiert.
- **Token-Namen korrigiert (F-004):** `doc/DEPLOYMENT.md` und `doc/ALEXA.md`
  nennen `API_TOKEN` für `/api/query` und `ADMIN_TOKEN` für die Admin-UI.
- **Workflow-Rechte eingeschränkt (F-017):** `permissions: contents: read` in
  `deploy-alexa.yml`, `sync-manifest.yml`, `sync-model.yml` und
  `list-skills.yml`.

### Code-Hygiene

- **Tote Admin-Routen-Liste entfernt (F-005):** `PUBLIC_ADMIN_FILES` matchte
  nie; die drei expliziten Login-Asset-Routen bleiben die einzige Quelle.
- **Test-Hooks im Produktionsbetrieb inaktiv (F-006):** Die `*ForTests`-Exporte
  sind hinter `TEST_HOOKS_ENABLED` (`NODE_ENV !== 'production'`) gegated; das
  Image setzt `NODE_ENV=production`. Der Schalter ist bewusst default-offen
  (nur `production` sperrt) — der Kommentar im Modul sagt das jetzt korrekt
  (G-02).

### Tests und Messbasis

- **Coverage-Schwellen auf das gemessene Niveau gehoben (G-01):** 97/84/94
  statt 95/80/90. Der Ausschluss `web/**` ist in
  [Tests und Coverage](doc/TESTING.md) begründet und mit Ist-Werten
  festgehalten; ohne Ausschluss läge die Quote bei 92,91/81,24/90,39.
- **Branch-Schwelle auf 83 % gesenkt (bewusst):** Die gemessene Spanne liegt
  bei 83,94–84,13, deshalb flakte die 84er-Schwelle. Dokumentierte Ausnahme
  von „Schwellen nur verbessern“; Ziel ist die Rückkehr auf ≥ 85, sobald
  zusätzliche Tests den Puffer herstellen (siehe `doc/TESTING.md`).
- **CI-Gate reproduzierbar gemacht:** CI pinnt Node auf `26.13.0` (wie das
  Image). Der stdio-Fallback-Timer ist injizierbar und wird deterministisch
  getestet; der SIGTERM-Test wiederholt sich bei Port-Kollision.
- **Produktionszweig der Test-Hooks getestet (G-03):** `contract-test-hooks`
  startet echte Kindprozesse mit und ohne `NODE_ENV=production`.
- **Bekannte Grenzen dokumentiert (G-06–G-08):** Audit-Gate-Timeout-Zweig,
  `ADMIN_RATE_MAX`-Prozessisolation und Port-Rennen im SIGTERM-Test stehen in
  `doc/TESTING.md`.

### Doku

- **`ADMIN_RATE_MAX` beschreibt jetzt beide Buckets (G-05):**
  `doc/REFERENCE.md` und `gateway/.env.example` nennen Admin-API **und**
  `/metrics`.
- **`.d.ts`-Kommentare korrigiert (G-04):** Die Deklarationen liegen mit
  `web/` im Image; Browser laden sie nur nie.

## [0.5.0] – 2026-11-06

### Hinzugefügt

- **MQTT-Paket (`packages/de/mqtt`):** Der interne MQTT-MCP-Server
  (`gateway/src/mcp/mqtt-server.ts`, läuft als stdio-Prozess im Container)
  hält einen Last-Value-Cache (1000 Topics, 4 KB pro Wert, max. 50 Zeilen pro
  Snapshot) und bietet `mqtt_get`, `mqtt_snapshot` und `mqtt_set`. Schreiben
  ist grundsätzlich gesperrt und nur auf Topics aus `MQTT_ALLOW_WRITE`
  möglich (exakter Name oder Präfix mit `#`/`*`); ohne Freigabeliste bleibt
  `mqtt_set` aus. Nach dem Verbinden gelten 1,5 s für retained-Nachrichten.
  Das Paket bringt Parametrierung (Broker-URL, Zugangsdaten, Präfix,
  Freigabeliste) und Doku mit.
- **Paket-Kategorien:** Pakete tragen eine Kategorie `driver` (MCP-Treiber),
  `function` (Funktionen/Vorgänge) oder `mixed`. Fehlt der Wert im Manifest,
  wird er aus den Artefakten abgeleitet; `packages/<lang>/index.json` führt
  ihn mit.
- **Konfigurations-API für installierte Pakete:**
  `GET`/`PATCH /admin/api/packages/:id/config` lesen und ändern Parameter,
  ohne Version, Quelle oder Installationszeitpunkt anzutasten. Secrets werden
  maskiert, leere Felder behalten den bestehenden Wert. Änderungen laufen
  über denselben Installationspfad (`configOnly`) inklusive Update-Schutz für
  lokal geänderte Zeilen.
- **Parameter-Metadaten:** `params[].help` und `params[].type`
  (`text`/`password`/`number`) bereiten die generische Formulardarstellung vor.
- **Persistiertes Manifest:** Migration 6 speichert das beim Install
  aufgelöste Manifest in `packages.manifest`; die Konfigurationsansicht
  arbeitet damit auch ohne erreichbare Registry.
- **HTTP-Header in Paketmanifesten:** `servers[].headers` war dokumentiert,
  wurde aber nicht übernommen. Jetzt landen Header (Werte per `${key}`
  ersetzbar) in `mcp_servers.headers`; Migration 7 rebased die Item-Hashes
  ohne Scheinkonflikte. Header-Werte erscheinen im Diff nur als Name.
- **Paketmanager-Oberfläche:** Filter nach Kategorie, Klartextnamen und
  Kategorie-Chips bei installierten Paketen, Konfigurationsdialog aus den
  Manifest-Parametern (mit `help`/`type`, Secrets bleiben maskiert).
  „Testen“ prüft jetzt lesend die MCP-Verbindung statt Vorgänge auszuführen.
  Der Offline-Import steht als Entwicklerwerkzeug eingeklappt am Rand.

### Behoben

- **Admin-UI wieder bedienbar:** `web/js/logs.js` exportierte `loadLogs`
  nicht und `app.js` importierte `token` nicht — der Browser brach die
  Modulkette mit einem SyntaxError ab, die Seite lud zwar (alle Dateien 200),
  aber die Seitenleiste reagierte nicht. Beides korrigiert; ein statischer
  Modul-Test (`test/web-modules.test.ts`) prüft jetzt Importe gegen Exporte.
- **Login-Seite wieder bedienbar:** Inline-Styles und Inline-Skripte sind per
  CSP (`style-src 'self'`, `script-src 'self'`) blockiert — die Login-Seite
  war dadurch ungestylt und der Anmelde-Knopf ohne Funktion. CSS und JS liegen
  jetzt als `web/css/login.css` und `web/js/login.js` vor; nur diese beiden
  Dateien und `login.html` sind ohne Session erreichbar, alle übrigen
  Admin-Assets bleiben gesperrt.
- **Backup/Restore behält das persistierte Manifest.**
- **Backup maskiert Header ohne Opt-in:** `GET /admin/api/backup` entfernt
  `headers` wie `auth_token`/`env`; vollständig nur mit `?tokens=1`.
- **Header-Secrets überleben die Konfiguration:** `existingParams` liest
  `servers[].headers` zurück, sodass `PATCH …/config` Header-Werte nicht mehr
  leert.
- **Health-Check ohne Prozessleck:** Der stdio-Client wird auch im Fehlerfall
  beendet (`finally`).
- **Sauberes Herunterfahren:** `SIGTERM`/`SIGINT` schließen den HTTP-Server,
  beenden alle stdio-Kinder und schließen die SQLite-Verbindung
  (WAL-Checkpoint).
- **Konfigurationsänderungen bestätigen gefährliche Feldinhalte:** Fließt ein
  geänderter Parameter in `shell()`, `command`, `args` oder `env`, verlangt
  das Speichern erneut eine Bestätigung — nicht mehr erst bei geänderter
  Anzahl der Gefahrenpunkte.
- **Zeitzone im Template-Kontext:** `now.hour`/`now.date`/`now.time` nutzen
  `TZ` (Default `Europe/Berlin`) statt der Container-Zeitzone (UTC).
- **MCP-Negativ-Cache:** Ein fehlgeschlagener Init wird für
  `MCP_FAILURE_TTL_MS` (Default 30 s) nicht erneut versucht.
- **Datenschutz in den Logs:** `log_verbatim=0` speichert für Agent-Turns
  keine Frage/Antwort-Texte mehr; `log_retention_days` macht die Aufbewahrung
  konfigurierbar (Standard 30, 1–3650 Tage).
- **Agent-Gedächtnis wählbar:** `memory_scope=session` begrenzt den DB-Recall
  auf die eigene Sitzung (Mehrpersonenhaushalte); Standard bleibt
  sitzungsübergreifend.
- **Zentraler JSON-Fehlerhandler:** Kaputtes JSON oder ein zu großer Body
  liefern jetzt 400/413 als JSON statt der Express-HTML-Seite.
- **ID-Validierung:** Ungültige numerische IDs (`abc`, `0`, `-1`) liefern 400,
  statt still „nicht gefunden“ oder `ok: true` zu melden.
- **`/healthz` prüft die Datenbank:** Lese- und Schreibfähigkeit (BEGIN
  IMMEDIATE/ROLLBACK); sonst 503 statt `ok: true`.
- **stdio-Robustheit:** 8-MB-Obergrenze für unvollständige Zeilen (Speicher-DoS)
  und SIGKILL-Fallback, wenn ein Prozess SIGTERM ignoriert.
- **Einheitliche MCP-Timeouts:** HTTP und stdio nutzen dieselben Grenzen —
  30 s für `init`/`tools/list`, 60 s für `tools/call`.
- **Restore prüft Format und Teil-Sicherungen:** Unbekannte `formatVersion`
  wird abgelehnt; fehlen `packages`/`package_items`, bleibt die bestehende
  Provenienz stehen. Der Body darf bis 25 MB groß sein (vorher 1 MB).
- **Secrets bewusst löschbar:** `PUT /admin/api/mcp-servers/:id` akzeptiert
  `clear_secrets` (`auth_token`, `env`, `headers`); ohne den Hinweis bleibt
  der bestehende Wert wie bisher erhalten.
- **Trace-Redaktion:** Secrets in Tool-Argumenten (`token`, `api_key`,
  `authorization`, …) werden vor dem Speichern maskiert.

### Sicherheit

- **Registry-Integrität:** `packages/<lang>/index.json` führt je Paket die
  Version und den SHA-256 der Manifest-Datei. Das Gateway lädt das Manifest
  als Rohtext, prüft Hash und Version gegen den Index und lehnt Abweichungen
  ab. Alte Registries ohne Hash funktionieren weiter, melden aber eine
  Warnung. Die Registry-CI erkennt jetzt auch ein Manifest, das ohne
  Index-Aktualisierung geändert wurde.
- **undici 8.12.4 statt 6.29.0:** behebt die letzten drei High-Advisories
  (TLS-Zertifikatsprüfung, TLS-Renegotiation, Content-Encoding-DoS);
  `npm audit --omit=dev` meldet keine offenen Befunde mehr. Der gepinnte
  Dispatcher setzt `allowH2: false`, damit undici 8 nicht stillschweigend
  HTTP/2 verhandelt.
- **Lambda-Abhängigkeiten aktualisiert:** `requests` 2.34.2 und `urllib3`
  2.8.0 (vorher 2.31.0 / 1.26.20, mehrere Advisories). Der Testlauf der
  Lambda bleibt mit den echten Bibliotheken grün.
- **Provisioner ohne Gateway-Secrets:** `npm install` für stdio-Pakete erhält
  nur ein minimales Environment (kein `ADMIN_TOKEN`/`API_TOKEN`/`LLM_API_KEY`)
  und läuft mit `--ignore-scripts`. Opt-out für Pakete, die bauen müssen:
  `MCP_NPM_ALLOW_SCRIPTS=1`.
- **Starke Tokens erzwungen:** Beispielwerte (`change-me…`) und in Produktion
  Tokens unter 24 Zeichen verhindern den Start.
- **Rate-Limit vor der Auth:** `/api/query` zählt pro Client-IP vor der
  Token-Prüfung; die Admin-API hat ein eigenes Limit (`ADMIN_RATE_MAX`,
  Standard 600/min), damit auch fehlgeschlagene Tokens begrenzt sind.
- **Lambda fail-closed:** Fehlendes `api_token` oder `alexa_skill_id` bricht
  den Aufruf ab, statt `Bearer ` zu senden bzw. ohne Skill-ID-Prüfung zu
  arbeiten.
- **DNS fail-closed:** Dynamische `http()`-URLs werden blockiert, wenn der
  Host nicht auflösbar ist; Multicast (`224/4`), reservierte Bereiche
  (`240/4`) und Broadcast gelten zusätzlich als privat.
- **SSML nur mit explizitem Flag:** Die Lambda escaped Text auch dann, wenn
  er mit `<speak` beginnt — SSML wird nicht mehr aus dem Textpräfix
  abgeleitet.

- **Sicherheits-Header:** CSP, `X-Content-Type-Options`, `X-Frame-Options`
  und `Referrer-Policy` werden jetzt serverseitig gesetzt. Die Admin-UI
  verwendet keine Inline-Skripte oder externen Quellen.
- **Getrennte Tokens erzwungen:** Der Start bricht ab, wenn `ADMIN_TOKEN` und
  `API_TOKEN` identisch sind (vorher nur dokumentiert).
- **Interne `http()`-Ziele sichtbar:** Nutzt ein Paket eine literale
  `http()`-URL in ein privates Netz, erscheint das als Hinweis in der
  Installationsvorschau. Literale URLs bleiben (anders als dynamische) von
  der SSRF-Prüfung ausgenommen, weil LAN-Ziele gewollt sind.
- **Loopback/Metadaten sind bestätigungspflichtig:** Literale `http()`-URLs
  auf `127.0.0.0/8`, `169.254.0.0/16` (Cloud-Metadata), `0.0.0.0/8` oder
  `::1` zählen als gefährlich und verlangen `dangerousAck`. RFC1918-Ziele
  bleiben ein Hinweis, damit LAN-Pakete installierbar bleiben.

### Entwicklung

- **Gateway-Version auf 0.5.0** gehoben (`package.json` und Lockfile-Root);
  das MQTT-Paket verlangt mindestens diese Version.
- **Abhängigkeiten aktualisiert:** `better-sqlite3` 13.0.3 (N-API, fertige
  Binaries im Paket), `dotenv` 18.0.9, `@types/node` 26.6.6, `tsx` 4.23.15.
  Die Images nutzen `npm ci --ignore-scripts`, damit kein `node-gyp`-Build im
  slim-Image nötig ist.
 High/Critical in den
  Produktionsabhängigkeiten blockieren die Pipeline. Ausnahmen stehen mit
  Begründung, Doku-Verweis, Trigger und Ablaufdatum in
  `gateway/audit-allowlist.json`; abgelaufene, verwaiste oder undokumentierte
  Einträge machen das Gate rot, ein nicht bewertbarer Bericht endet mit
  Exit 2. Damit ist der frühere `continue-on-error`-Audit-Schritt ersetzt.
- **Vertragstest für ausgelieferte Pakete:** Prüft Manifeste, Platzhalter,
  Versionen und die Sicherheitswirkung der Registry-Pakete; in CI ist ein
  fehlendes Paketverzeichnis ein Fehler statt eines stillen Skips.
- **Paket-Vertrag in der Registry-CI:** Änderungen unter `packages/**` lösen
  jetzt den Vertragstest aus (eigener Job, Node 26). Vorher lief dort nur die
  Index-Prüfung, ein defektes Manifest erreichte `main` ungeprüft und war nach
  dem Registry-Cache (60 s) für alle Installationen live.
- **Actions auf Commit-SHAs gepinnt:** Alle Workflows referenzieren die
  GitHub-Actions per SHA (Kommentar nennt die Version) statt per beweglichem
  Tag.
- **Code-Slop aufgeräumt:** Audit-/Issue-Referenzen aus `src/` entfernt
  (Begründungen bleiben), `errMsg`/`parseId` als gemeinsame Helfer,
  Manifest-Projektion einmal statt zweimal, `McpServerRow` statt drei
  Inline-Typen, Template-Re-Exports entfernt.
- **CI-Gates erweitert:** Die Lambda-CI misst Coverage für
  `lambda_function.py` (Schwelle 80 %); die Gateway-CI baut zusätzlich das
  Runtime-Image (`docker build --target runtime`).
- **Strukturierte Logzeilen mit Anfrage-Kennung:** eine Zeile pro Ereignis
  (`Zeit LEVEL req=… Text k=v`); `LOG_LEVEL` steuert die Ausführlichkeit
  (ungültige Werte verhindern den Start). Jede Anfrage bekommt eine
  `X-Request-ID` (übernommen, wenn im erwarteten Zeichensatz, sonst neue UUID),
  die im Antwortheader und in allen Logzeilen dieses Requests steht.
- **Metriken:** `GET /metrics` liefert Prometheus-Text (`smartpilot_http_requests_total`,
  `…_duration_seconds_sum`/`_count`, `…_uptime_seconds`, `…_resident_memory_bytes`)
  — geschützt durch `ADMIN_TOKEN`.
- **CI-Matrix 22 + 26:** Die Gateway-CI testet zusätzlich gegen Node 26
  (Active LTS seit 28.10.2026). Die gepinnte Runtime bleibt vorerst 22.
- **Node 26 (Active LTS):** Runtime-Image, `engines.node` und CI laufen auf
  Node 26.13.0 (`>=26.0.0`). Aus dem Quellcode betrieben setzt das Gateway
  damit Node 26 voraus; das Docker-Image bringt es mit.
- **Admin-Routen aufgeteilt:** `routes/mcp.ts` ist in `mcpServers.ts`,
  `prompts.ts` und `logs.ts` zerlegt (Pfade unverändert).
- **Smoke-Test korrigiert:** `/admin` wird jetzt ohne Credentials auf `401`
  und mit Bearer-Token auf `200` geprüft. Die alte Erwartung („4xx trotz
  Bearer“) widersprach dem dokumentierten Token-oder-Cookie-Modus.
- **Hygiene-Gate:** ESLint, knip (toter Code), jscpd (Duplikate, Schwelle 3 %)
  und madge (Zyklen) sind als `npm run lint|deadcode|dupes|cycles` eingebunden
  und laufen in der Gateway-CI. `noUnusedLocals`/`noUnusedParameters` sind
  aktiv; die Datenbank-Sicherung hat einen Rundlauf-Test über alle
  Datenspalten, MCP-Fehlerfälle sind für HTTP und stdio paritätisch getestet.

### Geplant

- Native Alexa-Anbindung ohne Skill-Namen (Ausbau, siehe README „Warum es
  SmartPilot gibt")
- Weitere Sprachen: `packages/en/`, Interaktionsmodelle weiterer Locales,
  Sprechtexte der Lambda (derzeit nur `de-DE`)
- Signaturen bzw. eine geprüfte Paket-Registry (Ausbau laut

  [packages/README.md](packages/README.md))

## [0.4.0] – 2026-11-03

### Hinzugefügt

- **Zusätzliche HTTP-Header für MCP-Server:** `mcp_servers.headers` (JSON)
  sendet konfigurierbare Header mit, etwa `X-Portainer-API-Key` für das
  offizielle Portainer-MCP. Die Admin-UI akzeptiert `Name: Wert`-Zeilen;
  leer bedeutet „bestehenden Wert behalten“. Werte werden in der Admin-API
  maskiert.

### Behoben

- **Agent-Allowlist beachtet Groß-/Kleinschreibung:** MCP-Werkzeugnamen wie
  `EndpointList` wurden beim Einlesen der Allowlist kleingeschrieben und
  dadurch nicht gefunden. Die Namensliste bleibt jetzt im Originalcase;
  nur die Sonderwerte `alle`/`keine` werden case-insensitiv erkannt.

## [0.3.7] – 2026-11-01

### Behoben (Paket `music-assistant` 1.1.5)

- **Keine Wiedergabe-Werkzeuge für den Agenten:** Das MA-MCP bietet kein
  `search_tools`/`get_tool_schema`/`call_tool` mehr. Die Paket-Allowlist lief
  dadurch leer, der Agent meldete „keine Wiedergabe-Funktion". `allowTools`
  listet jetzt die echten Tool-Namen: `library_search_*`,
  `library_list_library_playlists/radio`, `queue_get_active_queue`,
  `playback_*`, `players_list_players/set_power`, `volume_*` sowie
  `fn_ma_players`.

### Geändert (Paket `home-assistant` 1.0.4)

- **Musik nur über Music Assistant:** Der Server-Prompt sperrt
  `ha_call_service`/`media_player.play_media` und andere `media_player.*`-
  Entities für Musik/Radio/Audio — auch bei Entities wie „Echo Wohnzimmer"
  (HA-Kopien, Amazon blockiert den direkten Stream). Musik läuft
  ausschließlich über `fn_ma_players` + `library_search_*`/`playback_*`;
  `fn_find_entities` wird für Player-Namen nicht mehr genutzt.

## [0.3.6] – 2026-11-01

### Behoben (Paket `music-assistant` 1.1.4)

- **Echo-Wiedergabe über den falschen Player:** Wurde ein Echo als
  HA-Kopie (`media_player.*`, Alexa Media Player) angesteuert, blockierte
  Amazon den direkten Stream („Direct music streaming isn't supported").
  Der Agent nutzt für Musik jetzt ausschließlich MA-native Player
  (`player_id` = Gerätename, z. B. `Echo Wohnzimmer`) und meidet
  `media_player.*` sowie `ha_call_service`; `ma_default_player` mit
  HA-Kopie wird ignoriert.

## [0.3.5] – 2026-10-04

### Geändert / Behoben (UX der Wartungsseite)

- **Reinstall ohne erneute Parametereingabe:** Das Install-Formular ist mit den
  bestehenden Werten vorbelegt; Secrets bleiben erhalten (Feld „(gesetzt – leer
  lassen zum Behalten)"). `existingParams()` rekonstruiert die Werte (nicht-geheim
  aus `packages.params`, Secrets aus den aufgelösten Server-Feldern) und der
  Install-Route füllt leere Felder auf. Nur eine echte Neuinstallation ohne Wert
  meldet weiterhin „erforderlich".
- **Konflikte mit Feld-Diff:** Der Dialog zeigt je Konflikt „lokal … → Paket …"
  (aus `packageDiff`, Secrets maskiert); die Entscheidung keep/take steht direkt
  daneben.
- **Diff-Vorschau lesbar:** Nur relevante (geänderte/neue/konfliktäre) Items;
  lange Werte (Template/Prompt) sind eingeklappt (`<details>`); verständliche
  Feldnamen statt Rohschlüssel; einheitliche Chips.
- **„Installierte Pakete" als Karten:** Artefakte klar getrennt, Kopfzeile mit
  Name/Version/Chips, Items darunter; die drei Aktionen (Testen, Neu installieren,
  Entfernen) stehen in einer Zeile (mit Umbruch auf schmalen Ansichten).
- **Optik:** Karten-Look, konsistente Abstände/Chips/Buttons, Hervorhebung von
  Konflikten/Updates.

## [0.3.4] – 2026-10-04

### Hinzugefügt

- **Diff-Vorschau im Install-/Update-Dialog:** Ein neuer Endpoint
  `POST /admin/api/packages/:id/diff` (kein Schreiben) liefert je Item den Status
  (neu / geändert / unverändert / Konflikt lokal) und die geänderten Felder als
  alt → neu; Secret-Felder (`auth_token`, `env`) werden maskiert. Der Dialog zeigt
  das vor dem Speichern.
- **Neustart-Hinweis nach Paket-Install:** Bringt ein Paket ein stdio-`npm_spec`
  mit, weist der Dialog vor dem Speichern und die Meldung nach dem Install auf den
  nötigen Container-Neustart hin (Provisioner läuft beim Start). Ohne `npm_spec`
  kein Hinweis.

### Behoben

- **Scheinkonflikt bei `args` (`'[]'` vs. `null`)** (Finding aus der Praxis):
  Die Bestandszeile trug `args='[]'`, das Manifest ohne `args` ergibt `null` —
  dadurch galt eine unveränderte Zeile (z. B. `searxng`) dauerhaft als Konflikt.
  `args` wird jetzt einheitlich normalisiert (`'[]'`/leer/`null` gleich); Migration 4
  hebt nachweislich unveränderte Item-Hashes entsprechend. Echte lokale Änderungen
  bleiben Konflikt.

## [0.3.3] – 2026-10-04

### Behoben

- **„Neu installieren" in der Paketübersicht wirkte wie ohne Funktion:** Der Klick
  öffnete das Bestätigungsformular, das aber im Card „Installationspakete"
  (unterhalb der verfügbaren Liste bzw. oberhalb der installierten Liste) außerhalb
  des sichtbaren Bereichs lag. Das Formular wird jetzt nach dem Öffnen in den Blick
  gescrollt.

## [0.3.2] – 2026-10-04

### Hinzugefügt

- **`packages/<lang>/index.json` wird generiert:** `scripts/build-registry-index.mjs`
  erzeugt das Listing deterministisch aus den Manifesten (Version immer aus dem
  Manifest). Neuer Workflow **Registry CI** lässt die CI rot werden, wenn Index
  und Manifeste divergieren (`--check`).
- **„Update verfügbar"-Badge in der Paketübersicht:** Die Admin-UI vergleicht die
  installierte Version mit der Registry-Version und zeigt bei einer älteren
  Installation „Update verfügbar: vX.Y.Z" (in der verfügbaren und der
  installierten Liste). Gleiche Version → „installiert"; nicht installiert → kein
  Chip.

### Geändert

- `index.json` an die Manifeste angeglichen (u. a. `brave-search` 1.1.1 → 1.1.2,
  Zusammenfassungen aus dem Manifest).

## [0.3.1] – 2026-10-04

### Behoben

- **Paket-Update auf Bestands-DBs wurde als „lokale Änderung" verworfen
  (Blocker):** Der in `package_items` gespeicherte Hash stammte aus der
  v0.2.1-Feldform (ohne `npm_spec`); seit v0.3.0 floss `npm_spec` in die
  Neuberechnung ein, daher galt jede Bestands-Server-Zeile dauerhaft als Konflikt
  und ein normaler `install` (z. B. Brave) überschrieb sie nicht — der 15-s-`npx`-
  Timeout blieb. Migration 3 rebased die Server-Item-Hashes auf die neue
  Feldform, **nur** wenn die Zeile nachweislich unverändert ist; echte lokale
  Änderungen bleiben Konflikt.
- **`npmSpec`-Versionsbump löste kein Reinstall aus:** Der Provisioner verglich
  nur Paketnamen; jetzt vergleicht er Name → Version-Range und installiert bei
  Versionsänderung neu.
- **Prune entfernte nur `package.json`:** Nach Änderungen läuft zusätzlich
  `npm prune`, damit entfernte Pakete auch physisch aus `node_modules/`
  verschwinden.
- **Leerer Provisioner-Lauf:** Ohne Specs und ohne vorhandenes Volume wird jetzt
  sauber übersprungen (kein `npm`-Aufruf, keine `package.json`).

### Geändert

- Smoke-Test berücksichtigt `BASE_PATH` für die Admin-Aufrufe (`/admin` liegt
  optional unter Prefix, `/api` bleibt auf der Wurzel).

## [0.3.0] – 2026-10-04

### Hinzugefügt

- **DB-gestütztes Provisioning der stdio-MCP-Artefakte:** Manifeste deklarieren
  das npm-Paket über `npmSpec` (neues Feld an `mcp_servers.npm_spec`); das Gateway
  installiert es beim Start einmalig in ein persistentes Volume
  (`data/mcp_modules`) und entfernt nicht mehr benötigte Pakete (Prune). Brave
  startet damit ohne Laufzeit-`npx` — kein 15-s-Init-Timeout mehr. Neue Anbieter
  sind reine Registry-Einträge; `MCP_MODULES_DIR` und `MCP_INIT_TIMEOUT_MS` sind
  konfigurierbar.
- **DB-Versionierung mit gestückelten Migrationen:** `PRAGMA user_version` plus
  ein forward-only-Runner (`src/db/migrations/`), der ausstehende Schritte der
  Reihe nach in je eigener Transaktion anwendet. Die bisherigen Inline-Migrationen
  und die einmalige Legacy-Bereinigung sind nummerierte Schritte. Vor der ersten
  Migration einer Bestands-DB wird die Datei inkl. `-wal`/`-shm` nach
  `data/backups/<ts>/` gesichert (WAL-Checkpoint). Die aktuelle `schema_version`
  ist in `/healthz` sichtbar.

## [0.2.1] – 2026-10-02

### Behoben

- Legacy-Bereinigung des alten Referenz-Seeds läuft nur noch **einmal**
  (Marker `_legacy_cleanup_v0_2_0` in `settings`) statt bei jedem Start: eigene,
  gleichnamige Funktionen und Vorgänge (z. B. `boerse*`, ein eigenes
  `hausstatus_gw`) werden nicht mehr bei jedem Containerstart gelöscht oder
  durch generische Seed-Inhalte überschrieben (Datenverlust). Bestands-DBs
  laufen die Bereinigung einmalig beim ersten Start; danach nie wieder.

## [0.2.0] – 2026-10-02

### Geändert (Breaking)

- **Getrennte Token mit sprechenden Namen:** `ADMIN_TOKEN` schützt nur den
  Admin-Bereich, `API_TOKEN` nur die Adapter-API (`/api/query`,
  `/api/lambda-trace`); die Lambda nutzt `api_token`. Die alten Namen
  `AUTH_TOKEN` und `QUERY_TOKEN` entfallen. Bestehende Installationen:
  `gateway/.env` (`ADMIN_TOKEN`/`API_TOKEN`), Repo-Secret `API_TOKEN`,
  Lambda-Env `gateway_token` → `api_token` (Details in
  `doc/INSTALLATION.md`).

### Sicherheit

- `/api/query` erhält Rate-Limit (`QUERY_RATE_MAX`) und Längenlimit
  (`QUERY_MAX_CHARS`); `trust proxy` ist über `TRUST_PROXY` konfigurierbar
  (vorher sah der Login-Limiter hinter nginx nur die Proxy-IP).
- Paket-Install: jeder `stdio`-Server gilt als gefährlich und verlangt
  `dangerousAck` (vorher nur `shell()`-Templates).
- Compose bindet den Port standardmäßig nur lokal (`GATEWAY_BIND=127.0.0.1`),
  bringt einen Healthcheck, das Basis-Image ist gepinnt; Admin-Sessions haben
  eine absolute Obergrenze (`SESSION_MAX_HOURS`) zusätzlich zur Sliding-TTL.
- Skill-ID-Handling: die `applicationId`-Prüfung bleibt autoritativ in der
  Lambda (`sb.skill_id`, Fail-Closed beim Deploy — beide Deploy-Workflows
  verlangen `ALEXA_SKILL_ID`; hosted schreibt sie nun in die `config.json`).
  Der an das Gateway gesendete Header `X-Alexa-Skill-Id` ist **keine**
  Sicherheitsgrenze und wird nur zum Loggen ausgewertet.
- Router: Ganz-Wort-Treffer, bei Gleichstand gewinnt die längste Phrase,
  Verneinungen blockieren Vorgänge mit Seiteneffekt, kombinierte Anfragen
  gehen komplett an den Agenten (auch hybrid/llm).
- Abhängigkeiten: `mcp-searxng` 2.5.0 + `ip-address`-Override → `npm audit`
  ohne Funde; Dependabot für npm/pip/github-actions.

### Hinzugefügt

- Testbuttons für Vorgänge und installierte Pakete (führen direkt im Monitor
  aus; im Funktions-Editor rendert „Test" das Template).
- Registry-Kanäle (stabil `main` / Vorschlag `packages/community`) in
  `packages/README.md` dokumentiert.
- Einrichtungshinweis für `stdio`-Server in der Tool-Registry.

### Behoben

- Alexa: getrennte Fehlermeldungen („Ich erreiche meinen Server gerade nicht."
  / „Das dauert zu lange.") statt eines Sammeltexts; die Session bleibt nach
  einem Fehler offen.
- Einheitliche Du-Anrede (Willkommen/Hilfe zuvor „Sie").
- HelpIntent fragt die Gateway-`hilfe` ab (kennt die installierten Fähigkeiten)
  statt eines festen Texts.
- Lambda: Query- und Hilfe-Pfad nutzen denselben Worker mit Watchdog/Warteton;
  die Hilfe kann ein langsamer LLM-Aufruf das Alexa-Zeitfenster nicht mehr
  reißen (Diff-Review F-D18).
- Lambda: der dynamische Hilfe-Text wird XML-escaped gesprochen — `&`/`<` aus
  Gateway/Entity-Namen brechen die SSML-Antwort nicht mehr (F-D17).
- Gateway: `SESSION_MAX_HOURS`, `QUERY_RATE_MAX` und `QUERY_MAX_CHARS` werden
  beim Start validiert; ein ungültiger Wert fällt auf den Default zurück statt
  das Limit still zu deaktivieren (NaN) oder zu sperren (F-D19).
- Agent nutzt die zentrale `agentFnAllowlist()` statt einer inline duplizierten
  Auswertung (F-D15).

## [0.1.8] – 2026-09-30

### Hinzugefügt

- Template-Baustein `mcp.call(tool, args, { fallback })`: optionales Ersatz-Tool
  (Kaskade), das nur bei leerem oder fehlgeschlagenem Primär-Aufruf mit
  denselben Argumenten greift — z. B. erst SearXNG, sonst Brave
  (siehe `doc/RECIPES.md`, `doc/REFERENCE.md`)
- Paket `brave-search` (1.1.1): `recherche` nutzt die Kaskade — primär
  `searxng_web_search`, nur bei leerem Ergebnis `brave_web_search`

### Behoben

- Paket-Aktualisierung schützt lokale Anpassungen: lokal geänderte Zeilen
  (Server/Funktion/Aktion/Index) bleiben standardmäßig erhalten; nur ein
  ausdrückliches „Paket-Version übernehmen" überschreibt sie (Backend-Default
  und Dialog-Default angepasst)
- Agent: Tool-Ergebnisse sind als alleinige Faktenquelle verankert (Prompt-Regel
  und schärfere Recherche-Auswertung); Bestands-DBs werden migriert — verhindert
  Antworten aus Trainingswissen trotz vorliegender Treffer
- Agent antwortet veränderliche Fakten (Personen und Ämter, Orte, Preise,
  Produkte, Rekorde, Ereignisse, Nachrichten) nicht mehr aus Trainingswissen:
  die Agent-Regel wurde geschärft (bei Veränderlichem zuerst per Such-/Recherche-
  Tool prüfen; nur zeitlose Erklärungen/Definitionen aus eigenem Wissen);
  Bestands-DBs werden per Migration angepasst
- Agent wiederholt nach einer identischen Anfrage keine Rückfrage mehr: gleich-
  lautende frühere Turns werden aus dem Gedächtnis-Kontext gefiltert, damit das
  Modell seine eigene vorige Rückfrage nicht nachahmt
- Paket `music-assistant` (1.1.3): Parameter `ma_url` (vollständige MCP-URL)
  ersetzt `ma_host`/`ma_port` — update-sicher und für https/Reverse-Proxy
  geeignet; generische Player-Wahl — ohne genaue Geräteangabe wird der gerade
  spielende Player verwendet (bei mehreren spielenden bevorzugt mit gesetzter
  Lautstärke; Rückfrage nur bei echter Mehrdeutigkeit); optionaler Parameter
  `ma_default_player` (Repo-Default leer) — hat als fester Standard-Player
  Vorrang vor der generischen Wahl (auch wenn ein anderer Player gerade spielt);
  `fn_ma_players` blendet HA-Kopien
  (`media_player.*`) aus; explizite Befehlszuordnung (nächster Titel →
  `playback_next_track`, weiter/fortsetzen → `playback_resume` usw.);
  Steuercalls nutzen die `queue_id` (via `queue_get_active_queue`),
  Lautstärke/Ein-Aus die `player_id` (lauter/leiser relativ via
  `volume_volume_up`/`-down`)


## [0.1.7] – 2026-09-30

### Hinzugefügt

- Paket-Format: `actions` — Pakete legen jetzt auch **Vorgänge** an
  (Trigger → Antwortweg), inkl. Vorschau, Konflikt-/Deinstall-Schutz
- Beispiel-Pakete als generische Rezept-Vorlagen für alle drei Vorgangs-Modi:
  `beispiel-home-assistant` (`hausstatus` deterministisch), `beispiel-http`
  (`meine_ip` deterministisch, `luftqualitaet` hybrid) und `beispiel-llm`
  (`erklaeren` als reiner LLM-Vorgang)

## [0.1.6] – 2026-09-29

### Dokumentation

- Paket `music-assistant`: Setup-Doku zum Connect-Wizard präzisiert — im Wizard
  **Network** statt Localhost/Loopback wählen, den AI-Client beliebig (z. B.
  Claude), dann **nur den Token** aus dem erzeugten Snippet als `ma_token`
  übernehmen
- Pakete `searxng` (1.0.3)/`brave-search`: Installationsdoku präzisiert — der
  Install-Dialog fragt nur die deklarierten Parameter ab, die stdio-Felder
  (`command`/`args`/`env`) setzt das Paket automatisch (änderbar im
  MCP-Server-Editor, Transport `stdio`); SearXNG-Parameter korrigiert
  (**Basis-URL ohne `/search`**)

## [0.1.5] – 2026-09-29

### Behoben

- Paket `home-assistant` (1.0.3): Das Index-Template enthielt eine literale
  Escape-Sequenz (Backslash-n), die Jinja nicht als Zeilenumbruch rendert.
  Dadurch landeten statt aller HA-States nur wenige Einträge im Entity-Index und
  die Entity-Suche lief ins Leere. Das Template nutzt jetzt einen echten
  Zeilenumbruch; `entityIndex.splitLines` normalisiert solche Folgen zusätzlich
  defensiv.

### Dokumentation

- `doc/INSTALLATION.md`: Reverse-Proxy-/`BASE_PATH`-Anleitung überarbeitet — ein
  nginx-Referenzaufbau (TLS, nur `/api/query` öffentlich) mit Ziel-URL und
  Trailing-Slash-Falle; zentrale Auth, `BASE_PATH` und Ganz-Instanz-Betrieb nur
  beschrieben
- `README.md`: Hinweis, dass die Admin-UI mit `BASE_PATH` unter
  `<BASE_PATH>/admin/` liegt

## [0.1.4] – 2026-09-28

### Hinzugefügt

- `BASE_PATH`: Die Admin-UI kann unter einem Pfad-Prefix laufen (z. B.
  `BASE_PATH=/smartpilot` → UI unter `/smartpilot/admin/`, UI-API unter
  `/smartpilot/admin/api/*`), ohne Pfad-Rewrites im vorgelagerten Proxy. Die
  öffentliche Adapter-API bleibt unter `/api/…` (Ausbaustufe zu Issue #10)

### Behoben

- Die Hilfe nennt jetzt zuverlässig die nutzbaren Fähigkeiten: Der Hilfe-Prompt
  bekommt einen vollständigen Katalog der für den Agenten freigegebenen
  Funktionen (mit Beschreibung und Parametern) und Systeme — auch von Tools
  ohne `inventory_prompt` — statt eines Inventars, das solche Tools ausließ.
  Das Modell formuliert daraus je Tool eine verständliche Zeile mit Nutzung.
  Ohne Fähigkeiten oder bei LLM-Fehler greift ein deterministischer Fallback.
- Der Admin-Redirect `/admin` → `/admin/` erhält jetzt den Query-String und
  läuft erst nach der Authentifizierung.

## [0.1.3] – 2026-09-28

Findings aus dem Diff-Review zu v0.1.2.

### Geändert

- `lambda-zip.yml`: die Dispatch-Version wird über `env` übergeben (keine
  Shell-Interpolation, F-D3); versionierte Releases tragen den „Latest"-Badge,
  das rollende `latest` ist ein reiner Alias (F-D7)
- `.gitignore`: `/AGENTS.md` nur im Repo-Root verankert statt in jedem
  Verzeichnis (F-D5)

### Behoben

- Hilfe-Inventory: nur ein Vorgang mit Nachschlagewerk-Marker und ohne eigene
  Tools (Hilfe) zeigt alle Systeme; andere Vorgänge bleiben auf ihre Tool-Liste
  begrenzt (F-D1)
- Hilfe-Prompt-Migration ersetzt nur die alte Seed-Formulierung und lässt
  Nutzer-Anpassungen unangetastet (F-D2)
- Bearer-Parsing zentral in `auth.ts` (`bearerToken`) statt dupliziert (F-D4)
- Ohne `DB_PATH` wird eine vorhandene `meinhelfer.db` weiterverwendet, statt eine
  leere `smartpilot.db` anzulegen (F-D6)

## [0.1.2] – 2026-09-28

### Hinzugefügt

- Reverse-Proxy-Betrieb: die statische Admin-UI (`/admin/`) akzeptiert jetzt
  auch das Bearer-Token, nicht nur den Session-Cookie. Ein vorgelagerter Proxy
  (z. B. tinyauth/Authelia) kann `Authorization: Bearer <ADMIN_TOKEN>` setzen und
  den App-Login überspringen; das Token bleibt proxy-seitig und gelangt nie in
  den Browser (Issue #10)

### Behoben

- Hilfe nennt nur noch tatsächlich eingerichtete Fähigkeiten: bei leerem
  Nachschlagewerk wird kein roher Marker mehr an das LLM gegeben (kein Erfinden
  von Fähigkeiten); der Hilfe-Vorgang beschreibt jetzt alle eingerichteten
  Funktionen und Systeme und führt sonst nur die Grundfunktionen auf
- Standard-Datenbankpfad von „meinhelfer.db" auf „smartpilot.db" umgestellt
  (`config.ts`, `.env.example`, Doku)

## [0.1.1] – 2026-09-27

Nachbesserungen aus dem Sicherheits-/Qualitäts-Audit. Kein neues
Funktionsverhalten, aber mehrere Sicherheits- und Robustheitskorrekturen.

### Behoben — Sicherheit

- SSRF-Härtung: `isPrivateHost` erkennt Dezimal-/Hex-/IPv6-Schreibweisen
  privater Adressen; dynamische `http(...)`-URLs werden vorab aufgelöst,
  private Ziele blockiert und die geprüfte IP im Request **gepinnt**
  (Schutz vor DNS-Rebinding, F-07)
- Der Template-`preheat` führt `shell()`/`mcp.call()` nicht mehr aus
  Jinja-Kontrollblöcken (`if`/`for`/`macro`/`call`, `raw`/`verbatim`) aus;
  gerenderte Blöcke (`filter`/`autoescape`/`block`) bleiben erhalten
  (F-01/F-36)
- Admin-API maskiert `auth_token` **und** `env` der MCP-Server; der
  Backup-Export liefert Secrets nur mit `?tokens=1` (F-09/F-29/F-34)
- `/admin/login` gibt die Session-ID nicht mehr im Antwort-Body zurück
- stdio-MCP gibt den Kindprozess nach stdin-`EPIPE` frei (kein Prozess-Leck,
  F-37)

### Behoben — Robustheit

- LLM-Aufrufe haben ein Default-Timeout (9 s, F-08); der MCP-Kontext wird
  nur im MCP-Zweig geladen (F-11)
- Entity-Index: Single-Flight bei parallelen Kaltabrufen und
  Stale-while-error mit Altersgrenze `max(10 × ttl, 5 min)` (F-15/F-38)
- MCP-Registry: Kaltstart-Guard gegen doppelte Initialisierung (F-32);
  stdio-`stdin`-Fehler und übergroße HTTP-Antworten werden sauber
  abgefangen (F-16/F-14)
- `isError`-Ergebnisse aus `tools/call` werden als Fehler behandelt (F-13);
  SSML-Entities werden dekodiert (F-06/F-25); `fuzzy_threshold` wird auf
  `(0,1]` begrenzt (F-03)
- `/api/lambda-trace` loggt nur noch eine Feld-Whitelist statt des ganzen
  Bodys (F-30)

### Geändert

- `createApp()` aus `server.ts` extrahiert — die Routen sind ohne
  Serverstart testbar
- Runtime-Container läuft als non-root (Nutzer `node` via `gosu`)
- `undici` als direkte Abhängigkeit auf Major 6 (wie Node 22) konsolidiert

### Tests / CI

- Testdateien werden unter strikter TypeScript-Konfiguration geprüft
  (`npm run typecheck:tests`); CI-Workflow für Typecheck + Tests
- Neue Proben: Audit-Findings, Routen (Auth/Admin/MCP/Query),
  Index-Assistent, Entity-Index-Robustheit, stdio-Regressionen

## [0.1.0] – 2026-09-27

Erste dokumentierte Fassung. Der lokale Weg (Gateway + Testmonitor + Pakete)
ist stabil und getestet; die Alexa-Anbindung läuft produktiv mit eigener
AWS-Lambda. Grundlage ist der Architektur-Review vom 2026-09-06
(Improvement-Issues #3–#6, siehe
[doc/ARCHITECTURE.md](doc/ARCHITECTURE.md)).

### Gateway

- `POST /api/query` als einziger Adapter-Eingang (Bearer-Token
  `ADMIN_TOKEN`, constant-time Vergleich); Admin-Oberfläche mit
  Session-Login (HttpOnly, 12 h), Rate-Limit und JSON-Body-Limit (1 MB)
- Router mit drei Antwortwegen pro Vorgang: `deterministic`, `hybrid`,
  `llm` — Trigger-Phrasen mit Fuzzy-Schwellwert, ohne Treffer übernimmt
  der Agent
- LLM-Agent mit eigenem OpenAI-kompatiblen Client (kein litellm) und
  Tool-Loop: `MAX_TOOL_ITERATIONS=6`, `LLM_TOOL_DEADLINE_MS=9000`,
  Rückfrage-Budget `AGENT_CLARIFICATION_BUDGET=2`
- Rückfragen bei Mehrdeutigkeit halten den Kanal offen
  (`needs_clarification`/`keepOpen`); Chat-Modus per
  „starte chat modus" / „chat beenden"; Kurzzeitgedächtnis pro Session
  (`session_followup`: llm/keyword/beides)
- Template-Bausteine für Funktionen: `index.find/state/get`, `mcp.call`,
  `http(url, ttlMs?)`, `shell()` (gefährlich, 5 s / 4000 Zeichen),
  `fn()` (Tiefe 3), `args`, `now`
- Entity-Index mit TTL, Aliase, Domain-Hints, Stopwords; eingebaute
  Lesetools `fn_find_entities`/`fn_get_entity` (Budget 2/3); Index wird
  nur bei schreibenden Aufrufen (`sideEffect: write`) invalidiert
- Index-Assistent: LLM entwirft Index-Bindungen, deterministischer
  Validator prüft live (max. 3 Nachbesserungen), Speichern erst nach
  Admin-Bestätigung
- MCP-Registry für Streamable-HTTP- und stdio-Server; Katalog-Cache mit
  5-Minuten-Frischegrenze, Hintergrund-Refresh
- Caches: Entity-Index (TTL), HTTP-Cache (max. 200 Einträge),
  MCP-Katalog, Paket-Registry (60 s) — alles bedarfsgesteuert, kein
  Polling (siehe [doc/CACHE.md](doc/CACHE.md))
- SQLite-Datenmodell: `mcp_servers`, `actions`, `prompts`, `settings`,
  `logs`; Admin-Tabs für Grundeinstellungen, Monitor/Test, Vorgänge,
  Funktionen, Index-Quellen, Tool-Registry, Wartung und Pakete, Logs

### Pakete

- Paket-Registry unter `packages/de/` mit Parametrierung (`params` +
  `${key}`), erzwungenem `minGatewayVersion`, `dangerousAck` für
  `shell()`-Pakete und Upsert-Install („Neu installieren" erkennt lokale
  Änderungen); Grundgedanke und Vertrauensmodell in
  [packages/README.md](packages/README.md)
- Sieben Pakete: `home-assistant`, `music-assistant`, `searxng`,
  `brave-search`, `system-info`, `open-meteo-wetter` (1.0.1), `autobahn`
  (1.0.1)

### Alexa

- Dünne AWS-Lambda (Python, ask-sdk) als einziger Alexa-Adapter; sie ruft
  `POST /api/query` auf — die frühere Gateway-Route `/alexa` samt
  Signaturprüfung ist entfernt
- Skill-ID-Prüfung in der Lambda (`applicationId`, ASK-SDK-Verifier) und
  auf die Skill-ID begrenzter Alexa-Trigger
- Zwei Wege: Alexa-hosted (Weg A) und eigene AWS-Lambda (Weg B,
  empfohlen); Sprache derzeit `de-DE`
- CI/CD über GitHub Actions: `lambda-zip`, `deploy-aws-lambda`,
  `sync-manifest`, `sync-model`, `ext-check` sowie Debug-Workflows
  (siehe [doc/DEPLOYMENT.md](doc/DEPLOYMENT.md))

### Geändert (gegenüber dem POC)

- Template-Bausteine heißen systemneutral `index.*`/`mcp.call`/`http`/
  `shell`/`fn` (statt `ha.*`); der Gateway-Code enthält keinen
  Systembezug mehr — Fähigkeiten kommen ausschließlich über MCP,
  HTTP- oder Shell-Bausteine
- Modus `search_summary` entfernt; `tool_budgets`-Setting durch die
  `budget`-Spalte der Funktionen ersetzt
- LLM-Anbindung auf eigenen OpenAI-kompatiblen Client umgestellt
  (litellm entfernt)

### Dokumentation

- Kanon unter `doc/`: Installation, Grundbegriffe, Konfiguration, Cache,
  Praxisrezepte, Alexa anbinden, Fehler beheben, Referenz — plus
  Architektur (Design-Archiv) und Deployment/CI-CD
- 2026-09-27: `helpdoc/` → `doc/` umbenannt; Root-README neu gegliedert
  (Story, Funktionsweise, Schnellstart, Sicherheit, Struktur,
  Dokumentations-Lernpfad, Status); `CONTRIBUTING.md` und
  `CODE_OF_CONDUCT.md` (zweisprachig) ergänzt

[Unreleased]: https://github.com/dezihh/SmartPilot/compare/v0.19.0...HEAD
[0.19.0]: https://github.com/dezihh/SmartPilot/compare/v0.18.1...v0.19.0
[0.18.1]: https://github.com/dezihh/SmartPilot/compare/v0.18.0...v0.18.1
[0.18.0]: https://github.com/dezihh/SmartPilot/compare/v0.17.2...v0.18.0
[0.17.2]: https://github.com/dezihh/SmartPilot/compare/v0.17.1...v0.17.2
[0.17.1]: https://github.com/dezihh/SmartPilot/compare/v0.17.0...v0.17.1
[0.17.0]: https://github.com/dezihh/SmartPilot/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/dezihh/SmartPilot/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/dezihh/SmartPilot/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/dezihh/SmartPilot/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/dezihh/SmartPilot/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/dezihh/SmartPilot/compare/v0.11.1...v0.12.0
[0.11.1]: https://github.com/dezihh/SmartPilot/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/dezihh/SmartPilot/compare/v0.10.2...v0.11.0
[0.10.2]: https://github.com/dezihh/SmartPilot/compare/v0.10.1...v0.10.2
[0.10.1]: https://github.com/dezihh/SmartPilot/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/dezihh/SmartPilot/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/dezihh/SmartPilot/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/dezihh/SmartPilot/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/dezihh/SmartPilot/compare/v0.6.4...v0.7.0
[0.6.4]: https://github.com/dezihh/SmartPilot/compare/v0.6.3...v0.6.4
[0.6.3]: https://github.com/dezihh/SmartPilot/compare/v0.6.2...v0.6.3
[0.6.2]: https://github.com/dezihh/SmartPilot/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/dezihh/SmartPilot/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/dezihh/SmartPilot/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/dezihh/SmartPilot/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/dezihh/SmartPilot/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/dezihh/SmartPilot/releases/tag/v0.4.0
[0.3.7]: https://github.com/dezihh/SmartPilot/releases/tag/v0.3.7
[0.3.6]: https://github.com/dezihh/SmartPilot/releases/tag/v0.3.6
[0.3.5]: https://github.com/dezihh/SmartPilot/releases/tag/v0.3.5
[0.3.4]: https://github.com/dezihh/SmartPilot/releases/tag/v0.3.4
[0.3.3]: https://github.com/dezihh/SmartPilot/releases/tag/v0.3.3
[0.3.2]: https://github.com/dezihh/SmartPilot/releases/tag/v0.3.2
[0.3.1]: https://github.com/dezihh/SmartPilot/releases/tag/v0.3.1
[0.3.0]: https://github.com/dezihh/SmartPilot/releases/tag/v0.3.0
[0.2.1]: https://github.com/dezihh/SmartPilot/releases/tag/v0.2.1
[0.2.0]: https://github.com/dezihh/SmartPilot/releases/tag/v0.2.0
[0.1.8]: https://github.com/dezihh/SmartPilot/releases/tag/v0.1.8
[0.1.7]: https://github.com/dezihh/SmartPilot/releases/tag/v0.1.7
[0.1.6]: https://github.com/dezihh/SmartPilot/releases/tag/v0.1.6
[0.1.5]: https://github.com/dezihh/SmartPilot/releases/tag/v0.1.5
[0.1.4]: https://github.com/dezihh/SmartPilot/releases/tag/v0.1.4
[0.1.3]: https://github.com/dezihh/SmartPilot/releases/tag/v0.1.3
[0.1.2]: https://github.com/dezihh/SmartPilot/releases/tag/v0.1.2
[0.1.1]: https://github.com/dezihh/SmartPilot/releases/tag/v0.1.1
[0.1.0]: https://github.com/dezihh/SmartPilot/releases/tag/v0.1.0
