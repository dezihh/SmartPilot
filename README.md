# SmartPilot

**Ein Router für Fragen: beliebige Quellen rein, Antwort per Sprache raus.**

English overview and quick start: [README.en.md](README.en.md).

SmartPilot nimmt eine Frage entgegen, entscheidet, woher die Antwort kommt, und
gibt sie aus — heute per **Alexa** oder in der **Weboberfläche**. Weitere
Kanäle (auch Open-Source-Speaker) sind als Adapter vorgesehen. Alles läuft
self-hosted in Docker; Quellen werden **per Parametrierung** angebunden, nicht
per Code.

Alexa ist dabei ein Kanal, keine Voraussetzung: Das Gateway ist allein
benutzbar, die erste Antwort gibt es im Browser.

## Schnellstart

Voraussetzungen: Docker mit Compose-Plugin und ein **OpenAI-kompatibler
LLM-Endpunkt mit Tool-Calling** (Base-URL, API-Key, Modellname — Cloud oder
lokal, egal).

```bash
mkdir smartpilot && cd smartpilot
curl -LO https://github.com/dezihh/SmartPilot/releases/latest/download/compose.yaml
curl -LO https://github.com/dezihh/SmartPilot/releases/latest/download/env.example
mv env.example .env
# .env ausfüllen: ADMIN_TOKEN, API_TOKEN, LLM_BASE_URL, LLM_API_KEY, LLM_MODEL
docker compose up -d
```

Läuft auf `amd64` und `arm64` (Raspberry Pi 4/5, Rock64, NAS). Im Verzeichnis
liegen danach nur `compose.yaml`, `.env` und `data/`.

1. `http://<host>:3000/admin` öffnen, Login mit `ADMIN_TOKEN`.
2. Tab **Monitor / Test**: erste Frage stellen.
3. Beim Erststart ist die **Vorlage `open-meteo-wetter`** (Beispielstandort
   Berlin) schon installiert — ohne weitere Zugangsdaten. Die Fähigkeit dazu
   legst du im Tab **Fähigkeiten** an. `SEED_PROFILE=none` startet leer (wirkt
   nur, solange keine Datenbank existiert). Der Seed ist standardmäßig deutsch;
   `SEED_ASSISTANT_LANGUAGE=en` wählt die englische Beispielvorlage und setzt
   `assistant_language` für eine frische Datenbank auf `en`.

- **Update:** neue `compose.yaml` aus dem Release laden, `pull`, `up -d`.
- **Anpassung** (anderer Port, anderes Image): `compose.override.yaml` daneben.
- **Selbst bauen** und alle Betriebsdetails:
  [doc/INSTALLATION.md](doc/INSTALLATION.md), [doc/DOCKER.md](doc/DOCKER.md).

> Port `3000` ist im Netz offen — die Admin-UI gehört nur ins vertrauenswürdige
> Netz. Lokal einschränken mit `127.0.0.1:3000:3000` im Override. Mit
> `BASE_PATH` liegt die UI unter `/<BASE_PATH>/admin/`.

Der Ablauf im Video (0:36):

![Installation in 36 Sekunden](doc/media/basic-setup-preview.gif)

[Alle Demos →](doc/DEMO.md)

## Was es kann

| Quelle | Beispiele |
|---|---|
| **MCP** | Home Assistant, Music Assistant, Websuche, weitere MCP-Server |
| **HTTP / REST** | Wetter, Strompreis, Verkehr, Portainer, eigene Dienste |
| **MQTT** | Topics lesen, freigegebene Topics schalten (z. B. ioBroker) |
| **Shell** | Befehle in der Gateway-Umgebung |
| **LLM** | Einzelfrage oder Chat-Modus mit Gedächtnis |

Drei Antwortwege, ein Router:

- **Deterministisch** — erkannte Frage, fester Ablauf, keine KI-Lotterie.
- **Hybrid** — Daten fest aus der Quelle, das LLM formuliert nur den Satz.
- **Agent** — offene Fragen, eigene Werkzeugwahl, Rückfragen bei Mehrdeutigkeit,
  Erinnerung an vorherige Fragen („Und morgen?").

Aufbereitet wird mit Jinja-Templates (Nunjucks) — ohne Programmieren.

## Beispiel

| Frage | Was passiert |
|---|---|
| „Wetter heute“ oder „Wie wird das Wetter?“ (hinterlegter Auslöser) | Open-Meteo, fester Ablauf, ohne LLM (Fähigkeit aus der Vorlage `open-meteo-wetter`) |
| „Wie ist der Strompreis?" | Börsen-API, LLM formuliert den Satz |
| „Hausstatus" | Home Assistant, sofern als Paket angebunden |

Welche Fragen den festen Ablauf auslösen, hängt von den **Auslösern** der
Fähigkeit ab: Sie werden als Wortfolge (Phrase) erkannt — ganze Wörter in
dieser Reihenfolge, Groß-/Kleinschreibung und Satzzeichen egal. `wetter
münchen` trifft „Wie ist das Wetter in München?“ deshalb **nicht** (dazwischen
liegt „in“); dafür z. B. `wetter in münchen` (oder eine andere passende
Phrase) hinterlegen. Die KI-Ausfüllhilfe schlägt passende Auslöser vor.
Kombinierte Fragen mit „und“ beantwortet der Assistent; Trigger-Kollisionen
zeigt die Vorschau, exakt gleiche Auslöser lehnt das Anlegen ab.

## Wie es funktioniert

```mermaid
flowchart LR
    subgraph K[Kanäle]
        E[Alexa / Echo]
        W[Weboberfläche]
        X[weitere vorbereitet]
    end
    subgraph GW[SmartPilot Gateway, Docker]
        R{Router}
        V[Vorgang<br/>deterministisch / hybrid]
        A[LLM-Agent<br/>Einzelfrage oder Chat]
    end
    subgraph Q[Quellen]
        M[MCP]
        H[HTTP]
        T[MQTT]
        S[Shell]
    end
    E --> R
    W --> R
    X -.-> R
    R -->|bekannte Frage| V
    R -->|offene Frage| A
    V --> M & H & T & S
    A --> M & H & T & S
```

Der **Router** erkennt konfigurierte Vorgänge und antwortet ohne LLM
(deterministisch) oder mit reiner Formulierung (hybrid). Alles andere übernimmt
der **Agent**: ein LLM, das selbst die passenden Werkzeuge wählt. Standard ist
der OneShot-Modus (eine Frage, eine Antwort); „starte Chat-Modus" hält die
Session für Folgefragen offen.

Neue Fähigkeiten kommen als **Installationspakete** — Tab „Paketmanagement",
Kachel wählen, Parameter eintragen, fertig. **Treiber-Pakete** legen Server,
Index-Quellen und Funktionen oder Vorgänge in einem Schritt an; **Vorlagen**
sind Baupläne, aus denen du im Tab „Fähigkeiten" eine Fähigkeit mit eigenen
Parametern und Regeln anlegst. Eigene Pakete:
[packages/README.md](packages/README.md).

Die Registry hat zwei **Sprachkanäle**: `packages/de/` und `packages/en/` mit
denselben Paket-IDs. Das Setting `registry_language` (Standard `de`, erlaubt
`de` und `en`) wählt den Kanal; es gilt immer ein Kanal pro Instanz. Beim
Umschalten ändern sich nur Registry-Liste und Vorschau (EN-Namen und
EN-Paket-READMEs); installierte Pakete bleiben bis zur Einzel-Reinstall
(`Neu installieren`). Kanonische Referenz:
[packages/README.en.md](packages/README.en.md).

**Sprache ab 0.17.0:** Drei voneinander unabhängige Einstellungen mit Werten
`de`/`en` (Standard `de`) steuern die Sprache:

- `assistant_language` — Antworten der Engine: Sprechtexte,
  LLM-Sprachinstruktion, Hybrid, Hilfe, Router/Klassifikation, Zeitkontext und
  KI-Akzeptanztest; wirkt ab der nächsten Anfrage ohne Reload. `POST /api/query`
  akzeptiert optional `language` (`de`/`en`), das `assistant_language`
  überschreibt (HTTP 400 `invalid_language` vor Engine-/LLM-/Tool-Aufrufen;
  Antwortvertrag unverändert).
- `ui_language` — Admin-UI inklusive Felder, Dialoge, Hinweise, Datums- und
  Zahlenformate sowie KI-Ausfüllhilfe und Index-Assistent; Wechsel nach
  Speichern mit Reload. Die Login-Seite hat keinen Sprachumschalter: Sie folgt
  der Basiseinstellung `ui_language` (nur exakt `de` → Deutsch, sonst Englisch;
  fehlend/ungültig/unlesbar → Englisch), statischer HTML/JS-Fallback ist
  englisch. Eine frische Datenbank hat `ui_language=de`, der Login ist dort
  zunächst deutsch. Der öffentliche Endpunkt `GET /admin/login-config` liefert
  nur den Sprachcode (`no-store`), das Login-Frontend nutzt keinen
  `localStorage`; öffentliche Login-Assets inklusive `js/i18n.js` und der
  `i18n-dict-*.js`-Module sind ohne Session erreichbar. Details:
  [Referenz](doc/REFERENCE.md).
- `registry_language` — Paketkanal wie bisher, getrennt von den beiden anderen.

`SEED_ASSISTANT_LANGUAGE` (`de`/`en`, Standard `de`, nur exakt `en` → `en`)
setzt bei frischer oder fehlender Einstellung den Startwert von
`assistant_language` und wählt beim Erstseed die englische Wettervorlage
(`open-meteo-weather.manifest.json` im Image); fehlt die EN-Datei, startet das
Gateway ohne Seed weiter. `SEED_PROFILE`, `seed_profile` und die
Berlin-Beispielwerte bleiben unverändert. Details:
[Konfiguration](doc/CONFIGURATION.md).

**Grenzen:** Installierte Fähigkeiten, Pakete, Vorlagen und Trigger werden
**nicht** übersetzt (Snapshots); für Englisch die EN-Vorlage aus `packages/en`
(mit `registry_language=en`) neu installieren bzw. eine neue Fähigkeit aus der
EN-Vorlage anlegen. Nutzereditierte DB-Prompts und Beschreibungen werden nicht
umgeschrieben (eine EN-Laufzeitinstruktion am Promptende überstimmt die
Standardsprache, harte eigene Formatregeln bleiben zu prüfen). Die
Backend-API-Rohtexte bleiben deutsch; die EN-UI übersetzt clientseitig (bekannte
Codes und verankerte Muster, sonst generische EN-Statusmeldung, `rawText`
bleibt erhalten). **Alexa bleibt bis Schritt 4 auf `de-DE`**: Bei
`assistant_language=en` liefert das Gateway den englischen Kern, die Lambda
rahmt ihn weiter deutsch (deutsche Stimme/Texte) — EN-Tests über Monitor/API.
Die Datenbank bleibt bei Schema 13 (keine Migration; fehlende Sprach-Keys
werden idempotent angelegt).

In den **Basiseinstellungen** prüft der **KI-Akzeptanztest** das konfigurierte
Modell deterministisch für künftige Komfortfunktionen (im produktiven Betrieb
automatisch beim Start); normale Funktionen bleiben ohne Test nutzbar.

## Sicherheit

- **Zwei getrennte Tokens:** `API_TOKEN` nur für `/api/*` (Alexa-Lambda),
  `ADMIN_TOKEN` nur für die Admin-UI. Sie müssen sich unterscheiden, sonst
  bricht der Start ab.
- **Öffentlich nur über einen HTTPS-Proxy:** nur `/api/query` nach außen, die
  Admin-UI nie. `TRUST_PROXY` setzen, sonst gilt das Login-Rate-Limit global.
- **Secrets nur in der `.env`**, nicht im Repo; Admin-Antworten maskieren sie.
- **Pakete sind nicht signiert:** `shell()` und stdio-Server verlangen vor dem
  Install eine Bestätigung. Nur Registry-Quellen nutzen, denen du vertraust.

Details: [doc/DEPLOYMENT.md](doc/DEPLOYMENT.md) ·
[doc/INSTALLATION.md#netzwerk-und-https](doc/INSTALLATION.md#netzwerk-und-https)

## Dokumentation

- [Installation](doc/INSTALLATION.md) — von Null bis zur ersten Antwort
- [Docker-Betrieb](doc/DOCKER.md) — Update, Rollback, Diagnose, Weg zu Alexa
- [Grundbegriffe](doc/CONCEPTS.md) · [Konfiguration](doc/CONFIGURATION.md) ·
  [Praxisrezepte](doc/RECIPES.md)
- [Alexa anbinden](doc/ALEXA.md) — Skill, Lambda, Härtung (optional)
- [Referenz](doc/REFERENCE.md) · [Fehlersuche](doc/TROUBLESHOOTING.md) ·
  [Architektur](doc/ARCHITECTURE.md)
- [Paket-Registry](packages/README.md) · [English package registry](packages/README.en.md) ·
  [Beitragen](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

## Status

Junge Software, aktiv gepflegt. Gateway, Testmonitor und Pakete sind getestet;
die Alexa-Anbindung läuft produktiv mit eigener AWS-Lambda. Fehler sind trotzdem
möglich — nutze SmartPilot nicht ohne Blick darauf, was es im Smart Home anfasst,
und melde Auffälligkeiten über
[Issues](https://github.com/dezihh/SmartPilot/issues).

Vor Updates `data/` sichern (die Datenbank wird migriert) und die Konfiguration
über „Sicherung herunterladen" exportieren. Lizenz: [AGPL-3.0](LICENSE).
