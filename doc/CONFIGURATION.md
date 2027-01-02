# Gateway konfigurieren

## Ziel

Dieses Kapitel beschreibt die Reihenfolge der Parametrierung. Einzelne Felder
und Grenzen stehen in [Referenz](REFERENCE.md).

## Empfohlene Reihenfolge

1. **Admin-Token** in den **Basiseinstellungen** eintragen und **Token speichern**
   (getrennt von **Einstellungen speichern**).
2. **Basiseinstellungen** (Assistentenname, Anzeigename, Nachfrage,
   Gedächtnis) und bei Bedarf **Erweiterte Einstellungen** (Laufzeitwerte)
   prüfen.
3. **Optional:** unter **Paketmanagement** fertige Pakete installieren — sie
   legen Server, Index und Funktionen in einem Schritt an. Ohne Paket die
   Schritte 4–6 von Hand gehen.
4. Systeme in der **Tool-Registry** verbinden.
5. **Index-Quellen** einrichten.
6. Funktionen anlegen und mit **Ausführen** testen.
7. Vorgänge anlegen.
8. Den Gesamtweg unter **Monitor / Test** prüfen.
9. Erst danach Alexa anbinden.

## Basiseinstellungen und Erweiterte Einstellungen

Beim ersten Start werden Standardwerte angelegt (`assistant_language` folgt
dabei `SEED_ASSISTANT_LANGUAGE`, sonst `de`; `ui_language` startet `de`).
Bestehende Datenbankwerte werden dabei nicht überschrieben. Jeder Tab hat ein
eigenes **Speichern**; der Block **Admin-Token** in den Basiseinstellungen
speichert das Token dagegen separat über **Token speichern**.
**Defaults wiederherstellen** (Tab „Erweiterte Einstellungen“) setzt alle
Einstellungen außer der Index-Konfiguration
(`entity_index*`) und dem internen Seed-Marker `seed_profile` zurück und damit
beide Sprach-Settings auf `de`.

### Basiseinstellungen (Anwenderbereich)

| Einstellung | Empfehlung für den Einstieg |
|---|---|
| Assistentenname (`assistant_name`) | kurz und aussprechbar; Grundlage von Begrüßung und Identität |
| Antwortsprache (`assistant_language`) | `de` (Standard) oder `en`; steuert Engine-Sprechtexte, LLM-Sprachinstruktion, Hybrid, Hilfe, Router/Klassifikation, Zeitkontext und KI-Akzeptanztest; wirkt ab der nächsten Anfrage ohne Reload |
| Sprache der Oberfläche (`ui_language`) | `de` (Standard) oder `en`; steuert Admin-UI (Felder, Dialoge, Hinweise, Datums-/Zahlenformate), KI-Ausfüllhilfe, Index-Assistent und die Login-Seite (Basiseinstellung); Wechsel nach Speichern mit Reload (siehe „Antwort- und UI-Sprache“) |
| Anzeigename (`display_title`) | Name in Admin-UI und Echo-Show-Display |
| Ähnlichkeitserkennung (`fuzzy_global`) | An: ungefähre Formulierungen werden erkannt; Aus: nur exakte Trigger-Phrasen |
| Nachfrage offen halten (`session_followup`) | `yes` (immer offen), `no` (keine automatische Nachfrage), `llm` (Modell entscheidet per `keep_open`, Standard). Gilt als Default für Fähigkeiten, die nichts Eigenes setzen (`followUp: inherit`). Altwerte werden kompatibel abgebildet: `0`→`no`, `beides`→`llm`, `keyword`→`yes` |
| Gedächtnis (`memory_turns`, `memory_minutes`) | Standard beibehalten; `memory_scope=session` begrenzt den DB-Recall auf die eigene Sitzung (Mehrpersonenhaushalte) |
| KI-Akzeptanztest | Status der Prüfung für Komfortfunktionen (künftig KI-gestütztes Einrichten und Erstellen); normale Funktionen bleiben ohne Test nutzbar. Im produktiven Betrieb wird beim Start automatisch im Hintergrund geprüft, „KI-Akzeptanztest starten“ ist jederzeit manuell möglich (im Dev-/Testbetrieb nur manuell, außer `LLM_CHECK_ON_STARTUP=1` erzwingt ihn; `LLM_CHECK_ON_STARTUP=0` schaltet den Auto-Lauf ab). Das Ergebnis ist an Modell, Endpoint und Prüfversion gebunden und wird bei Änderung „veraltet“; einen Zeitablauf gibt es nicht |

### Erweiterte Einstellungen (Expertenmenü)

| Einstellung | Empfehlung für den Einstieg |
|---|---|
| Modell | nicht hier: `LLM_MODEL` steht in der `.env` (Wechsel = Neustart) |
| Tool-Runden (`max_tool_iterations`) | Standard beibehalten |
| Tool-Deadline (`tool_deadline_ms`) | innerhalb des verfügbaren Antwortfensters halten |
| Agent-Tool-Auswahl (`agent_tools`, `agent_tool_limit`) | nur tatsächlich benötigte Werkzeuge erlauben |
| Paketsprache (`registry_language`) | Auswahlfeld `de` (Deutsch, Standard) / `en` (English) in den Erweiterten Einstellungen; wählt den Sprachkanal der Paket-Registry (`packages/<lang>/`); getrennt von `assistant_language` und `ui_language` |
| Session-Keywords (`session_keywords`) | Fallback im Modus `llm`: enthält die Frage ein Keyword, bleibt die Session offen. Gilt nur für Fähigkeiten ohne eigene Weiter-Wörter (`followUpKeywords`), z. B. im freien Agenten oder bei Fähigkeiten ohne eigene Liste |
| Verbatim-Logs (`log_verbatim`) | `1` (Standard) speichert Frage/Antwort; `0` speichert nur Metadaten |
| Log-Aufbewahrung (`log_retention_days`) | Standard 30 Tage (1–3650) |
| Agent-Prompt-Karte | systemische Prompts (`agent_system`, `agent_inventory`) |

### Paketsprache (`registry_language`)

Das Setting ist in den **Erweiterten Einstellungen** ein Auswahlfeld mit `de`
(Deutsch, Standard) und `en` (English) und wählt den Sprachkanal der Registry:
`de` liest `packages/de/`, `en` liest `packages/en/` (dieselben Paket-IDs,
englische Namen, READMEs, Auslöser und Ausgaben; 14 Pakete). Es gilt immer
**ein Kanal pro Instanz**.

- **Tolerantes Lesen im Backend:** Akzeptiert wird das Muster
  `^[a-z]{2}(-[a-z]{2})?$` (Leerraum wird entfernt, Groß-/Kleinschreibung
  normalisiert); fehlende oder anders ungültige Werte fallen auf `de` zurück.
  `registry_language` gehört nicht zur strengen Sprachvalidierung von
  `assistant_language`/`ui_language`: Ein per API oder DB gesetzter Fremdwert
  (z. B. `fr`) bleibt serverseitig aktiv (der Kanal `packages/fr/` liefert
  dann 404); das Select zeigt ohne passende Option `de` und normalisiert beim
  nächsten Speichern der erweiterten Einstellungen auf `de`.
- **Umschalten** ändert nur die Registry-Quelle: Index-Liste, Manifeste sowie
  Vorschau/README-Link kommen aus `packages/<lang>/`. Installierte Pakete
  werden **nicht** abgemeldet oder gelöscht, wechseln **nicht** automatisch und
  behalten ihr gespeichertes Manifest (Snapshot), bis du sie einzeln im
  Paketdialog neu installierst. Es gibt keinen Datenverlust.
- **Mismatch-Anzeige:** Weichen die Manifest-Sprache des installierten
  Snapshots und die Sprache des Registry-Eintrags im aktiven Kanal in der
  Basissprache voneinander ab (z. B. `de` vs. `en`), zeigt die Paket-Kachel
  einen Chip („Installiert: DE · Registry: EN“ / „Installed: DE · Registry:
  EN“). Der Detail-Dialog nennt installierte Sprache und Registry-Sprache und
  beschriftet **Neu installieren** als „Auf EN neu installieren“ /
  „Reinstall in EN“. Kein Chip erscheint, wenn die Registry offline ist oder
  einen Fehler liefert, bei lokalen Paketen ohne Registry-Eintrag, bei
  Altbestand ohne bekannte Manifest-Sprache (`language: null`) oder bei
  gleicher Basissprache (`de-DE` vs. `de`).
- **Hinweisbanner `#pkg-language-notice`:** Unter der Statuszeile erscheint ein
  Banner, wenn `ui_language` und `registry_language` verschieden sind; der
  Button „Registry auf EN/DE umstellen“ setzt nur `registry_language` auf die
  aktuelle UI-Sprache (`PUT /admin/api/settings`) und lädt Bootstrap sowie
  Pakete neu; installierte Pakete bleiben unverändert. Zusätzlich weist das
  Banner (Singular/Plural) auf vorhandene Mismatches hin und empfiehlt, die
  betroffenen Pakete im Paketdialog neu zu installieren; für diesen reinen
  Mismatch-Hinweis gibt es keinen Switch-Button.
- Das englische Paket startet mit der Version des deutschen Pakets: Bei
  gleicher Version erscheint **kein Update-Badge** — Reinstall nutzen.
- Reinstall ist ein Upsert: Bei Vorlagen werden Manifest, Titel und Regeln
  ersetzt, bei Treibern die Items aktualisiert; lokal geänderte Items bleiben
  ohne `take` erhalten (`keep`/`take`). `dangerousAck`, `expectedVersion` und
  die Parametervalidierung bleiben unverändert; ein Reinstall derselben Version
  aus dem aktiven Kanal ist möglich.
- **Bestehende Fähigkeiten bleiben Snapshots** (Titel, Auslöser, Templates);
  auch der Rückwechsel stellt alte Fähigkeitstexte nicht wieder her. Für
  Englisch die EN-Vorlage aus `packages/en` (mit `registry_language=en`) neu
  installieren bzw. eine neue Fähigkeit daraus anlegen; Trigger werden nicht
  automatisch übersetzt.
- Ein **frischer Erststart-Seed ist standardmäßig deutsch**, unabhängig von
  `registry_language`; mit `SEED_ASSISTANT_LANGUAGE=en` wählt er die englische
  Beispielvorlage (siehe „Antwort- und UI-Sprache“).
- Der Paketkanal ist getrennt von `assistant_language` und `ui_language`
  (siehe unten); Admin-UI und Engine folgen ab 0.17.0 diesen beiden
  Einstellungen, System-Prompts/Seeds bleiben deutsch als Referenz
  (EN-Laufzeitinstruktion am Promptende), Alexa bleibt bis Schritt 4 `de-DE`.
  Technische IDs und Keys sind in beiden Kanälen gleich.
- Für paralleles DE/EN zwei Instanzen nutzen (z. B. Dev und `testinstall`).
  Details: [packages/README.md](../packages/README.md),
  [packages/README.en.md](../packages/README.en.md).

### Antwort- und UI-Sprache (`assistant_language`, `ui_language`)

Seit 0.17.0 steuern zwei getrennte Einstellungen (jeweils `de`/`en`, Standard
`de`) die Sprache von Antworten und Oberfläche; sie sind unabhängig von
`registry_language` (Paketkanal) und voneinander:

| Setting | Steuert |
|---|---|
| `assistant_language` | Engine-Sprechtexte, LLM-Sprachinstruktion, Hybrid, Hilfe, Router/Klassifikation, `nowContext` und KI-Akzeptanztest (`llmCheck`) |
| `ui_language` | Admin-UI inklusive Felder, Dialoge, Hinweise, Datums-/Zahlenformate sowie KI-Ausfüllhilfe (`capabilityAssist`) und Index-Assistent (`indexAssistant`); außerdem die Login-Seite (Basiseinstellung) |

- **Werte/Defaults:** nur `de` oder `en`, Default `de`. Der DB-Reader für
  Admin-UI/KI (`getUiLanguage()`) fällt bei fehlendem oder ungültigem Wert auf
  `de` zurück (nur exakt `en` gilt als Englisch; `EN`, `fr`, leer oder
  Whitespace → `de`). Für die Login-Seite gilt dagegen `getLoginUiLanguage()`:
  nur exakt `de` → Deutsch; `en`, fehlend, leer, ungültig oder unlesbar →
  Englisch.
- **Settings-API:** `PUT /admin/api/settings` prüft `assistant_language` und
  `ui_language` strikt **vor** allen Schreibvorgängen (atomar); ein ungültiger
  Wert beantwortet den ganzen Request mit HTTP 400
  `{"error": ..., "code": "invalid_language"}`, andere Keys desselben Requests
  werden nicht gespeichert. Bootstrap liefert `settings` und
  `settingDefaults`. Backup/Restore exportiert die Keys wie alle Settings;
  beim Restore werden `assistant_language` und `ui_language` strikt (`de`/`en`)
  **vor** jeglicher Änderung geprüft und ungültige Werte atomar mit HTTP 400
  `invalid_language` abgelehnt. Alte Sicherungen ohne die Keys bleiben
  zulässig (Defaults/Reader fallen auf `de` zurück), gültige Werte werden
  wiederhergestellt.
- **Schema:** bleibt **13**, keine Migration. Fehlende Sprach-Keys werden beim
  Start idempotent angelegt (`INSERT OR IGNORE`), vorhandene Werte bleiben
  unangetastet. `SEED_SETTINGS` enthält beide (`de`); **Defaults
  wiederherstellen** setzt beide auf `de` (Index-Konfiguration `entity_index*`
  und `seed_profile` bleiben wie bisher unberührt).
- **UI (`ui_language`):** Wechsel wird beim Speichern übernommen und lädt die
  Seite neu. Die Login-Seite hat keinen Sprachumschalter mehr; ihre Sprache
  folgt der gespeicherten Basiseinstellung `ui_language`. Das Frontend holt
  dazu relativ `GET /admin/login-config` (unter `BASE_PATH`, außerhalb
  `/admin/api`, ohne Session; nur `{ "ui_language": "de" | "en" }`,
  `Cache-Control: no-store`, Timeout 2 s, bei DB-Fehler 200 `en`) und wechselt
  danach auf `de`/`en`; der Login-POST an `login` funktioniert auch bei
  Config-/Netzwerkfehler sofort. Statisches HTML/JS ist englisch; für den Login
  wird kein `localStorage` verwendet. Eine frische Datenbank hat Seed
  `ui_language=de`, der Login ist dort zunächst deutsch. Die Admin-UI nutzt
  `localStorage` `smartpilot.ui_language` weiter nur als Komfort-Cache (kein
  Token); nach dem Bootstrap gilt der Serverwert. Übersetzt sind alle Tabs,
  Expertenmenü, Dialoge, `alert`/`confirm` und Datums-/Zahlenformate;
  `data-i18n*` setzt nur `textContent`/Attribute (kein HTML).
- **Antwort (`assistant_language`):** wirkt ab der nächsten Anfrage ohne
  Reload. `POST /api/query` akzeptiert optional `language` (`de`/`en`, exakt);
  die Anfrage hat Vorrang vor `assistant_language` (siehe
  [Referenz](REFERENCE.md#optionale-antwortsprache-query-api)). Die Sprache wird
  einmal pro Request aufgelöst und explizit durchgereicht.
- **KI:** KI-Ausfüllhilfe und Index-Assistent folgen `ui_language`,
  KI-Akzeptanztest dem `assistant_language` (DE/EN-Fragen, Grader und Details;
  gleiche Task-IDs und Schwellen). Dialogtexte und Platzhalter im
  Fähigkeiten-Dialog folgen ebenfalls `ui_language`; Titel-Platzhalter sind für
  alle Vorlagen konkret (DE/EN), KI-Wunsch-Platzhalter nur für die
  unterstützten Vorlagen (`shell-command`, `open-meteo-wetter`, `portainer`)
  spezifisch.
  Der LLM-Check-Fingerprint enthält die
  Sprache: DE bleibt bitgleich, EN hat einen eigenen Hash; ein Sprachwechsel
  `de`↔`en` macht das Ergebnis `stale`. Gespeichert wird optional `language`
  (Alt-Ergebnisse ohne Feld gelten als `de`), `LLM_CHECK_VERSION` bleibt `1`.

**`SEED_ASSISTANT_LANGUAGE`:** optionale `.env`-Variable (`de`/`en`, Default
`de`; nur exakt `en` aktiviert Englisch). Sie setzt bei frischer oder fehlender
Zeile den Initialwert von `assistant_language` (vorhandene DB-Werte bleiben)
und wählt beim Erstseed die englische Beispielvorlage
(`open-meteo-weather.manifest.json`, zusätzlich im Image; DE-Dateiname/-pfad
und Berlin-Werte unverändert). Eine fehlende EN-Datei blockiert den Start
nicht; `SEED_PROFILE`, `seed_profile` und `ui_language` bleiben unverändert.
Die Variable wirkt nur beim Erstseed bzw. beim Anlegen fehlender Sprach-Keys,
nicht rückwirkend auf eine bestehende Datenbank.

**Bewusste Grenzen:**

- Installierte Fähigkeiten, Pakete, Vorlagen und Trigger werden **nicht**
  übersetzt (Snapshots). Für Englisch die EN-Vorlage aus `packages/en` mit
  `registry_language=en` neu installieren bzw. eine neue Fähigkeit anlegen;
  keine automatische Trigger-Übersetzung.
- Nutzereditierte DB-Prompts und Beschreibungen werden nicht umgeschrieben.
  Im EN-Modus wird eine statische EN-Sprachinstruktion ans Promptende
  angehängt (idempotent); harte eigene DE-Formatregeln im Prompt bleiben
  Sache des Nutzers. `seedPrompts` bleibt DE-Referenz.
- **Alexa bleibt bis Schritt 4 `de-DE`:** Skill-Interaktionsmodell und
  Lambda-Sprechtexte/Stimme sind deutsch; bei `assistant_language=en` liefert
  das Gateway den englischen Kern, Alexa rahmt ihn weiter deutsch (deutsche
  Stimme/Texte) — Übergang, EN-Tests über Monitor/API. In 0.17.0 wird keine
  Locale an die Lambda weitergegeben; die `language`-Schnittstelle bereitet
  Schritt 4 vor. Die Python-Tests der Lambda bleiben unverändert.
- Die Backend-API-Rohtexte bleiben deutsch (DE-Vertrag unverändert; kein
  `Accept-Language`). Die EN-UI übersetzt clientseitig über den
  Fehlerkatalog (stabile `code`s plus verankerte bekannte Textmuster); ein
  unbekannter Backend-Fehler zeigt eine generische EN-Statusmeldung statt
  deutschem Rohtext, `rawText` bleibt verfügbar. Neue Backend-Fehler ab
  0.17.0 tragen einen stabilen `code`.

## Agent-Prompts

### `agent_system`

Hier steht nur allgemeines Verhalten:

- finales Antwortformat
- Umgang mit aktuellen Daten
- Aktion ausführen, bevor sie bestätigt wird
- Rückfragen bei echter Mehrdeutigkeit
- Kürze und Sprechbarkeit

### `agent_inventory`

Dies ist der allgemeine Rahmen des Werkzeugkatalogs. Aktive Funktionen und
MCP-Systeme ergänzen ihn zur Laufzeit. Domänenspezifische Kaskaden gehören an
das jeweilige System oder die jeweilige Funktion.

## Tool-Registry

Ein Eintrag verbindet einen MCP-Server.

### Streamable HTTP

Benötigt Name, URL und gegebenenfalls Bearer-Token. **Tools abfragen** prüft
die Verbindung und zeigt die veröffentlichten Werkzeuge.

### stdio

Das Gateway startet einen lokalen Prozess. Befehl und Pakete müssen in der
tatsächlichen Gateway-Laufzeitumgebung vorhanden sein, bei Docker also im
Container.

### Agent-Inventory-Prompt

Beschreibe knapp:

- wann das System zuständig ist
- welche Aufrufreihenfolge gilt
- welche IDs ausschließlich aus Ergebnissen übernommen werden
- wann eine Rückfrage statt eines Aufrufs nötig ist

**Prüfung:** **Tools abfragen** zeigt die erwarteten Werkzeuge.

## Index-Quellen

Eine Index-Quelle definiert:

- MCP-Werkzeug und Argumente
- Extraktion oder Transformation ins Pipe-Format
- Cache-Zeit `ttlMs`
- optionale Aliase, Stopwörter und Domain-Hinweise

`ttlMs` ist die Gültigkeitsdauer eines geladenen Snapshots, kein
Polling-Intervall. Ein neuer MCP-Aufruf entsteht erst beim nächsten Zugriff
nach Ablauf der TTL. Hinweise zur Wahl des Werts stehen unter
[Cache und Aktualität](CACHE.md#ttl-wählen).

Ein leerer Key ist der Standard-Index. Ein benannter Index wird als zweites
Argument angesprochen:

```jinja
{{ index.find('lautsprecher küche', 'ma') }}
```

Die Basis-Werkzeuge `fn_find_entities` / `fn_get_entity` akzeptieren optional
`args.index`, damit der Agent jede benannte Quelle durchsuchen kann. Liegt der
Key erst zur Renderzeit fest, werden alle konfigurierten Quellen vorgewärmt.

**Prüfung:** Die Probe-Abfrage liefert erwartbare IDs, Namen und Zustände.

## Funktionen

Lege zuerst Name, Beschreibung und Template an. Führe das Template aus, bevor
du es speicherst.

Parameter-Schema und Agent-Inventory-Zeile sind nur nötig, wenn der Agent die
Funktion gezielt als `fn_<name>` verwenden soll. Argumentierte Funktionen
brauchen ein JSON-Schema mit Pflichtfeldern.

## Vorgänge

### Trigger

Trage mehrere natürliche Nutzerfragen ein, je eine pro Zeile. Teste eine
wörtliche Phrase und mindestens eine leichte Abwandlung. Bei Fähigkeiten mit
`mode_from_rules` (`shell-command`, `open-meteo-wetter`) stammen die Trigger
aus dem Pflicht-Parameter „Auslöser“ (`triggers`): kommagetrennt oder je
Zeile, getrimmt, leere Einträge entfallen; bei `portainer` (feste
LLM-Abfrage `mode: "llm"`, keine Moduswahl pro Fähigkeit) ebenfalls über den
Pflicht-Parameter `triggers` (einzeilig, kommagetrennt), der die Aktion
`${cap}` mit `trigger_phrases: ["${triggers}"]` speist. Mehrere Portainer-
Instanzen brauchen eigene, disjunkte Auslöser; exakt gleiche Auslöser einer
anderen Fähigkeit lehnt das Anlegen ab. Auslöser werden als Wortfolge
(Phrase) erkannt — ganze Wörter in dieser Reihenfolge, Groß-/Kleinschreibung
und Satzzeichen egal; `wetter münchen` trifft „Wie ist das Wetter in
München?“ nicht (dazwischen liegt „in“), dafür z. B. `wetter in münchen`
hinterlegen. Die KI-Ausfüllhilfe schlägt passende Auslöser vor; die Vorschau
zeigt Trigger-Kollisionen, exakt gleiche Auslöser lehnt das Anlegen ab.
Phrasen mit „und“ greifen nicht, weil kombinierte Fragen an den Assistenten
gehen.

### Modus

- feste Ausgabe: `deterministic`
- feste Daten, flexible Sprache: `hybrid`
- offene Werkzeugwahl: `llm`

**Vorgang vs. Agent:** Ein Vorgang gilt nur bei erkanntem Auslöser. Freie oder
kombinierte Fragen übernimmt immer der Agent; die Funktion bleibt als
`fn_<name>` verfügbar. Die Arbeitsweise einer Fähigkeit ist eine exklusive
Auswahl (deterministisch, hybrid, LLM) und wird als Singleton in
`rules.modes` gespeichert (Alt-Arrays werden mit Priorität `llm` vor `hybrid`
vor `deterministic` verdichtet). Bei `mode_from_rules`-Vorgängen
(`shell-command` 1.3.0, `open-meteo-wetter` 1.3.0 u. a.) steuert diese
Arbeitsweise den Vorgang: `deterministic`, `hybrid` oder `llm`; `rules.confirm`
wird zu `confirm` des Vorgangs. Im LLM-Modus kommen `system_prompt`/`tools` aus
`llm_system_prompt`/`llm_tools` (Fallback `system_prompt` bzw.
`fn_<function_ref>`). Fehlt `rules.modes` in der API-Anfrage und erlaubt die
Vorlage `deterministic`, gilt `['deterministic']` (sonst der erste erlaubte
Vorlagen-Modus als Singleton). Ohne `mode_from_rules`-Aktion bleibt die
Arbeitsweise eine Regel-Angabe ohne Laufzeitwirkung; den Vorgang pflegst du im
Expertenmenü. Vorlagen ohne `mode_from_rules` bzw. mit gemischten festen Modi
zeigen einen Hinweis statt eines Schein-Radios; erlaubt eine Vorlage nur einen
Modus, erscheint ein sichtbarer Festmodus mit Begründung.

**Modus im Vorgangs-Editor (`PUT /admin/api/actions/:id`):** Bei einer
`mode_from_rules`-Aktion einer Fähigkeit (nicht beim Umbenennen)
synchronisiert der Modus-Edit `packages.rules.modes` als Singleton atomar in
einer Transaktion; `llm` ist im Vorlagenrahmen des Snapshots erlaubt, ein
nicht erlaubter Zielmodus wird mit HTTP 400
`code: "invalid_action_mode_for_rules"` abgelehnt (kein Schreibvorgang). Bei
einem echten Moduswechsel werden `mode`/`system_prompt`/`tools` der Zielaktion
aus der aufgelösten Snapshot-Aktion nachgezogen und `package_items.content_hash`
atomar aktualisiert (kein Schein-Konflikt); andere Regeln und das
Snapshot-Manifest bleiben unverändert, Fehler rollen zurück. Die
Arbeitsweise-Auswahl im Fähigkeitendialog folgt damit dem Vorgangs-Editor; die
Antwort enthält additiv `rulesSynced` (boolean; `true` bei Synchronisation,
sonst `false`), der Aktionseditor zeigt Modus-Sperre/Sync-Hinweis verständlich
(DE/EN) an. Andere Aktionen bleiben unverändert.

**Hybrid- und LLM-Prompt:** Im Vorgang ist `system_prompt` das eigene
System-Prompt für `hybrid`; bei Vorlagen kommt es als `${hybrid_prompt}` aus
dem gleichnamigen Parameter (`type: "text"`, `multiline: true`,
`showWhenMode: "hybrid"`, `scope: "capability"`, max. 2000 Zeichen; leer oder
nur Leerzeichen ergibt serverseitig den Default). Für den LLM-Modus steht
`llm_system_prompt` bereit; bei Vorlagen kommt es als `${llm_prompt}` aus dem
gleichnamigen Parameter (`type: "text"`, `multiline: true`,
`showWhenMode: "llm"`, `scope: "capability"`, max. 2000 Zeichen, optional,
leer ergibt den Default) und `llm_tools` liefert die nicht-leere Tool-Liste
(Fallback `fn_<function_ref>`). `hybrid_prompt` und `llm_prompt` sind nur im
jeweils passenden Modus sichtbar; beim Umschalten bleiben beide Werte erhalten.
Hybrid-Vorgänge haben keine Werkzeuge; die Daten kommen fest aus der Funktion.
Wirft der LLM-Aufruf und ist die Funktionsausgabe höchstens 500 Zeichen lang
und kein JSON, liefert das Gateway sie direkt zurück (Trace `hybrid.fallback`),
statt einen bereits gelaufenen Befehl erneut auszulösen. Bei Shell-Fähigkeiten
warnt die UI im LLM-Modus, dass die KI über die Ausführung des festen Befehls
entscheidet und nach einer etwaigen Vorgangsrückfrage keine weitere
Einzelbestätigung erfolgt; die Ausgabe ist untrusted Daten, `side_effect`
bleibt `write` und keine Sandbox gilt.

**Anbieter- und Sicherheitshinweis:** Bei Hybrid gehen Befehlsausgabe und
Anfrage an den konfigurierten LLM-Anbieter. Keine Secrets, Tokens oder
Passwörter in Befehl, Ausgabe oder Hybrid-Prompt schreiben. `side_effect`
bleibt `write` (kein „nur lesen“-Versprechen); Prompt-Injection aus der
Ausgabe kann ohne Werkzeuge nur den Antworttext verfälschen. Die Bestätigung
(`confirm`) gilt nur für den Vorgangspfad; der Agent-Pfad ruft Funktionen ohne
Rückfrage auf. Beispiele der Vorlage `shell-command` setzen `confirm: false`,
eigene Befehle erben `confirm: true`; `ruleDefaults.write: false` lässt neue
Fähigkeiten mit „Darf auch schalten“ aus starten, einschaltbar bei `write: true`.

### Erlaubte Tools

Die Auswahl begrenzt die Tool-Schemas in LLM- und Hybrid-Vorgängen. Ein
deterministisches Funktionstemplate verwendet seine konfigurierten
Datenbausteine unabhängig davon. Angehakte Einträge bedeuten „freigegeben";
keine Auswahl bedeutet „keine". Budgets pro Werkzeug (Spalte `budget` der
Funktionen; die Basis-Lesetools sind fest auf 2 bzw. 3 gesetzt) verhindern
Schleifen.

### Wirkung und Bestätigung

- **Wirkung**: „nur lesend" kennzeichnet Vorgänge ohne Datenänderung (z. B.
  Statusabfragen). „schreibend" ist der Standard und deckt alle Änderungen ab.
- **Bestätigung**: Nur schreibende Vorgänge können „Bestätigung vor dem
  Ausführen" verlangen. Das Gateway führt dann nicht sofort aus, sondern
  fragt „Soll ich … ausführen? Sag ja oder nein."; erst ein „ja" in derselben
  Session (max. 60 s, an die Anfrage-`userId` gebunden) startet den Vorgang.
  „nein“ oder eine andere Äußerung verwirft die Anfrage. Die Bestätigung gilt
  nur für den Vorgang: Die freie Agent-Route ruft dieselben schreibenden
  Funktionen und MCP-Werkzeuge ohne Rückfrage auf.
- **Tool-Parameter**: Optional lässt sich pro Tool festlegen, welche Parameter
  erlaubt sind (Feld „Tool-Parameter", JSON `tool_params`, z. B.
  `{"ha_set_todo_item": ["entity_id", "item", "status"]}`). Das Modell sieht
  nur diese Felder; zusätzliche Argumente weist das Gateway zur Laufzeit ab.
  Leer = keine Einschränkung.
- Bestehende Vorgänge bleiben unverändert (Default: schreibend, ohne
  Rückfrage).

### Funktion und PUT-Verhalten

- **Daten aus Funktion**: Pflicht bei `deterministic` und `hybrid`.
- **`function_args`**: feste Argumente für die zugewiesene Funktion (z. B.
  `{"road": "A24"}`); das Template liest sie als `args`.
- Ein `PUT` ist ein **Full-Replace** für die meisten Felder: ein fehlendes Feld
  wird geleert (System-Prompt, Trigger, Daten aus Funktion, `function_args`).
  Beim Bearbeiten den vollständigen Body senden.
- Sonderfall **erlaubte Tools**: `tools: []` heißt bewusst „ohne Tools"
  (z. B. Hilfe-Vorgang); fehlt das `tools`-Feld, bleibt es unverändert
  (Standard: alle).
- Sonderfall **Modus bei `mode_from_rules`**: Ein Moduswechsel am Vorgang
  synchronisiert die Arbeitsweise der zugehörigen Fähigkeit als Singleton
  (siehe „Modus im Vorgangs-Editor“); `llm` ist im Vorlagenrahmen des
  gespeicherten Snapshots erlaubt, ein nicht erlaubter Zielmodus (z. B. `llm`
  bei einem Alt-Snapshot ohne `llm`) wird mit HTTP 400
  `code: "invalid_action_mode_for_rules"` abgelehnt.

**Prüfung:** Der Monitor-Trace zeigt den erwarteten Vorgang und nur die
beabsichtigten Werkzeugaufrufe.

## Backup und Restore

Über die Schaltfläche **„Sicherung herunterladen“** (Tab
Paketmanagement) exportiert das Gateway die Konfiguration als JSON (`GET
/admin/api/backup`, optional `?tokens=1`); `POST
/admin/api/backup/restore` (`{ backup, confirm: true }`) spielt sie zurück.
Die Antwort enthält additiv `{ ok: true, kindFallbackCount,
kindConflictCount }`: Fehlendes oder ungültiges `kind` wird abgeleitet
(explizit gültig gewinnt; sonst `template_id`/`source === 'capability'` →
capability; sonst lesbares Manifest → `derivePackageKind`; sonst `driver` als
Fallback und Zählung); Widersprüche eines expliziten `kind` zu den
Fähigkeits-Indizien werden nur gezählt. Der Vorlagen-Hinweis
`template_update_available` ist nur `true`, wenn das gespeicherte
Snapshot-Manifest lesbar ist, `snapshot.version === row.version` gilt, beide
Versionen SemVer sind und die installierte Vorlage echt neuer ist.

## Modellwahl

Das Modell muss:

- Tool-Calling unterstützen
- zuverlässiges JSON erzeugen
- innerhalb des Zeitbudgets antworten
- deutsche gesprochene Anfragen robust verstehen

Reasoning-Modelle lösen komplexe Kaskaden oft besser, benötigen aber mehr Zeit
und ein ausreichend großes Ausgabe-Budget.

## Installierte Pakete

Installierte Pakete zeigen ihre Parameter unter **Paketmanagement →
installierte Paket-Kachel anklicken → Konfiguration**. Die Ansicht wird aus
dem Manifest abgeleitet
(`label`, `help`, `type`, `required`, `secret`) — es gibt keine
paketspezifische Oberfläche. Speichern ändert nur die Parameter: Version,
Quelle und Installationszeitpunkt bleiben unverändert
(`configOnly`). Secrets werden maskiert; ein leeres Feld behält den
bisherigen Wert.

Lokal geänderte Zeilen bleiben beim Speichern erhalten (Konflikt „keep“).
Ändert ein Parameter den Inhalt eines gefährlichen Feldes (`shell()`,
`command`, `args`, `env`), verlangt das Speichern erneut eine Bestätigung.
Ausnahme: Ein Secret-Parameter, der exakt als `${param}` in einer
`env`-Variable mit Namen auf `KEY`/`TOKEN`/`PASSWORD`/`SECRET` steht, löst bei
reinem Wertwechsel kein Ack aus ([`packages/README.md`](../packages/README.md)).
Im Konfigurationsdialog erscheinen Gefahrliste, Hinweis und
Bestätigungs-Checkbox erst, nachdem das Speichern ohne Bestätigung abgelehnt
wurde (`dangerous_ack`).

Werte, die bewusst kein Parameter sind (z. B. eine Region), werden weiterhin
im jeweiligen Editor (MCP-Server, Funktion, Index) angepasst.

**Paket- vs. Fähigkeits-Parameter:** Parameter einer Vorlage ohne `scope`
(z. B. `latitude`, `longitude`, `timezone` von `open-meteo-wetter`) stehen in
den Grundeinstellungen des Pakets und werden an neue Fähigkeiten vererbt;
in der Fähigkeit sind sie überschreibbar, und ein leeres Pflichtfeld erbt beim
Anlegen den Paketwert. Parameter mit `scope: "capability"` (z. B.
`description`, `triggers`, `command`, `hybrid_prompt`) sowie `type: "command"`
und `type: "url"` gehören nur zur Fähigkeit, werden beim Vorlagen-Install nicht
abgefragt/gespeichert und nicht an Fähigkeiten vererbt. Ein explizit leeres
optionales Feld eines `scope: "capability"`-Parameters bleibt leer gespeichert
(z. B. `attribution: ""` schaltet die Quellenangabe dauerhaft aus); fehlt das
Feld beim Bearbeiten, bleibt der bestehende Wert, und leere Template-Parameter
ohne `scope` erben weiterhin den Paketwert. Beim Wählen eines konkreten
Beispiels bleiben aktuelle nicht-geheime Formularwerte für Parameter erhalten,
die das Beispiel nicht setzt (z. B. manuelle Koordinaten oder eine geleerte
Quellenangabe); „— leer —“/Reset übernimmt `cfg.values` bzw. den
Manifest-Default. Secrets bleiben leer. Vererbung und Reset gelten innerhalb
des installierten Pakets (Sprachkanal, in dem es installiert wurde): Ein
Wechsel von `registry_language` ändert weder Paket- noch Fähigkeitswerte; ein
EN-Reinstall ersetzt Manifest, Titel und Regeln der Vorlage, bestehende
Fähigkeiten bleiben Snapshots (siehe „Paketsprache (`registry_language`)“).

**Parameter-Constraints und URL-Felder:** Zahlenfelder mit `minimum`/`maximum`/
`integer` (nur `type: "number"`) prüft der Server bei Create, Preview,
Preview-Ausführung (`POST /admin/api/capabilities/preview/execute`),
Preview-Run (Alt-Endpunkt, Kompatibilität), PATCH sowie Paket-Update/-Config als Dezimalstring mit Punkt
(kein Komma/Exponent, endlich, optional ganzzahlig, inklusive Grenzen; kein
stilles Begrenzen); ungültige Werte/Änderungen → HTTP 400
`code: "invalid_param_value"` + `param`. Unveränderte Altwerte (z. B.
`forecast_days=9`) bleiben per Großvater bei PATCH/Update erlaubt. Freie
URL-Felder (`type: "url"`) sind immer `scope: "capability"`, stehen nur in
`httpConnections[].baseUrl` (nie im Template-Code) und werden mit
`validateUrlValue` geprüft: Loopback-/Metadaten-Adressen immer gesperrt,
private LAN-Ziele nur per Checkbox „Ziel liegt im lokalen Netz“ + Bestätigung
(`allowPrivate` im Fähigkeitsformular, nicht im Manifest).

**KI-Ausfüllhilfe pro Vorlage:** „Mit der KI vorschlagen“ kennt die
Feldliste der jeweiligen Vorlage (`GET /admin/api/packages/:id/config` →
`assist.fields`): `shell-command` füllt Titel, Beschreibung, Befehl und
Auslöser; `open-meteo-wetter` füllt Titel, Beschreibung, Auslöser, Breitengrad,
Längengrad, Zeitzone und Quellenangabe (die Quellenangabe darf leer bleiben =
aus; `hybrid_prompt` und `forecast_days` sind nicht Teil des Vorschlags);
`portainer` füllt Titel, Auslöser und optional eine Funktionsauswahl aus der
Vorlage (ungeprüft; optional begrenzte lesende GET-Tests mit den manuell
eingetragenen Verbindungsdaten, die nie an das Modell gehen) — URL, API-Key
und Endpoint-ID nimmt die KI nicht entgegen und schlägt sie nicht vor, sie
bleiben manuelle Eingaben. Ein Hinweis im Assist-Panel und auf der Vorschlagskarte
erinnert daran; der Knopf „Zu den manuellen Feldern“ springt zum ersten
sichtbaren manuellen Pflichtfeld (auch automatisch nach der Übernahme). Die
KI schätzt Koordinaten aus dem genannten Ort (0.15.0: vom LLM, Warnung
„Koordinaten … geschätzt“, bitte im Formular prüfen); ein Geocoding-Dienst ist
nicht eingebunden.

## Wetter-Fähigkeit (Open-Meteo)

Die hier genannten deutschen Namen, Auslöser und Texte gelten für den Kanal
`de`; im Kanal `en` liefert dieselbe Vorlage englische Namen („Weather
(Open-Meteo)“), Auslöser und Ausgaben (siehe
[packages/README.en.md](../packages/README.en.md)).

Die Vorlage `open-meteo-wetter` 1.3.0 („Wetter (Open-Meteo)“, `minGatewayVersion:
0.19.0`) legt pro
Fähigkeit die Funktion `${cap}_run` und den Vorgang `${cap}` an (drei
Arbeitsweisen deterministisch, hybrid und LLM; `hybrid_prompt`/`llm_prompt`
mit `showWhenMode: "hybrid"`/`"llm"`, `llm_system_prompt: "${llm_prompt}"` und
`llm_tools: ["fn_${cap}_run"]`). Der Ort ist
frei wählbar; Standard ist **Berlin** (`latitude` `52.52`, `longitude`
`13.405`, `timezone` `auto`). Die drei Parameter haben kein `scope` und stehen
in den **Grundeinstellungen des Pakets**; eine Änderung dort wirkt nicht
rückwirkend für bereits angelegte Fähigkeiten. In der Fähigkeit überschreiben
`latitude`/`longitude` (`type: "number"`, Dezimalzahl mit Punkt; Breitengrad
−90 bis 90, Längengrad −180 bis 180) und `timezone` (`auto` = Standort oder
IANA-Name wie `Europe/Berlin`, nicht URL-encodiert) den Paketwert; ein leeres
Pflichtfeld übernimmt beim Anlegen den Paketwert. Für weitere Orte legst du
eine weitere Fähigkeit aus derselben Vorlage mit eigenem Titel, eigenen
Koordinaten und disjunkten Auslösern an (z. B. „Wetter München“ mit
`wetter münchen, wetter in münchen`). **Server-Validierung:** Server und
Formular prüfen `latitude` (−90..90), `longitude` (−180..180) und
`forecast_days` (ganze Zahl 1–3) auf Punkt-Dezimalformat (kein Komma, kein
Exponent) und Bereich; ungültige Werte oder Änderungen werden mit HTTP 400
(`code: "invalid_param_value"`, `param`) abgelehnt (nie still begrenzt).
Unveränderte Altwerte (z. B. `forecast_days=9`) bleiben per Großvater beim
Bearbeiten erlaubt; eine echte Änderung auf ungültig wird abgelehnt. Die
Zeitzonen- und Attributionsregeln prüft **nur der KI-Assistent**; Formular und
Server validieren `timezone` und `attribution` außerhalb des Assists nicht.
Die Template-Klemmung auf 1–3 bleibt für Alt-Snapshots harmlos.

Die Beispiele **„Wetter heute“** (`forecast_days: 1`) und
**„Wettervorhersage“** (`forecast_days: 3`) füllen das Formular vor.
`forecast_days` (`type: "number"`, `minimum: 1`, `maximum: 3`, `integer: true`)
wählt, ob heute, heute + morgen oder heute bis übermorgen ausgegeben werden;
andere Werte/Änderungen lehnt der Server mit HTTP 400 ab (kein stilles
Begrenzen); die API-URL fragt fest 3 Tage ab und cacht 10 Minuten.
**Quellenangabe:**
`attribution` (Default `Quelle: Open-Meteo.com (CC BY 4.0)`) erscheint als
eigene Zeile; Feld leeren blendet sie aus — bei CC BY 4.0 die Quelle dann
anderweitig nennen (z. B. im Hybrid-Prompt/System; Lizenz
<https://creativecommons.org/licenses/by/4.0/>). **Rückfrage:** `confirm` ist
in den Regeln standardmäßig `false` (ohne Rückfrage) und im Fähigkeiten-Dialog
einschaltbar; der Assistent-Pfad fragt nicht nach. **KI-Koordinaten:** „Mit
der KI vorschlagen“ füllt auch Koordinaten, Zeitzone und Quellenangabe vor;
die Koordinaten sind in 0.15.0 vom LLM geschätzt (Warnung im Formular, bitte
prüfen), ein Open-Meteo-Geocoding ist nicht eingebunden (Folgepunkt). Der
Standard-Hybrid-Prompt nennt die Quelle, wenn sie in den Daten steht; der
Standard-LLM-Prompt verlangt die Nutzung ausschließlich von `fn_${cap}_run`,
behandelt die Wetterdaten als untrusted Daten und antwortet als JSON.
Bestehende Fähigkeiten aus 1.2.0 (ohne `llm`) behalten ihren Snapshot und
lehnen `llm` mit HTTP 400 ab. Release-Hinweis: Beim Gateway-Release 0.20.0
`minGatewayVersion` der geänderten Vorlagen (DE+EN) auf `0.20.0` heben und den
Registry-Index neu erzeugen. Open-Meteo: Die Free API
ist ohne Key nur für **nicht-kommerzielle Nutzung** (inklusive Home
Automation) innerhalb der Limits (< 10.000 Anfragen/Tag, 5.000/Stunde,
600/Minute pro IP/Anwendung) gedacht; **kommerzielle Nutzung** erfordert einen
Paid-Plan mit Key (`customer-api.open-meteo.com`, nicht Teil des Pakets);
Self-Hosting ist möglich.

## Konfigurationsebenen

| Ebene | Inhalt | Beispiele |
|---|---|---|
| `.env` | Secrets und Start-Infrastruktur (vor dem Prozessstart fest) | `ADMIN_TOKEN`, `API_TOKEN`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `TRUST_PROXY`, `SEED_PROFILE`, `SEED_ASSISTANT_LANGUAGE` |
| Basiseinstellungen (Admin-UI) | Anwenderwerte | `assistant_name`, `assistant_language`, `ui_language`, `display_title`, `fuzzy_global`, `session_followup`, `memory_turns`, `memory_minutes` |
| KI-Akzeptanztest | Karte in den Basiseinstellungen, kein Setting-Key (Ergebnis liegt intern als `llm_check_result` in der DB) | Modell/Endpoint/Prüfversion/Sprache, Button „KI-Akzeptanztest starten“ |
| Erweiterte Einstellungen (Admin-UI) | Betriebs-Tuning zur Laufzeit | `llm_max_tokens`, `llm_reasoning_effort`, `max_tool_iterations`, `tool_deadline_ms`, `registry_language`, `agent_tools`, `agent_tool_limit`, `http_timeout_ms`, `http_body_cap`, `http_headers`, `http_private_allow`, `session_keywords` |
| Paket-Parameter | Werte eines installierten Pakets | `host`, `token`, `port` (aus `manifest.params`) |
| DB-Tabellen | Inhalte | Vorgänge, Funktionen, Prompts, MCP-Server, Logs |

**Ein Parameter hat genau eine Quelle.** Startwerte (Tokens, Ports, Pfade,
LLM-Endpunkt, Modell) stehen ausschließlich in der `.env`; Betriebswerte
(Token-Budget, Tool-Runden, Deadline, HTTP-Grenzen, Gedächtnis) ausschließlich
in den Einstellungen (Basiseinstellungen/Erweiterte Einstellungen) der Admin-UI, mit einem Default im Code. Für
Betriebswerte gibt es bewusst keine Umgebungsvariable: eine Änderung dort wäre
sonst wirkungslos, sobald das Feld einmal in der UI gespeichert wurde.

Ein Setting mit leerem Wert fällt auf den Code-Default zurück.
`TRUST_PROXY` gehört hinter einen Reverse-Proxy gesetzt (Hops, z. B. `1`),
sonst sieht das Gateway nur die Proxy-IP.

`http_headers` trägt Zugangsdaten für `http()`-Ziele (JSON
`{"host[:port]":{"Header":"Wert"}}`; `host:port` gewinnt vor `host`). In der
Admin-API ist der Wert maskiert; ein leeres Feld lässt ihn unverändert, `{}`
entfernt alle Einträge. Die Header gehen nur an exakt passende Ziele, auch
nach Redirects. `http_private_allow` ist die ausdrückliche Ausnahme für
dynamische `http()`-URLs ins private Netz (kommagetrennte exakte Hosts, z. B.
`192.0.2.10:9000`).

## Wo gehört welcher Token hin?

Das Gateway spricht über drei Wege mit fremden Systemen. Der Token gehört zu
dem Weg, über den aufgerufen wird — nicht in das erstbeste Feld:

| Aufruf | Token liegt | Beispiel |
|---|---|---|
| MCP-Werkzeug (`mcp.call`) | MCP-Server, Feld `auth_token`/`env`/`headers` | Home Assistant, Music Assistant, MQTT, SearXNG |
| Paket-Parameter (`${param}`) | Parameter des installierten Pakets (`secret: true`) | `ma_token`, `mqtt_password` |
| `http('name:/pfad')` | benannte HTTP-Verbindung (`http_connections`) | `portainer` |
| `http('http://host/pfad')` | Grundeinstellung `http_headers` | nur Ausnahmefälle |

`http_headers` ist also **kein** Sammelbecken für alle Zugangsdaten: Die
Tokens von MCP-Servern und Paketen stehen dort nie.

## Verbindung oder `http_headers`?

| | Benannte Verbindung | `http_headers` |
|---|---|---|
| Ziel | fest (Base-URL im Eintrag) | roh, zur Laufzeit gebildet |
| Im Template sichtbar | ja: `http('portainer:/api/…')` | nein |
| LAN-Freigabe, Timeout, `enabled` | pro Verbindung | global über eigene Felder |
| Empfohlen für | feste, wiederkehrende Systeme | dynamische Hosts (z. B. aus `args`) |

**Regel:** Ein Ziel gehört entweder in eine Verbindung oder in
`http_headers` — nie in beides. Beispiel mit zwei Zielen:

```json
{
  "192.0.2.10:9000": { "X-API-Key": "ptr_…" },
  "api.example.org": { "Authorization": "Bearer …" }
}
```

`192.0.2.10` steht für ein privates Ziel; die Adresse ist für Dokumentation
reserviert. Der Wert ist ein Header, kein Token in der URL.

## HTTP-Verbindungen

Benannte Verbindungen kombinieren Base-URL, Header und eine explizite
LAN-Freigabe; sie sind der empfohlene Weg für feste Systeme und ergänzen
`http_headers` nur für rohe oder dynamische URLs. Pflege über die Admin-API
`/admin/api/http-connections` oder das Paket-Manifest `httpConnections`; in der
Experten-Sicht einer Fähigkeit oder Vorlage lassen sich die live gefundenen
Verbindungen inline bearbeiten (Basis-URL, LAN-Freigabe, Timeout, Beschreibung,
Header). Eine eigenständige Verbindungsliste in der Admin-UI fehlt weiterhin
(Issue #36). Header sind in Admin-Antworten maskiert; `{}` löscht sie;
unveränderte maskierte Werte bleiben beim Speichern erhalten. Nach einer
Schlüsselrotation den Eintrag ersetzen.

## Abnahme

- Tool-Registry zeigt die erwarteten Werkzeuge.
- Jede Index-Quelle besteht ihre Probe.
- Jede Funktion liefert über **Ausführen** ein Ergebnis.
- Jeder Vorgang nimmt im Monitor die erwartete Route.
- Der Agent sieht nur benötigte Werkzeuge.
- Fehler und Laufzeiten sind in Trace oder Logs sichtbar.
