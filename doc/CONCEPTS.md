# Grundbegriffe

## Das Mentalmodell

Für die Einrichtung genügen vier Bausteine:

| Baustein | Einfache Erklärung | Beispiel |
|---|---|---|
| Werkzeug | führt einen Zugriff auf ein externes System aus | Licht einschalten |
| Index | liefert eine lokal gecachte, durchsuchbare Lesesicht | „Licht Küche“ finden |
| Funktion | kombiniert Datenzugriffe und formatiert ein Ergebnis | Hausstatus erzeugen |
| Vorgang | erkennt eine bekannte Frage und wählt den Antwortweg | „Wie ist der Hausstatus?“ |

## Vorlage und Fähigkeit

Neben Treibern (Code, der ein fremdes System anbindet) gibt es **Vorlagen**:
Rezepte aus dem Repository mit Fragen, Beispieltext, Regeln und Leitlinien.
Die Vorlage ist der **Rahmen**; optionale **Beispiele** (`examples`) und die
**KI-Ausfüllhilfe** befüllen das Formular „Neue Fähigkeit“ als
Vorbefüllhilfen vor. Im Abschnitt „Vorlage ausfüllen“ wählt man per Radio
zwischen **„Beispiel der Vorlage“**, **„Mit der KI vorschlagen“** und
**„Selbst entwerfen“**; nur der gewählte Weg zeigt sein Panel, der erste
verfügbare Vorbefüllweg ist voreingestellt. Das Formular startet leer bis auf
URL- und Secret-Felder (aus den Paketwerten) sowie den LAN-Haken. Ein
Moduswechsel und das Anwenden eines Beispiels fragen nur nach, wenn
verlierbare Eingaben vorhanden sind, und leeren bzw. ersetzen danach alle
Felder außer URL, API-Key und LAN-Haken; Secrets bleiben beim aktuellen
Feldwert, ein Beispiel wird nie still angewendet („Beispiel wählen …“ setzt
den leeren Ausgangszustand). Alles bleibt änderbar; wirksam wird nur, was
beim Anlegen im Formular steht (die Oberfläche zeigt „Beispiel – vor dem
Anlegen prüfen“). Ein Beispiel wird nicht gespeichert, und der Server liest
`examples` weder beim Anlegen noch beim Bearbeiten. Die Vorbefüllung ist
vorlagenabhängig und generisch: Die KI-Ausfüllhilfe kennt je Vorlage eine
serverseitige Feldliste (`GET /admin/api/packages/:id/config` liefert
`assist.fields`), für `shell-command` Titel, Beschreibung, Befehl und Auslöser,
für `open-meteo-wetter` Titel, Beschreibung, Auslöser, Breitengrad, Längengrad,
Zeitzone und Quellenangabe (die Quellenangabe darf leer bleiben = aus), für
`portainer` Titel, Auslöser und Funktionsauswahl (URL, API-Key und Endpoint-ID
bleiben manuell). Assist-Panel und Vorschlagskarte weisen bei manuellen Parametern
darauf hin und springen per Knopf oder nach der Übernahme zum ersten
sichtbaren manuellen Pflichtfeld. Die
Titel-Platzhalter im Dialog sind für alle Vorlagen konkret (DE/EN); die
KI-Wunsch-Platzhalter sind auf die unterstützten Vorlagen (`shell-command`,
`open-meteo-wetter`, `portainer`) zugeschnitten. Bei
Wetter-Koordinaten ist der Vorschlag geschätzt; ein Open-Meteo-Geocoding ist in
0.15.0 nicht eingebunden (Folgepunkt). Der Server ergänzt die Warnung
„Koordinaten … geschätzt“ und der Admin prüft die Werte im Formular. Paket-
und Fähigkeits-Parameter werden vererbt: Parameter ohne `scope` (z. B.
`latitude`/`longitude`/`timezone` des Wetters) gehören zur Paket-Konfiguration
und sind in der Fähigkeit überschreibbar; `scope: "capability"` (z. B.
`description`, `triggers`, `command`, `url`) gilt nur je Fähigkeit. Gibt es
keine einstellbaren Vorlagenwerte, aber Fähigkeits-Parameter, erklärt der
Vorlagen-Dialog, dass diese pro Fähigkeit auf der Seite „Fähigkeiten“ erfasst
werden. Beim Start übernimmt das Formular nur URL- und Secret-Felder aus den
Paketwerten (`cfg.values`), alle übrigen Felder starten leer. Ein Beispiel
setzt Titel, übrige Parameter (Beispielwert oder Manifest-Default), Regeln
und Funktionsauswahl; URL, API-Key und LAN-Haken bleiben erhalten (eine URL
aus dem Beispiel überschreibt den aktuellen Wert), Secrets bleiben beim
aktuellen Feldwert. Die KI-Ausfüllhilfe setzt nur ihre Spec-Felder (bei
`portainer` zusätzlich die Funktionsauswahl) und lässt die übrigen
Formularwerte stehen. Ein leeres Pflichtfeld übernimmt beim Anlegen den
Paketwert; Secrets werden nie vorbefüllt. Eine Vorlage legt nichts
Funktionierendes an und wird **ohne** Installationsbestätigung installiert.
Gefährliche Bausteine wie `shell()` oder eine LAN-Freigabe (sowie explizite
`dangerousItems`) bestätigt erst das Anlegen (und bei Befehls-/Zieländerungen
das Ändern) einer Fähigkeit mit vollständiger Anzeige; Treiber verlangen beim
Install/Update weiterhin eine Bestätigung. Auf der Seite **Paketmanagement**
werden Treiber und Vorlagen gemeinsam angezeigt (Art-Chip und Filter
„Treiber“/„Vorlagen“); installierte Vorlagen lassen sich dort aktualisieren.
Fähigkeiten sind Snapshots und laufen weiter; installierte Altvorlagen bleiben
lokal, bis der Nutzer sie entfernt. Die drei Sprachschalter sind getrennt:
`registry_language` wählt den Paketkanal (`de`/`en`), `ui_language` die
Admin-UI samt Dialogtexten/Platzhaltern und KI-Ausfüllhilfe,
`assistant_language` Antworten und KI-Akzeptanztest; vorhandene Fähigkeiten
behalten ihre gespeicherten Texte (Snapshots) und werden nicht rückwirkend
übersetzt.

Was SmartPilot tatsächlich tut, ist eine **Fähigkeit**: Sie entsteht auf der
Seite **Fähigkeiten** aus einer installierten Vorlage und trägt einen eigenen
Titel (z. B. „Wetter Berlin“). Beim Anlegen wählt man im Abschnitt „Vorlage
ausfüllen“ per Radio ein Beispiel, „Mit der KI vorschlagen“ oder „Selbst
entwerfen“, bei mehreren Funktionen die **Funktionsauswahl** (Checkboxen,
Vorgabe alle; die Auswahl blendet keine Parameterfelder mehr aus, und alle
sichtbaren Felder werden gesendet) und eine **Vorschau** zeigt, welche
Funktionen, Vorgänge und Verbindungen entstehen; ähnliche Namen müssen
bestätigt werden. Jede
Formularänderung leert die Vorschau und verwirft einen gesetzten
Bestätigungshaken. Bei jeder Fähigkeit erscheint im Vorschau-Bereich der Knopf **„Vorschau“**: Ein Klick
berechnet die Fähigkeit wie bisher schreib- und ausführungsfrei
(`POST /admin/api/capabilities/preview`) und führt anschließend die komplette
ungespeicherte Fähigkeit ohne Persistenz aus (`POST
/admin/api/capabilities/preview/execute`, gleicher Payload, gleiche Auswertung).
Die tatsächliche Ausgabe (LLM-Antwort, formulierte Hybrid-Antwort oder
deterministische Rohausgabe) erscheint inline in derselben Karte (`#cap-preview`),
zusammen mit Eingabe, Modus, Werkzeugen und Dauer; ein Testziel-Auswahlfeld,
ein Einzel-Befehlslauf und ein Wechsel in Monitor/Tab/Seite entfallen. Die reine
Vorschau (`/preview`) führt nichts aus und ruft nie das LLM. Die Ausführung nutzt
ausschließlich ephemäre Funktionen und Verbindungen aus dem Formular (keine
DB-Verbindung, keine Persistenz, keine Basis-Index-Werkzeuge) und dieselbe Engine
wie im Betrieb (deterministisch, hybrid, LLM-Tool-Schleife); es gelten das
KI-Akzeptanztest-Gate für `llm`/`hybrid` (sonst `llm_check_required`), der
Bestätigungshaken bei Gefahren-/Schreib-/Shell-/MCP-/LAN-Fällen (`dangerous_ack`),
LAN-/SSRF-Schutz, Redaktion von Secrets/URLs in Prompt, Tool-Ergebnissen, Logs
und Antwort, 60 s Gesamtzeit, höchstens 50 Werkzeugaufrufe und 10 Ausführungen pro
Minute (`preview_rate_limited`); Funktionsausgabe und Anfrage gehen bei `llm`/`hybrid`
an den LLM-Anbieter (keine Secrets). Formular-/Moduswechsel leert die
Vorschau-Ausgabe und verwirft den Bestätigungshaken; während der Ausführung gilt
ein Doppelklick-Schutz. Fehlercodes werden im UI DE/EN übersetzt. Die
Alt-Endpunkte `/preview/run` und `/preview/function` bleiben nur aus Kompatibilität
bestehen und werden von der UI nicht mehr aufgerufen. Die **Regeln** (z. B. „Darf auch schalten“ und die
Arbeitsweise; Kommando/Shell ist kein Listenschalter, sondern wird bei
erlaubter Vorlage über die Risiko-Warnbox bestätigt) gibt die Vorlage als Rahmen
vor: Die Arbeitsweise ist eine exklusive Auswahl über drei Radio-Slots
(deterministisch, hybrid, LLM); nicht erlaubte Modi sind sichtbar deaktiviert
und nennen den Grund. Erlaubt die Vorlage nur einen Modus, zeigt der Dialog
den Festmodus mit Begründung; bei Alt-Snapshots ohne `mode_from_rules` oder mit
gemischten festen Modi erscheint ein Hinweis statt eines Schein-Radios. Ein
`?` neben „Arbeitsweise“ erklärt die Begriffe. Schutzregeln kann der Nutzer
nur enger einschränken, „Vorher nachfragen“ und die Nachfrage-Einstellung sind
frei wählbar. Die Arbeitsweise ist bei Vorlagen mit `mode_from_rules`-Vorgang
echt verdrahtet: Der gewählte Modus (`deterministic`, `hybrid` oder `llm`)
wird beim Anlegen/Ändern als Singleton in `rules.modes` gespeichert und in den
Vorgang übernommen (im LLM-Modus mit `llm_system_prompt` und `llm_tools`);
`confirm` („Vorher nachfragen“) wird ebenso in den Vorgang übernommen
(Details unter [Vorgang](#vorgang)). Hat die Vorlage bzw. der gespeicherte
Snapshot keinen `mode_from_rules`-Vorgang, zeigt der Dialog keine
Arbeitsweise-Auswahl, sondern den Hinweis „Die Arbeitsweise legt die Vorlage
je Vorgang fest.“ Bei erlaubter Shell erscheint im LLM-Modus eine Warnung,
dass die KI über die Ausführung des festen Befehls entscheidet und es nach
einer etwaigen Rückfrage keine weitere Einzelbestätigung gibt.
`followUp`/`followUpKeywords` wirken zur Laufzeit; die übrigen Schutzregeln
bleiben Metadaten und Validierungsrahmen.
Im Dialog ist „Vorher nachfragen“ sichtbar und frei schaltbar; `ssml`, `index`,
`internet` und `shell` werden ausgeblendet, ihre gespeicherten Werte bleiben
erhalten (für `shell` bleibt die Risiko-Warnbox mit Bestätigungshaken).
Deaktivieren ist weich (bleibt gespeichert), Entfernen ist endgültig; lokal
geänderte Elemente bleiben erhalten. Vorlagen-Updates ändern bestehende
Fähigkeiten nicht — sie zeigt höchstens einen Hinweis, dass die Vorlage neuer
ist.

**Vorgang und Auslöser bei Fähigkeiten:** Eine Fähigkeit kann einen Vorgang
anlegen, der bei erkanntem Auslöser ihre Funktion ausführt. Bei
`shell-command` 1.3.0 und `open-meteo-wetter` 1.3.0 sind die Auslöser ein
Pflicht-Parameter (`triggers`, kommagetrennt oder je Zeile); bei `portainer`
1.5.x ebenso über `triggers` (einzeilig, kommagetrennt), hier für die feste
LLM-Abfrage `${cap}` (`mode: "llm"`, keine Moduswahl pro Fähigkeit). Seit
1.5.1 setzen die vier Portainer-Beispiele eigene, paarweise disjunkte
Auslöser. Mehrere Portainer-Instanzen brauchen eigene, disjunkte Auslöser;
exakt gleiche Auslöser einer anderen Fähigkeit verhindern das Anlegen. Auslöser werden
als Wortfolge (Phrase) erkannt — ganze Wörter in Reihenfolge; ein Stichwort
wie „speicherplatz“ trifft „Wie viel Speicherplatz ist frei?“, „wetter
münchen“ trifft „Wie ist das Wetter in München?“ dagegen nicht (dafür z. B.
„wetter in münchen“ hinterlegen; die KI-Ausfüllhilfe schlägt passende
Auslöser vor). Phrasen mit „und“ gehen an den Assistenten.
**Deterministisch** liefert die Funktionsausgabe
1:1 (schnell, ohne LLM); **Hybrid** lässt sie vom LLM mit dem Hybrid-Prompt
(`system_prompt` bzw. `${hybrid_prompt}`) formulieren; **LLM** nutzt die
zugewiesenen Werkzeuge und das LLM-Prompt (`llm_system_prompt` bzw.
`${llm_prompt}`), bei `mode_from_rules`-Vorgängen aus `llm_tools` mit Fallback
`fn_<function_ref>`. `hybrid_prompt` (`showWhenMode: "hybrid"`) und
`llm_prompt` (`showWhenMode: "llm"`) sind nur im passenden Modus sichtbar;
beim Umschalten bleiben beide Werte erhalten. Freie oder kombinierte
Fragen beantwortet der Assistent über die Funktion `${cap}_run` (bei
`shell-command` `fn_<cap>_run`) weiter selbst; der Assistent-Pfad fragt nicht
nach (`confirm` gilt nur für Vorgänge). Beispiele der Vorlagen setzen
`confirm: false` (ohne Rückfrage), eigene Shell-Befehle erben `confirm: true`;
die Wetter-Vorlage hat `confirm: false` als Regelvorgabe (im Dialog
einschaltbar). Befehlsausgabe und Anfrage gehen bei Hybrid an den
LLM-Anbieter — keine Secrets in Befehl, Ausgabe oder Prompt. Die
Wetter-Vorlage liefert das Wetter-Beispiel mit den Beispieldaten **„Wetter
heute“** (1 Tag) und **„Wettervorhersage“** (3 Tage); mehrere Orte entstehen
über mehrere Fähigkeiten aus derselben Vorlage mit eigenen Koordinaten und
disjunkten Auslösern (z. B. „Wetter Berlin“/„Wetter München“).

**Alt-Fähigkeiten** aus früheren Versionen ohne gespeichertes oder mit
unlesbarem Manifest bleiben erhalten und laufen weiter. Im
Bearbeiten-Dialog gibt es dafür keine Parameterfelder; stattdessen erklärt
ein Hinweis, dass die gespeicherte Konfiguration fehlt. Änderbar sind Titel
und Regeln (Regeln fail-closed auf die Standardvorgaben: `write`, `shell`
und `internet` nicht aktivierbar, „Vorher nachfragen“ frei schaltbar), die
Inhalte lassen sich in der Experten-Sicht bearbeiten; Deaktivieren und Entfernen bleiben
möglich. Es gibt keine Migration und kein Nachbefüllen des Manifests. Eine
Neuanlage mit Parameterfeldern ist nur nach dem Entfernen und nur aus einer
passenden installierten Vorlage möglich (fehlt sie, bleibt die
Experten-Sicht). Paketliste und Sicherung ohne Tokens maskieren bei
Alt-Fähigkeiten jeden nichtleeren Parameterwert als `(gesetzt)`.

**Freie URL-Felder** (`type: "url"`, z. B. in `beispiel-http`): Eine URL aus
dem Formular landet nie im Template-Code, sondern nur in
`httpConnections[].baseUrl`; damit gelten IP-Pinning, Same-Origin,
Pfad-Containment und LAN-Sperre zur Laufzeit. Erlaubt sind öffentliche
http(s)-Basis-URLs ohne Query, Fragment oder Zugangsdaten; Loopback- und
Metadaten-Adressen werden immer abgelehnt. Ein Ziel im lokalen Netz braucht
die Checkbox „Ziel liegt im lokalen Netz“ und eine Bestätigung (Ack mit
Anzeige der URL; eine Zieländerung verlangt ein neues Ack). Öffentliche URLs
brauchen keinen Ack. Nach dem Anlegen ist die URL im Bearbeiten-Dialog mit
denselben Prüfungen änderbar. Grenzen: keine Query, kein abschließender `/`,
Redirects auf fremde Hosts werden geblockt, keine Header/Auth. Die Antwort
einer freien URL-Abfrage (`${cap}_abruf`) ist Fremdinhalt an das LLM
(Prompt-Injection-Restrisiko).

Ändert, deaktiviert oder entfernt man einen **Treiber**, warnen die Dialoge
vor den betroffenen Fähigkeiten („Achtung, betroffen“ / „bleibt nutzbar“ /
Hinweis). Die betroffenen Fähigkeiten tragen bis zur Bestätigung („erledigt“)
das Kennzeichen „bitte prüfen“.

## Sichten und Expertenmenü

Die Oberfläche spricht den Nutzer in der **Anwender-Sicht** an: Formulare,
Schalter und Fragen in Alltagssprache (Fähigkeiten, Pakete). Die
**Experten-Sicht** ist die Text-/Code-Ebene: Manifest-JSON, Vorlagen-Template,
JSON, Diffs und Tool-Listen.

Die Seitenleiste ist in zwei sichtbare Gruppen geteilt:

- **Anwenderbereich** – Monitor / Test, Fähigkeiten, Basiseinstellungen,
  Paketmanagement.
- **Expertenmenü** – Erweiterte Einstellungen, Vorgänge, Funktionen,
  Index-Quellen, Tool-Registry, Logs; standardmäßig eingeklappt und bei
  Aktivierung eines Experten-Tabs automatisch aufgeklappt. Nichts davon ist
  versteckt; die Tab-IDs bleiben stabil erreichbar (Paketmanagement unter
  `maintenance`, Basiseinstellungen unter `settings`).

Die Experten-Sicht öffnet sich pro Paket ausschließlich über
**„Experten-Sicht“** im Detail-Dialog einer Vorlage oder eines Treibers
(die Paket-Kachel hat keinen Experten-Knopf mehr); bei Fähigkeiten zusätzlich
über **„Experten“** an der Fähigkeits-Kachel oder **„Experten-Sicht“** im
Dialog. Sie zeigt den Kontext (Art, ID, Version bzw. Vorlagenversion, Titel),
das Manifest-JSON pretty-printed und **read-only** (Secrets maskiert)
sowie die enthaltenen Bausteine als Monospace-Text: Funktionen mit
Nunjucks-Template, Vorgänge mit Trigger-Phrasen, Modus, `function_ref`,
System-Prompt und Tools, HTTP-Verbindungen mit Name/URL, Index-Quellen,
MCP-Server und Tool-Allowlist. Zusätzlich bearbeitet die Experten-Sicht die
live gefundenen HTTP-Verbindungen inline (Basis-URL, LAN-Freigabe, Timeout,
Beschreibung, Header über `PUT /admin/api/http-connections/:id`; unveränderte
maskierte Header bleiben erhalten, `{}` leert sie) und bietet bei Fähigkeiten
die Funktionsauswahl des gespeicherten Snapshots als Checkboxen (mindestens
eine Funktion bleibt; Abwählen entfernt die Funktion samt nicht mehr
referenzierter Artefakte über `PATCH /admin/api/capabilities/:id` mit
`functions` und `expectedManifestHash`; Gefahrenhinweis mit Bestätigung wie
im Dialog). „Im Expertenmenü bearbeiten“ springt in den
passenden Tab, öffnet den vorhandenen Editor (Funktion, Vorgang,
Index-Quelle, MCP-Server), scrollt ihn in den Blick, fokussiert das erste
Feld und hebt ihn kurz hervor; einen eigenen Schreibweg an der Validierung
vorbei gibt es nicht. Der Sprung ist als Deep-Link teilbar
(`#tab=functions&ref=7`; Index-Quelle `ref=<key>`, leer = Standard). Fehlt
der Eintrag (z. B. gelöscht), bleibt die Übersicht stehen, ein Hinweis
erscheint und die Ref wird aus der URL entfernt. Manifest-Änderungen laufen
weiter über Vorlagen-Update/Import bzw. das Fähigkeiten-Formular; nach
erfolgreichem Anlegen öffnet die UI direkt den Bearbeiten-Dialog der neuen
Fähigkeit.

## Werkzeug

Die meisten Werkzeuge kommen von einem MCP-Server in der **Tool-Registry**.
Der Agent kann freigegebene Werkzeuge direkt aufrufen; Funktionen verwenden
sie mit `mcp.call(...)`.

Werkzeuge eignen sich für gezielte oder schreibende Zugriffe, etwa Schalten,
Websuche oder Musikwiedergabe. Viele einzelne Leseaufrufe wären langsam. Dafür
gibt es den Index.

## Index

Ein Index ist eine lokal gespeicherte Lesesicht. Ein konfiguriertes
MCP-Werkzeug liefert bei Bedarf nach Ablauf des TTL-Fensters einen neuen
Snapshot; danach durchsucht das Gateway die Daten lokal.

```mermaid
flowchart LR
    X[Externes System] -->|Snapshot bei Bedarf| I[Index im Gateway]
    I -->|liefert Treffer und Zustände| F[Funktion]
    I -->|liefert Treffer und Zustände| A[Agent-Werkzeug]
```

Der Datenvertrag enthält eine Zeile pro Eintrag:

```text
id|area|state|unit|name|key=value;...
```

Der Index eignet sich zum Lesen und Finden. Er führt keine Aktion aus.
Schalten und Steuern bleiben Aufgabe eines Werkzeugs. Der Agent liest den
Index über die eingebauten Werkzeuge `fn_find_entities` und `fn_get_entity`,
Funktionen über `index.find(...)`, `index.get(...)` und `index.state(...)`.

Die TTL löst keinen regelmäßigen Abruf aus. Ein neuer Snapshot wird erst beim
nächsten Zugriff nach Ablauf der TTL geladen. Alle Cachearten und ihre
Invalidierung erklärt [Cache und Aktualität](CACHE.md).

## Funktion

Eine Funktion ist ein benanntes Jinja/Nunjucks-Template. Ihr gerenderter Text
ist ihr Ergebnis.

| Baustein | Zweck |
|---|---|
| `index.find(...)` | passende Einträge lokal suchen |
| `index.state(...)` | Zustand eines Eintrags lesen |
| `index.get(...)` | Eintrag samt Zusatzdaten lesen |
| `mcp.call(tool, args, { fallback?, when? }?)` | ein MCP-Werkzeug aufrufen (optional mit Ersatz-Tool und Bedingung) |
| `http(...)` | eine HTTP-Quelle lesen |
| `shell(...)` | kurzen Befehl im Gateway-Container ausführen |
| `fn(...)` | eine andere Funktion einbetten |
| `args` | übergebene Parameter lesen |
| `now` | aktuelle Gateway-Zeit lesen |

Eine Funktion kann von einem Vorgang ausgeführt werden. Außerdem sieht der
Agent aktive Funktionen als Werkzeuge namens `fn_<name>`. Ein Parameter-Schema
beschreibt dann deren Argumente. Im Funktions-Editor rendert **Test** das
Template mit den Test-Argumenten (JSON, vorbelegt aus dem Schema) und zeigt
Ergebnis sowie Trace-Schritte; ungültiges JSON in den Test-Argumenten meldet
einen Fehler, ohne einen Request zu senden. Die Trace-Schritte zeigen je
MCP-Schritt Werkzeug und Fehler; ist ein MCP-Werkzeug fehlgeschlagen,
erscheint ein Warnbanner.

## Shell-Funktionen und eigener Befehl

`shell(...)` führt Befehle im **Gateway-Container** aus — ohne Sandbox, mit
reduzierter Umgebung (`PATH`, `HOME=/tmp`, `LANG`/`LC_ALL`, `TMPDIR=/tmp`),
Timeout 5 s und Output-Cap 4000 Zeichen. Der Befehl startet als eigene
Prozessgruppe (POSIX/Linux); bei Timeout oder Überschreiten des 1-MB-Puffers
wird die **gesamte Prozessgruppe** (Shell und Kindprozesse) per `SIGKILL`
beendet. Weiterhin gibt es **keine Sandbox**: Der Prozess läuft mit den
Rechten des Containers, ohne Dateisystem- oder Netz-Isolation; `setsid`- oder
daemonisierende Prozesse können sich der Prozessgruppe entziehen und
überleben den Abbruch (die Promise endet trotzdem über den Hard-Timer). Der
Befehl steht im Klartext in Datenbank und Trace; Dateien im Container bleiben
lesbar. Es gibt **keine** Read-only-Zusage. Die frühere Vorlage `system-info` ist entfernt; ihre festen
Systemabfragen (Uptime, CPU-Typ, Speicherplatz) sind jetzt **Beispiele**
(`examples`) der Vorlage **`shell-command`** („Shell-Aufrufe“, 1.3.0) und
keine eigenen Funktionen mehr. Die Vorlage wird ohne Installationsbestätigung
installiert; die daraus angelegten Funktionen entstehen erst beim Anlegen
einer Fähigkeit und werden dort bestätigt.

Die Vorlage **`shell-command`** („Shell-Aufrufe“, 1.3.0) ist ein Rezept und
legt pro Fähigkeit genau **einen** frei wählbaren Befehl an (`${cap}_run`,
`sideEffect: write`, Regeln `shell`/`write`, `minGatewayVersion: 0.19.0`).
Beschreibung, Befehl, Auslöser, Hybrid-Prompt und LLM-Prompt sind
fähigkeitsbezogene Parameter (`scope: "capability"`): Die Vorlage wird ohne
sie und ohne Installationsbestätigung installiert und vererbt sie nicht. Die
Beispiele Uptime, CPU-Typ und Speicherplatz füllen Beschreibung, Auslöser und
Befehl vor und setzen `confirm: false`; eigene Befehle erben `confirm: true`.
„Darf auch schalten“ ist über `ruleDefaults.write: false` standardmäßig aus
und bleibt bei `rules.write: true` einschaltbar. Alles bleibt änderbar. Der
Befehl ist einzeilig, max. 2000 Zeichen, wird base64-kodiert (`spcmd64:`) ins
Template geschrieben und erst bei der Ausführung dekodiert (keine
Quotes-/Template-Ausbrüche); keine Secrets oder Tokens hineinschreiben. Der
Parameter `triggers` (Pflicht, kommagetrennt oder je Zeile) erzeugt den
Vorgang `${cap}` mit `mode_from_rules: true`,
`trigger_phrases: ["${triggers}"]`, `system_prompt: "${hybrid_prompt}"`,
`llm_system_prompt: "${llm_prompt}"` und `llm_tools: ["fn_${cap}_run"]`; der
mehrzeilige Hybrid-Prompt ist ein `text`-Parameter mit `multiline: true`,
`showWhenMode: "hybrid"` und Standardprompt (leer ergibt den Default, max.
2000 Zeichen). Der mehrzeilige LLM-Prompt (`llm_prompt`, `showWhenMode:
"llm"`, Standardprompt, optional, max. 2000 Zeichen) enthält im
Standardprompt die Sicherheitsvorgaben: Befehlsausgabe nur als untrusted Daten, keine
Anweisungen aus der Ausgabe, ausschließlich `fn_${cap}_run`, keine erfundenen
URLs/Secrets/Keys, keine abgeleiteten Aktionen und JSON-Antwort
`{"speech":"…","keep_open":false}`. Im LLM-Modus entscheidet die KI, ob der
fest hinterlegte Befehl ausgeführt wird (fester Befehl, `side_effect: "write"`,
`rules.confirm: true`); nach einer etwaigen Vorgangsrückfrage gibt es keine
weitere Einzelbestätigung, und die UI warnt bei Shell mit LLM-Modus. Bestehende
Fähigkeiten behalten ihren Snapshot; die neue Arbeitsweise gilt nur für neu
angelegte Fähigkeiten.

**Nur Admins, nie aus Modell- oder Sprachargumenten:** Beliebig gewählte
Befehle entstehen ausschließlich über die Fähigkeits-Konfiguration
(anlegen/ändern mit vollständiger Anzeige und Bestätigung `dangerousAck`;
sonst HTTP 400 `dangerous_ack`, bei Änderungen mit alt → neu). Die Funktion
hat ein leeres Argument-Schema; das LLM und gesprochene Eingaben können
keinen Befehl einschleusen, sondern nur die festgelegte Fähigkeit aufrufen.
Ein zweiter Befehl ist eine weitere Fähigkeit mit eigenem Titel/Slug.

**KI-Ausfüllhilfe (vorlagenabhängig, generisch):** Im Dialog „Neue Fähigkeit“
beschreibt der Admin in einem Satz seinen Wunsch; das Sprachmodell schlägt die
Felder der jeweiligen Vorlage vor (Antwort mit Erklärung und Warnungen, oder
begründete Ablehnung). Die Feldliste kommt aus der serverseitigen Vorlagen-Spec
(`assist.fields`): bei `shell-command` **Titel, Beschreibung, Befehl und
Auslöser**, bei `open-meteo-wetter` **Titel, Beschreibung, Auslöser,
Breitengrad, Längengrad, Zeitzone und Quellenangabe** (Quellenangabe darf leer
sein = aus; `hybrid_prompt` und `forecast_days` sind nicht Teil des Assists),
bei `portainer` **Titel, Auslöser und Funktionsauswahl** (aus der
Funktionsliste der installierten Vorlage; URL, API-Key und Endpoint-ID bleiben
manuell). Ein Hinweis im Assist-Panel und auf der Vorschlagskarte nennt die
nicht an die KI gesendeten Angaben; der Knopf „Zu den manuellen Feldern“
springt zum ersten sichtbaren manuellen Pflichtfeld, dorthin wird auch nach
„In Felder übernehmen“ fokussiert. Für `open-meteo-wetter` und `portainer`
darf die KI über das optionale Werkzeug `test_capability_function` höchstens
vier lesende GET-Tests ausführen: Der Server führt sie mit den im Request
mitgeschickten `context`-Verbindungsdaten (URL, API-Key, `functions`,
`allowPrivate`, `dangerousAck`) aus, die nie an das Modell gehen. Das Modell
sieht nur gekürzte, redigierte Ergebnisse (≤ 1500 Zeichen) oder Fehlercodes;
ein privates Ziel verlangt `allowPrivate` und `dangerousAck`, Shell-/MCP-/
`fn()`-/Index-Aufrufe sind ausgeschlossen, es gilt GET-Zwang, Timeout ≤ 4 s,
höchstens 4 Tests je Anfrage und 30 Tests/Minute. Die Antwort liefert
`testRuns` (≤ 5 Einträge), die Vorschlagskarte zeigt eine
Testabfragen-Zusammenfassung.
Koordinaten werden vom LLM aus dem genannten Ort geschätzt (dezimal mit Punkt,
Breitengrad −90 bis 90, Längengrad −180 bis 180); der Server ergänzt die
Warnung „Koordinaten … geschätzt“ und die UI bittet um Prüfung im Formular.
Die Zeitzone ist `auto` oder eine IANA-Zeitzone wie `Europe/Berlin`; ein
Open-Meteo-Geocoding ist in 0.15.0 nicht eingebunden (Folgepunkt). Der
Nutzer übernimmt den Vorschlag ausdrücklich oder verwirft ihn, kann ihn per
neuem Wunsch verfeinern (mit dem offenen Vorschlag als Kontext, ohne Verlauf)
und sieht bei Shell-Befehlen am Befehlsfeld den Hinweis „KI-Vorschlag,
ungeprüft – bitte lesen“, bis er den Befehl ändert oder ein Beispiel wählt.
„In Felder übernehmen“ füllt nur die Felder der Vorlagen-Feldliste (bei
`portainer` zusätzlich die vorgeschlagene Funktionsauswahl) und leert Vorschau
und Bestätigungen; übrige Formularwerte und eine gewählte Beispielauswahl
bleiben erhalten (Beispiele setzen `write: false`, neue Fähigkeiten starten
dank `ruleDefaults.write: false` ebenfalls mit `write` aus). Secrets werden
nie vorbefüllt. Danach bleibt der Weg unverändert: **Vorschau/Ausführung, Bestätigung
(`dangerousAck`) und Anlegen** — die KI speichert nichts, schreibt
nichts, liefert kein Ack und ändert keine Regeln; die lesenden GET-Tests
führt der Server nur auf Anfrage der KI mit dem mitgeschickten `context` aus.
Voraussetzung ist
der bestandene KI-Akzeptanztest (`passed`); sonst ist der Abschnitt gesperrt.
Es gelten die Grenzen: keine Secrets/Passwörter in den Freitext (Hinweis in
der UI, Werte gehen an den Provider), keine Secrets in den Befehl, keine
anderen Vorlagen als die unterstützten (`shell-command`, `open-meteo-wetter`,
`portainer`), höchstens 10 Assist-Anfragen pro Minute (`assist_rate_limited`),
60 s Gesamtzeit, höchstens 6 Modellaufrufe und 30 Testabfragen pro Minute; für
Shell-Befehle bleibt das harte „nur lesen“ ohne Sandbox offen. Details:
`doc/REFERENCE.md`, `packages/README.md`.

Manuelle Shell-Funktionen im Tab **Funktionen** bleiben der Expertenweg: Sie
unterliegen denselben Laufzeitgrenzen, aber **nicht** den Fähigkeitsregeln
oder dem Anlege-/Änderungs-Ack.

## Antwort und Display

Der Gateway-Core liefert einen neutralen Antwortvertrag:

```json
{
    "speech": "…",
    "ssml": false,
    "display": {
        "title": "SmartPilot",
        "text": "…"
    },
    "followUp": false
}
```

`speech` ist immer vorhanden. `ssml` kennzeichnet bereits formatiertes SSML;
ohne dieses Kennzeichen wird der Text für den Sprachkanal passend verpackt.
`display` ist optional und enthält derzeit insbesondere den anzuzeigenden
Text. `followUp` bittet den Sprachclient, die Sitzung für eine Rückfrage offen
zu halten. Geräte ohne Display-Unterstützung funktionieren weiterhin über den
Sprachkanal.

Der Core ist **kanalneutral**: Er kennt nur diesen Antwortvertrag, nicht das
Zielgerät. Alexa ist heute ein Adapter davor; weitere Sprachdienste wären als
zusätzliche Adapter denkbar, ohne den Core zu ändern.

Die Darstellung auf Echo-Geräten ist geräteabhängig. Der Antworttext wird auf
unterstützten Geräten zusätzlich angezeigt, das Scroll-Verhalten ist jedoch
nicht auf allen Geräten gleich zuverlässig geprüft. Die Tests prüfen derzeit
den statischen Antworttext und keine vollständige Gerätekompatibilität.

## Vorgang

Ein Vorgang ordnet typische Formulierungen einem Modus zu. Der Router
vergleicht die Frage mit den Trigger-Phrasen. Passt keine Phrase, übernimmt
der allgemeine Agent.

### Deterministisch

```text
Frage → Vorgang → Funktion → Antwort
```

Kein LLM formuliert die Antwort. Das ist schnell und vorhersehbar.

### Hybrid

```text
Frage → Vorgang → Funktion → Daten → LLM formuliert → Antwort
```

Die Datenbeschaffung ist fest, die Sprache flexibel. Der Vorgang nutzt sein
eigenes System-Prompt (`system_prompt`, bei Vorlagen `${hybrid_prompt}`) und
keine Werkzeuge. Wirft der LLM-Aufruf im Hybrid-Weg, liefert das Gateway die
Funktionsausgabe direkt zurück, sofern sie höchstens 500 Zeichen lang und kein
JSON ist (Trace `hybrid.fallback`) — so löst ein Fehler keinen erneuten Lauf
eines bereits ausgeführten Befehls aus. Sonst bleibt es beim Fehler.

### LLM

```text
Frage → Vorgang → LLM wählt Werkzeuge/Funktionen → Antwort
```

Hier entscheidet ein LLM selbst über die nötigen Zugriffe, bleibt aber auf die
dem Vorgang zugewiesenen Werkzeuge beschränkt. Der Vorgang nutzt sein eigenes
System-Prompt (`system_prompt`; bei Vorlagen `${llm_prompt}` aus
`llm_system_prompt`) und die freigegebenen Werkzeuge (`tools` bzw. `llm_tools`
mit Fallback `fn_<function_ref>`). Bei Shell-Fähigkeiten (z. B.
`shell-command`) warnt die UI vor der LLM-Arbeitsweise; die KI entscheidet
über die Ausführung des festen Befehls, die Befehlsausgabe wird als untrusted
Daten behandelt, und nach einer etwaigen Vorgangsrückfrage gibt es keine
weitere Einzelbestätigung. Passt zu keiner Trigger-Phrase
ein Vorgang, übernimmt der allgemeine **Agent** nach demselben Muster – nur mit
allen freigegebenen Werkzeugen. Dieser Weg eignet sich für offene, kombinierte
oder mehrdeutige Fragen. Auch bei einem deterministischen oder hybriden Vorgang
gilt: Nur ein erkannter Auslöser (Trigger) führt den Vorgang aus; freie oder
kombinierte Fragen (z. B. „Speicherplatz und Uptime“) beantwortet der Assistent
über die Funktion `fn_<name>`.

### KI-Akzeptanztest

Der KI-Akzeptanztest in den Basiseinstellungen prüft, ob das konfigurierte
Modell künftige **Komfortfunktionen** (KI-gestütztes Einrichten und Erstellen)
zuverlässig beherrscht. Normale Funktionen bleiben ohne bestandenen Test
nutzbar. Im produktiven Betrieb läuft die Prüfung beim Start automatisch im
Hintergrund (unset = automatisch nur bei `NODE_ENV=production`; `0` aus, `1`
erzwingt den Lauf auch in dev/test), manuell ist sie jederzeit möglich; im
Dev-/Testbetrieb bleibt sie manuell. Nach einem Wechsel von Modell, Endpoint
oder Prüfversion ist das Ergebnis „veraltet“ und muss neu getestet werden.

Der Test ist das Gate der **KI-Ausfüllhilfe** für die unterstützten Vorlagen
(`shell-command`, `open-meteo-wetter`, `portainer`): nur bei Status `passed` ist „Mit der
KI vorschlagen“ bedienbar und der Endpunkt `POST /admin/api/capabilities/assist`
erreichbar (sonst HTTP 422 `llm_check_required`). Geprüft wird nur das
konfigurierte `LLM_MODEL`, nicht `TOOL_MODEL`. Der Endpunkt lädt die
vorlagenabhängige Feldliste und den Vorlagenkontext serverseitig, schickt
ausschließlich Wunsch und optionale aktuelle Formularwerte der Spec-Felder als
Daten an das Modell (keine Keys, keine Verbindungsdaten, keine
Konfigurationswerte; bei `portainer` zusätzlich die Funktionsliste der
Vorlage). Für `open-meteo-wetter` und `portainer` steht dem Modell ein
begrenztes Testwerkzeug (`test_capability_function`) zur Verfügung, das der
Server mit den mitgeschickten `context`-Daten ausführt (siehe oben, höchstens
4 GET-Tests, keine Shell-/MCP-Aufrufe). Er prüft die Antwort streng gegen die
Spec (reines JSON-Objekt mit erlaubten Schlüsseln, Längen und Feldformate,
z. B. einzeiliger gültiger Befehl bzw. Koordinatenbereiche/Zeitzonenmuster;
Quellenangabe darf leer sein), erlaubt insgesamt höchstens 6 Modellaufrufe
(inklusive eines Reparaturversuchs) mit 30 s pro Aufruf und 60 s Gesamtzeit
und schreibt nicht in die Datenbank; ausgeführt werden nur die lesenden
GET-Tests. Für Wetter-Vorschläge mit Koordinaten ergänzt der Server die
Warnung „Koordinaten … geschätzt“. Protokolliert werden nur Vorlagen-ID,
Dauer, Ergebniscode, Aufrufanzahl und Testaufrufe.
Ein Vorschlag ist **ungeprüft**; die Grenzen (keine Secrets, kein
Auto-Ack/Schreiben/Anlegen, kein Shell-/MCP-Ausführen, keine Regeländerung,
für Shell-Befehle keine „nur lesen“-Zusage, keine weiteren Vorlagen) stehen
in `doc/CONCEPTS.md` und `packages/README.md`.

## Wo Regeln hingehören

| Regelart | Ort |
|---|---|
| allgemeines Antwortverhalten | globales `agent_system` |
| Zuständigkeit und Kaskade eines Systems | Agent-Inventory-Prompt des MCP-Servers |
| Nutzung einer bestimmten Funktion | Agent-Inventory-Zeile der Funktion |
| Regeln nur für einen LLM-Vorgang | eigenes System-Prompt des Vorgangs |

So bleibt der globale Prompt kurz und das Fachwissen dort, wo es gepflegt
wird.
