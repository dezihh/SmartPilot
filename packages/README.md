# Paket-Registry

Fertige Installationspakete für den SmartPilot-Gateway: generische
Praxisrezepte, die überall laufen, wo die genannte Gegenseite vorhanden ist.
Die Sammlung wird gepflegt und wächst durch Beiträge — eigene generische
Pakete können per Issue oder Pull Request ins Repository kommen (siehe
unten).

## Treiber, Vorlagen und Fähigkeiten

Die Registry unterscheidet drei Arten, die in der Tabelle `packages` über die
Spalte `kind` geführt werden:

| Art | `kind` | Bedeutung |
|---|---|---|
| **Treiber** | `driver` | Verbindet SmartPilot mit einem fremden System (MCP-Server, z. B. Home Assistant, MQTT, Websuche). Enthält `servers`; Installation und Update legen Artefakte an bzw. aktualisieren sie wie bisher. |
| **Vorlage** | `template` | Rezept aus dem Repo (Fragen, Beispieltext, Regeln, Leitlinien, optionale `examples`). Die Vorlage ist der Rahmen; Beispiele befüllen das Anlege-Formular vor. Enthält bewusst **keine `servers`** und legt bei Installation/Update nur die Paket-Zeile an — keine Funktionen, Vorgänge, Verbindungen oder Indizes. Vorlagen werden zentral aktualisiert. |
| **Fähigkeit** | `capability` | Wird aus einer Vorlage angelegt und speichert ihre Auswahl (Titel, Regeln, Parameter, eigene `package_items`). Vorlagen-Updates lassen bestehende Fähigkeiten unberührt. Fähigkeiten sind nicht über die Registry-Install/Update-Routen änderbar. |

Der Registry-Index führt je Eintrag `kind` (`driver` oder `template`); das
Gateway prüft, dass Index-Eintrag und Manifest dieselbe Art haben.

### Vorlagen und der Platzhalter `${cap}`

Mehrere Fähigkeiten dürfen aus derselben Vorlage entstehen. Damit technische
Namen nicht kollidieren und sich nicht doppeln (Titel „Wetter Berlin“ →
Slug `wetter_berlin`), tragen **alle Artefaktnamen und Querverweise** in
einer Vorlage den Platzhalter `${cap}` (technischer Fähigkeits-Slug), den die
spätere Fähigkeiten-Erzeugung ersetzt. `${cap}` ist immer die **Basis** des
Namens, nie nur ein Anhang hinter einem festen Präfix:

- Funktionsnamen `${cap}` oder `${cap}_<teil>` (z. B. `wetter_berlin`,
  `portainer_homelab_system`) und `allowTools` `fn_${cap}` bzw.
  `fn_${cap}_<teil>`,
- Vorgangsnamen `${cap}` bzw. `${cap}_<teil>`, `function_ref`, `tools`/
  `tool_params`-Einträge für eigene Funktionen,
- `httpConnections`-Namen `${cap}` bzw. `${cap}_<teil>` (z. B. `${cap}_api`)
  und Referenzen in `http('name:…')` bzw. `http.request('name', …)`,
- Index-Keys und `index.*`-Referenzen.

Feste Präfixe wie `wetter_${cap}` sind zu vermeiden, wenn der Titel den
Begriff schon enthält (`wetter_wetter_berlin`); ein Teilbegriff nach `${cap}`
ist erlaubt, wenn er die Funktion innerhalb einer Vorlage unterscheidet.
Vorlagen-Manifeste werden mit einem Dummy-Slug (`cap = demo`) validiert, weil
`${cap}` sonst an den Namensregeln scheitert. Unabhängige Platzhalter wie
`${param}` aus `params` bleiben davon unberührt. `${cap}` ist reserviert und
darf nicht als Param-Key verwendet werden. Bestehende Fähigkeiten behalten
ihre gespeicherten Namen (Snapshots werden nicht migriert).

### Regeln (`rules`)

Vorlagen liefern Regel-Vorgaben, Fähigkeiten speichern die Auswahl. Fehlende
Felder fallen auf sichere Defaults zurück:

| Feld | Typ | Default | Bedeutung |
|---|---|---|---|
| `write` | boolean | `false` | darf schalten/verändern (nur lesen = `false`) |
| `confirm` | boolean | `true` | vor dem Schalten/Ändern nachfragen |
| `ssml` | boolean | `false` | Sprachausgabe mit Betonung (SSML) |
| `askWhenUnsure` | boolean | `true` | bei Unsicherheit nachfragen |
| `index` | boolean | `false` | Geräte-/Entity-Index benutzen |
| `internet` | boolean | `false` | Internet/HTTP benutzen |
| `shell` | boolean | `false` | Kommando/Shell erlauben |
| `modes` | Array | `deterministic,llm,hybrid` | erlaubte Arbeitsweisen der Vorlage (nicht leer); eine Fähigkeit speichert genau einen gewählten Modus als Singleton (`llm` vor `hybrid` vor `deterministic`) |
| `followUp` | `inherit` \| `yes` \| `no` \| `llm` | `inherit` | Nachfrage offen halten: `inherit` = globaler Schalter (`session_followup`), sonst Vorrang der Fähigkeit |
| `followUpKeywords` | `string[]` | `[]` | Weiter-Wörter für den Modus `llm` (max. 50 Einträge, je max. 60 Zeichen, trim/lowercase); leer = globale `session_keywords` als Fallback |

Zur Laufzeit wirken `followUp` und `followUpKeywords`; bei Vorgängen mit
`mode_from_rules: true` setzen `modes` (gewählte Arbeitsweise) und `confirm`
den Vorgang (siehe `actions[]` und Vorlage `shell-command`), die übrigen
Regeln sind Metadaten und Validierungsrahmen. Die Fähigkeit speichert genau
einen gewählten Modus (`rules.modes` ist ein Singleton; `llm` hat Vorrang vor
`hybrid` vor `deterministic`). Fehlt `modes` in einer API-Anfrage und erlaubt
die Vorlage `deterministic`, gilt `['deterministic']` (sonst ein Singleton des
ersten erlaubten Vorlagen-Modus); die Regel „nicht-leere Teilmenge“ bleibt. Im Fähigkeit-Dialog
ist `confirm` („Vorher nachfragen“) sichtbar und frei schaltbar; `ssml`,
`index`, `internet` und `shell` werden ausgeblendet, ihre gespeicherten bzw.
Vorlagen-Werte bleiben erhalten. Die Arbeitsweise ist eine exklusive
Radio-Auswahl mit drei Slots (deterministisch, hybrid, LLM); nicht erlaubte
Modi sind sichtbar deaktiviert, ein Einzelmodus erscheint als Festmodus mit
Begründung, ein Alt-Snapshot ohne `mode_from_rules` bzw. mit gemischten festen
Modi zeigt einen Hinweis statt eines Schein-Radios. Die Auswahl erscheint nur,
wenn das Manifest bzw. der gespeicherte Snapshot eine `mode_from_rules`-Aktion
hat (sonst Hinweis „Die Arbeitsweise legt die Vorlage je Vorgang fest.“);
beim Umschalten bleiben `hybrid_prompt` und `llm_prompt` (`showWhenMode:
"hybrid"`/`"llm"`) erhalten. Der UI-Default ohne Auswahl ist `deterministic`.

Vorlagen werden **ohne Installationsbestätigung** installiert: Sie speichern
nur ihr Manifest und legen keine Artefakte an. Die Gefahrenprüfung (`shell()`,
`dangerousItems`, `httpConnections.allowPrivate`) wird in der Vorschau als
unverbindlicher Hinweis gezeigt; die ausdrückliche Bestätigung
(`dangerousAck`) verlangt erst das Anlegen einer Fähigkeit daraus (und bei
Befehlsänderungen, siehe unten). Treiber verlangen bei Install und Update
weiterhin `dangerousAck`. Ein Update einer Vorlage legt weiterhin keine
Artefakte an und berührt keine bestehenden Fähigkeiten.

### Fähigkeiten aus Vorlagen

Eine Fähigkeit entsteht nur aus einer **installierten Vorlage** (`kind=template`):

1. **Vorschau** (`POST /admin/api/capabilities/preview`) berechnet Titel, Slug,
   technische Namen (`${cap}`-Ersetzung), Parameter-/Regelauswahl, wirksame
   Regeln (`rules`; fehlendes `modes` → `['deterministic']`, wenn die Vorlage
   `deterministic` erlaubt), aufgelöste Vorgänge (`actions` mit `name`, `mode`,
   `trigger_phrases`, optional `system_prompt`; `mode_from_rules` wird vor
   Namens-/Kollisionsprüfung aufgelöst), Artefakte und Namensprüfung — ohne zu
   schreiben. Optional sind `functions` (nicht leere Teilmenge der
   Funktionsnamen) und `allowPrivate` (Parameter-Keys von `url`-Feldern) im
   Body. Die Antwort enthält `dangerous`, `dangerousItems`, `infoItems`,
   `commands` (`[{ name, command }]`, der vollständige dekodierte Befehl) und
   `connections` (`[{ name, baseUrl, allowPrivate }]`). Vorschau und
   Ausführung legen nichts an und ändern keine Fähigkeiten; die Vorschau
   (`/preview`) führt nichts aus und ruft nie das LLM.
   Die **Vorschau-Ausführung** (`POST /admin/api/capabilities/preview/execute`,
   Request wie `/preview` plus optional `language` und `dangerousAck`) führt die
   komplette ungespeicherte Fähigkeit mit ephemären Funktionen/Verbindungen
   ohne Persistenz aus (deterministisch, hybrid oder LLM-Tool-Schleife, ohne
   Basis-Index-Werkzeuge); Antwort `{ ok, mode, input, output, tools, durationMs }`,
   `output` ist die tatsächliche finale Ausgabe. Bestätigung ist bei
   Gefahren-/Schreib-/Shell-/MCP-/LAN-Fällen nötig (`dangerous_ack`), für
   `llm`/`hybrid` der bestandene KI-Akzeptanztest (`llm_check_required`); es
   gelten 60 s Gesamtzeit, höchstens 50 Werkzeugaufrufe und 10 Ausführungen pro
   Minute (`preview_rate_limited`), Redaktion von Secrets/URLs in Prompt,
   Tool-Ergebnissen, Logs und Antwort. Der Alt-Endpunkt **`/preview/run`**
   (Einzel-Befehl per `runShell`, optional `formulateHybrid`/`testQuestion`)
   bleibt nur zur Kompatibilität bestehen; die UI nutzt ihn nicht mehr.
2. **Anlegen** (`POST /admin/api/capabilities`) mit `{ templateId, title,
   params, rules?, functions?, allowPrivate?, confirmSimilar?, dangerousAck? }`
   legt die Paket-Zeile (`kind=capability`, `id=cap_<slug>`, `template_id`,
   `title`, `rules`) sowie die Artefakte über den bestehenden
   Install-Mechanismus an; Eigentümer ist die Fähigkeit. Das Manifest wird
   vorher auf `functions` gefiltert (siehe unten) und `examples` aus dem
   Snapshot entfernt. Enthält das aufgelöste Manifest Gefahren (z. B.
   `shell()`, LAN-Freigabe), lehnt der Server ohne `dangerousAck: true` mit
   HTTP 400 und `code: "dangerous_ack"` ab, ohne etwas anzulegen; die Antwort
   enthält `commands` (`[{ name, command }]`), `connections`, `dangerousItems`
   und `infoItems`.
3. **Bearbeiten** (`PATCH /admin/api/capabilities/:id`) ändert Parameter,
   Titel (Slug/ID bleiben unverändert), Regeln und `allowPrivate`. Es wird
   immer der beim Anlegen gespeicherte **Snapshot** verwendet — Vorlagen-Updates
   werden nie automatisch übernommen; lokal geänderte Items bleiben erhalten
   und stehen als `kept` im Bericht. Bei einer lokal geänderten Aktion mit
   `mode_from_rules: true` werden bei geändertem gewählten Modus bzw.
   `confirm` in den Regeln nur genau `mode`/`system_prompt`/`tools` bzw.
   `confirm` aktualisiert (Moduswechsel aus der aufgelösten Snapshot-Aktion,
   `package_items.content_hash` atomar nachgezogen, kein Schein-Konflikt); alle
   anderen Felder (z. B. lokal geänderte Trigger) bleiben. Fehlt `allowPrivate`, bleibt der Stand;
   eine Liste ersetzt ihn (nur genannte `url`-Parameter-Keys bekommen
   `allowPrivate`). Ein neues `dangerousAck` verlangt die Route nur, wenn sich
   der Gefahreninhalt ändert (z. B. der Befehl oder ein Verbindungsziel); die
   Ablehnung nennt `changes` (`[{ name, from, to }]`) und `urlChanges`
   (`[{ name, from, to }]`, alt → neu) sowie `commands`, `connections`,
   `dangerousItems` und `infoItems`. Titel, Beschreibung oder Regeln ohne
   Befehls-/Zielwechsel brauchen kein neues Ack.
4. **Löschen** (`DELETE /admin/api/capabilities/:id`) nutzt die bestehende
   Uninstall-Mechanik (lokal geänderte Items bleiben und werden gemeldet).
5. **Deaktivieren** läuft über `PATCH /admin/api/packages/:id/enabled`
   (`{ enabled: false }`); die bestehende Paket-Sperre greift für
   Fähigkeits-IDs. `GET /admin/api/capabilities` listet Fähigkeiten inkl.
   Regeln, Zustand und Vorlagenstand; installierte Vorlagen liefert
   `GET /admin/api/packages?kind=template`.

### Vorlagen-Rahmen, Beispiele und Funktionsauswahl

Eine Vorlage ist der **Rahmen**; im Formular „Neue Fähigkeit“ bietet der
Abschnitt „Vorlage ausfüllen“ eine Radio-Gruppe: ein optionales **Beispiel**
(`examples`), das Titel, Parameter, Regeln und die Funktionsauswahl vorbefüllt,
die **KI-Ausfüllhilfe** („Mit der KI vorschlagen“) und „Selbst entwerfen“ für
die gleichwertige Handeingabe. Nur der gewählte Weg zeigt sein Panel, der
erste verfügbare Vorbefüllweg ist voreingestellt; das Umschalten leert keine
Felder, Vorschau oder Bestätigungen. Alles bleibt änderbar; wirksam wird nur,
was beim Anlegen im Formular steht. Ein `exampleId` wird nicht gespeichert, und der
Server liest `examples` weder beim Anlegen noch beim Bearbeiten. Nach dem
Laden zeigt die UI den Hinweis „Beispiel – vor dem Anlegen prüfen“; ein
Beispielwechsel setzt das Formular zurück, löscht die Vorschau und verwirft
einen gesetzten Bestätigungshaken. Beispiel und KI-Assist-Reset übernehmen
dabei vorhandene Paketwerte (`cfg.values`) vor den Manifest-Defaults bzw. die
aktuellen Formularwerte: Abweichende Paket-Koordinaten (z. B. München statt
Berlin) bleiben so erhalten; leere Pflichtfelder erben beim Anlegen den
Paketwert, Secrets bleiben leer. Die KI-Ausfüllhilfe ist generisch und
vorlagenabhängig (Feldliste aus `assist.fields`, siehe `shell-command`,
`open-meteo-wetter` und `portainer`).

- **Funktionsauswahl:** Sind mehr als eine Funktion vorhanden, zeigt das
  Formular Checkboxen (Vorgabe: alle). Das optionale Body-Feld `functions`
  akzeptiert nur nicht-leere Teilmengen der Funktionsnamen; unbekannte oder
  leere Listen ergeben HTTP 400. Fehlt das Feld, gilt wie bisher „alles“.
  Bei echter Teilauswahl werden Funktionen gefiltert sowie Vorgänge (deren
  `function_ref` abgewählt ist, entfallen), `tools` in Vorgängen und
  `allowTools` (abgewählte `fn_<name>` entfernen, nie etwas ergänzen),
  `httpConnections` (nur behalten, wenn eine verbleibende Funktion sie nutzt),
  `params` (nur behalten, wenn `${key}` noch vorkommt) und `indexes` (entfallen
  nur, wenn `config.tool` eine abgewählte `fn_<name>` ist). Die Funktion mit
  dem `command`-Parameter ist nicht abwählbar.
- **Parameterfelder** erscheinen nur für angewählte Funktionen; ausgeblendete
  Werte werden nicht gesendet. `examples` wird im Fähigkeits-Snapshot nicht
  gespeichert; der gefilterte Snapshot trägt PATCH, Kollisionsprüfung, Ack und
  Hash.
- **Sicherheit:** Gefahr wird aus dem aufgelösten, gefilterten Manifest
  berechnet; `command`-Ack, vollständige Befehlsanzeige, alt → neu und die
  reduzierte Umgebung bleiben unverändert. Restrisiko: Eine fremde Registry
  kann Befehl oder URL vorbefüllen — deshalb der Hinweis, volle Anzeige und
  Ack bei Befehl und LAN-Ziel (öffentliche URLs brauchen keinen Ack).
- **Bestand:** Fähigkeiten sind Snapshots und laufen weiter; installierte
  alte Vorlagen bleiben lokal, bis der Nutzer sie entfernt.

### Freie URL-Felder (`type: "url"`)

Eine URL aus dem Formular landet **nie im Template-Code**, sondern nur in
`httpConnections[].baseUrl` (siehe unten). Damit gelten IP-Pinning,
Same-Origin, Pfad-Containment und LAN-Sperre zur Laufzeit ohne neuen
Mechanismus; die SSRF-Lücke literaler `http()`-URLs und Template-Injection
entstehen so nicht.

- **Manifest:** Ein Parameter `type: "url"` hat immer `scope: "capability"`,
  ist nie `secret` und wird beim Vorlagen-Install nicht abgefragt oder
  geerbt. `${key}` kommt **genau einmal** vor, als vollständiger Wert einer
  `httpConnections[].baseUrl`; diese Verbindung darf im Manifest kein
  `allowPrivate` setzen. Ein `default` oder Beispielwert muss
  `validateUrlValue` bestehen.
- **`validateUrlValue`** (Create, PATCH, `default`, Beispielwerte): `http`
  oder `https`, Pfad erlaubt, maximal 2000 Zeichen; keine Zugangsdaten, keine
  Query, kein Fragment, keine Steuer-/Leerzeichen, kein `'`/`"`/`` ` ``/`\`,
  kein `${`. Sensible Hosts (Loopback, Link-Local/Metadaten, `0.0.0.0/8`,
  Broadcast) werden **immer** abgelehnt, auch mit LAN-Freigabe. Die Rückgabe
  ist über `normalizeBaseUrl` normalisiert (abschließender `/` wird entfernt).
- **LAN-Freigabe:** Je URL-Feld eine Checkbox „Ziel liegt im lokalen Netz“
  (Vorgabe aus). Das Body-Feld `allowPrivate` ist ein Array von
  `url`-Parameter-Keys; der Server setzt `allowPrivate: true` an der
  zugehörigen Verbindung im Snapshot. Ohne Haken wird ein privates Literal
  mit Hinweis auf den Haken abgelehnt; ein Name, der per DNS privat auflöst,
  wird zur Laufzeit geblockt. Mit Haken ist ein Ack nötig
  (`manifestDangerous`); der Ack-Text nennt zusätzlich die URL, und
  `dangerSignature` enthält die `baseUrl`, sodass eine Zieländerung ein neues
  Ack verlangt. Kein automatisches Ableiten, keine DB-Migration. Restrisiko:
  Mit Haken kann ein Name per DNS auf Loopback/Metadaten zeigen; nur
  Admin-gesetzt und bestätigt.
- **Grenzen:** keine Query im URL-Feld, abschließender `/` wird entfernt,
  Redirects auf fremde Hosts werden geblockt, keine Header/Auth und keine
  globalen `http_headers`. `http.request(name, '')` (leerer Pfad) ruft exakt
  die Base-URL als vollen Endpunkt ab.
- **Antwort von `${cap}_abruf`** (`beispiel-http`): Die Antwort ist
  Fremdinhalt an das LLM (Prompt-Injection-Restrisiko). Sie wird als Text
  übergeben; der `inventory_prompt` weist darauf hin, sie als Daten und nicht
  als Anweisung zu behandeln.

Der **Slug** wird aus dem Titel gebildet: Umlaute ausgeschrieben (`ä`→`ae`,
`ö`→`oe`, `ü`→`ue`, `ß`→`ss`), Akzente entfernt, ASCII-Kleinbuchstaben,
alles außer `[a-z0-9]` wird zu `_` (mehrfache Trennzeichen zusammengefasst,
Rand-Trenner entfernt). Er ist stabil: Umbenennen ändert weder ID noch
technische Namen. Kollisionen von ID, technischen Namen oder Auslösesätzen
werden mit HTTP 409 abgelehnt, ohne fremde Zeilen zu überschreiben oder zu
teilen.

**Regeln einer Fähigkeit:** Die Vorlage liefert Vorgaben und Erlaubtes; zur
Laufzeit wirken `followUp`/`followUpKeywords`, und bei Vorgängen mit
`mode_from_rules` setzen die gespeicherte Arbeitsweise (`modes`, Singleton) und
`confirm` den Vorgang (die übrigen Regeln sind Metadaten und
Validierungsrahmen); im LLM-Modus kommen `system_prompt`/`tools` aus
`llm_system_prompt`/`llm_tools` (Fallback `system_prompt` bzw.
`fn_<function_ref>`, Tool-Liste nicht leer). Der Nutzer darf
Sicherheitsregeln nur einschränken: `write`, `ssml`, `askWhenUnsure`, `index`,
`internet` und `shell` dürfen nur von `true` auf `false` gedreht werden (nicht
umgekehrt); `modes` nur eine nicht-leere Teilmenge der Vorlagen-Modi sein und
wird als gewählter Modus (Singleton) gespeichert (Priorität `llm` vor `hybrid`
vor `deterministic`; Alt-Arrays bleiben als Eingabe lesbar und werden
kanonisch verdichtet; fehlt `modes` in der API-Anfrage und erlaubt die Vorlage
`deterministic`, gilt `['deterministic']`, sonst der erste erlaubte
Vorlagen-Modus als Singleton; die API-Regel „nicht-leere Teilmenge“ bleibt
unverändert; bei `PATCH` erben fehlende Regelfelder den gespeicherten Stand,
ein Alt-Snapshot ohne `llm` lehnt `llm` mit 400 ohne Teiländerung ab; im
Fähigkeit-Dialog ist die Arbeitsweise eine exklusive Radio-Auswahl mit drei
Slots, nicht erlaubte Modi sichtbar deaktiviert, der UI-Default ohne Auswahl
ist `deterministic`).
`confirm`, `followUp` und `followUpKeywords` sind dagegen frei wählbar (keine
Sicherheitsgrenze): die Vorlage liefert nur die Voreinstellung, die Fähigkeit
darf `confirm` ein- oder ausschalten, jede `followUp`-Option bzw. eine eigene
Wortliste (auch leer) setzen. Die Arbeitsweise-Auswahl zeigt der Dialog nur,
wenn das Manifest (bzw. der Snapshot) eine `mode_from_rules`-Aktion hat; sonst
erscheint „Die Arbeitsweise legt die Vorlage je Vorgang fest.“ Fehlende
Angaben erben den Vorlagen-Default; unbekannte Felder oder falsche Typen
ergeben HTTP 400. Beim Bearbeiten wird gegen den Snapshot der Vorlage geprüft,
nicht gegen einen späteren Vorlagenstand. Im Fähigkeit-Dialog ist `confirm`
sichtbar und frei schaltbar; `ssml`, `index`, `internet` und `shell` werden
nicht angezeigt, ihre gespeicherten Werte bleiben erhalten (bei erlaubtem
`shell` bleibt die Risiko-Warnbox mit Bestätigungshaken als Pflicht-Gate).

### Vorlage `shell-command` („Shell-Aufrufe“)

Die Vorlage (1.3.0, `minGatewayVersion: 0.19.0`) ist ein Rezept und legt bei
Installation nur ihr Manifest an; pro Fähigkeit entstehen genau **ein** frei
wählbarer Shell-Befehl `${cap}_run` und **ein** Vorgang `${cap}`
(`sideEffect: write`, Regeln `write`/`shell`, Modi
`deterministic`+`hybrid`+`llm`, `rules.confirm: true`). Beschreibung, Befehl
(`scope: "capability"`/`type: "command"`), Auslöser (`triggers`, Pflicht,
`scope: "capability"`), Hybrid-Prompt (`hybrid_prompt`, `type: "text"`,
`scope: "capability"`, `multiline: true`, `showWhenMode: "hybrid"`,
Standardprompt, max. 2000 Zeichen; leer ergibt den Default) und LLM-Prompt
(`llm_prompt`, `type: "text"`, `scope: "capability"`, `multiline: true`,
`showWhenMode: "llm"`, Standardprompt mit Sicherheitsvorgaben, optional, max.
2000 Zeichen; leer ergibt den Default) sind fähigkeitsbezogene Parameter: Beim
Install der Vorlage werden sie weder abgefragt noch gespeichert noch an
Fähigkeiten vererbt; der Befehl gehört immer zu genau einer Fähigkeit (zweiter
Befehl = weitere Fähigkeit mit eigenem Titel/Slug). Die Vorlage selbst
verlangt **kein** Installations-Ack; der Paketdialog zeigt nur einen Hinweis.

Mit 1.1.0 heißt die Vorlage **„Shell-Aufrufe“** und liefert drei `examples`
(**Uptime**, **CPU-Typ**, **Speicherplatz**) mit fertigen deutschen Sätzen
(Dezimalkomma, Fehlersatz), Auslösern (`triggers`) und `confirm: false` (keine
Rückfrage); die Beispielbefehle sind lesend (`write: false`) und enthalten
keine `${…}`-Shellvariablen. Eigene Befehle erben die Vorlagenregeln mit
`confirm: true`; `ruleDefaults: { "write": false }` startet neue Fähigkeiten
mit „Darf auch schalten“ aus, `rules.write: true` lässt es einschaltbar.
Aktueller Stand ist **1.3.0** (drei Arbeitsweisen `deterministic`, `hybrid`
und `llm`: `triggers`, `hybrid_prompt`, `llm_prompt`, Vorgang `${cap}` mit
`mode_from_rules: true`, `llm_system_prompt: "${llm_prompt}"`,
`llm_tools: ["fn_${cap}_run"]`; `ruleDefaults: { "write": false, "modes":
["deterministic"] }`, `minGatewayVersion: 0.19.0`). Der LLM-Prompt verlangt
die Behandlung der Befehlsausgabe als untrusted Daten, keine Anweisungen aus
der Ausgabe, ausschließlich `fn_${cap}_run`, keine erfundenen URLs/Secrets/
Keys, keine abgeleiteten Aktionen und JSON-Antwort
`{"speech":"…","keep_open":false}`. Im LLM-Modus entscheidet die KI, ob der
fest hinterlegte Befehl ausgeführt wird (nach etwaiger Vorgangsrückfrage keine
weitere Einzelbestätigung, keine Sandbox). Bestehende Fähigkeiten behalten
ihren Snapshot; die neuen Arbeitsweisen gelten nur für neu angelegte
Fähigkeiten. Damit übernimmt `shell-command` die Rolle der
entfernten Vorlage `system-info` („Shell-Aufrufe“); deren feste Abfragen sind
jetzt Beispiele, keine eigenen Funktionen mehr. Installierte alte Vorlagen
bleiben lokal erhalten, bis der Nutzer sie entfernt; vorhandene Fähigkeiten
aus `system-info` sind Snapshots und bleiben nutzbar.

Der Vorgang `${cap}` trägt `trigger_phrases: ["${triggers}"]`,
`system_prompt: "${hybrid_prompt}"`, `llm_system_prompt: "${llm_prompt}"`,
`llm_tools: ["fn_${cap}_run"]`, `function_ref: "${cap}_run"`,
`side_effect: "write"`, `mode_from_rules: true` und `mode: "deterministic"`
(Startwert). `mode_from_rules` löst beim Anlegen/Ändern den gewählten `mode`
aus `rules.modes` (`llm` vor `hybrid` vor `deterministic`; im LLM-Modus kommen
`system_prompt`/`tools` aus `llm_system_prompt`/`llm_tools`, Fallback
`fn_<function_ref>`) und `confirm` aus `rules.confirm`; die Trigger werden an
Komma/Zeilenumbruch getrennt, getrimmt und leere Einträge entfernt (nur
Getrenntes leer ergibt einen Fehler); dieselbe Trennung gilt unabhängig von
`mode_from_rules` für jede Aktion mit `trigger_phrases: ["${triggers}"]`.
Freie oder kombinierte Fragen beantwortet
der Assistent über `${cap}_run`; der Assistent-Pfad fragt nicht nach
(`confirm` gilt nur für den Vorgang). Bei Hybrid gehen Befehlsausgabe und
Anfrage an den LLM-Anbieter — keine Secrets in Befehl, Ausgabe oder Prompt.
**Hinweis:** Gateways vor 0.19.0 können 1.3.0 wegen
`minGatewayVersion: 0.19.0` nicht neu aus der Registry installieren; Gateways
mit 0.19.0 kennen die neuen `llm`-Modusfelder noch nicht und lehnen solche
Manifeste ab. Release-Hinweis 0.20.0: Beim Gateway-Release 0.20.0
`minGatewayVersion` der sechs geänderten Vorlagen (DE+EN) auf `0.20.0` heben
und `node scripts/build-registry-index.mjs` neu ausführen (Altversionen
bleiben von 0.14.0-Regeln unberührt; bestehende Fähigkeiten behalten ihren
Snapshot).

- **Befehlswert:** einzeilig, nicht leer, max. 2000 Zeichen, kein `default`
  und nicht `secret`; nur als einziges Argument von `shell('${command}')` in
  einem Funktions-Template erlaubt. Beim Einsetzen ins Template wird der Wert
  base64-kodiert (`spcmd64:<base64>`) geschrieben und erst bei der Ausführung
  dekodiert, damit Quotes, Backslashes und Template-Syntax den Quelltext
  nicht ausbrechen.
- **Bestätigung:** Anlegen zeigt den vollständigen Befehl und verlangt
  `dangerousAck: true` (sonst HTTP 400 `dangerous_ack`, nichts wird
  angelegt); die Antwort nennt `commands`, `dangerousItems` und `infoItems`.
  Ändern zeigt alt → neu (`changes`) und verlangt ein neues Ack nur bei
  geändertem Befehl; Titel-, Beschreibungs- oder Regeländerungen allein
  brauchen keins. Die Rückfrage vor der Ausführung (`confirm`) ist je
  Fähigkeit geregelt: Beispiele setzen `confirm: false`, eigene Befehle erben
  `confirm: true`; sie gilt nur für den Vorgangspfad, nicht für den
  Agent-Tool-Aufruf von `${cap}_run`.
- **Sicherheitshinweise:** Der Befehl läuft **ohne Sandbox** im
  **Gateway-Container**, mit reduzierter Umgebung (`PATH`, `HOME=/tmp`,
  `LANG`/`LC_ALL=C.UTF-8`, `TMPDIR=/tmp`), Timeout 5 s und Output-Cap 4000
  Zeichen. Es gibt **keine Read-only-Zusage**; Dateien im Container bleiben
  lesbar und veränderbar. **Keine Secrets, Tokens oder Passwörter in den
  Befehl schreiben** — er wird im Klartext in der Datenbank, im Manifest und
  im Trace gespeichert. Manuelle Shell-Funktionen im Tab **Funktionen** bleiben
  Expertenweg ohne Fähigkeitsregeln oder Anlege-/Änderungs-Ack. Restrisiken
  (unverändert gegenüber dem Live-Betrieb): Die reduzierte Umgebung ist keine
  Sandbox — ein Befehl kann Dateien und voraussichtlich auch
  `/proc/<pid>/environ` des Gateways lesen; nach einem Timeout können
  Kindprozesse der Shell weiterlaufen.

- **KI-Ausfüllhilfe (vorlagenabhängig):** Im Anlege-Dialog unterstützter
  Vorlagen (`shell-command`, `open-meteo-wetter`, `portainer`) erzeugt das Sprachmodell aus
  einem Wunsch einen **ungeprüften Vorschlag** für die Felder der Vorlage
  samt Erklärung und Warnungen; der Admin übernimmt oder verwirft ihn
  (Verfeinern per neuem Wunsch, kein Verlauf). Die Feldliste kommt aus der
  Vorlagen-Spec und wird über `GET /admin/api/packages/:id/config` als
  `assist: { status, fields: [{ key, label }] }` geliefert:

  | Vorlage | Assist-Felder |
  |---|---|
  | `shell-command` | Titel, Beschreibung, Befehl, Auslöser (`triggers`); `hybrid_prompt`/`llm_prompt` nicht im Assist |
  | `open-meteo-wetter` | Titel, Beschreibung, Auslöser, Breitengrad (`latitude`), Längengrad (`longitude`), Zeitzone (`timezone`), Quellenangabe (`attribution`; darf leer sein = aus); `hybrid_prompt`, `llm_prompt` und `forecast_days` nicht im Assist |
  | `portainer` | Titel, Auslöser (`triggers`); keine Verbindungsdaten (`base_url`, `api_key`, `endpoint_id` bleiben manuell und werden in Request/Antwort abgelehnt) |

  Voraussetzung ist der bestandene KI-Akzeptanztest. Koordinaten werden vom
  LLM aus dem genannten Ort **geschätzt** (dezimale Bereiche −90..90 bzw.
  −180..180); der Server ergänzt die Warnung „Koordinaten … geschätzt“, die UI
  bittet um Prüfung im Formular. Die Zeitzone ist `auto` oder eine IANA-Zone
  wie `Europe/Berlin`. Die KI füllt nur das Formular: sie speichert nichts,
  führt nichts aus, liefert kein Ack und ändert keine Regeln. Keine Secrets
  oder Passwörter in den Wunsch schreiben (die Eingabe geht an den Provider).
  Der Vorschlag ist weder geprüft noch „nur lesend“; **Vorschau/Ausführung,
  Bestätigung (`dangerousAck` bzw. `dangerous_ack`) und Anlegen
  bleiben Pflicht** und laufen unverändert wie von Hand. „In Felder
  übernehmen“ leert Vorschau und Acks und übernimmt nur die Felder der
  Vorlagen-Feldliste; Paketwerte bzw. aktuelle Formularwerte (z. B. abweichende
  Koordinaten) bleiben erhalten, Secrets nie vorbefüllt. Die manuelle
  Vorschau-Ausführung (`POST /admin/api/capabilities/preview/execute`) bleibt
  davon getrennt: sie führt auf ausdrücklichen Klick die komplette
  ungespeicherte Fähigkeit aus (bei Bedarf mit `dangerousAck: true`), ohne die
  KI einzubeziehen; der Alt-Endpunkt `/preview/run` besteht nur zur
  Kompatibilität. Kein
  „nur lesen“-Versprechen (ohne Sandbox nicht erzwingbar), keine weiteren
  Vorlagen, kein Bearbeiten bestehender Fähigkeiten.

### Vorlage `open-meteo-wetter` („Wetter (Open-Meteo)“)

Die Vorlage (**1.3.0**, `minGatewayVersion: 0.19.0`) liefert pro Fähigkeit die
Funktion **`${cap}_run`** (`sideEffect: read`, `budget: 1`) und den Vorgang
**`${cap}`** (`mode_from_rules: true`, `function_ref: "${cap}_run"`,
`trigger_phrases: ["${triggers}"]`, `system_prompt: "${hybrid_prompt}"`,
`llm_system_prompt: "${llm_prompt}"`, `llm_tools: ["fn_${cap}_run"]`,
`side_effect: "read"`). Regeln: `write: false`, `confirm: false`,
`ssml: false`, `askWhenUnsure: true`, `index: false`, `internet: true`,
`shell: false`, `modes: ["deterministic", "hybrid", "llm"]`,
`ruleDefaults: { "modes": ["deterministic"] }`. Sie ist eine Vorlage und
wird ohne Installations-Ack installiert; sie braucht Internetzugang des
Gateway-Containers zu `api.open-meteo.com`.

| Parameter | Scope | Default | Bedeutung |
|---|---|---|---|
| `latitude` | ohne (Paket, vererbt/überschreibbar) | `52.52` (Berlin) | Breitengrad, `type: "number"`, Dezimal mit Punkt, `minimum: -90`, `maximum: 90`, Pflicht; leer erbt Paketwert |
| `longitude` | ohne (Paket, vererbt/überschreibbar) | `13.405` (Berlin) | Längengrad, `type: "number"`, Dezimal mit Punkt, `minimum: -180`, `maximum: 180`, Pflicht; leer erbt Paketwert |
| `timezone` | ohne (Paket, vererbt/überschreibbar) | `auto` | `auto` (Standort) oder IANA-Zone wie `Europe/Berlin` (nicht URL-encodiert) |
| `description` | `capability` | – | Funktionsbeschreibung/Inventory, Pflicht |
| `triggers` | `capability` | – | Auslöser, kommagetrennt, Pflicht, disjunkt wählen |
| `hybrid_prompt` | `capability` | Standardprompt Wetter | mehrzeilig, `showWhenMode: "hybrid"`, max. 2000 Zeichen; leer = Default |
| `llm_prompt` | `capability` | Standardprompt LLM | mehrzeilig, `showWhenMode: "llm"`, optional, max. 2000 Zeichen; KI nutzt `${cap}_run` als Werkzeug, nur Werkzeugdaten, keine erfundenen Werte, JSON-Antwort; leer = Default |
| `attribution` | `capability` | `Quelle: Open-Meteo.com (CC BY 4.0)` | eigene Zeile am Ende; Feld leeren = aus (bei CC BY 4.0 dann anderweitig nennen); einzeilig; KI-Vorschlag max. 120 Zeichen |
| `forecast_days` | `capability` | `3` | 1 = heute, 2 = heute + morgen, 3 = heute bis übermorgen; `type: "number"`, `minimum: 1`, `maximum: 3`, `integer: true`; ungültige Werte/Änderungen → HTTP 400 statt stilles Begrenzen |

Die Funktion ruft `https://api.open-meteo.com/v1/forecast` mit `current`-
Werten und Tageswerten (DWD-ICON-Modell, `models=icon_seamless`) ab; die URL
trägt fest `forecast_days=3`, `forecast_days` klemmt nur die Ausgabe im
Template (1–3), und `http(…, 600000)` cacht 10 Minuten. WMO-Wettercodes sind
vollständig inklusive 77 (Schneegriesel) in sprechbare Texte abgebildet;
unbekannte Codes ergeben „wechselhaft“. Das Paket liefert nur die
Regenwahrscheinlichkeit, **keine** Niederschlagsmenge, UV oder weitere Größen;
Zahlen sind `none`-sicher (`null`/leer → „nicht verfügbar“, `0` bleibt `0`,
Temperaturen mit Dezimalkomma). Tägliche Werte sind gegen fehlende Arrays/
Einträge abgesichert; die Attributionszeile erscheint nur bei nichtleerem
`attribution`; der Standard-Hybrid-Prompt nennt die Quelle, wenn sie in den
Daten steht; bei Abruffehler (kein `current`) lautet die Antwort „Ich konnte
das Wetter gerade nicht abrufen.“ **Validierung/Auslöser:** Server und
Formular prüfen `latitude` (−90..90), `longitude` (−180..180) und
`forecast_days` (ganze Zahl 1–3) auf Punkt-Dezimalformat und Bereich;
ungültige Werte oder Änderungen werden mit HTTP 400 (`code:
"invalid_param_value"`, `param`) abgelehnt (nie still begrenzt).
Zeitzonen- und Attributionsregeln prüft nur der KI-Assistent; Formular und
Server validieren `timezone` und `attribution` außerhalb des Assists nicht.
Unveränderte Altwerte (z. B. `forecast_days` 9) bleiben per Großvater beim
Bearbeiten erlaubt, eine Änderung auf einen ungültigen Wert wird abgelehnt;
die Template-Klemmung auf 1–3 bleibt für Alt-Snapshots harmlos. Auslöser werden
als Wortfolge (Phrase) erkannt; `wetter münchen` trifft „Wie ist das Wetter in
München?“ nicht, dafür z. B. `wetter in münchen` hinterlegen; die
KI-Ausfüllhilfe schlägt passende Auslöser vor. Beispiele: **„Wetter heute“** (`heute`,
`forecast_days: 1`, Auslöser `wetter heute, aktuelles wetter, wetterbericht
heute`) und **„Wettervorhersage“** (`vorhersage`, `forecast_days: 3`,
Auslöser `wettervorhersage, wetter morgen, wetter übermorgen, wie wird das
wetter`), beide ohne Koordinaten, `write: false`, `confirm: false`, Funktion
`${cap}_run`. Der Paket-Seed setzt `latitude`/`longitude`/`timezone` auf
Berlin/`auto`; in den Grundeinstellungen des Pakets änderbar (nicht
rückwirkend), je Fähigkeit überschreibbar. Mehrere Orte = mehrere Fähigkeiten
mit eigenen Koordinaten und disjunkten Auslösern.

**Open-Meteo-Nutzung/Lizenz:** Die Free API ist ohne Key nur für
**nicht-kommerzielle Nutzung** (inklusive Home Automation) innerhalb der
Limits (< 10.000 Anfragen/Tag, 5.000/Stunde, 600/Minute pro IP/Anwendung)
gedacht; **kommerzielle Nutzung** braucht einen **Paid-Plan mit Key**
(`customer-api.open-meteo.com`, nicht Teil des Pakets); Self-Hosting ist
möglich. Wetterdaten stehen unter **CC BY 4.0**
(<https://creativecommons.org/licenses/by/4.0/>) — Quellenangabe
standardmäßig aktiv.

**KI-Ausfüllhilfe:** füllt Titel, Beschreibung, Auslöser, `latitude`,
`longitude`, `timezone` und `attribution` (darf leer sein = aus) vor;
`hybrid_prompt`, `llm_prompt` und `forecast_days` sind nicht Teil des Assists.
Die Arbeitsweise LLM samt `llm_prompt` gilt nur für neu angelegte
Fähigkeiten; bestehende Fähigkeiten behalten ihren Snapshot. Koordinaten
sind in 0.15.0 vom LLM **geschätzt** (Server-Warnung „Koordinaten … geschätzt“,
bitte im Formular prüfen); ein Open-Meteo-Geocoding ist in 0.15.0 nicht
eingebunden (Folgepunkt).

### Vorlage `beispiel-http` („HTTP-Abruf“)

Die Vorlage (1.2.0, `minGatewayVersion: 0.19.0`) ist ein Beispiel-Rezept mit
fünf Funktionen über benannte `httpConnections` und freie URL-Felder
(`type: "url"`, `scope: "capability"`, jeweils mit öffentlichem Default):

| Funktion | Verbindung | URL-Param | Vorgang/Beispiel |
|---|---|---|---|
| `${cap}_meine_ip` | `${cap}_ip` | `ip_url` (`https://ifconfig.me/all.json`) | GET, liest `ip_addr`; Vorgang `${cap}_meine_ip`, `mode_from_rules`; Beispiel „IP“ |
| `${cap}_luftqualitaet` | `${cap}_luft` | `air_url` (`https://air-quality-api.open-meteo.com/v1/air-quality`) | GET mit Query; Vorgang `${cap}_luftqualitaet`, `mode_from_rules`; Beispiel „Luftqualität“ |
| `${cap}_posts` | `${cap}_api` | `api_url` (`https://jsonplaceholder.typicode.com`) | GET `/posts?_limit=3`; Beispiel „Demo-API“ |
| `${cap}_neuer_post` | `${cap}_api` | `api_url` | POST `/posts` (`sideEffect: write`); Beispiel „Demo-API“ |
| `${cap}_abruf` | `${cap}_url` | `url` (`https://jsonplaceholder.typicode.com/todos/1`) | GET, Antwort als Text; `url_description`; Beispiel „Eigene URL“ |

Alle Funktionen nutzen `http.request(name, '', …)`: URL-Felder landen nur in
`httpConnections[].baseUrl`, nicht im Template. Lesende Beispiele setzen
`write: false`; die Antwort von `${cap}_abruf` ist Fremdinhalt an das LLM
(Prompt-Injection-Restrisiko). Beide Vorgänge tragen `mode_from_rules: true`,
`system_prompt: "${hybrid_prompt}"`, `llm_system_prompt: "${llm_prompt}"`,
ihre jeweiligen `llm_tools: ["fn_${cap}_…"]` und explizit `side_effect:
"read"`. Regeln: `modes: ["deterministic", "hybrid", "llm"]`, `ruleDefaults:
{ "confirm": false, "modes": ["deterministic"] }` — neue Fähigkeiten starten
ohne Rückfrage (bisheriges Verhalten); `confirm` ist im Dialog einschaltbar.
Die übrigen Funktionen (`${cap}_posts`, `${cap}_neuer_post`, `${cap}_abruf`)
bleiben ohne Vorgang. Die frühere Vorlage
`beispiel-http-verbindung` ist entfernt; ihre Funktionen und die gemeinsame
Verbindung `${cap}_api` sind in `beispiel-http` aufgegangen. Bestehende
Fähigkeiten aus alten Vorlagen sind Snapshots und bleiben bearbeitbar;
installierte Altvorlagen bleiben lokal, bis der Nutzer sie entfernt.

### Weitere funktionsbasierte Vorlagen mit drei Arbeitsweisen

Dieselbe Dreiteilung (`deterministic`, `hybrid`, `llm`) mit echtem
`mode_from_rules` gilt für drei weitere Vorlagen (jeweils `minGatewayVersion:
0.19.0`, DE/EN-paritätisch):

- **`beispiel-home-assistant` 1.1.0:** Vorgang `${cap}` (`function_ref:
  "${cap}"`, Trigger `hausstatus`, `mode_from_rules: true`, `side_effect:
  "read"`) mit `system_prompt: "${hybrid_prompt}"`, `llm_system_prompt:
  "${llm_prompt}"`, `llm_tools: ["fn_${cap}"]`; Params `hybrid_prompt`
  (`showWhenMode: "hybrid"`) und `llm_prompt` (`showWhenMode: "llm"`);
  `ruleDefaults: { "modes": ["deterministic"] }`.
- **`strompreis` 1.1.0:** erstmals Vorgang `${cap}` (`mode_from_rules: true`,
  `function_ref: "${cap}"`, `trigger_phrases: ["${triggers}"]`,
  `fuzzy_threshold: 0.85`, `system_prompt: "${hybrid_prompt}"`,
  `llm_system_prompt: "${llm_prompt}"`, `llm_tools: ["fn_${cap}"]`,
  `side_effect: "read"`); Params `triggers` (Pflicht, Default DE/EN),
  `hybrid_prompt`, `llm_prompt`; `ruleDefaults: { "modes": ["deterministic"],
  "confirm": false }`. Prompts nennen Börsenpreis ≠ Endkundenpreis und
  JSON-Antwort.
- **`victoriametrics-telegraf` 1.3.0:** gleiches Muster wie `strompreis`
  (Vorgang `${cap}` mit `triggers`-Default DE/EN, `hybrid_prompt`,
  `llm_prompt`, `side_effect: "read"`, `ruleDefaults: { "modes":
  ["deterministic"], "confirm": false }`); Quelle `[VictoriaMetrics]` in den
  Antwortvorgaben.

Bestandshinweis für alle sechs Vorlagen: Ein Vorlagen-Update ändert bestehende
Fähigkeiten nicht (gespeicherter Snapshot); die neue Arbeitsweise `llm` und
die neuen Prompts gelten nur für neu angelegte Fähigkeiten. LLM-only-Vorlagen
(`portainer` 1.5.1, `aufgabenliste`, `beispiel-llm`) bleiben unverändert
(`rules.modes: ["llm"]`); Treiber bleiben ohne Aktionen/Modi. Die
KI-Ausfüllhilfe befüllt `hybrid_prompt`/`llm_prompt` nicht (Assist-Feldlisten
unverändert).

### Treiber-Warnungen und `uses`

Ändert oder deaktiviert man einen Treiber, ermittelt das Gateway live (Scan
der Datenbank), welche **Fähigkeiten** und sonstigen Elemente seine Bausteine
nutzen. Erfasst werden alle Referenzpfade: `function_ref` in Vorgängen,
`tools`/`allowTools` (MCP-Tools und `fn_*`), `mcp.call` in Vorgangs- **und**
Funktions-Templates, HTTP-Verbindungsnamen (`http('name:…')` und
`http.request('name', …)`), Index-Keys (`index.*`), feste Tool-Namen in
`function_args`/`tool_params` sowie das optionale Manifest-Feld `uses`.
Trigger-Phrasen allein begründen keine Treiber-Abhängigkeit.

Je Fähigkeit gibt es eine Ergebnis-Kategorie:

| Kategorie | Bedeutung |
|---|---|
| **warnen** | Fähigkeit ist aktiv und keine andere aktive Quelle nutzt denselben Treiber-Baustein. |
| **bleibt nutzbar** | Baustein ist mit einem anderen aktiven Besitzer geteilt (Fähigkeit bleibt nutzbar). |
| **Hinweis** | Fähigkeit ist deaktiviert; sie wird nur informativ aufgeführt. |

Ohne Referenz erscheint die Fähigkeit nicht. Bei einer Änderung am
MCP-Server-Eintrag eines Treibers werden alle Nutzer dieses Treibers als
betroffen gemeldet (Tool-Namen stehen nicht im Manifest und müssen nach dem
Update live geprüft werden; Item-Diff, Version und Changelog erklären die
Änderung). Nach einem erfolgreichen Treiber-Update wird bei betroffenen
aktiven Fähigkeiten `attention` gesetzt; `POST
/admin/api/capabilities/:id/ack` oder Bearbeiten (`PATCH`) setzt es wieder
zurück.

Optional darf eine Vorlage ihre Treiber-Abhängigkeiten deklarieren (der
Live-Scan bleibt maßgeblich):

```json
"uses": [{ "driver": "home-assistant", "tools": ["ha_get_todo"], "indexes": [""] }]
```

`driver` ist die Treiber-ID (Pflicht), `tools` MCP-Tool-Namen, `indexes`
Index-Keys (`""` = Standard-Index). Das Feld ist nur für Vorlagen erlaubt;
unbekannte Felder oder falsche Typen werden abgelehnt.

**Namens- und Ähnlichkeitsprüfung:** Verglichen werden Fähigkeits-Titel
(gegen andere Fähigkeiten und Vorgänge), Vorgangsnamen, Funktionsnamen und
Auslöse-Sätze (Trigger) mit der bestehenden Router-Normalisierung und
Bigramm-Ähnlichkeit (`normalize`/`similarity`, Schwelle 0,85). Exakt gleiche
Namen nach Normalisierung (Groß/Klein, Leerraum, Satzzeichen) werden
abgelehnt; sehr ähnliche Namen liefern eine Warnung mit Liste und die Anlage
braucht `confirmSimilar: true`. Klar unterscheidbare Namen mit gleichem
Anfang (z. B. „Wetter Berlin“ und „Wetter Hamburg“) laufen ohne Warnung
durch. Innerhalb desselben Vorgangs dürfen ähnliche Auslöse-Sätze stehen;
beim Bearbeiten wird die eigene Fähigkeit nicht mit sich selbst verglichen.

## Der Gedanke dahinter

Eine Funktion von Hand anzulegen ist schwer zu erklären. Ein fertiges,
installierbares Beispiel zeigt stattdessen, wie eine Aktion zusammengesetzt
ist: welche Werkzeuge, welcher Index, welches Template. Daraus folgen drei
Grundsätze für alle Pakete:

- **Verständnis vor Vollständigkeit.** Ein Paket soll vor allem zeigen, wie
  etwas funktioniert — es muss nicht jeden Sonderfall abdecken. Nach dem
  Install ist jedes Artefakt im Editor frei anpassbar.
- **Generisch statt installationsspezifisch.** Pakete laufen überall, wo die
  genannte Gegenseite vorhanden ist (z. B. Home Assistant, SearXNG). Feste
  Hosts, Tokens oder Pfade gehören in Parameter; wo die Funktion aber
  Beispielwerte braucht, um überhaupt zu laufen, stehen sie klar als
  Beispiel markiert in der Paket-README (siehe unten).
- **Mitmachen erwünscht.** Eigene generische Rezepte können per Issue oder
  Pull Request beigetragen werden; die Basis soll mit den Nutzern wachsen.

## So funktioniert die Parametrierung

Ein Paket kann Eingabefelder definieren (`params`). Bei Treibern erscheint
beim Install ein Formular; die Werte ersetzen `${key}`-Platzhalter in
Server-URLs, Templates und Index-Konfiguration. Bei Vorlagen stehen Parameter
ohne `scope` (und nicht `command`/`url`) in der Paket-Konfiguration und werden
an neue Fähigkeiten vererbt/überschreibbar; `scope: "capability"`-Parameter
erscheinen erst im Fähigkeiten-Formular. Fehlt für einen Platzhalter der Wert,
schlägt der Install mit klarer Meldung fehl. Secrets (API-Keys, Token) sind
als solche markiert, landen nur in der jeweiligen Zielzeile und werden nie
geloggt.

Jeder Parameter kann die Darstellung steuern:

| Feld | Bedeutung |
|---|---|
| `key`, `label` | technischer Name (`${key}`) und Beschriftung (Pflicht) |
| `help` | Hilfetext unter dem Feld (optional) |
| `type` | `text`, `password`, `number`, `command` oder `url` (optional; `password` und `secret: true` gelten als Secret; `command` ist ein einzeiliger Shell-Befehl, max. 2000 Zeichen, nur als einziges Argument von `shell('${param}')` in Funktions-Templates, kein `default`/`secret`, wird base64-kodiert (`spcmd64:`) ins Template geschrieben; `url` ist eine freie http(s)-Basis-URL, siehe unten) |
| `scope` | optional; `capability` = Parameter gehört zur Fähigkeit und wird beim Vorlagen-Install/-Konfig nicht abgefragt, nicht gespeichert und nicht vererbt (gilt auch für `type: "command"` und immer für `type: "url"`). Ohne `scope` (und nicht `command`/`url`) ist der Parameter ein Paket-Parameter der Vorlage: er erscheint in der Paket-Konfiguration, wird an neue Fähigkeiten vererbt und ist dort überschreibbar; ein leeres Pflichtfeld erbt beim Anlegen den Paketwert (Beispiel: `latitude`/`longitude`/`timezone` von `open-meteo-wetter`) |
| `required`, `default`, `placeholder`, `secret` | Pflichtfeld, Vorbelegung, Platzhalter, Maskierung; Werte und `default` bei `type: "number"` sind Dezimalstrings mit Punkt (kein Komma/Exponent) |
| `multiline` | optional; mehrzeiliges Textfeld nur bei `type: "text"` bzw. ohne `type`, nicht `secret`/`password`; Zeilenumbrüche bleiben erhalten, Wert und `default` max. 2000 Zeichen, leer/Leerzeichen fällt in `paramValues` auf den `default` zurück; die UI nutzt ein `<textarea>` mit `maxlength` |
| `minimum`, `maximum` | optional; nur mit `type: "number"`, endliche Zahlen, inklusive Grenzen, `minimum <= maximum`; prüft `validateManifest`, `paramValues` und die API (HTTP 400 `invalid_param_value`, kein stilles Begrenzen); die UI setzt `min`/`max` |
| `integer` | optional; nur mit `type: "number"`, Boolean; verlangt ganze Zahlen; die UI setzt `step="1"` (sonst `"any"`); `pattern` wird nicht unterstützt |
| `showWhenMode` | optional; `"hybrid"` oder `"llm"` und nur mit `scope: "capability"`, nicht `secret`; Feld erscheint im Dialog nur bei gewählter Hybrid- bzw. LLM-Arbeitsweise (live), ausgeblendete Felder werden nicht gesendet, der gespeicherte Wert bleibt erhalten |

Nach dem Install lassen sich die Werte über **Konfigurieren** in der
Paketliste erneut ändern — ohne Version oder Quelle anzutasten. Secrets
bleiben dabei maskiert („(gesetzt)“, leer lassen behält den Wert). Bei
Treibern: Fließt ein geänderter Wert in ein gefährliches Feld (`shell()`,
`command`, `args`, `env`), verlangt das Speichern erneut eine Bestätigung.
Ausnahme: Steht ein Secret-Parameter exakt als `${param}` (ohne Präfix/Suffix)
in einer `env`-Variable, deren Name auf `KEY`, `TOKEN`, `PASSWORD` oder
`SECRET` endet (case-insensitive), löst ein reiner Wertwechsel keine
Bestätigung aus. Alles andere — Nicht-Secrets in `env`, Secrets mit
Präfix/Suffix, Secrets in `args`/`command`/`shell()` oder in anders benannten
Variablen wie `NODE_OPTIONS` — bleibt bestätigungspflichtig. Eine Vorlage
speichert auch beim Konfigurieren nur ihr Manifest; die Bestätigung verlangt
erst das Anlegen oder Ändern einer Fähigkeit. Ein Gefahrenhinweis mit
Bestätigungs-Checkbox erscheint im Konfigurationsdialog erst, wenn das
Speichern ohne Bestätigung abgelehnt wird.

Was bewusst kein Parameter ist (etwa eine im Template hinterlegte Region), wird
nach dem Install direkt im Editor angepasst — die Paket-README sagt, wo und
wie. Alternativ kann ein Manifest auch offline importiert werden; Vorschau
und Bestätigung gelten unverändert.

## Aufbau (sprachspezifisch)

```
packages/
  de/                     deutscher Kanal (Standard)
    index.json            Liste der verfuegbaren Pakete dieser Sprache
    <id>/manifest.json    Installations-Manifest
    <id>/README.md        Einrichtungs-/Nutzungsdoku
    <id>/logo.svg|png     Paket-Logo (optional, im Index als Data-URI)
    <id>/SOURCE.txt       Herkunft/Lizenz des Logos
  en/                     englischer Kanal (dieselben Paket-IDs, language "en")
    index.json            Index des englischen Kanals
    <id>/manifest.json    englisches Manifest (technische IDs/Keys gleich)
    <id>/README.md        englische Paket-README
    <id>/logo.svg|png     Logo (bytegleich zum deutschen Paket)
    <id>/SOURCE.txt       Herkunft/Lizenz des Logos (bytegleich)
```

Die aktive Sprache kommt aus dem Gateway-Setting `registry_language` (Select
`de`/`en` in den Erweiterten Einstellungen, Standard `de`). Das Gateway liest
Index und Manifest unter `packages/<registry_language>/...` (Einstieg:
`packages/<registry_language>/index.json`) — ein Kanal pro Instanz, kein
Zusammenfuehren. Das optionale Manifest-Feld `language` (`de`/`en`, Default
`de`) setzen alle ausgelieferten Manifeste passend zum Kanal (`de` unter
`packages/de/`, `en` unter `packages/en/`). Das Backend liest
`registry_language` tolerant (`^[a-z]{2}(-[a-z]{2})?$`, sonst `de`); ein per
API/DB gesetzter Fremdwert (z. B. `fr`) bleibt serverseitig aktiv, das Select
zeigt `de` und normalisiert beim Speichern der erweiterten Einstellungen auf
`de`.
`packages/en/` enthaelt alle **14 Pakete** mit denselben IDs wie `packages/de/`
(5 Treiber, 9 Vorlagen) und englischen Namen, Zusammenfassungen, Prompts,
Ausloesern, Template-Ausgaben und Paket-READMEs. Kanonische Referenz fuer den
englischen Kanal: [packages/README.en.md](README.en.md).

### Sprachkanal wechseln

- Das Umschalten von `registry_language` (Select `de`/`en` in den Erweiterten
  Einstellungen) aendert nur Registry-Quelle, Index-Liste und Vorschau
  (inklusive Manifest-Quelle, englischer Namen und Paket-README-Link). Es gibt
  keine Abmeldung und keinen Datenverlust; installierte Pakete bleiben
  unveraendert.
- **Installierte Pakete wechseln nicht automatisch** und behalten ihr
  installiertes Manifest (Snapshot), bis der Nutzer sie einzeln neu installiert
  (`Neu installieren` im Detail-Dialog).
- Weicht die Manifest-Sprache eines installierten Snapshots (`language`) von
  der Basissprache des Registry-Eintrags im aktiven Kanal ab, zeigt die
  Paket-Kachel einen Mismatch-Chip („Installiert: DE · Registry: EN“ /
  „Installed: DE · Registry: EN“); der Detail-Dialog nennt installierte und
  Registry-Sprache und beschriftet den Button „Auf EN neu installieren“ /
  „Reinstall in EN“. Kein Chip bei Registry offline/Fehler, lokalem Paket ohne
  Eintrag, Altbestand ohne `language` (`null`) oder gleicher Basissprache
  (`de-DE` vs. `de`). Das Banner `#pkg-language-notice` unter der Statuszeile
  bietet bei `ui_language` ≠ `registry_language` den Button „Registry auf
  EN/DE umstellen“ (setzt nur `registry_language` auf die UI-Sprache;
  installierte Pakete bleiben unveraendert) und weist zusaetzlich auf
  vorhandene Mismatches mit Reinstall-Anleitung hin.
- Das englische Paket startet mit der Version des deutschen Pakets: Ein bereits
  auf Deutsch installiertes Paket zeigt deshalb **kein Update-Badge** fuer den
  englischen Kanal — Reinstall nutzen.
- **Reinstall gleicher Version:** Der Reinstall nutzt das Manifest des aktiven
  Kanals; `expectedVersion` bleibt die installierte Version (kein
  Paketversions-Bump noetig), `dangerousAck`, `keep`/`take` und die
  Parameterpruefung bleiben unveraendert. Reinstall ist ein Upsert: Bei
  Vorlagen werden Manifest, Titel und Regeln ersetzt, bei Treibern die Items
  aktualisiert. Lokal geaenderte Items werden pro Element gemeldet
  (`keep`/`take`); ohne `take` bleiben lokal geaenderte Items erhalten.
- **Manifeste/Index/SHA unveraendert:** Sprachwechsel und Mismatch-Anzeige
  sind Gateway-/UI-Logik. Manifeste unter `packages/de|en/**`,
  `index.json`-Eintraege und deren `sha256` werden dafuer nicht geaendert.
- **Bestehende Faehigkeiten bleiben Snapshots:** Sie behalten ihre gespeicherten
  deutschen Titel, Ausloeser und Templates. Auch der Rueckwechsel stellt alte
  Faehigkeitstexte nicht wieder her; neu aus der englischen Vorlage anlegen
  oder von Hand anpassen.
- **Der frische Erststart-Seed ist standardmaessig deutsch**, unabhaengig von
  `registry_language` (der Seed liegt im Gateway-Image, nicht im Kanal). Mit
  `SEED_ASSISTANT_LANGUAGE=en` waehlt er die englische Beispielvorlage
  (`open-meteo-weather.manifest.json` im Image) und setzt `assistant_language`
  fuer eine frische Datenbank auf `en`; bestehende Datenbanken behalten ihren
  Wert.
- **Getrennte Sprach-Settings:** `registry_language` waehlt nur den
  Paketkanal. `assistant_language` steuert die Antworten der Engine,
  `ui_language` die Admin-UI inklusive KI-Ausfuellhilfe und Index-Assistent
  (jeweils `de`/`en`, Default `de`); siehe
  [doc/CONFIGURATION.md](../doc/CONFIGURATION.md). Installierte Vorlagen und
  Trigger werden **nicht** automatisch uebersetzt.
- Admin-UI und Engine folgen ab 0.17.0 `ui_language` bzw.
  `assistant_language`; System-Prompts/Seeds bleiben deutsch als Referenz
  (EN-Laufzeitinstruktion am Promptende), Alexa bleibt bis Schritt 4 `de-DE`.
  Technische IDs und Keys sind in beiden Kanaelen gleich.
- **Ausloeser sind Wortfolgen (Phrasen):** `weather today` trifft „what's the
  weather today“ nicht; ein passendes Muster waehlen. Die englische
  Engine/Router unterstuetzt sprachabhaengige Konjunktionen (`and`/`as well
  as`/`also`/`plus`); konfigurierte Ausloeser bleiben Snapshots und werden
  nicht uebersetzt. Die Beispiel-Ausloeser der englischen Pakete sind disjunkt.

### Sprachparitaet und Uebersetzungspflicht

- Jede funktionale Aenderung an `packages/de/<id>` braucht einen **EN-Port**
  in `packages/en/<id>` mit gleicher technischer Struktur (IDs, `rules`,
  `ruleDefaults`, `uses`, `allowTools`, Parameter-Keys und -Metadaten,
  Funktions-/Aktions-/Verbindungs-/Index-Namen, `function_ref`, Example-IDs und
  -`functions`, Server-Transport/Befehl/URL/Env-Keys, `minGatewayVersion`) sowie
  einen englischen `changelog`-Eintrag (beginnt mit der Version, neueste oben).
- Danach `node scripts/build-registry-index.mjs` ausfuehren; Paritaets- und
  Changelog-Pruefungen bleiben gruen.
- EN-Texte ohne Umlaute und ohne Dezimalkomma (Dezimalpunkt, englische
  Einheiten); `now.weekday`/`now.date` sind deutsch formatiert und werden in
  EN-Templates nicht genutzt; SSML bleibt aus; technische IDs wie
  `open-meteo-wetter`/`aufgabenliste`/`strompreis` bleiben gleich.
- Paket-READMEs unter `packages/en/**` sind englisch.

## Registry-Kanaele (stabil / pkg-next)

Das Gateway liest immer **einen** Kanal: `PACKAGES_REGISTRY_URL` + `/<lang>`
(Default: `main`). Ein Kanal ist kein Zusammenfuehren — zeigt die Variable auf
einen Branch, kommen die Pakete genau dieses Branches.

- **`main`** = stabiler, kuratierter Katalog. Den liest die Produktion.
- **`pkg-next`** = Prae-Release-Kanal. Enthaelt `main` plus alles, was noch
  nicht uebernommen ist (eigene Arbeit und Community-Vorschlaege). Pull
  Requests fuer Pakete zielen auf diesen Branch. Er enthaelt **nur** Commits
  unter `packages/**`.
- **Testen**: `PACKAGES_REGISTRY_URL=https://raw.githubusercontent.com/dezihh/SmartPilot/pkg-next/packages`
  setzen und den Container neu erstellen, dann im Admin „Aktualisieren“. Bis
  zu 5 Minuten nach einem Push kann die CDN-Kopie noch alt sein.
- **Version**: Beim Iterieren auf `pkg-next` bleibt die Manifest-Version
  stehen — die Installation ist ein Upsert, „Aktualisieren“ genuegt. Erst bei
  der Uebernahme `version` und `changelog` einmal heben.
- **Nach `main` uebernehmen**: `pkg-next` per Pull Request nach `main` mergen
  (ohne Squash), danach `main` zurueck nach `pkg-next`. Reiner Datei-Merge,
  kein Build, kein Tag, kein Release. Nur wenn ein Paket eine neue
  Laufzeit-Abhaengigkeit braucht (z. B. ein neues stdio-Binary im Container),
  ist ein Gateway-Update noetig. Dabei `minGatewayVersion` im Manifest setzen.

## Manifest-Felder

| Feld | Pflicht | Zweck |
| --- | --- | --- |
| `id`, `version` | ja | eindeutige Id, semver `x.y.z` |
| `name`, `summary`, `description` | ja | Anzeige und Kurzbeschreibung |
| `author`, `license`, `homepage` | empfohlen | Herkunft und Lizenz (Vertrauensmodell) |
| `language` | optional | Sprachkuerzel (`de`/`en`), Default `de`; alle ausgelieferten Manifeste setzen es passend zum Kanal; gespeichert im Snapshot und als `installed[].language` gemeldet |
| `category` | optional | `driver` (MCP-Treiber), `function` (Funktionen/Vorgänge) oder `mixed`; fehlt der Wert, wird er aus den Artefakten abgeleitet |
| `rules` | optional | Regel-Vorgaben der Vorlage (`write`, `confirm`, `ssml`, `askWhenUnsure`, `index`, `internet`, `shell`, `modes`); fehlende Felder → sichere Defaults |
| `ruleDefaults` | optional | Voreinstellung für neue Fähigkeiten innerhalb des `rules`-Rahmens (z. B. `{ "write": false }` oder `{ "modes": ["deterministic"] }` bei erlaubtem `write: true` bzw. allen drei Modi); Fehlendes erbt `rules`, Anheben über `rules` hinaus wird abgelehnt; bestehende Fähigkeiten bleiben unverändert |
| `uses` | optional | Treiber-Abhängigkeiten einer Vorlage: `[{ driver, tools?, indexes? }]`; validiert, ergänzt den Live-Scan (siehe unten) |
| `examples` | optional | Vorgabe-Beispiele einer Vorlage (nur beim Anlegen, max. 10): `id` (`[a-z0-9_-]{1,40}`, eindeutig), `label` (max. 60), `description` (max. 200), `title` (max. 60), `params` (Key → String, kein Secret/`password`, `command`/`url` validiert), `rules` (muss zu `template.rules` passen), `functions` (nicht leere Teilmenge der Funktionsnamen); unbekannte Felder und `${` in Beispiel-Strings (außer `functions`) werden abgelehnt; Beispiele setzen nie LAN-Freigabe oder Ack; `examples` wird nie in den Fähigkeits-Snapshot übernommen |
| `requires`, `setupDocs` | optional | benoetigte Gegenseite / Einrichtungshinweise |
| `minGatewayVersion` | optional | getestete Gateway-Mindestversion (wird **erzwungen**; steht im Registry-Index, damit die Paketliste zu alte Gateways vorab markieren kann). Die neuen Schemafelder `llm_system_prompt`, `llm_tools`, `showWhenMode: "llm"` und `mode_from_rules` mit `llm` setzen mindestens `0.19.0` voraus; die sechs funktionsbasierten Vorlagen verlangen auf diesem Branch `0.19.0` (`gateway/package.json` bleibt `0.19.0`). **Release-Checkliste 0.20.0:** Beim Gateway-Release 0.20.0 (MINOR) vor der Paketveröffentlichung `minGatewayVersion` dieser sechs Vorlagen in DE+EN auf `0.20.0` heben und `node scripts/build-registry-index.mjs` ausführen; 0.19.0-Gateways kennen die neuen `llm`-Modusfelder noch nicht und lehnen solche Manifeste ab |
| `logo` | optional | Paket-Logo als Data-URI (`data:image/svg+xml;base64,…` oder `data:image/png;base64,…`), max. 16.384 Zeichen; wird fuer den Index aus `logo.svg`/`logo.png` erzeugt |
| `changelog` | empfohlen | Versionshistorie und Upgrade-Hinweise |
| `guide` | optional | Rezept-Leitlinien für die spätere KI (Entscheidungen, Fragen, Standardannahmen, Sicherheits-/Nutzungshinweise), String mit max. 4000 Zeichen; **nur UI-Anzeige**, fließt nicht in Agent-Prompt oder Inventory ein |
| `params` | optional | Eingabefelder (Werte ersetzen `${key}` im Manifest) |
| `servers` / `functions` / `indexes` / `actions` | optional | die anzulegenden Artefakte; `servers` nur bei Treibern (ohne `servers` = Vorlage) |
| `httpConnections` | optional | benannte HTTP-Verbindungen (Base-URL, Header, LAN-Freigabe) |
| `allowTools` | optional | Agent-Tool-Allowlist (wird vereinigt) |
| `dangerousItems` | optional | explizite Gefahrenhinweise (String-Array, z. B. destruktive MCP-Tools); gelten wie `shell()`/stdio als gefaehrlich (Treiber-Install/Update und Faehigkeits-Anlage verlangen `dangerousAck`, Vorlagen-Install zeigt nur einen Hinweis) |

`servers`/`functions` koennen `sideEffect: read|write` setzen (Default
`write`): schreibende Aufrufe verwerfen den Entity-Index-Cache des Agenten,
rein lesende (`read`) nicht.

## Artefakt-Felder (servers / functions / actions / indexes)

Die Oberfelder stehen oben; die darin enthaltenen Artefakte haben diese
Felder:

**`httpConnections[]`** — benannte HTTP-Verbindung:

| Feld | Pflicht | Bedeutung |
| --- | --- | --- |
| `name` | ja | Verbindungsname (`a-z`, `0-9`, `_`) |
| `baseUrl` | ja | http(s)-Basis-URL; darf `${param}` enthalten; ein `type: "url"`-Param darf nur hier als vollständiger Wert stehen (und diese Verbindung setzt im Manifest kein `allowPrivate`) |
| `headers` | optional | Header-Objekt; Secrets über `${param}` |
| `allowPrivate` | optional | LAN-Freigabe; gilt als gefährlich (Bestätigung bei Treiber-Install/Update und Fähigkeits-Anlage, bei Vorlagen nur Hinweis) |
| `timeoutMs` | optional | 100–60000 ms |
| `description`, `enabled` | optional | Anzeige/Deaktivierung |

**`servers[]`** — Eintrag in der MCP-Tool-Registry:

| Feld | Pflicht | Bedeutung |
| --- | --- | --- |
| `name` | ja | Anzeigename in der Tool-Registry |
| `transport` | ja | `http` oder `stdio` |
| `url` | bei `http` | Endpunkt, z. B. `http://<host>:<port>/mcp` |
| `command`, `args`, `env` | bei `stdio` | Befehl im Gateway-Container (z. B. `node_modules/.bin/mcp-searxng`), Argumente, Umgebungsvariablen |
| `auth_token` | nein | Bearer-Token (HTTP); `${key}` fuer Secrets |
| `headers` | nein | zusaetzliche HTTP-Header als Objekt (z. B. `{"X-Portainer-API-Key":"…"}`); Secrets per `${key}` |
| `healthTool` | nein | Werkzeugname fuer den Health-Check nach dem MCP-Handshake (z. B. `mqtt_snapshot`); ohne Angabe gilt nur der Handshake als Nachweis |
| `inventory_prompt` | nein | Kaskaden-/Regeltext fuer den Agenten |
| `sideEffect` | nein | `read`/`write` (Default `write`) |
| `enabled` | nein | Default `true` |

**`functions[]`** — Funktion (Jinja-Template):

| Feld | Pflicht | Bedeutung |
| --- | --- | --- |
| `name` | ja | `a-z`, `0-9`, `_` |
| `template` | ja | Jinja/Nunjucks; Bausteine siehe `doc/REFERENCE.md` |
| `description` | nein | Anzeigetext |
| `parameters` | nein | JSON-Schema fuer Agentenargumente |
| `budget` | nein | max. Aufrufe pro Frage |
| `inventory_prompt` | nein | Faehigkeitszeile im Agent-Katalog |
| `sideEffect` | nein | `read`/`write` (Default `write`) |

**`actions[]`** — Vorgang (Trigger → Antwortweg):

| Feld | Pflicht | Bedeutung |
| --- | --- | --- |
| `name` | ja | `a-z`, `0-9`, `_`, `-` |
| `mode` | ja | `deterministic`, `llm` oder `hybrid` |
| `trigger_phrases` | nein | String-Array der Auslöser; `["${triggers}"]` wird bei der Substitution aus dem gleichnamigen Parameter gefüllt und getrennt (siehe unten) |
| `fuzzy_threshold` | nein | 0–1 (Ähnlichkeitsschwelle) |
| `function_ref` | nein | Name einer Funktion (deterministisch/hybrid) |
| `function_args` | nein | feste Argumente (Objekt oder JSON-String) |
| `system_prompt` | nein | Prompt für `llm`/`hybrid` (bei `mode_from_rules` im LLM-Modus durch `llm_system_prompt` ersetzt) |
| `template` | nein | Inline-Jinja (deterministisch ohne `function_ref`) |
| `tools` | nein | erlaubte Tools (Array; `[]` = keine) |
| `side_effect` | nein | `read`/`write` (Default `write`) — deklarierte Wirkung |
| `confirm` | nein | `true` = vor dem Ausführen nachfragen (nur bei `write`) |
| `mode_from_rules` | nein | `true` = gewählter Modus (`llm` vor `hybrid` vor `deterministic` aus `rules.modes`) und `confirm` folgen den Fähigkeitsregeln; `trigger_phrases` werden an Komma/Zeilenumbruch getrennt, getrimmt, Leeres entfernt (nur Leeres = Fehler). Im LLM-Modus kommen `system_prompt`/`tools` aus `llm_system_prompt`/`llm_tools` (Fallback `fn_<function_ref>`). Nur mit `function_ref` und `mode` `deterministic`/`hybrid`/`llm` erlaubt; ohne Marker bleiben `mode`/`confirm` unverändert |
| `llm_system_prompt` | nein | eigener System-Prompt für den LLM-Modus (nur mit `mode_from_rules`; Platzhalter `${llm_prompt}` üblich) |
| `llm_tools` | nein | nicht-leere Tool-Liste für den LLM-Modus (nur mit `mode_from_rules`; z. B. `["fn_${cap}_run"]`); Pflicht, wenn die Vorlage `llm` in `rules.modes` erlaubt und `function_ref` fehlt |
| `tool_params` | nein | Objekt Tool → erlaubte Parameter-Keys (LLM-Modi; das Gateway blockt Extras) |
| `enabled` | nein | Default `true` |

**Platzhalter `${triggers}` in `trigger_phrases`:** Ein Vorgang mit
`trigger_phrases: ["${triggers}"]` bezieht seine Auslöser aus dem Parameter
`triggers` — unabhängig von `mode_from_rules` (also z. B. auch mit
`mode: "llm"`). Bei der Substitution (Vorschau, Anlegen, Ändern, Install)
wird der Wert an Komma, CR/LF oder LF getrennt, getrimmt, Leeres verworfen
und case-insensitiv dedupliziert (erste Schreibweise bleibt); mindestens eine
und höchstens 50 Phrasen sind erlaubt, nur Trennzeichen ergeben einen Fehler.
Feste Trigger-Arrays und gemischte Arrays bleiben unangetastet; beim
Template-Speichern mit `keep` bleibt `["${triggers}"]` roh stehen. Eine leere
Eingabe wird plattformbedingt durch den Default- bzw. Alt-Wert ersetzt.

**`indexes[]`** — Index-Quelle:

| Feld | Pflicht | Bedeutung |
| --- | --- | --- |
| `key` | ja | `''` = Standard-Index, sonst `a-z`, `0-9`, `_` |
| `config` | ja | Objekt mit mindestens `tool` (MCP-Toolname); optional `args`, `transform`, `ttlMs`, `aliases` … |

## Validierungsregeln

Das Gateway prueft das Manifest bei der Vorschau und beim Install und meldet
Verstoesse im Klartext:

- `id`: `a-z`, `0-9`, `_`, `-` (1–40 Zeichen); `version`: `x.y.z`.
- Funktionsname: `a-z`, `0-9`, `_` (1–60) — direkt als `fn_<name>` nutzbar.
- Action-Name: `a-z`, `0-9`, `_`, `-` (1–60); `mode` aus `deterministic`/`llm`/`hybrid`; `fuzzy_threshold` 0–1. `mode_from_rules` (boolean) ist nur mit `function_ref` und `mode` `deterministic`, `hybrid` oder `llm` erlaubt; `llm_system_prompt`/`llm_tools` nur mit `mode_from_rules`, `llm_tools` nicht leer; erlaubt eine Vorlage `llm`, braucht jede `mode_from_rules`-Aktion `llm_tools` oder `function_ref`.
- Index-Key: `a-z`, `0-9`, `_` (0–30); `config.tool` erforderlich.
- `allowTools`: Tool-Namen aus `a-z`, `0-9`, `_`, `*`.
- `dangerousItems`: Array aus nicht-leeren Hinweistexten (max. 300 Zeichen).
- Param-Key: `a-z`, `0-9`, `_` (1–40) mit `label`. `multiline` (boolean) nur bei `type` `text`/ohne `type`, nicht `secret`/`password`; `default` max. 2000 Zeichen. `showWhenMode` nur `"hybrid"` oder `"llm"` und nur mit `scope: "capability"`, nicht `secret`.
- `sideEffect`: nur `read` oder `write`.
- `language`: z. B. `de` oder `en`; `minGatewayVersion`: `x.y.z`.
- `logo`: nur `data:image/svg+xml;base64,…` oder `data:image/png;base64,…`,
  max. 16.384 Zeichen; externe URLs, relative Pfade, fremde MIME-Typen und
  Nicht-Strings werden abgelehnt.
- `guide`: optionaler String, max. 4000 Zeichen; falscher Typ oder zu lang
  wird abgelehnt.
- `rules`: optionales Objekt mit den oben genannten Schaltern (boolean) und
  `modes` als nicht-leerem Array aus `deterministic`, `llm`, `hybrid`; eine
  Fähigkeit speichert daraus einen gewählten Modus als Singleton; unbekannte
  Felder und falsche Typen werden abgelehnt.
- `uses`: nur bei Vorlagen (Manifeste mit `servers` dürfen es nicht führen);
  Array aus Objekten mit `driver` (Pflicht, `a-z0-9_-`), optional `tools`
  (Array aus Tool-Namen) und `indexes` (Array aus Index-Keys `a-z0-9_`, leer =
  Standard); unbekannte Felder und falsche Typen werden abgelehnt.
- `${cap}`: Platzhalter für den Fähigkeits-Slug in Vorlagen; Validierung mit
  Dummy `demo`. Treiber/Manifeste mit `servers` dürfen ihn nicht führen.
  Param-Key `cap` ist reserviert.
- `examples`: nur bei Vorlagen (Manifeste mit `servers` dürfen es nicht
  führen), Array mit höchstens 10 Einträgen; Felder und Regeln siehe
  Manifest-Felder. `${...}` ist in Beispiel-Strings verboten, außer in
  `functions`; keine eigenen Vorgänge, Verbindungen oder Indizes im Beispiel
  (sie folgen aus `functions`). Alte Gateways ignorieren das Feld.
- `type: "url"`: immer `scope: "capability"`, nie `secret`; `${key}` kommt
  genau einmal vor und zwar als vollständige `httpConnections[].baseUrl`;
  alles andere (Template, Header, zweite Verbindung, Präfix/Suffix) wird
  abgelehnt. Verbindung eines `url`-Parameters darf im Manifest kein
  `allowPrivate` setzen (die Laufzeit-Freigabe aus dem Formular setzt der
  Server im Fähigkeits-Snapshot). `validateUrlValue` gilt für `default`,
  Beispielwerte, Create und PATCH: `http`/`https`, Pfad erlaubt, max. 2000
  Zeichen; keine Zugangsdaten, Query, Fragment, Steuer-/Leerzeichen,
  Anführungszeichen oder `${`; sensible Hosts (Loopback, Link-Local/Metadaten,
  `0.0.0.0/8`, Broadcast) werden immer abgelehnt, auch mit LAN-Freigabe.

## Leitlinien (`guide`)

`guide` ist ein optionaler, mehrzeiliger Text für die spätere KI: welche
Entscheidungen und Rückfragen es gibt, welche Standardannahmen gelten und
welche Sicherheits-/Nutzungshinweise zu beachten sind. Die Rezept-Pakete
(`portainer`, `open-meteo-wetter`, `strompreis`,
`victoriametrics-telegraf`, `aufgabenliste`, `shell-command`,
`beispiel-home-assistant`, `beispiel-http`) füllen das Feld; Treiber können es
leer lassen.

Die Admin-UI zeigt `guide` im Detail-Dialog eines Treibers (installiert und
verfügbar) als standardmäßig eingeklappten Abschnitt **„Leitlinien /
Hinweise"** mit maskiertem Text an (Zeilen als Absätze, `- `-Einträge als
echte Liste). Bei Vorlagen erscheinen die Leitlinien
ebenfalls standardmäßig eingeklappt im Fähigkeiten-Dialog
(Anlegen/Bearbeiten der daraus erzeugten Fähigkeit), nicht im Paketdialog.
Das Feld ist **nur UI**: Es fließt weder in Agent-Prompt noch in Inventory
oder Tool-Beschreibungen ein (keine Prompt-Injection-Fläche). Alte Gateways
ignorieren unbekannte Manifest-Felder; deshalb ist kein `minGatewayVersion`
nötig. Das Registry-Index-Format bleibt unverändert — nach Textänderungen
ändert sich jedoch der Manifest-Hash (`sha256` im Index des jeweiligen
Sprachkanals, `packages/<lang>/index.json`), also
`node scripts/build-registry-index.mjs` ausführen.

## Pakete deaktivieren statt entfernen

Im Detail-Dialog eines installierten Pakets lässt sich ein Paket
**Deaktivieren** und mit einem Klick wieder **Aktivieren**:

- **Deaktivieren ist weich:** Die Konfiguration bleibt erhalten. Solange das
  Paket deaktiviert ist, sind seine Artefakte (MCP-Server, Funktionen,
  Vorgänge, HTTP-Verbindungen, Indizes) zentral gesperrt — sie fehlen in
  Router, Agent-Tools, Inventar, Hilfe und Index. Geteilte Items bleiben
  aktiv, solange ein anderes aktives Paket sie ebenfalls nutzt. Ein
  deaktivierter Trigger kann gegebenenfalls an den Agenten durchfallen.
- Vor dem Deaktivieren zeigt die UI eine Warnung mit den abhängigen Elementen
  (was gesperrt wird, was geteilt aktiv bleibt, welche eigenen Vorgänge
  Funktionen/Tools referenzieren) und den betroffenen Fähigkeiten inklusive
  Kategorie (warnen, bleibt nutzbar, Hinweis) und „was ändert sich". Die
  Bestätigung erfolgt ausdrücklich per Checkbox. Beim Deaktivieren wird bei
  betroffenen aktiven Fähigkeiten `attention` gesetzt; beim Entfernen bleibt es
  unverändert (Rückweg: Sicherung).
- **Entfernen ist hart:** Die Paket-Konfiguration und unveränderte Zeilen
  werden gelöscht; den Rückweg bildet die Sicherung (`Backup/Restore`).
- **Ältere Gateways:** Stände ohne Paket-Deaktivierung kennen das Feld
  `enabled` in Sicherungen nicht und stellen deaktivierte Pakete beim Restore
  als aktiv wieder her (Standard aktiv); dort nach dem Restore ggf. erneut
  deaktivieren.

## Logos und Marken

Die Paket-Logos liegen als Datei im Paketordner (`logo.svg` oder `logo.png`,
max. 12 KB) und werden von `scripts/build-registry-index.mjs` deterministisch
als Data-URI in `packages/<lang>/index.json` geschrieben. Das Manifest selbst
muss das Feld `logo` nicht tragen; alte Gateways ignorieren es, deshalb ist
kein `minGatewayVersion` noetig. `SOURCE.txt` nennt Quelle und Lizenz des
Logos. Die Grafiken zeigen Marken der jeweiligen Hersteller und belegen keine
Verbindung zu SmartPilot; die Markenrechte liegen beim Hersteller. Offline-
Import und Seed-Pakete ohne Logo liefern kein Feld — die UI faellt auf einen
Initialen-Fallback zurueck.

Ein Manifest laesst sich ohne Registry ueber den **Offline-Import** (Admin →
„Paketmanagement") vorab pruefen und installieren — der praktische Weg,
ein neues Paket lokal zu testen.

## Manifest und Vertrauen

Die Tabelle oben ist die Feld-Referenz. Warum man einem Paket vertrauen
kann, ergibt sich aus genau diesen Feldern — plus zwei UI-Mechanismen beim
Install:

- **Herkunft/Lizenz**: `author`, `homepage`, `license`.
- **Kompatibilitaet**: `minGatewayVersion` wird beim Installationsversuch
  geprueft; zu alte Gateways lehnen das Paket mit klarer Meldung ab.
- **Nachvollziehbarkeit**: `changelog` (Upgrade-Hinweise).
- **Sicherheit** (in der UI sichtbar):
  - `shell()`-Templates, **jeder `stdio`-Server** (startet einen Prozess im
    Gateway-Container), explizite `dangerousItems` (z. B. destruktive
    MCP-Tools) und `httpConnections.allowPrivate` (LAN-Freigabe) gelten als
    **gefaehrlich**. **Treiber** verlangen beim Install/Update eine
    ausdrueckliche Bestaetigung (`dangerousAck`) — unabhaengig vom Befehl.
    **Vorlagen** werden ohne Installations-Ack installiert (nur Hinweis in
    der UI); die ausdrueckliche Bestaetigung mit vollstaendiger
    Befehlsanzeige erfolgt beim Anlegen der Faehigkeit (`dangerous_ack`/400)
    und bei Befehls- oder Zieländerungen. Bei URL-Feldern (`type: "url"`)
    brauchen öffentliche Ziele keinen Ack; ein LAN-Ziel verlangt Haken und
    Ack, der Ack-Text nennt die URL, und `dangerSignature` enthält die
    `baseUrl` (neues Ack bei Zieländerung). Sensible Hosts
    (Loopback/Metadaten) werden immer abgelehnt.
  - `http()`-Templates werden als Info ausgewiesen (externe Aufrufe).
  - MCP-Werkzeuge mit URL-Abruf (z. B. `web_url_read` in `searxng` 1.0.5 und
    `brave-search` 1.1.5) laufen als Teil einer stdio-Brücke **nicht** über
    den Gateway-`http()`-SSRF-Schutz: die Brücke ruft URLs aus LLM-/
    Nutzerkontext direkt im Gateway-Container ab. Risiken und Abhilfen
    (`allowTools` entfernen, Container-Egress beschränken, Paket weglassen)
    gehören in die Paket-README.
  - Antworten von freien URL-Abfragen (z. B. `${cap}_abruf` in
    `beispiel-http`) sind Fremdinhalt an das LLM (Prompt-Injection-
    Restrisiko); sie werden als Text übergeben und im `inventory_prompt` als
    Daten gekennzeichnet.
  - Pakete ohne `shell()`/`http()`/`stdio`/`dangerousItems` gelten als nur
    lesend/unkritisch.
- **Updates**: „Neu installieren" ist ein Upsert. Lokal geaenderte Zeilen
  werden erkannt und pro Element zum Entscheiden angezeigt
  („Paket-Version uebernehmen" / „lokale Aenderung behalten" / abbrechen).
  Die Vorschau zeigt auch, welche Items das neue Manifest nicht mehr enthaelt
  (`removed`) und ob ein lokal geloeschtes Item wiederhergestellt wird
  (`restored`). Beim Update werden verwaiste Items entfernt, wenn sie
  unveraendert sind; lokal geaenderte bleiben ebenso erhalten wie Items, die
  andere Pakete noch nutzen (Allowlist, Funktionsreferenzen, HTTP-Verbindungen).
  Ein Update kann per `expectedVersion` an die bestaetigte Ausgangsversion
  gebunden werden (Abweichung -> HTTP 409).

## Eigene Pakete beitragen

Neue Pakete folgen demselben Muster wie die bestehenden — am besten vor dem
eigenen Paket eines davon nebenbei lesen: `strompreis` als schlankes Beispiel
(Funktion ohne Parameter), `home-assistant` als vollständigstes
(Server + Index + Allowlist).

- **Generisch halten, Beispiele erlauben**: Installations-spezifische Werte
  (Hosts, Tokens, Pfade) gehoeren in Parameter (`params` + `${key}`). Wo
  die Funktion aber Beispielwerte braucht, um ueberhaupt zu laufen (etwa
  eine Referenz-Region), duerfen sie drinstehen — dann
  aber klar als Beispiel markiert („bitte anpassen!") und mit
  Anpasshinweis in der Paket-README.
- **Vorlagen-Rahmen nutzen**: Für Vorlagen `examples` mit sinnvollen
  Vorgaben pflegen (Titel, Parameter, Regeln, Funktionsauswahl); freie
  URL-Felder nur als `type: "url"` über `httpConnections[].baseUrl`, nie als
  Literal im Template-Code.
- **README-Struktur**: „Was es braucht (Gegenseite)“ → „Parameter beim
  Install“ → „Nach der Installation“ (mit Pruefschritt). Englische
  Paket-READMEs: „What it needs (other side)“ → „Parameters on install“ →
  „After installation“.
- **Meta pflegen**: `author`, `license`, `changelog`; bei Shell- oder
  HTTP-Nutzung ist das ohnehin Teil des Vertrauensmodells. Optional ein
  Paket-Logo (`logo.svg`/`logo.png` + `SOURCE.txt`) mitliefern.

Beitrag per Issue oder Pull Request gegen `packages/de/<id>/` — inklusive
Eintrag in `packages/de/index.json`. Funktionale Aenderungen an einem
deutschen Paket immer mit EN-Port in `packages/en/<id>/` und Eintrag in
`packages/en/index.json` einreichen (siehe „Sprachparitaet und
Uebersetzungspflicht“; englische Referenz:
[packages/README.en.md](README.en.md)).

Signaturen oder eine gesonderte, geprüfte Registry sind als spaeterer
Ausbau vorgesehen.
