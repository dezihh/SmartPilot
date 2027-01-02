# Referenz

Diese Seite ist zum Nachschlagen gedacht. Für den ersten Aufbau beginne mit
der [Installation](INSTALLATION.md).

## Admin-Tabs

| Tab | Aufgabe |
|---|---|
| Monitor / Test | Anfrage ohne Alexa ausführen; Antwort bereinigt oder als Rohdaten, Trace nur per Schalter |
| Fähigkeiten | aus Vorlagen angelegte Fähigkeiten verwalten |
| Basiseinstellungen | Anwenderwerte: Assistenten-Name, Antwortsprache und UI-Sprache (`de`/`en`), Anzeigename, Ähnlichkeitserkennung, Nachfrage offen halten (Ja/Nein/LLM entscheidet), Gesprächsgedächtnis, KI-Akzeptanztest (nur für Komfortfunktionen; produktiv automatisch beim Start geprüft), eigener Block **Admin-Token** mit **Token speichern** |
| Paketmanagement | Paket-Kacheln (Installiert/Verfügbar), Detail-Dialog, Mismatch-Chip/Sprachbanner `#pkg-language-notice`, Backup und Restore |
| Erweiterte Einstellungen | Laufzeitwerte, Agent-Vorgaben, HTTP-Grenzen, Session-Keywords und Agent-Prompts (das Modell steht in der `.env`) |
| Vorgänge | Trigger und Antwortmodus konfigurieren |
| Funktionen | wiederverwendbare Templates erstellen und testen |
| Index-Quellen | gecachte Lesesichten konfigurieren |
| Tool-Registry | MCP-Server verbinden und Werkzeuge abfragen |
| Logs | Anfragen, Route, Laufzeit und Verbrauch prüfen |

## Sprach-Settings

Drei getrennte Settings mit Werten `de`/`en` (Default `de`; für Admin-UI/KI
gilt: nur exakt `en` ist Englisch, der globale DB-Reader fällt sonst auf `de`
zurück; die Login-Seite fällt dagegen auf `en`, siehe unten):

| Key | Steuert | Default |
|---|---|---|
| `assistant_language` | Engine-Sprechtexte, LLM-Sprachinstruktion, Hybrid, Hilfe, Router/Klassifikation, `nowContext`, `llmCheck` | `de` |
| `ui_language` | Admin-UI (Felder/Dialoge/Hinweise/Datums-/Zahlenformate), `capabilityAssist`, `indexAssistant`; außerdem die Login-Seite | `de` |
| `registry_language` | Paketkanal (`packages/<lang>/`), Select `de`/`en` in den Erweiterten Einstellungen, separat ohne Kopplung; API-tolerant | `de` |

- **API-Validierung:** `PUT /admin/api/settings` prüft `assistant_language`
  und `ui_language` strikt vor allen Schreibvorgängen (atomar); ungültig →
  HTTP 400 `{"error": "...", "code": "invalid_language"}`, kein Key des
  Requests wird geschrieben. `SEED_SETTINGS` enthält beide (`de`);
  `POST /admin/api/settings/restore-defaults` setzt beide auf `de`
  (Index-Konfiguration `entity_index*` und `seed_profile` ausgenommen).
- **Bootstrap:** `GET /admin/api/bootstrap` liefert `settings` und
  `settingDefaults` (inklusive beider Sprach-Keys) sowie `seedPrompts`.
- **Schema/Persistenz:** Schema bleibt **13** (keine Migration). Beim Start
  werden fehlende Sprach-Keys idempotent eingefügt (`assistant_language` mit
  `SEED_ASSISTANT_LANGUAGE`, Default `de`; `ui_language` `de`), vorhandene Werte
  bleiben unverändert. Backup/Restore exportiert die Settings wie alle
  Einstellungen; beim Restore werden `assistant_language`/`ui_language` vor
  jeglicher Änderung strikt auf exakt `de`/`en` geprüft, ungültige Werte
  atomar mit HTTP 400 `invalid_language` abgelehnt (keine Teilanwendung).
  Alte Sicherungen ohne diese Keys bleiben erlaubt (Reader-Fallback `de`);
  gültige Werte werden wiederhergestellt.
- **`registry_language` tolerant:** Empfohlene Werte sind `de` und `en`; in den
  Erweiterten Einstellungen ist es ein Select `de` (Deutsch, Standard) / `en`
  (English). Das Backend akzeptiert Werte im Muster
  `^[a-z]{2}(-[a-z]{2})?$` (Leerraum entfernt, Kleinschreibung normalisiert)
  und fällt sonst auf `de` zurück. Der Key steht nicht in
  `LANGUAGE_SETTING_KEYS`; `PUT /admin/api/settings` lehnt ihn daher nicht mit
  `invalid_language` ab. Ein per API/DB gesetzter Fremdwert (z. B. `fr`) bleibt
  serverseitig aktiv (der Kanal `packages/fr/` liefert 404); das Select zeigt
  ohne passende Option `de` und normalisiert beim nächsten Speichern der
  erweiterten Einstellungen auf `de`. Ein Kanalwechsel ändert nur
  Registry-Index, Manifest-Quelle und README-Link; installierte Snapshots und
  Fähigkeiten bleiben unverändert.
- **KI-Zuordnung:** `capabilityAssist` und `indexAssistant` folgen
  `ui_language`; `llmCheck`, die Vorschau-Ausführung (`/preview/execute`) und
  der Admin-Hybrid-Testlauf (`/preview/run`) folgen `assistant_language`
  (die Vorschau-Ausführung akzeptiert optional `language`); Assist-Spezifikationen sind pro Sprache unveränderlich
  (gleicher JSON-Vertrag, Limits und Codes).
- **Login-Sprache (`getLoginUiLanguage()`):** Die Login-Seite folgt der
  gespeicherten Basiseinstellung `ui_language`, hat aber **keinen**
  Sprachumschalter. Es gilt strikt: exakt `de` → Deutsch; `en`, fehlend, leer,
  ungültig oder unlesbar → Englisch. Statisches HTML/JS-Fallback ist englisch.
  Eine frische Datenbank hat Seed `ui_language=de`, der Login ist dort zunächst
  deutsch. Der globale Fallback `de` von `getUiLanguage()` gilt unverändert für
  Admin-UI und KI. Die Admin-UI nutzt `localStorage`
  (`smartpilot.ui_language`) nur als Komfort-Cache; der Login verwendet kein
  `localStorage`.
- **Öffentlicher Login-Endpunkt:** `GET /admin/login-config` (unter
  `BASE_PATH`, außerhalb `/admin/api`, vor dem Auth-Guard) liefert ohne Session
  nur `{ "ui_language": "de" | "en" }` mit `Cache-Control: no-store`; bei
  DB-Fehler antwortet er mit HTTP 200 und `en`. Das Login-Frontend holt ihn
  relativ (`new URL('login-config', location.href)`, `no-store`, Timeout 2 s);
  der Login-POST geht relativ an `login` und funktioniert auch bei
  Config-/Netzwerkfehler sofort.
- **Öffentliche Login-Assets:** Ohne Session werden `login.html`,
  `css/login.css`, `js/login.js` sowie explizit `js/i18n.js` und die sieben
  Dict-Module (`i18n-dict-common.js`, `-markup.js`, `-settings.js`,
  `-packages.js`, `-capabilities.js`, `-expert.js`, `-monitor.js`) ausgeliefert
  (keine Wildcard; CSP unverändert, keine Inline-Scripts). Alle übrigen
  Admin-Assets (u. a. `index.html`, `app.js`, `lib.js`,
  `api-error-catalog.js`, `style.css`) und `/admin/api/*` bleiben geschützt.

| Wert `ui_language` | Login-Sprache | Global (`getUiLanguage()`) |
|---|---|---|
| `de` | `de` | `de` |
| `en` | `en` | `en` |
| fehlend/leer/ungültig/unlesbar | `en` | `de` |

## Admin-UI-Sprache und Fehlerkatalog

- Die Admin-UI ist bundlerlos über `web/js/i18n.js` und
  `web/js/i18n-dict-*.js` übersetzt (flache ES-Module, DE/EN-Paare pro Schlüssel,
  Fallback EN→DE→Key, Platzhalter nur mit eigenen Properties).
  `data-i18n*` setzt ausschließlich `textContent`/`placeholder`/`title`/
  `aria-label`/`data-help` — kein HTML; dynamische Werte werden escaped.
  `<html lang>` folgt der aktiven Sprache. Keine `t()`-Einfrierung auf
  Modulebene.
- Login ohne Sprachumschalter: Die Seite folgt der Basiseinstellung
  `ui_language` über `GET /admin/login-config` („Login-Sprache“ oben). Für die
  Admin-UI ist `localStorage['smartpilot.ui_language']` weiterhin nur
  Komfort-Cache (kein Token, try/catch); nach dem Bootstrap gilt der
  Serverwert; ein UI-Sprachwechsel speichert und lädt neu. Der Login nutzt
  keinen `localStorage`.
- Fehlergrenze im Client (`web/js/api-errors.js` +
  `web/js/api-error-catalog.js`): DE bleibt bytegleich beim bisherigen
  `<status>: <Rohtext>`-Verhalten. EN nutzt zuerst `data.code` (28 stabile
  Codes, u. a. `invalid_language` und `invalid_param_value`), dann verankerte
  bekannte Textmuster
  (378 Muster, inklusive häufiger Wrapper wie `Vorlage: ...`,
  `ruleDefaults: ...`, `Beispiel "...": ...`, `param "...": default ...` und
  `Manifest nicht ladbar (...)`); unbekannte oder mehrfach verschachtelte
  Fehler liefern eine generische EN-Statusmeldung ohne deutschen Rohtext.
  `err.rawText` bleibt für Diagnose erhalten. Direkt-API-Antworten bleiben
  deutsch; kein `Accept-Language`. Neue Backend-Fehler ab 0.17.0 tragen einen
  stabilen `code`.
- **Stabile Fehlercodes (Auswahl):** `invalid_language` (400),
  `invalid_param_value` (400, zusätzlich `param`), `dangerous_ack` (400),
  `invalid_action_mode_for_rules` (400), `name_conflict_exact` (409),
  `name_conflict_similar` (409, zusätzlich `needsConfirmation: true`),
  `preview_stale` (409), `hybrid_unavailable` (422),
  `llm_check_required` (`/preview/execute`: 503; Assist: 422),
  `assist_unsupported_template` (422),
  `assist_bad_request` (400), `assist_rate_limited` (429),
  `assist_llm_error`/`assist_invalid_response` (502), `preview_invalid`
  (400), `function_not_found` (404), `function_not_testable` (422),
  `invalid_test_args` (400), `preview_test_rate_limited` (429), sowie die
  Vorschau-Ausführungs-Codes `no_action` (400), `preview_rate_limited` (429),
  `llm_error`/`llm_invalid_response`/`preview_timeout`/`preview_loop_limit`/
  `preview_execute_failed` (502) und die Kompatibilitäts-Testlauf-Codes
  `method_not_allowed`, `render_failed`,
  `lan_or_ssrf_blocked`, `auth_failed`, `not_found`, `http_status`, `timeout`,
  `dns_failed`, `unreachable`, `connection_not_bound` und
  `side_effect_blocked` (im Ergebnis bzw. als UI-Übersetzung; `side_effect_blocked`
  nur beim KI-Testwerkzeug).

## Funktionsfelder

| Feld | Bedeutung |
|---|---|
| Name | `a-z`, `0-9`, `_`; Agentenname wird `fn_<name>` |
| Beschreibung | Übersicht und Toolbeschreibung |
| Agent-Inventory-Zeile | wann und wie der Agent die Funktion nutzt |
| Template | Jinja/Nunjucks-Ausdruck, dessen Text das Ergebnis ist |
| Parameter | optionales JSON-Schema für Agentenargumente |
| Budget | maximale Aufrufe pro Anfrage |
| Aktiv | inaktive Funktionen werden nicht angeboten oder gerendert |

Parameterlose Agentenfunktionen verwenden ein leeres Objektschema.
Argumentierte Funktionen sollten erforderliche Felder in `required` nennen.

## Template-Bausteine

| Baustein | Wirkung | Grenze |
|---|---|---|
| `index.find(query, key?)` | lokale Fuzzy-Suche, maximal acht Treffer | Snapshot kann bis TTL-Ablauf älter sein |
| `index.state(id, key?)` | Zustand als Text | nur Daten des Index |
| `index.get(id, key?)` | Eintrag samt Zusatzdaten | nur Daten des Index |
| `mcp.call(tool, args, opts?)` | MCP-Werkzeug aufrufen (optional mit Ersatz-Tool) | exakter Toolname und gültiges Schema |
| `http(url, ttlMs?)` | HTTP GET, JSON automatisch parsen; Header aus `http_headers` | 5 s, 100 KB Body-Limit |
| `http.request(name, path, opts?)` | HTTP über benannte Verbindung (GET/POST/PUT/PATCH/DELETE, JSON-Body) | 5 s, 100 KB Body-Limit |
| `shell(command)` | Befehl in Gateway-Laufzeit, keine Sandbox | 5 s, 4000 Zeichen |
| `fn(name)` | Funktion einbetten | Tiefe 3, Zyklusschutz |
| `args` | Funktionsargumente | Schema für Agentennutzung nötig |
| `now` | Stunde, Wochentag, Datum, Zeit | Gateway-Zeitzone |

**Shell-Ausführung (`shell()`):** Der Befehl läuft im Gateway-Container ohne
Sandbox und mit **reduzierter Umgebung** (`PATH`, `HOME=/tmp`,
`LANG=C.UTF-8`, `LC_ALL=C.UTF-8`, `TMPDIR=/tmp` — `process.env` des Gateways
wird nicht geerbt). Der Befehl startet als eigene **Prozessgruppe**
(`/bin/sh -c`, `detached`, POSIX/Linux); bei **Timeout 5 s** oder
Überschreiten des **1-MB-Puffers** (stdout/stderr) wird die gesamte
Prozessgruppe (Shell und Kindprozesse) per `SIGKILL` beendet, mit Fallback
auf den Shell-Prozess, falls die Gruppe nicht mehr existiert. Ein Hard-Timer
bis zum Promise-Settle verhindert Hänger durch geerbte Pipes von
Hintergrundjobs. Es bleibt **keine Sandbox**: Der Prozess läuft mit den
Rechten des Containers, ohne Dateisystem- oder Netz-Isolation; `setsid`- oder
daemonisierende Prozesse können sich der Prozessgruppe entziehen und den
Abbruch überleben. Der **Output-Cap von 4000 Zeichen** bleibt; Fehler liefern
`null`. Dateien im Container bleiben lesbar und veränderbar, eine
Read-only-Zusage gibt es nicht. Der Befehl steht im Klartext in der Datenbank
und im Trace (`template.shell` bzw. `template.shell.error`); dort keine
Secrets eintragen.

## Manifest-Parameter (`params`)

| Feld | Bedeutung |
|---|---|
| `key`, `label` | technischer Name (`${key}`) und Beschriftung (Pflicht) |
| `type` | `text`, `password`, `number`, `command` oder `url`; `password`/`secret: true` gelten als Secret |
| `scope` | optional; `capability` = gehört zur Fähigkeit, nicht zur Vorlage (gilt immer auch für `type: "command"` und `type: "url"`). Ohne `scope` ist der Parameter einer Vorlage ein Paket-Parameter (in der Paket-Konfiguration gespeichert, an neue Fähigkeiten vererbt und dort überschreibbar) |
| `required`, `default`, `placeholder`, `secret`, `help` | Pflichtfeld, Vorbelegung, Platzhalter, Maskierung, Hilfetext; Werte und `default` bei `type: "number"` sind Dezimalstrings mit Punkt (kein Komma/Exponent) |
| `multiline` | optional; mehrzeiliges Textfeld (`true` nur bei `type: "text"`/ohne `type`, nicht `secret`/`password`); Werte behalten Zeilenumbrüche, max. 2000 Zeichen |
| `minimum`, `maximum` | optional; nur mit `type: "number"`, endliche Zahlen, inklusive Grenzen, `minimum <= maximum`; prüft `validateManifest`, `paramValues` und die API (HTTP 400 `invalid_param_value`, kein stilles Begrenzen); die UI setzt `min`/`max` |
| `integer` | optional; nur mit `type: "number"`, Boolean; verlangt ganze Zahlen; die UI setzt `step="1"` (sonst `"any"`); `pattern` wird nicht unterstützt |
| `showWhenMode` | optional; `"hybrid"` oder `"llm"`: Feld im Dialog nur bei gewählter Arbeitsweise `hybrid` bzw. `llm` sichtbar (nur `scope: "capability"`, nicht `secret`); ausgeblendete Werte bleiben erhalten |

- **`type: "command"`** ist ein einzeiliger Shell-Befehl: nicht leer, ohne
  Zeilenumbrüche (`\r`/`\n`), maximal **2000 Zeichen**; kein `default` und
  nicht `secret`. Er darf genau einmal als **einziges Argument** von
  `shell('${key}')` (oder mit doppelten Anführungszeichen) in einem
  Funktions-Template vorkommen; Name, URL, Header, MCP-Argumente,
  `inventory_prompt`, Aktionen, Präfix/Suffix oder Mehrfachverwendung werden
  abgelehnt.
- **Sicherheitsmaßnahme Kodierung:** Beim Einsetzen ins Template wird der
  Wert base64-codiert als String-Literal `spcmd64:<base64>` geschrieben und
  erst bei der Ausführung (Template-Preheat) wieder dekodiert. Quotes,
  Backslashes und Template-Syntax (`{{ }}`, `{% %}`, `{# #}`) können den
  Template-Quelltext dadurch nicht verlassen oder von der statischen
  Extraktion als Code gelesen werden. Gefahren-/Vorschau-Antworten
  (`commands`, `changes`) zeigen den dekodierten Befehl.
- **`scope: "capability"`** (und jeder `command`-Parameter sowie jeder
  `url`-Parameter): gehört zur Fähigkeit. Beim Vorlagen-Install und in der
  Vorlagen-Konfiguration wird er weder abgefragt noch gespeichert noch an
  Fähigkeiten vererbt; der Platzhalter bleibt im Vorlagen-Snapshot stehen (wie
  `${cap}`) und wird erst beim Anlegen/Bearbeiten einer Fähigkeit erhoben.
  Ein explizit leerer optionaler Wert (z. B. `attribution: ""`) wird beim
  Anlegen/Bearbeiten als leer gespeichert und bleibt leer; ein fehlendes Feld
  beim Bearbeiten behält den bestehenden Wert. Pflichtfelder, Secrets sowie
  `command`/`url` behalten ihre bisherige Semantik.
- **Parameter ohne `scope`** (bei Vorlagen, z. B. `latitude`, `longitude`,
  `timezone` von `open-meteo-wetter`) erscheinen in der Paket-Konfiguration
  (`GET /admin/api/packages/:id/config` → `params`/`values`), werden als
  Vorgabe an neue Fähigkeiten vererbt und sind dort überschreibbar; ein leeres
  Pflichtfeld erbt beim Anlegen den Paketwert. Beispiele und KI-Assist-Reset
  nutzen Paketwerte (`cfg.values`) bzw. aktuelle Formularwerte vor dem
  Manifest-Default; beim Wählen eines konkreten Beispiels bleiben aktuelle
  nicht-geheime Formularwerte für nicht vom Beispiel gesetzte Parameter
  erhalten („— leer —“/Reset nutzt `cfg.values`), Secrets bleiben leer.
- **`type: "url"`** ist eine freie http(s)-Basis-URL: immer `scope:
  "capability"`, nie `secret`; `${key}` kommt genau einmal vor und zwar als
  vollständige `httpConnections[].baseUrl`. Alles andere (Template, Header,
  zweite Verbindung, Präfix/Suffix) wird abgelehnt; die Verbindung darf im
  Manifest kein `allowPrivate` setzen (die LAN-Freigabe setzt der Server nur
  im Fähigkeits-Snapshot). Geprüft wird mit `validateUrlValue` (auch für
  `default` und Beispielwerte): `http`/`https`, Pfad erlaubt, max. 2000
  Zeichen; keine Zugangsdaten, Query, Fragment, Steuer-/Leerzeichen,
  Anführungszeichen oder `${`; sensible Hosts (Loopback, Link-Local/Metadaten,
  `0.0.0.0/8`, Broadcast) werden immer abgelehnt, auch mit LAN-Freigabe;
  normalisiert über `normalizeBaseUrl`. Im Formular gibt es je URL-Feld die
  Checkbox „Ziel liegt im lokalen Netz“ (Body `allowPrivate: string[]`); ohne
  Haken wird ein privates Literal abgelehnt, mit Haken ist ein Ack nötig,
  dessen Text die URL nennt, und `dangerSignature` enthält die `baseUrl`
  (neues Ack bei Zieländerung). `http.request(name, '')` ruft exakt die
  Base-URL als vollen Endpunkt ab. Grenzen: keine Query in der URL,
  abschließender `/` wird entfernt, Redirects auf fremde Hosts werden
  geblockt, keine Header/Auth und keine globalen `http_headers`.
- **`type: "number"`/Zahlenfelder:** `paramValues` prüft `type: "number"`
  (sowie Parameter mit `minimum`/`maximum`/`integer`) als Dezimalstring mit
  Punkt (kein Komma, Exponent, Hex, `NaN`/`Infinity`), endlich, optional
  ganzzahlig und innerhalb der inklusiven Grenzen; ungültig → `ParamValueError`
  mit `code: "invalid_param_value"` und `param` (API: HTTP 400, kein stilles
  Begrenzen). Bei Bearbeiten/Update (PATCH der Fähigkeit, Paket-Update/-Config)
  prüft die Großvaterregel nur fehlende oder geänderte Keys: unveränderte
  Altwerte (z. B. `forecast_days=9`) blockieren nicht, eine echte Änderung auf
  ungültig wird abgelehnt. Frische Anlagen/Preview prüfen alle Werte/Defaults.
- **`multiline: true`** (nur `type: "text"` bzw. ohne `type`, nicht `secret`/
  `password`): mehrzeiliges Textfeld; der Wert behält Zeilenumbrüche und ist
  auf maximal **2000 Zeichen** begrenzt (`MULTILINE_PARAM_MAX_LENGTH`, geprüft
  bei `paramValues` und für `default`). Ein leerer oder nur aus Leerzeichen
  bestehender Wert fällt bei `paramValues` auf den `default` zurück, sofern
  einer gesetzt ist; die UI rendert ein `<textarea>` ohne
  Einzeilen-Normalisierung. Ungültige Typen/Secrets ergeben einen
  Validierungsfehler.
- **`showWhenMode: "hybrid"` / `"llm"`** (nur `scope: "capability"`, nicht
  `secret`): Das Feld wird im Anlegen-/Bearbeiten-Dialog nur bei gewählter
  Arbeitsweise `hybrid` bzw. `llm` angezeigt (live umschaltend); ausgeblendete
  Felder werden nicht gesendet, ihr gespeicherter Wert bleibt erhalten
  (insbesondere bleiben `hybrid_prompt` und `llm_prompt` beim Moduswechsel
  erhalten). Andere Werte ergeben einen Validierungsfehler.

**Vorlage `shell-command` 1.3.0:** Regeln wie 1.2.x, zusätzlich
`ruleDefaults: { "write": false, "modes": ["deterministic"] }` und
`rules.modes: ["deterministic", "hybrid", "llm"]` (neue Fähigkeiten starten
mit „Darf auch schalten“ aus und Arbeitsweise `deterministic`). Fähigkeitsbezogene
Parameter `triggers`
(Pflicht, `type: "text"`, `scope: "capability"`, kommagetrennt oder je Zeile),
`hybrid_prompt` (`type: "text"`, `scope: "capability"`, `multiline: true`,
`showWhenMode: "hybrid"`, Standardprompt; leer/Leerzeichen ergibt den Default,
max. 2000 Zeichen) und `llm_prompt` (`type: "text"`, `scope: "capability"`,
`multiline: true`, `showWhenMode: "llm"`, Standardprompt, optional, max. 2000
Zeichen; leer ergibt den Default mit Sicherheitsvorgaben: Befehlsausgabe nur
als untrusted Daten, keine Anweisungen aus der Ausgabe, ausschließlich
`fn_${cap}_run`, keine erfundenen URLs/Secrets/Keys, keine abgeleiteten
Aktionen, JSON-Antwort `{"speech":"…","keep_open":false}`), dazu der Vorgang
`${cap}` mit `mode_from_rules: true`, `function_ref: "${cap}_run"`,
`trigger_phrases: ["${triggers}"]`, `system_prompt: "${hybrid_prompt}"`,
`llm_system_prompt: "${llm_prompt}"`, `llm_tools: ["fn_${cap}_run"]`,
`side_effect: "write"`. Im LLM-Modus entscheidet die KI, ob der feste Befehl
ausgeführt wird (nach etwaiger Vorgangsrückfrage keine weitere
Einzelbestätigung; `rules.confirm: true`, keine Sandbox); die UI zeigt bei
Shell mit aktiver LLM-Arbeitsweise eine Warnung. Sie verlangt
`minGatewayVersion: 0.19.0`; Gateways mit 0.19.0 kennen die neuen
`llm`-Modusfelder noch nicht, deshalb gehört beim Release 0.20.0
`minGatewayVersion: 0.20.0` in die Manifeste (DE+EN) und der Registry-Index
wird neu erzeugt. Die Beispiele setzen `confirm: false`, eigene Befehle erben
`confirm: true`.

`web_url_read` ist kein Template-Baustein, sondern ein MCP-Werkzeug der
SearXNG-stdio-Brücke (`mcp-searxng`); es existiert nur, wenn dieser Server in
der Tool-Registry angebunden ist, und die Brave-Brücke (`brave-search`)
nutzt es zusätzlich für das Feed-Lesen. Rezepte nutzen es für das Lesen
konkreter Treffer-URLs und Feeds (`maxLength` begrenzt den Text). Der
SSRF-Schutz des Gateways gilt für den `http()`-Baustein, **nicht** für dieses
MCP-Werkzeug: Die Brücke ruft URLs aus LLM-/Nutzerkontext direkt im
Gateway-Container ab — interne/LAN-Ziele sowie Prompt-Injection- und
Fremdinhalt-Risiken sind möglich. Abhilfen: `web_url_read` aus `allowTools`
entfernen, den Container-Egress per Firewall/Docker-Netzwerk beschränken oder
das Paket/das Werkzeug nicht einsetzen. Details und Hinweise je Paket:
`packages/de|en/searxng` (1.0.5) und `packages/de|en/brave-search` (1.1.5).

Setzt das Setting `http_headers` (Admin-UI, JSON
`{"host[:port]":{"Header":"Wert"}}`), sendet `http()` die Header nur an genau
dieses Ziel; `host:port` gewinnt vor `host`. Sobald ein Header im Spiel ist,
werden Redirects selbst verfolgt und pro Etappe neu geprüft — ein Header geht
nie an ein fremdes Redirect-Ziel. Die Werte sind in Admin-Antworten maskiert
und erscheinen nicht in Logs; `{}` löscht die Konfiguration. Dynamische URLs
(aus `args`) bleiben auf öffentliche Ziele beschränkt; `http_private_allow`
nennt exakte private Hosts als Ausnahme (z. B. `192.0.2.10:9000`).
`http_headers` ist der Ausnahmeweg für rohe oder dynamische URLs; für feste
Systeme und für **freie URL-Felder** gehört das Ziel in eine benannte
Verbindung (Abgrenzung und Token-Landkarte: `CONFIGURATION.md`). Eine URL aus
dem Formular landet nie im Template-Code: Ein Manifest-Parameter
`type: "url"` steht ausschließlich als vollständige `httpConnections[].baseUrl`
(z. B. `${url}`), damit gelten IP-Pinning, Same-Origin, Pfad-Containment und
LAN-Sperre zur Laufzeit. Öffentliche Ziele brauchen keinen Ack; ein LAN-Ziel
verlangt Checkbox „Ziel liegt im lokalen Netz“ und Ack, sensible Hosts
(Loopback/Metadaten/Broadcast) werden auch mit Haken abgelehnt.
`victoriametrics-telegraf` 1.3.0 nutzt `metrics_url` als solches URL-Feld über
die benannte Verbindung `${cap}_api` (`minGatewayVersion: 0.19.0`); die URL
wird nicht mehr aus der Paket-Konfiguration geerbt. Das Profil `profile`
wählt `telegraf` (Standard, Telegraf-Metriken mit `host`) oder `node-exporter`
(`job`, optional `instance` und `mountpoint`); `host` ist nicht mehr Pflicht,
das Beispiel `playground` nutzt die öffentliche VictoriaMetrics-Playground-Demo.
Bestehende Snapshots mit literaler `http()`-URL bleiben funktionsfähig, sind
aber ungehärtet und werden nicht automatisch umgeschrieben — zum Härten neu anlegen.

**Benannte Verbindungen** (`http_connections`) bündeln Base-URL, Header und
eine explizite LAN-Freigabe. Im Template: `http('portainer:/api/endpoints')`
oder `http.request('portainer', '/api/endpoints', { method: 'POST', body: … })`.
Der Host ist durch die Base-URL fixiert; Pfade können ihn nicht verlassen.
Header gehen nur an diese Origin, Redirects werden pro Etappe geprüft.
`allow_private` gilt pro Verbindung. Verbindungen kommen aus der Admin-API
`/admin/api/http-connections` oder aus einem Paket-Manifest
(`httpConnections`). In der Experten-Sicht lassen sich die live gefundenen
Verbindungen inline über `PUT /admin/api/http-connections/:id` bearbeiten
(`base_url`, `allow_private`, `timeout_ms`, `description`, `headers`;
unveränderte maskierte Header bleiben erhalten, `{}` leert sie). `http.request(name, '')` (leerer Pfad) ruft exakt die
Base-URL als vollen Endpunkt ab. Verbindungen eines `url`-Parameters dürfen
im Manifest kein `allowPrivate` setzen; die LAN-Freigabe kommt aus dem
Fähigkeits-Formular (`allowPrivate`) und wird im Snapshot an der Verbindung
gesetzt. Bei URL-Änderungen zeigt der PATCH-Ack `urlChanges` alt → neu, und
`dangerSignature` enthält die `baseUrl`. Freie URL-Felder: max. 2000 Zeichen,
keine Query/Fragment/Zugangsdaten, kein abschließender `/`, keine
Header/Auth und keine globalen `http_headers`. Die Antwort von `${cap}_abruf`
(`beispiel-http`) ist Fremdinhalt an das LLM (Prompt-Injection-Restrisiko).

Identische vorbereitete Aufrufe werden dedupliziert. Dynamische
Argumentobjekte von `mcp.call` kennen `args` und `now`, aber keine lokalen
`set`-Variablen des Templates.

Ein optionales drittes Argument `{ fallback: 'ersatz_tool' }` richtet eine
**Kaskade** ein: Bleibt der Primär-Aufruf leer — fehlendes Tool, Fehler oder
leere/whitespace-Ausgabe —, wird automatisch das Ersatz-Tool mit denselben
Argumenten aufgerufen. Der Rückgabewert des `mcp.call` ist dann das Ergebnis
des Ersatz-Tools.

```jinja
{{ mcp.call('searxng_web_search', {'query': args.query}, { fallback: 'brave_web_search' }) }}
```

Das dritte Argument erlaubt zusätzlich `when: '<Bedingung>'` (Nunjucks-Ausdruck
über `args`/`now`): Der Aufruf wird nur vorbereitet und ausgeführt, wenn die
Bedingung wahr ist; sonst liefert `mcp.call` `null`. So lassen sich optionale
Werkzeugaufrufe ohne `if`-Zweig absichern (Aufrufe in Kontrollblöcken werden
nicht vorgewärmt):

```jinja
{{ mcp.call('searxng_web_search', {'query': args.query}, { fallback: 'brave_web_search', when: 'args.query and (args.query | trim)' }) }}
```

Eine vollständige Übersicht über Entity-Index, HTTP-, MCP- und Paketcache
steht unter [Cache und Aktualität](CACHE.md).

## Index-Konfiguration

```json
{
  "tool": "<mcp-tool>",
  "args": {},
  "ttlMs": 60000,
  "aliases": { "gesprochen": "technisch" },
  "domainHints": [
    { "re": "temperatur|warm", "domains": ["sensor", "climate"] }
  ],
  "stopwords": ["wie", "ist"],
  "desc": "Beschreibung für die Oberfläche"
}
```

Datenformat:

```text
id|area|state|unit|name|key=value;key=value
```

Der leere Key bezeichnet den Standard-Index. Weitere Quellen verwenden einen
Namen wie `ma` und werden als zweites Argument übergeben. Benannte Quellen
liegen als Setting `entity_index_<key>` (Standard: `entity_index`).

`ttlMs` löst keinen Timer und kein Polling aus. Der Snapshot wird erst beim
nächsten Indexzugriff nach Ablauf der TTL neu geladen.

Die Basis-Werkzeuge `fn_find_entities` / `fn_get_entity` nehmen optional
`args.index` entgegen (z. B. `{"query": "lautsprecher", "index": "ma"}`).
Fällt der Key erst zur Renderzeit aus `args`, werden alle konfigurierten
Quellen vorgewärmt.

## Index-Assistent (Admin-API)

Neue Index-Quellen ohne Handarbeit entwerfen:

- `POST /admin/api/index/assist` `{ "goal": "…", "indexKey": "ma"? }` — das LLM
  liest den Tool-Katalog der MCP-Registry und entwirft ein Draft (Tool,
  Argumente, optionale Transformation, Aliase, Probefragen). Ein
  deterministischer Validator führt es probehalber aus (nur erkennbar lesende
  Tools), prüft den Datenvertrag (mindestens fünf Einträge) und lässt das LLM
  maximal dreimal nachbessern. Sprache und Prompts folgen `ui_language`
  (Default `de`).
- `POST /admin/api/index/apply` `{ "draft": …, "indexKey": "ma"? }` — speichert
  das erneut geprüfte Draft nach Admin-Bestätigung und verwirft den Cache. Ohne
  `indexKey` landen die Werte im Standard-Index (`entity_index`), mit Key in
  `entity_index_<key>`.

## KI-Akzeptanztest (Admin-API)

Prüft per Testlauf (manuell oder automatisch beim Start), ob das konfigurierte Modell die Komfortfunktionen
(künftig KI-gestütztes Einrichten und Erstellen) zuverlässig beherrscht.
Normale Funktionen bleiben ohne Test nutzbar. Bewertet wird deterministisch im
Gateway (kein Selbsturteil des Modells), mit kleinen synthetischen Beispielen
in der aktiven `assistant_language` (DE/EN; gleiche Task-IDs und Schwellen,
Fragen/Grader/Details sprachabhängig); das Ergebnis enthält keine Secrets und
keine Endpoint-URL im Klartext.

- `GET /admin/api/llm/check` — Status und Ergebnis: `configured`, `status`
  (`missing` = kein Modell/Endpoint, `unchecked`, `passed`, `failed`,
  `stale`), aktueller Modellname, Prüfversion sowie `result` mit
  `version`, `model`, `testedAt`, `passed`, `score`, `results`
  (`id`, `passed`, `detail`) und `language` (`de`/`en`; Alt-Ergebnis ohne Feld
  gilt als `de`).
- `POST /admin/api/llm/check` — startet den Test manuell; fünf Aufgaben
  (JSON-Schema, Parameter aus Satz, Vorlagenwahl, Nachfragen statt Erfinden,
  Vorlagenausgabe), sequenziell mit kleinem Token-Budget; Timeouts/Fehler je
  Aufgabe zählen als Fehlschlag. **Bestanden = Pflichtaufgabe JSON-Schema
  bestanden und mindestens 4 von 5 Aufgaben bestanden.** Ohne Modell/Endpoint
  antwortet die Route mit HTTP 422 und führt keinen Testlauf aus.
- Im **produktiven Betrieb** (`NODE_ENV=production`, im Docker-Image gesetzt)
  stößt der Server den Test beim Start automatisch im Hintergrund an, sofern
  ein Modell konfiguriert ist; das Ergebnis wird gespeichert und in der Karte
  angezeigt. Im Dev-/Testbetrieb (`npm run dev` mit Autoreload) bleibt der
  Lauf manuell, damit nicht jeder Neustart einen Modellaufruf auslöst.
  `LLM_CHECK_ON_STARTUP` steuert das: unset = automatisch nur bei
  `NODE_ENV=production`, `0` = aus, `1` = erzwingt den Lauf auch in dev/test
  (auch `false`/`off`/`no` bzw. `true`/`on`/`yes`). Der Start loggt
  `llm_check_started`, `llm_check_result` (passed/detail) oder
  `llm_check_skipped` mit Grund – ohne Secrets oder Endpoint-URL.
- Das Ergebnis liegt als Setting `llm_check_result` in der Datenbank
  (`version`, `model`, `fingerprint`, `testedAt`, `passed`, `score`,
  `results`, optional `language`). Der Fingerprint bindet das Ergebnis an
  Modellname, Endpoint (nur gehashte URL), Prüfversion und Sprache
  (`LLM_CHECK_VERSION` bleibt `1`): DE bitgleich zu bisher, EN mit eigenem
  Hash. Weicht davon etwas ab (auch ein Sprachwechsel `de`↔`en`) oder fehlt
  die Konfiguration, ist der Status **veraltet** (`stale`) bzw. `missing` und
  gilt nie als bestanden. Ein Zeitablauf besteht nicht. Künftige KI-Funktionen
  können `llmCheckStatus()` serverseitig als Freigabe nutzen.

## Paket-Konfiguration (Admin-API)

- `GET /admin/api/packages` — installierte Pakete (Name und Kategorie aus dem
  persistierten Manifest) plus Registry-Liste. Jedes `installed[]`-Element
  liefert additiv `language: string | null` (Manifest-Sprache des gespeicherten
  Snapshots; `null` bei Altbestand ohne `language`, ungültigem Manifest oder
  korruptem JSON). Top-level `language` bleibt die aktive
  **Registry-Kanal-Sprache** (`registry_language`), nicht die UI-Sprache. Ist
  der Registry-Index nicht abrufbar, bleibt `registry` null und
  `registryError` nennt den Grund; Fehlschläge werden nicht gecacht.
  `?force=1` umgeht den 60-s-Cache. Die Paket-UI zeigt bei abweichender
  Basissprache von Snapshot und Registry-Eintrag einen Chip auf der Kachel
  („Installiert: DE · Registry: EN“ / „Installed: DE · Registry: EN“) und
  unter der Statuszeile das Banner `#pkg-language-notice` (UI-/Registry-
  Abweichung mit Button „Registry auf EN/DE umstellen“; Mismatch-Hinweis mit
  Reinstall-Anleitung).
- `GET /admin/api/packages/registry` — Registry-Einträge (inkl.
  `minGatewayVersion` je Paket); `?force=1` umgeht den Cache.
- `POST /admin/api/packages/:id/install` — optional `expectedVersion` der
  bestätigten Ausgangsversion; weicht sie von der installierten Version ab
  (oder ist das Paket nicht installiert), antwortet die Route mit HTTP 409.
  Bei Updates/Reinstall prüft `paramValues` neue Zahlen-/Bereichs-Constraints
  nur für fehlende oder geänderte Parameter (Großvater für unveränderte
  Altwerte); ungültige Werte → HTTP 400 `code: "invalid_param_value"` +
  `param`.
  `report` führt `removed`, `keptLocal`, `keptShared` und `restored` getrennt.
  Die Antwort enthält zusätzlich `effects` (`changes`, `capabilities`,
  `other`, `attentionCapabilityIds`): betroffene Fähigkeiten mit Kategorie
  (`warn` = warnen, `stays_usable` = bleibt nutzbar, `hint` = Hinweis) und
  Klartext „was ändert sich". Nach einem erfolgreichen Treiber-Update wird bei
  betroffenen aktiven Fähigkeiten `attention = 1` gesetzt; `dangerousAck` und
  `decisions` gelten für Treiber/Updates unverändert. Ein reiner
  Vorlagen-Install (und eine Vorlagen-Konfiguration) verlangt **kein**
  `dangerousAck`: Die Vorlage speichert nur ihr Manifest und legt keine
  Artefakte an. `dryRun` schreibt nichts (auch kein `attention`).
- `GET /admin/api/packages/manifest/:id` und `POST
  /admin/api/packages/preview` — Manifest-Vorschau mit Items und Kollisionen
  sowie `dangerous`, `dangerousItems`, `infoItems` und `installAckRequired`
  (bei Vorlagen `false`, bei gefährlichen Treibern `true`).
- `POST /admin/api/packages/:id/diff` — Vorschau mit `params` (optional);
  Status `new`, `changed`, `unchanged`, `conflict`, `removed`, `restored`.
  Enthält wie `install` das Feld `effects` für Treiber/Vorlagen sowie
  `dangerous`, `dangerousItems`, `infoItems` und `installAckRequired`.
- `GET /admin/api/packages/:id/dependents` — Abhängigkeiten vor
  Deaktivieren/Entfernen: `stops`, `shared`, `dependents` (wie bisher) plus
  `capabilities` (je Fähigkeit `id`, `title`, `enabled`, `category`,
  `references` mit `via`/`target`/`key`/`status`/`source`, `changes`,
  `reason?`) sowie `changes` (was sich ändert) und `other` (manuelle oder
  andere Paket-Referenzen). `via` deckt `uses`, `function_ref`, `mcp.call`,
  `tools`, `allowTools`, `httpConnection`, `index`, `function_args` und
  `tool_params` ab. Kategorien: `warn` (warnen), `stays_usable` (bleibt
  nutzbar, mit anderem aktiven Besitzer geteilt), `hint` (Hinweis, Fähigkeit
  deaktiviert). Bei geändertem MCP-Server-Eintrag werden alle Nutzer des
  Treibers mit `reason` („Server geändert – Tool-Namen nach dem Update live
  prüfen") gemeldet.
- `POST /admin/api/packages/:id/uninstall` — Antwort enthält `effects` (wie
  `dependents`, Modus „entfernt"); `attention` der Fähigkeiten bleibt
  unverändert.
- `GET /admin/api/packages/:id/config` — Parameter eines installierten Pakets
  (`values` mit maskierten Secrets, `params` aus dem Manifest,
  `ruleDefaults` für neue Fähigkeiten, `manifestSource`: `stored`, `registry`
  oder bei Fähigkeiten ohne lesbares Manifest `none`, additiv `manifestHash`:
  Hash des gespeicherten Manifests bzw. `null`, passend zu
  `expectedManifestHash` in `PATCH /admin/api/capabilities/:id`). Bei solchen Alt-Fähigkeiten antwortet die Route mit 200
  und `legacy: true`, `params: []`, `values: {}`, `examples: []`,
  `allowPrivate: []`, ohne `guide`/`dangerous`/`dangerousItems`,
  `functions` aus den Items (`{ name, description: '', params: [] }`),
  `manifestRules` = Standardvorgaben und `manifest` als Namens-Ansicht aus
  den `package_items`; kein Registry-Aufruf und kein Vorlagen-Fallback
  (gilt nur für `kind=capability`, Treiber nicht). Bei Vorlagen enthält
  `values` nur Parameter ohne `scope: "capability"` (z. B. `latitude`,
  `longitude`, `timezone` von `open-meteo-wetter`); diese Paketwerte sind die
  Vorgabe für neue Fähigkeiten und in der Fähigkeit überschreibbar.
  `params` liefert die Manifest-Parameter, bei Vorlagen ohne
  `scope: "capability"`/`type: "command"`/`type: "url"` in der Konfiguration.
  Bei installierten unterstützten Vorlagen (`kind=template`:
  `shell-command`, `open-meteo-wetter`, `portainer`) enthält die Antwort zusätzlich
  `assist: { status, fields: [{ key, label }] }`: `status` ist der Status des
  KI-Akzeptanztests (`missing`/`unchecked`/`passed`/`failed`/`stale`), `fields`
  (`assist.fields`) die Feldliste der KI-Ausfüllhilfe (Reihenfolge und
  Beschriftung der Formularfelder) — die einzige Quelle dafür, ob und mit
  welchen Feldern die KI-Ausfüllhilfe in der UI verfügbar ist. Bei anderen
  Vorlagen fehlt `assist`.
- `PATCH /admin/api/packages/:id/config` — `{ "params": { … },
  "dangerousAck": true }`. Ändert nur Parameter (`configOnly`); leere Werte
  behalten den bisherigen Stand. Bei Treibern ist ein Ack nötig, sobald sich
  der Inhalt eines gefährlichen Feldes ändert — Ausnahme: reiner Wertwechsel
  eines Secret-Parameters, der exakt als `${param}` in einer `env`-Variable
  mit Namen auf `KEY`/`TOKEN`/`PASSWORD`/`SECRET` steht (Details:
  [`packages/README.md`](../packages/README.md)). Eine Vorlage speichert nur
  ihr Manifest und verlangt kein Ack; ihre Bestätigung erfolgt erst beim
  Anlegen/Ändern einer Fähigkeit. Auch hier prüft `paramValues` neue
  Zahlen-/Bereichs-Constraints nur für fehlende oder geänderte Parameter;
  ungültig → HTTP 400 `code: "invalid_param_value"` + `param`. Ohne
  erforderliches Ack antwortet die Route
  mit HTTP 400 und `code: dangerous_ack`.
- `GET /admin/api/backup` — logischer JSON-Export (`kind:
  "smartpilot-config-backup"`, `formatVersion: 1`) von Einstellungen,
  Prompts, MCP-Servern, Funktionen, Aktionen, HTTP-Verbindungen, Paketen und
  Items (`?tokens=1` exportiert Secrets, sonst maskiert). `POST
  /admin/api/backup/restore` (`{ backup, confirm: true }`) validiert die
  Sprach-Settings vorab (`code: "invalid_language"`). Fehlendes oder
  ungültiges `kind` je Paket wird abgeleitet: ein explizit gültiges `kind`
  gewinnt (Widerspruch zu `template_id`/`source === 'capability'` wird nur
  gezählt), sonst `template_id`/`source === 'capability'` → capability, sonst
  lesbares Manifest → `derivePackageKind`, sonst `driver` als Fallback. Antwort
  additiv `{ ok: true, kindFallbackCount, kindConflictCount }`; Manifeste aus
  Altbackups werden als JSON-Text oder Objekt übernommen.
- `PATCH /admin/api/packages/:id/enabled` — `{ "enabled": boolean }`.
  Deaktiviert oder aktiviert ein installiertes Paket; 404 bei unbekannter ID,
  400 bei ungültigem Body. Gesperrte Artefakte werden sofort aus MCP-Cache und
  Index entfernt. `GET /admin/api/packages` und `GET …/:id/config` liefern das
  Flag als `enabled` mit. Funktioniert auch für Fähigkeits-IDs
  (`cap_<slug>`). Beim Deaktivieren wird bei betroffenen aktiven Fähigkeiten
  `attention = 1` gesetzt (die Warnung liefert
  `GET …/:id/dependents`); die Antwort bleibt `{ "id", "enabled" }`.
- `GET /admin/api/packages?kind=driver|template|capability` — filtert die
  installierte Liste nach Art (z. B. `?kind=template` für die
  Vorlagen-Auswahl). Ungültige Werte ergeben 400.

### Fähigkeiten (Admin-API)

- `POST /admin/api/capabilities/preview` — Body `{ templateId, title, params?,
  rules? }`. Prüft installierte Vorlage (`kind=template`), Titel, Slug und
  `cap_<slug>`-ID, substituiert `${cap}` und Parameter, löst
  `mode_from_rules`-Aktionen vor Namens-/Kollisionsprüfung auf, validiert das
  Manifest, Regeln und Namen; Antwort enthält `ok`, `errors`, `slug`, `id`,
  `rules` (wirksame Regeln; fehlende Felder erben `ruleDefaults` bzw. `rules`,
  `rules.modes` ist ein Singleton; fehlendes `rules.modes` →
  `['deterministic']`, wenn die Vorlage `deterministic` erlaubt, sonst der
  erste erlaubte Vorlagen-Modus; Alt-Arrays werden mit Priorität `llm` vor
  `hybrid` vor `deterministic` verdichtet), `functions`, `actions`
  (`[{ name, mode, trigger_phrases, system_prompt?, tools? }]` mit aufgelöstem
  Modus, getrennten Triggern und – falls gesetzt – dem aufgelösten
  System-Prompt/Tools; im LLM-Modus kommen `system_prompt`/`tools` aus
  `llm_system_prompt`/`llm_tools` mit Fallback `system_prompt` bzw.
  `fn_<function_ref>`; nur Admin), `httpConnections`, `indexes`, `allowTools`, `items`, `exact`,
  `similar`, `confirmRequired`, `dangerous`/`dangerousItems`, `infoItems`,
  `commands` (`[{ name, command }]`, dekodierte Shell-Befehle), `connections`,
  `testableFunctions` (`[{ name, title, description? }]`; bleibt additiv für
  den Alt-Endpunkt `/preview/function` erhalten, die UI nutzt es nicht mehr).
  Die Vorschau zeigt Vorgänge mit Modus und Auslösern und bei nichtleeren
  Regeln eine Regelübersicht inklusive `confirm`/`ssml` (z. B. „Regeln: Nur
  lesen · Vorher nachfragen: Ja · …“), neutral formuliert ohne
  Durchsetzungsbehauptung für Laufzeitregeln. Ungültige Parameterwerte →
  HTTP 400 `code: "invalid_param_value"` + `param`. Schreibt nichts, führt
  nichts aus und ruft nie das LLM (auch nicht bei Hybrid).
- `POST /admin/api/capabilities/preview/execute` — End-to-End-Vorschau für
  Admins: führt die komplette ungespeicherte Fähigkeit aus und liefert die
  tatsächliche Ausgabe inline zurück (Button „Vorschau“ im Fähigkeiten-Dialog;
  ein Testziel-Auswahlfeld gibt es nicht mehr). Request wie `/preview`
  (`{ templateId, title, params?, rules?, functions?, allowPrivate? }`) plus
  optional `language` (`de`/`en`; sonst `assistant_language`, ungültig → HTTP
  400 `invalid_language`) und `dangerousAck` (strikt boolesch). Der Server
  wertet den Body wie `/preview` aus (installierte Vorlage, Parameter, Regeln,
  `${cap}`-Ersetzung, Manifestvalidierung; ungültige Parameter → HTTP 400
  `invalid_param_value` + `param`, ungültige Vorschau → HTTP 400
  `preview_invalid`). Ohne aktivierte Aktion → HTTP 400 `no_action`; die
  Testanfrage ist die erste Trigger-Phrase (bzw. der Titel, wenn keine
  Trigger gesetzt sind), die Aktion wird über den Router gewählt (bei genau
  einer Aktion diese). Ausgeführt wird dieselbe Engine wie im Betrieb, aber
  ausschließlich mit ephemären Funktionen und Verbindungen aus dem Body
  (`httpConnections`, aufgelöste Parameter; keine DB-Verbindungen, keine
  Basis-Index-Werkzeuge) und ohne Persistenz: es wird keine Fähigkeit, kein
  Paket, kein Index-Eintrag und kein Verlauf geschrieben. Modi:
  `deterministic` liefert die Rohausgabe der Funktion ohne LLM und läuft
  ohne KI-Akzeptanztest-Gate; `hybrid` formuliert die Funktionsausgabe
  einmalig mit dem serverseitigen Prompt (ohne Tool-Schleife); `llm`
  durchläuft die Tool-Schleife mit den ausgewählten Funktionen (Argumente
  werden gegen das Parameterschema geprüft; unbekannte/fehlende
  Pflichtargumente blockieren den Aufruf). Tool-Parität mit dem DB-Pfad:
  Fehlt `tools` an einer Aktion, gilt „keine Tools“ (leere Liste, keine
  Tool-Specs, keine Funktionsausführung) statt aller Funktionen; bei
  `mode_from_rules` im LLM-Modus setzt `resolveRuleActions` die Tool-Liste
  explizit (`llm_tools` oder `fn_<function_ref>`). Für `llm`/`hybrid` gilt das KI-Akzeptanztest-Gate (nicht `passed` → HTTP
  503 `llm_check_required`, kein LLM-Aufruf). Bestätigung (`dangerousAck:
  true`) ist Pflicht, sobald der Vorschau-Gefahrenhinweis aktiv ist (u. a.
  `shell()`, MCP, schreibende Aktion oder Funktion, `allowPrivate`/LAN-Ziel);
  ohne Ack → HTTP 400 `dangerous_ack` mit den Gefahrendaten (`commands`,
  `connections`, `dangerousItems`) und ohne Tool-/Ziel-Aufruf. LAN-Ziele
  bleiben ohne `allowPrivate` gesperrt (Loopback/Metadaten immer blockiert);
  Verbindungsdaten, Secrets und URLs gehen weder in den LLM-Prompt noch in
  Tool-Specs, Tool-Ergebnisse, Logs oder die Antwort: Prompt, Tool-Ergebnisse
  und finale Ausgabe werden redigiert, `tools` nennt nur Werkzeugname
  (gekürzt), Erfolg und Dauer ohne Argumente/Inhalte. Limits: 60 s
  Gesamtzeit, höchstens 50 erfasste Tool-Aufrufe und 10 Ausführungen pro
  Minute (`preview_rate_limited`, HTTP 429). Antwort HTTP 200 `{ ok: true,
  mode, input, output, tools: [{ name, ok, durationMs }], durationMs }`;
  `output` ist die tatsächliche finale Ausgabe (`speech` der Engine: LLM-Antwort,
  formulierte Hybrid-Antwort oder deterministische Rohausgabe). Fehler als JSON
  `{ error, code }`: HTTP 400 (`preview_invalid`, `invalid_param_value`,
  `invalid_language`, `dangerous_ack`, `no_action`), 429
  (`preview_rate_limited`), 502 (`llm_error`, `llm_invalid_response`,
  `preview_timeout`, `preview_loop_limit`, `preview_execute_failed`, teils mit
  `toolCalls`), 503 (`llm_check_required`). Die Logzeile enthält nur
  Vorlagen-ID, Modus, Dauer, Tool-Anzahl und Code (keine Eingaben, Ausgaben,
  Befehle, Argumente oder Secrets).
- `POST /admin/api/capabilities/preview/run` — **Kompatibilität** (Alt-Endpunkt
  für Einzel-Befehle; die UI nutzt ihn nicht mehr, sie verwendet
  `/preview/execute`): Testlauf für Admins: Create-Body
  wie bei der Vorschau plus `dangerousAck: true` und `run: { name, command }`
  sowie optional `formulateHybrid?: boolean` und `testQuestion?: string`.
  Sucht den Eintrag mit gleichem `name` und `command` in
  `shellCommandsOf(ev.applied)` und führt genau diesen Server-Befehl direkt per
  `runShell` aus (kein `renderActionTemplate`, kein MCP-Kontext); der
  Client-Befehl dient nur dem Abgleich. HTTP 400 bei ungültigem Body oder
  fehlendem/nicht strikt booleschem Ack (`code: "dangerous_ack"`), ungültigem
  Parameterwert (`code: "invalid_param_value"` + `param`), HTTP 409
  ohne passenden Eintrag (z. B. geänderte Vorschau oder Vorlage ohne Shell).
  `testQuestion` wird getrimmt und ist auf 500 Zeichen begrenzt (kein String
  oder zu lang → HTTP 400); leer/weggelassen nutzt den ersten Trigger der
  aufgelösten Hybrid-Aktion. Mit `formulateHybrid: true` sucht der Server die
  zum Befehl gehörende Aktion in `ev.applied`, verlangt Modus `hybrid` und
  einen nicht-leeren `system_prompt` (sonst HTTP 422
  `code: "hybrid_unavailable"`, kein Shell-/LLM-Lauf); Prompt und
  `{assistant_name}`-Ersetzung kommen ausschließlich aus dem serverseitigen
  Manifest. Nach erfolgreichem `runShell` (nicht leer, kein Fehler) formuliert
  das LLM genau einmal ohne Werkzeuge mit derselben System-/User-Nachricht wie
  die Engine (`Daten:\n…\n\nAnfrage: <testQuestion>\nFormuliere daraus eine
  kurze, sprechbare Antwort.`); kein zweiter Shell-Lauf. Bei LLM-Fehler gilt
  derselbe E7-Fallback wie in der Engine (rohe Ausgabe als Antwort mit
  `fallback: true`, wenn nicht leer, ≤ 500 Zeichen und kein JSON; sonst
  generischer Fehler ohne Providertext). Antwort `{ name, command, ok, output,
  error, durationMs, hybrid? }` (HTTP 200 auch bei fehlgeschlagenem Befehl);
  `hybrid` nur bei `formulateHybrid: true`: `{ attempted, ok, answer, fallback,
  testQuestion, durationMs, error? }`, `answer` ist leer bei Fehler,
  `attempted: false` bei Shell-Fehler/leerer Ausgabe (dann kein LLM). Der
  Top-Level-`ok`/`output` bleibt die rohe Befehlsausgabe. Fehlertext nennt
  „Zeitüberschreitung (5 s)“, „Ausgabe zu groß“ oder „Exit-Code N“ mit `stderr`
  (max. 300 Zeichen). Legt nichts an und ändert keine Fähigkeiten; bei
  erfolgreicher Hybrid-Formulierung wird ein Usage-Logeintrag (`llm.usage`,
  ohne Ausgabe/Testfrage/Antwort/Prompt-Inhalte) für die Nutzungsstatistik
  geschrieben. Die Logzeile enthält nur Modus/Erfolg/Fallback/Dauer/Tokens,
  weder Befehl noch Ausgabe, Testfrage, Antwort oder Prompt. Für den
  Runtime-Hybrid-Testlauf gibt es kein KI-Akzeptanztest-Gate (der explizite
  Klick ist die Einwilligung); Befehlsausgabe und Testfrage gehen an den
  LLM-Anbieter (keine Secrets).
- `POST /admin/api/capabilities/preview/function` — **Kompatibilität**
  (Alt-Endpunkt für den entfernten Block „Verbindung testen“/„Testziel
  (Funktion)“; die UI nutzt ihn nicht mehr, sie verwendet `/preview/execute`):
  Live-Verbindungstest für Admins (Vorschau/Erstellen/Bearbeiten):
  Create-Body wie bei der Vorschau
  plus optional `functionName`, `args` (nur Strings, zusammen max. 2 KB),
  `language` (`de`/`en`) und `dangerousAck`. Testbar sind ausschließlich
  read-only HTTP-Funktionen ohne Pflicht-Argumente (GET-only; Manifeste mit
  `shell()`/`mcp.call`/`fn()`/`index` sind ausgeschlossen); ohne `functionName`
  die erste testbare Funktion. Der Endpunkt nutzt denselben Test-Runner wie
  das KI-Testwerkzeug (`capabilityTestRun.ts`) und ephemere Verbindungen und
  aufgelöste Parameter aus der Vorschau (keine DB-Verbindung, keine
  DB-/Cache-Schreibung), erzwingt GET, prüft LAN/Ack/SSRF, begrenzt Timeout
  auf ≤ 5 s und Ausgabe auf ≤ 4000 Zeichen; Trace und Secrets werden nie
  zurückgegeben. Rate-Limit: 20 Testläufe pro Minute. Antwort
  `{ ok, functionName, output, durationMs, error? }` mit `error: { code,
  message }`; Fehler außerhalb des Testlaufs HTTP 400 (`preview_invalid`,
  `invalid_language`, `dangerous_ack`, `invalid_test_args`), 404
  (`function_not_found`), 422 (`function_not_testable`) oder 429
  (`preview_test_rate_limited`); Diagnose-Codes im Ergebnis:
  `lan_or_ssrf_blocked`, `auth_failed`, `not_found`, `http_status`, `timeout`,
  `dns_failed`, `unreachable`, `connection_not_bound`, `method_not_allowed`
  und `render_failed` (DE/EN-Text je `language`/`assistant_language`). Loggt
  nur Vorlagen-ID, Funktionsname, Erfolg, Code und Dauer. Die UI ruft diesen
  Alt-Endpunkt nicht mehr auf (früherer Block „Verbindung testen“ mit
  Auswahlfeld „Testziel (Funktion)“); Fehler aus Vorschau/Ausführung/Anlegen
  fokussieren das betroffene Feld (Titel oder Parameter).
- `POST /admin/api/capabilities/assist` — vorlagenabhängige KI-Ausfüllhilfe
  für das Anlegen einer Fähigkeit (Admin-Auth, Rate-Limit 10 Anfragen pro
  Minute, sonst HTTP 429 `assist_rate_limited`). Unterstützt
  die Allowlist-Vorlagen `shell-command`, `open-meteo-wetter` und `portainer`, sonst HTTP
  422 `assist_unsupported_template`; die Vorlage muss installiert sein
  (`kind=template`). Gate: `llmCheckStatus().status === 'passed'`, sonst HTTP
  422 `llm_check_required` mit `status` (`missing`/`unchecked`/`failed`/
  `stale`). Request `{ templateId, wish, current?, context? }`; `wish` 1–500
  Zeichen. `current` ist ein Objekt mit ausschließlich Feldern der
  Vorlagen-Spec (strikte Keys: unbekannte Felder ergeben HTTP 400; Werte
  müssen Strings sein und die Feldlänge einhalten) und wird als Daten an das
  Modell gegeben. `context` ist optional (nur für die Testläufe, nie ans
  Modell): erlaubte Schlüssel `params`, `functions`, `allowPrivate`,
  `dangerousAck`; `params` nur Manifest-Parameter (keine Spec-Felder), Strings
  innerhalb der jeweiligen Parameterlänge; `functions` ein nicht-leeres
  String-Array einer gültigen Funktionsauswahl; `allowPrivate` nur
  URL-Parameter-Keys; `dangerousAck` ein Boolescher Wert. Der
  Bestätigungs-Haken der UI (`context.dangerousAck`) erscheint nur bei
  Vorlagen mit Testwerkzeug bzw. Tool-Specs (`open-meteo-wetter`,
  `portainer`), nicht z. B. bei `shell-command`. Ungültiges `context` oder
  unbekannte `current.functions` → HTTP 400 `assist_bad_request`. Feldlisten
  und Validierung:
  - **`shell-command`:** `title` (≤ 60, Pflicht), `description` (≤ 300,
    Pflicht), `command` (≤ 2000, einzeilig, gültiger Shell-Befehl, keine
    Steuer-/unsichtbaren Zeichen, Pflicht), `triggers` (≤ 300, Pflicht;
    String oder String-Array, kommagetrennt normalisiert).
  - **`open-meteo-wetter`:** `title` (≤ 60, Pflicht), `description` (≤ 300,
    Pflicht), `triggers` (≤ 300, Pflicht, wie oben), `latitude` (≤ 20
    Zeichen, Dezimalzahl mit Punkt, −90 bis 90, Pflicht), `longitude`
    (≤ 20 Zeichen, Dezimalzahl mit Punkt, −180 bis 180, Pflicht), `timezone`
    (≤ 50 Zeichen, `auto` oder IANA-Muster `Region/Ort` wie
    `Europe/Berlin`, Pflicht), `attribution` (≤ 120 Zeichen, einzeilig,
    darf leer sein = Quellenangabe aus; fehlt das Feld im Vorschlag, gilt
    der aktuelle Wert bzw. `Quelle: Open-Meteo.com (CC BY 4.0)`).
    `hybrid_prompt` und `forecast_days` sind nicht Teil der Assist-Felder.
  - **`portainer`:** `title` (≤ 60, Pflicht), `triggers` (≤ 300, Pflicht,
    wie oben), optional `functions` (nicht-leere Liste bekannter
    Funktionsnamen der installierten Vorlage, ohne Duplikate, je ≤ 80
    Zeichen, max. 50). In `current` sind `title`, `triggers` und optional
    `functions` erlaubt; Verbindungsdaten (`base_url`, `api_key`,
    `endpoint_id`) sind keine Assist-Felder und werden in Request und Antwort
    abgelehnt. Der System-Prompt enthält die Funktionsliste der Vorlage (Name
    und Beschreibung, ohne Secrets).
  Response 200: `{ suggestion: { …Felder der Spec…, functions? }, explanation,
  warnings[], testRuns? }` oder bei begründeter Ablehnung durch das Modell
  `{ suggestion: null, message, testRuns? }`. `functions` (nur `portainer`)
  muss bekannte Funktionsnamen der installierten Vorlage enthalten.
  `testRuns` listet bis zu 5 `{ functionName, ok, code? }` der im
  KI-Testwerkzeug ausgeführten Tests (nur erlaubte Funktionen; fehlgeschlagene
  mit Fehlercode). `triggers` darf vom Modell als String oder String-Array
  kommen und wird zu einem kommagetrennten String normalisiert (trimmen, leere
  Teile verwerfen); Länge (≤ 300) und Steuer-/unsichtbare Zeichen bleiben
  validiert. Koordinaten akzeptieren Dezimalpunkt (ein Komma wird zu Punkt
  normalisiert); Zahlen außerhalb der Bereiche lehnt die Validierung ab.
  Enthält der Vorschlag `latitude`/`longitude`, hängt der Server die Warnung
  „Koordinaten für den gewünschten Ort von der KI geschätzt – bitte im
  Formular prüfen.“ an (falls noch Platz in `warnings`, max. 5).
  **KI-Testwerkzeug:** Für `open-meteo-wetter` und `portainer` und nur wenn
  `context` mitgeschickt ist, darf das Modell das Werkzeug
  `test_capability_function` mit `{ functionName, args? }` aufrufen (bis zu 4
  Ausführungen je Anfrage; 30 Testläufe pro Minute, sonst
  `tool_budget_exceeded`). `args` sind Strings (≤ 2048 Bytes) und müssen zum
  Parameterschema der Funktion passen (Pflichtargumente sind hier erlaubt);
  die Funktion muss im effektiven Umfang liegen und statisch testbar sein
  (read-only, nur GET, kein `shell()`/`mcp.call`/`fn()`/`index`); zur Laufzeit
  blockieren Shell-/MCP-Trace-Steps zusätzlich mit `side_effect_blocked`. Der
  Server führt den Test über denselben Runner wie `/preview/function` mit
  ephemeren Verbindungen aus `context.params`/`context.functions`/
  `context.allowPrivate` aus (GET-Zwang, LAN-/SSRF-Prüfung, Timeout ≤ 4 s,
  Ausgabe redigiert und auf ≤ 1500 Zeichen gekürzt mit `truncated`-Flag);
  Verbindungsdaten, Secrets und ungekürzte Ausgaben gehen nie an das Modell.
  Ein privates Ziel verlangt `allowPrivate` und `dangerousAck`, sonst
  `lan_not_allowed` bzw. `lan_ack_required` (der Server ergänzt eine
  Warnung); weitere Werkzeug-Codes: `tool_not_allowed`, `function_not_allowed`,
  `invalid_args`, `function_not_testable`, `invalid_connection_params`,
  `tool_budget_exceeded` sowie die Testlauf-Codes (`lan_or_ssrf_blocked`,
  `auth_failed`, `not_found`, `http_status`, `timeout`, `dns_failed`,
  `unreachable`, `connection_not_bound`, `method_not_allowed`,
  `side_effect_blocked`, `render_failed`). Fehlercodes: HTTP 400
  `assist_bad_request` (leerer/zu langer Wunsch, `current`/`context` zu
  lang/falscher Typ, unbekannter Schlüssel, unbekannte Funktionsnamen), HTTP
  422 `assist_unsupported_template` bzw. `llm_check_required`, HTTP 429
  `assist_rate_limited`, HTTP 502 `assist_llm_error` (Timeout/HTTP-Fehler,
  kein Providertext an die UI) bzw. `assist_invalid_response` (auch nach
  einem Reparaturversuch ungültig). Der modellierte Aufruf nutzt `LLM_MODEL`
  mit 30 s Timeout pro Aufruf, `max_tokens` 2000, höchstens 6 Modellaufrufe
  (inklusive eines Reparaturversuchs) und 60 s Gesamtzeit; die Antwort wird
  streng validiert (JSON-Objekt mit ausschließlich erlaubten Schlüsseln `ok`,
  den Spec-Feldern, ggf. `functions`, `explanation` und `warnings`, richtige
  Typen, `explanation` ≤ 500, max. 5 Warnungen ≤ 200, keine
  Steuer-/unsichtbaren Zeichen). Der Endpunkt schreibt nichts in die
  Datenbank, führt nur die begrenzten lesenden GET-Tests aus und liefert kein
  Ack; geloggt werden nur Vorlagen-ID, Dauer, Code, Aufrufanzahl, Testaufrufe
  und ggf. ein Ablehnungsgrund (keine Inhalte, keine Verbindungsdaten).
- Vorlage **`open-meteo-wetter` 1.3.0** (`minGatewayVersion: 0.19.0`;
  Release-Hinweis: beim Gateway-Release 0.20.0 auf `0.20.0` heben,
  Registry-Index neu erzeugen): Parameter `latitude` (Default `52.52`, Pflicht,
  `type: "number"`, `minimum: -90`, `maximum: 90`), `longitude` (Default
  `13.405`, Pflicht, `type: "number"`, `minimum: -180`, `maximum: 180`),
  `timezone` (Default `auto`), `attribution` (Default
  `Quelle: Open-Meteo.com (CC BY 4.0)`, `scope: "capability"`, leer = keine
  Quellenzeile), `description`, `triggers`, `hybrid_prompt` (mehrzeilig,
  `showWhenMode: "hybrid"`), `llm_prompt` (mehrzeilig, `showWhenMode: "llm"`,
  Standardprompt mit KI-Werkzeug- und Sicherheitsvorgaben), `forecast_days` (Default `3`, `type: "number"`,
  `minimum: 1`, `maximum: 3`, `integer: true`, jeweils `scope: "capability"`).
  `latitude`/`longitude`/`timezone` haben kein `scope`: sie stehen in der
  Paket-Konfiguration und werden an neue Fähigkeiten vererbt (überschreibbar;
  leeres Pflichtfeld erbt beim Anlegen den Paketwert). Funktion `${cap}_run`
  (`sideEffect: read`, `budget: 1`) ruft
  `https://api.open-meteo.com/v1/forecast` mit `forecast_days=3` fest in der
  URL und `http(…, 600000)` (Cache 10 min) ab; `forecast_days` klemmt die
  Ausgabe im Template auf 1–3 Tage (1 = heute, 2 = heute + morgen, 3 = heute
  bis übermorgen). **Validierung:** Server und Formular prüfen `latitude`
  (−90..90), `longitude` (−180..180) und `forecast_days` (ganze Zahl 1–3) auf
  Punkt-Dezimalformat (kein Komma) und Bereich (UI-Number-Felder mit
  `min`/`max`/`step`); ungültige Werte oder Änderungen werden an Create,
  Preview, Preview-Run und PATCH mit HTTP 400 (`code: "invalid_param_value"`,
  `param`) abgelehnt (nie still begrenzt). Unveränderte Altwerte (z. B.
  `forecast_days=9`) bleiben per Großvater beim Bearbeiten erlaubt, eine
  echte Änderung auf ungültig wird abgelehnt. Die Zeitzonen- und
  Attributionsregeln prüft weiterhin nur der KI-Assistent; Formular und
  Server validieren `timezone` und `attribution` außerhalb des Assists nicht.
  WMO-Wettercodes sind vollständig inklusive
  77 (Schneegriesel) als sprechbare Texte abgebildet; unbekannte Codes
  ergeben „wechselhaft“. Das Paket liefert nur die Regenwahrscheinlichkeit,
  **keine** Niederschlagsmenge, UV oder weitere Größen; fehlende Werte
  (`null`/leer) ergeben „nicht verfügbar“, `0` bleibt `0`; tägliche Werte
  werden einzeln gegen fehlende Arrays/Einträge abgesichert. Die
  Attributionszeile erscheint nur, wenn `attribution` nicht leer ist. Der
  Standard-Hybrid-Prompt nennt die Quelle, wenn sie in den Daten steht. Bei
  Abruffehler (kein `current`) lautet die Antwort „Ich konnte das Wetter
  gerade nicht abrufen.“ Aktion `${cap}` mit `mode_from_rules: true`,
  `function_ref: "${cap}_run"`, `trigger_phrases: ["${triggers}"]`,
  `system_prompt: "${hybrid_prompt}"`, `llm_system_prompt: "${llm_prompt}"`,
  `llm_tools: ["fn_${cap}_run"]`, `side_effect: "read"`; Regeln
  `write: false`, `confirm: false`, `ssml: false`, `askWhenUnsure: true`,
  `index: false`, `internet: true`, `shell: false`, `modes:
  ["deterministic", "hybrid", "llm"]`, `ruleDefaults: { "write": false,
  "modes": ["deterministic"] }`. Beispiele `heute` (`forecast_days: 1`,
  Auslöser u. a. „wetter heute“, „aktuelles wetter“) und `vorhersage`
  (`forecast_days: 3`, „wettervorhersage“, „wetter morgen“,
  „wetter übermorgen“) ohne Koordinaten, beide `confirm: false` und
  `write: false`. Seed: `open-meteo-wetter` 1.3.0 mit `latitude` `52.52`,
  `longitude` `13.405`, `timezone` `auto` (Berlin). Bereits angelegte
  Fähigkeiten (z. B. 1.2.0 ohne `llm`) behalten ihren Snapshot; `llm` wird
  dann mit HTTP 400 abgelehnt.
- `POST /admin/api/capabilities` — wie Vorschau, legt dann die Fähigkeit an
  (`kind=capability`, Snapshot-Manifest mit `${cap}`/Platzhaltern, `params`,
  `title`, `rules`, Items über den Install-Mechanismus). Body zusätzlich
  `confirmSimilar: true` für sehr ähnliche Namen und `dangerousAck: true`.
  Enthält das aufgelöste Manifest Gefahren (z. B. `shell()`), lehnt der Server
  ohne `dangerousAck: true` mit HTTP 400 und `code: "dangerous_ack"` ab, ohne
  etwas anzulegen; die Antwort enthält `dangerousItems`, `infoItems` und
  `commands` (`[{ name, command }]` mit vollständigem Befehl). Parameter:
  Template-Parameter ohne `scope` erben den Paketwert (`cfg.values`), sofern
  das Formular keinen nichtleeren Wert liefert; ein leeres Pflichtfeld erbt
  beim Anlegen den Paketwert. `scope: "capability"`-Parameter (inkl.
  `command` und `url`) kommen nur aus dem Formular; explizit leere optionale
  Text-/Zahlenwerte (z. B. `attribution: ""`) werden leer gespeichert und
  bleiben leer, fehlende Felder beim Bearbeiten behalten den bestehenden Wert.
  Fehlt ein Pflichtwert ohne Paketwert/Default, antwortet die Route mit 400.
  Ungültige Parameterwerte → HTTP 400 `code: "invalid_param_value"` + `param`;
  HTTP 400 bei ungültigen Eingaben/Regeln, HTTP 409 bei ID-/Namens-/Trigger-
  Kollision (`code: "name_conflict_exact"`) oder unbestätigter Ähnlichkeit
  (`code: "name_conflict_similar"`, `needsConfirmation: true`); Kollisionen
  überschreiben oder teilen keine fremden Zeilen.
- `GET /admin/api/capabilities` — Fähigkeiten mit `id`, `title`,
  `template_id`, `kind`, `enabled`, `attention`, `rules`, `version`, `params`
  (maskiert; bei Alt-Fähigkeiten ohne lesbares Manifest jeder nichtleere Wert
  als `(gesetzt)`), `items` und Vorlagenzustand (`template_installed`,
  `template_version`, `template_update_available`).
  `template_update_available` ist nur `true`, wenn das gespeicherte
  Snapshot-Manifest lesbar ist, `snapshot.version === row.version` gilt, beide
  Versionen SemVer sind und die installierte Vorlage echt neuer ist; sonst
  `false`. `attention` (`0`/`1`) zeigt
  an, dass ein Treiber-Update oder Deaktivieren die Fähigkeit betroffen hat;
  `GET /admin/api/packages?kind=capability` liefert es ebenfalls.
- `PATCH /admin/api/capabilities/:id` — Body `{ title?, params?, rules?,
  functions?, confirmSimilar?, decisions?, dangerousAck?, expectedManifestHash? }`.
  Ändert
  Parameter (configOnly-Manifest-Hash-Mechanik, optional optimistic per
  `expectedManifestHash` → 409), Titel (Slug/ID/technische Namen bleiben) und
  Regeln. `functions` ist optional eine nicht-leere Teilmenge der Funktionen
  des gespeicherten Snapshots (Namen roh mit `${cap}` oder aufgelöst; roh und
  aufgelöst für dieselbe Funktion gelten als Duplikat). Leere Liste,
  Nicht-Strings, Doppelte oder nicht im Snapshot vorhandene Namen (auch
  Funktionen nur der aktuellen Vorlage) → HTTP 400 mit `errors`, ohne
  Änderung. Abgewählte Funktionen werden samt nicht mehr referenzierter
  Live-Artefakte (Funktion, Allowlist, Aktion, Index) in derselben Transaktion
  entfernt und im `report` (`removed`) geführt; geteilte Funktionen bleiben. Verwendet immer den gespeicherten Snapshot, nie die aktuelle
  Vorlage; Antwort enthält `report` (`kept`/`updated`/…), `manifestHash`,
  `restartRequired`/`restartHint`, `attention: 0`. Neue Zahlen-/
  Bereichs-Constraints prüft `paramValues` nur für fehlende oder geänderte
  Keys (Großvater: unveränderte Altwerte wie `forecast_days=9` blockieren
  nicht); ungültig → HTTP 400 `code: "invalid_param_value"` + `param`.
  Namens-/Trigger-Kollisionen prüft PATCH auf dem aufgelösten Manifest gegen
  fremde Einträge (eigene ausgeschlossen); nur neu hinzugekommene exakte oder
  ähnliche Kandidaten blockieren (Großvater für vorbestehende Kollisionen):
  exakt → HTTP 409 `code: "name_conflict_exact"`, ähnlich ohne
  `confirmSimilar: true` → HTTP 409 `code: "name_conflict_similar"` +
  `needsConfirmation: true`; bei 409 keine Persistenz und keine
  Seiteneffekte. Ein neues `dangerousAck:
  true` ist nur nötig, wenn sich der Gefahreninhalt ändert (z. B. der
  Shell-Befehl); sonst antwortet der Server mit HTTP 400 und `code:
  "dangerous_ack"` sowie `commands`, `dangerousItems`, `infoItems` und
  `changes` (`[{ name, from, to }]`, alt → neu). Titel-, Beschreibungs- oder
  Regeländerungen ohne Befehlswechsel brauchen kein neues Command-Ack. Bei
  Alt-Fähigkeiten ohne lesbares Manifest ändert `PATCH` nur `title` und
  `rules` (Regeln fail-closed auf die Standardvorgaben: `write`, `shell` und
  `internet` nicht aktivierbar; `confirm`, `followUp` und Weiter-Wörter frei);
  nichtleere `params`, `allowPrivate`, `decisions` oder `functions`
  antworten mit 400, ohne etwas zu schreiben; `manifest`, Hash, `params` und
  Items bleiben unberührt (`report` leer, `restartRequired: false`).
- `POST /admin/api/capabilities/:id/ack` — „erledigt": setzt `attention = 0`
  einer Fähigkeit (404 unbekannt, 409 wenn keine Fähigkeit); Antwort
  `{ "id", "attention": 0 }`. Auch jedes erfolgreiche `PATCH` setzt
  `attention` zurück. Bei Alt-Fähigkeiten ohne Manifest entfällt die
  Manifest-Prüfung.
- `DELETE /admin/api/capabilities/:id` — nur `kind=capability` (sonst 409);
  nutzt die Uninstall-Mechanik, lokal geänderte Items bleiben als `kept`.
  Bei Alt-Fähigkeiten ohne Manifest entfällt die Manifest-Prüfung.
- Regeln: Vorlage liefert Vorgaben/Erlaubtes. Zur Laufzeit wirken
  `followUp`/`followUpKeywords`; bei Vorgängen mit `mode_from_rules` setzen
  die gespeicherte Arbeitsweise (`modes`, Singleton) und `confirm` den Vorgang
  (siehe Vorgangsfelder). Die übrigen Regeln sind Metadaten und
  Validierungsrahmen. `write`, `ssml`, `askWhenUnsure`, `index`, `internet`,
  `shell` nur von `true` auf `false`; `modes` nur nicht-leere Teilmenge der
  Vorlagen-Modi und wird als gewählter Modus (Singleton, Priorität `llm` vor
  `hybrid` vor `deterministic`) gespeichert; Alt-Arrays bleiben als Eingabe
  lesbar und werden kanonisch verdichtet. `confirm`, `followUp` und
  `followUpKeywords` sind frei wählbar (Vorlage nur Voreinstellung); fehlende
  Felder = Vorlagen-Default, mit einer Ausnahme: fehlt `rules.modes` (oder
  `rules` ganz) und erlaubt die Vorlage `deterministic`, gilt der API-Default
  `['deterministic']` (sonst der erste erlaubte Vorlagen-Modus als Singleton);
  ungültige Eingaben → 400. Bei `PATCH` werden Teilregeln mit dem
  gespeicherten Stand gemerged: fehlende Felder (insbesondere `modes`) erben
  den gespeicherten Wert statt auf Vorlagen-Defaults zurückzufallen; die
  Snapshot-Allowlist bleibt verbindlich, ein Alt-Snapshot ohne `llm` lehnt
  `llm` mit 400 ohne Teiländerung ab.
  Im Fähigkeit-Dialog ist `confirm` sichtbar und frei schaltbar; `ssml`,
  `index`, `internet` und `shell` werden nicht angezeigt (gespeicherte Werte
  bleiben erhalten; bei erlaubtem `shell` bleibt die Risiko-Warnbox mit
  Bestätigungshaken Pflicht). Optionales Manifestfeld `ruleDefaults` liefert
  die Voreinstellung neuer Fähigkeiten innerhalb von `rules` (Teilmenge;
  fehlende Angaben in `rules` erben `rules`). Die Arbeitsweise ist eine
  exklusive Radio-Auswahl (deterministisch, hybrid, LLM); nicht erlaubte Modi
  sind sichtbar deaktiviert, ein Einzelmodus erscheint als Festmodus mit
  Begründung, Alt-Snapshots ohne `mode_from_rules`/mit gemischten festen Modi
  zeigen einen Hinweis statt eines Schein-Radios; `llm_prompt`/`hybrid_prompt`
  bleiben beim Umschalten erhalten. Arbeitsweise-Auswahl zeigt der Dialog nur,
  wenn das Manifest (bzw. der gespeicherte Snapshot) eine Aktion mit
  `mode_from_rules: true` hat; sonst steht dort „Die Arbeitsweise legt die
  Vorlage je Vorgang fest.“

## Vorgangsfelder

| Feld | Bedeutung |
|---|---|
| Name | interne Bezeichnung |
| Modus | `deterministic`, `hybrid` oder `llm` |
| Trigger-Phrasen | typische Nutzerfragen, eine pro Zeile; bei `mode_from_rules` aus `triggers` an Komma/Zeilenumbruch getrennt |
| Fuzzy-Schwellwert | höhere Zahl bedeutet strengere Übereinstimmung |
| eigenes System-Prompt | ersetzt für diesen LLM-Weg das globale System-Prompt (bei Vorlagen `${hybrid_prompt}` bzw. `${llm_prompt}` aus `llm_system_prompt`) |
| `llm_system_prompt`, `llm_tools` | optional (nur mit `mode_from_rules`): eigener System-Prompt/Tool-Liste für den LLM-Modus; `llm_tools` nicht-leer und gültige Tool-Namen (Fallback `fn_<function_ref>`) |
| Daten aus Funktion | Pflicht bei deterministisch und hybrid |
| erlaubte Tools | Tool-Schemas für LLM- und Hybrid-Weg |
| `mode_from_rules` | optional (boolean); Vorgang folgt den Fähigkeitsregeln (`modes` → `deterministic`/`hybrid`/`llm`, `confirm`), nur mit `function_ref` und `mode` `deterministic`/`hybrid`/`llm` |
| Aktiv | am Routing teilnehmen |

**Auflösung von `mode_from_rules`:** `resolveRuleActions(manifest, rules)` ist
eine reine Funktion (`core/packages.ts`, Rückgabe einer Kopie mit neuen
Aktionen): Für markierte Aktionen gilt `mode` = gewählter Modus aus
`rules.modes` (Priorität `llm` vor `hybrid` vor `deterministic`; fehlt ein
Array, gilt `deterministic`, wenn die Manifest-Regeln es erlauben, sonst deren
gewählter Modus), `confirm = rules.confirm`. Im LLM-Modus kommen
`system_prompt`/`tools` aus `llm_system_prompt` (Fallback `system_prompt`) bzw.
`llm_tools` (Fallback `fn_<function_ref>`); `validateManifest` verlangt bei
erlaubtem `llm` je `mode_from_rules`-Aktion eine bestimmbare, nicht-leere
Tool-Liste und prüft `llm_system_prompt`/`llm_tools` nur zusammen mit
`mode_from_rules`. `trigger_phrases` werden an Komma, `\r`/`\n` getrennt,
getrimmt und leere Einträge entfernt (nur Leere ergibt einen Fehler);
Aktionen ohne Marker bleiben unverändert. Die Funktion läuft in
`installPackage` (Anlegen und PATCH) und in `evaluateCreate` vor der
Namens-/Kollisionsprüfung der Vorschau. Beim PATCH einer lokal geänderten
markierten Aktion bleiben alle Felder erhalten; nur wenn sich der gewählte
Modus oder `confirm` in den Regeln gegenüber den gespeicherten `rules`
geändert hat, werden genau `mode`/`system_prompt`/`tools` bzw. `confirm`
aktualisiert. Ein Modus-Edit im Vorgangs-Editor (`PUT /admin/api/actions/:id`)
folgt bei Aktionen einer Fähigkeit mit `mode_from_rules` dem Sync unten; bei
anderen Aktionen bleibt die Fähigkeits-Arbeitsweise unberührt.

**Vorgangs-Editor und Fähigkeitsregeln (`PUT /admin/api/actions/:id`):**
Betrifft die Aktion genau einer Fähigkeit mit `mode_from_rules: true` im
gespeicherten Snapshot (nicht beim Umbenennen), synchronisiert der PUT in
einer Transaktion `packages.rules.modes` als Singleton (`[zielmodus]`): `llm`
ist im Vorlagenrahmen des Snapshots erlaubt (sonst HTTP 400 `code:
"invalid_action_mode_for_rules"`, kein Schreibvorgang). Bei echtem
Moduswechsel werden `mode`/`system_prompt`/`tools` der Zielaktion aus dem
aufgelösten Snapshot (`resolveRuleActions`) nachgezogen und der
`package_items.content_hash` atomar aktualisiert (kein Schein-Konflikt);
Fehler rollen die Transaktion zurück, andere Regeln und das Snapshot-Manifest
bleiben unverändert. Die Antwort enthält additiv `rulesSynced: boolean`
(`true` bei Synchronisation, sonst `false`). Andere Aktionen bleiben
unverändert; der Aktionseditor zeigt die Modus-Sperre/Hinweise und
`rulesSynced` verständlich (DE/EN) an.

**Hybrid-Fallback:** Wirft `chatCompletion` bei einem Vorgang im Modus
`hybrid`, liefert das Gateway die Funktionsausgabe `rendered` direkt zurück,
wenn sie nicht leer, höchstens **500 Zeichen** lang und kein JSON
(`looksLikeJsonData`) ist; Trace-Schritt `hybrid.fallback`. Sonst bleibt es
beim Fehler. Der deterministische Modus ruft nie den LLM-Provider. Gilt für
alle Hybrid-Vorgänge.

## Laufzeitkonfiguration

| Variable | Standard | Zweck |
|---|---:|---|
| `ADMIN_TOKEN` | – | Bearer-Token nur für den Admin-Bereich (Pflicht) |
| `API_TOKEN` | – | Bearer-Token nur für `/api/*` (Pflicht; muss sich von `ADMIN_TOKEN` unterscheiden) |
| `API_SIGNING_SECRET` | leer | gemeinsames HMAC-Secret mit der Alexa-Lambda; gesetzt = jede `/api/*`-Anfrage braucht `X-Timestamp`, `X-Nonce` und `X-Signature` (Replay-Schutz) |
| `API_SIGNATURE_TTL_SECONDS` | `300` | Gültigkeitsfenster einer signierten Anfrage (Uhren-Drift) |
| `PORT` | `3000` | HTTP-Port |
| `DB_PATH` | `./data/smartpilot.db` | SQLite-Datei |
| `BASE_PATH` | leer | Pfad-Prefix nur für die Admin-UI (leer = `/admin`) |
| `LLM_MODEL` | – | Startmodell (Pflicht); Wechsel erfordert einen Neustart |
| `TOOL_MODEL` | leer | eigenes Modell nur für Router-/Werkzeugrunden; leer = wie `LLM_MODEL` |
| `LLM_KEEPALIVE_MS` | leer | Modell warm halten (Millisekunden); leer oder `0` = aus |
| `LLM_CHECK_ON_STARTUP` | leer | KI-Akzeptanztest beim Start: leer = nur bei `NODE_ENV=production`, `0`/`false`/`off`/`no` = aus, `1`/`true`/`on`/`yes` = auch in dev/test erzwingen |
| `AGENT_CLARIFICATION_BUDGET` | `2` | Rückfragebudget |
| `TRUST_PROXY` | leer | Express `trust proxy` (Hops, z. B. `1`, oder `loopback`); leer = aus |
| `QUERY_MAX_CHARS` | `500` | max. Zeichen für `/api/query` (Kostenschutz) |
| `QUERY_RATE_MAX` | `30` | max. `/api/query`-Anfragen pro Minute und Client |
| `ADMIN_RATE_MAX` | `240` | max. Admin-Anfragen pro Minute und Client-IP für Admin-API **und** `/metrics` (eigene Buckets, auch fehlgeschlagene Tokens) |
| `MCP_NPM_ALLOW_SCRIPTS` | leer | `1` = Lifecycle-Skripte beim Provisionieren erlauben; Standard aus |
| `MCP_INIT_TIMEOUT_MS` | `15000` | Zeitlimit für den stdio-MCP-Init (`initialize`/`tools/list`) |
| `MCP_MODULES_DIR` | `<DB-Verzeichnis>/mcp_modules` | Ablage für provisionierte stdio-MCP-Artefakte (Default neben der DB, z. B. `./data/mcp_modules`) |
| `PACKAGES_REGISTRY_URL` | `https://raw.githubusercontent.com/dezihh/SmartPilot/main/packages` | Basis-URL der Paket-Registry (Sprache aus `registry_language` — Select `de`/`en`, Default `de`, API-tolerant — wird angehängt; z. B. für Test-Branches) |
| `SEED_DIR` | `/app/seed` | Verzeichnis der mitgelieferten Beispiel-Manifeste im Image (`open-meteo-wetter.manifest.json` DE, `open-meteo-weather.manifest.json` EN) |
| `SEED_PROFILE` | `example` | Beispieldaten beim Erststart: `example` installiert die Vorlage `open-meteo-wetter` (Berlin `52.52`/`13.405`/`auto`; Fähigkeit entsteht im Tab „Fähigkeiten“), `none` startet leer; wirkt nur, solange keine Datenbank existiert |
| `SEED_ASSISTANT_LANGUAGE` | `de` | Startsprache (`de`/`en`, nur exakt `en` → `en`): Initialwert von `assistant_language` bei frischer/fehlender Zeile und Auswahl des EN-Beispielmanifests beim Erstseed; bestehende DB behält ihren Wert, fehlende EN-Datei blockiert den Start nicht |
| `TZ` | `Europe/Berlin` | Zeitzone fuer `now.hour`/`now.date`/`now.time` im Template-Kontext |
| `MCP_FAILURE_TTL_MS` | `30000` | Sperre nach fehlgeschlagenem MCP-Init (kein erneuter Versuch im Fenster) |
| `ALEXA_SKILL_ID` | leer | erwartete Skill-ID; prüft den Header `X-Alexa-Skill-Id` der Lambda nur warnend (reine Log-Info, **keine** Sicherheitsgrenze) |
| `LOG_LEVEL` | `info` | Ausführlichkeit der Logzeilen: `debug`, `info`, `warn`, `error` (anderer Wert verhindert den Start) |
| `SESSION_MAX_HOURS` | `24` | absolute Obergrenze einer Admin-Session (Sliding-TTL verlängert sonst unbegrenzt) |

Pflichtvariablen: `ADMIN_TOKEN`, `API_TOKEN`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`.
`ADMIN_TOKEN` und `API_TOKEN` müssen sich unterscheiden; die Beispielwerte
(`change-me…`) und in Produktion (`NODE_ENV=production`) Tokens unter 24
Zeichen verhindern den Start.

### Replay-Schutz der Adapter-API

Ist `API_SIGNING_SECRET` gesetzt, muss jede Anfrage an `/api/query` und
`/api/lambda-trace` signiert sein:

| Header | Inhalt |
|---|---|
| `X-Timestamp` | Unix-Zeit in Sekunden |
| `X-Nonce` | 16–128 Hex-Zeichen, pro Anfrage neu |
| `X-Signature` | HMAC-SHA256 (hex) über `<timestamp>\n<nonce>\n<sha256-hex(body)>` |

Der Body wird byte-genau geprüft (Roh-Body, nicht das geparste Objekt). Eine
Signatur gilt nur innerhalb von `API_SIGNATURE_TTL_SECONDS` (Default 300,
maximal 3600) und nur einmal pro Nonce; ein voller Nonce-Cache (10 000
Einträge im Fenster) lehnt fail-closed ab.

Grenzen: Methode und Pfad sind nicht Teil der Signatur (Reverse-Proxy-Prefixe
bleiben damit unkritisch); der Nonce-Cache ist prozesslokal, bei mehreren
Gateway-Replicas wirkt der Schutz nur je Instanz.

## Budgets und Tool-Auswahl

Funktionen besitzen ein eigenes Budget (Spalte `budget`); die beiden
built-in-Lesewerkzeuge `fn_find_entities` (Budget 2) und `fn_get_entity`
(Budget 3) sind fest im Code verdrahtet. Bei Erschöpfung erhält das Modell
einen Fehler und der Trace einen Budget-Eintrag (`tool.budget_hit`).

Die Agent-Tool-Auswahl (Setting `agent_tools`) begrenzt die rohen
MCP-Werkzeuge: leer/`alle` = alle Werkzeuge, `keine` = keine, sonst eine
explizite Liste. Eine explizite Auswahl reduziert Promptgröße und Fehlwahl.

Zusätzlich begrenzt `agent_tool_limit` die Zahl der MCP-Tool-Specs pro Anfrage
deterministisch (0/leer = unbegrenzt); die Basis-Lesewerkzeuge, `fn_*`-
Funktionen und die explizite Tool-Liste eines Vorgangs bleiben immer erhalten.
Die Größe des Tool-Angebots steht im Debug-Log (`Tool-Specs`: Anzahl, Zeichen,
Näherungstokens `chars/4`), die echte Prompt-Größe in der LLM-Antwort
(`usage.prompt_tokens`).

Schreibende Vorgänge (`side_effect: write`) können eine Bestätigung erzwingen
(`confirm`): Das Gateway fragt dann „Soll ich … ausführen? Sag ja oder nein."
und führt erst nach einem „ja" aus (gleiche Session, 60 s TTL, an die
Anfrage-`userId` gebunden). Lesende Vorgänge fragen nie nach. Die Schranke gilt
nur für den Vorgangspfad, nicht für die freie Agent-Route.

Zusätzlich kann ein Vorgang pro Tool die erlaubten Parameter festlegen
(`tool_params`). Das Tool-Schema im Prompt wird auf diese Felder gekürzt;
Argumente außerhalb der Liste weist die Engine zur Laufzeit ab
(Trace `tool.param_blocked`). Leer = alle Parameter erlaubt.

## Optionale Antwortsprache (Query-API)

`POST /api/query` akzeptiert neben `text`, `sessionId`, `userId` und `channel`
optional `language` (`"de"` oder `"en"`, strikt exakt; Groß-/Kleinschreibung
und Whitespace sind ungültig).

- Fehlt `language`, gilt das Setting `assistant_language`.
- **Vorrang:** Request-`language` > `assistant_language`.
- Ungültiger Wert → HTTP 400
  `{"error": "language muss de oder en sein", "code": "invalid_language"}`
  **vor** jeder Engine-/LLM-/Tool-Ausführung (keine Aufrufe).
- `processQuery` löst die Sprache einmal pro Request auf und reicht sie
  explizit durch (kein Modul-Global; ein Mid-flight-Sprachwechsel ändert den
  laufenden Request nicht).
- Der Antwortvertrag (`speech`, `ssml`, `display`, `followUp`/`keepOpen`)
  bleibt unverändert.
- Die Option ist die Schnittstelle für Alexa (Schritt 4); die Alexa-Lambda
  sendet in 0.17.0 noch keine Locale und bleibt `de-DE`.

## Antwortvertrag

Der Core liefert eine neutrale Antwort mit:

- `speech`: gesprochener Text
- `ssml`: Kennzeichen für bereits vorhandenes SSML
- `display`: optionaler Display-Inhalt
- `followUp` beziehungsweise `keepOpen`: Session für Rückfrage offen halten

Alexa-spezifisches Wrapping und APL liegen in der AWS Lambda, nicht in
Funktionen des Gateways.

## Sicherheitsgrenzen

- Admin-Oberfläche und `/admin/*` nur im vertrauenswürdigen Netz anbieten.
- Öffentlich nur `/api/query` anbieten und mit `API_TOKEN` schützen.
- Den Alexa-Trigger der Lambda auf die eigene Skill-ID beschränken.
- Secrets nur über lokale Konfiguration oder Secret Store übergeben.
- Dynamische HTTP-URLs nicht ins private Netz erlauben; freie URL-Felder
  (`type: "url"`) laufen über benannte Verbindungen (Loopback/Metadaten immer
  gesperrt, LAN nur per Checkbox + Ack).
- MCP-Werkzeuge mit URL-Abruf (z. B. `web_url_read` in `searxng` 1.0.5 und
  `brave-search` 1.1.5) laufen **nicht** über den Gateway-`http()`-SSRF-Schutz:
  die stdio-Brücke ruft URLs aus LLM-/Nutzerkontext im Gateway-Container ab;
  Abhilfen und Risiken stehen in den Paket-READMEs.
- Shell-Templates nur administrativ pflegen; `shell()` ist keine Sandbox
  (Prozessgruppe beendet Kindprozesse bei Timeout/Bufferlimit, `setsid` kann
  sich entziehen).
- Interne IDs nie vom Modell erfinden lassen.
- Schreibende Aktionen erst nach erfolgreichem Tool-Aufruf bestätigen.

## Weiterführende Dokumente

- `ARCHITECTURE.md` – technischer Hintergrund und Architekturregeln
- [Praxisrezepte](RECIPES.md) – aktuelle Anwendungsbeispiele
