# Beitragen

Danke, dass du zu SmartPilot beitragen möchtest! Es gibt drei Wege — nach
Aufwand sortiert. Alle laufen über GitHub-Issues oder Pull Requests in diesem
Repository.

Für alle Wege gilt der [Verhaltenskodex](CODE_OF_CONDUCT.md)
(zweisprachig, Englisch/Deutsch).

## 1. Fehler melden und Ideen einbringen

Der einfachste Beitrag. Nutze die Issue-Vorlagen:

- **Bug** — Fehlerbericht mit Reproduktionsschritten und Log-Ausschnitt
  (ohne Secrets). Vorlage: `.github/ISSUE_TEMPLATE/bug_report.md`
- **Feature / Funktion** — Idee mit Bereich und MVP-Skizze.
  Vorlage: `.github/ISSUE_TEMPLATE/feature_request.md`

Hilfreich für jeden Bericht: Gateway-Version (bzw. Commit), was du erwartet
hast, was passiert ist, und ein Trace-/Log-Ausschnitt aus der Admin-Oberfläche.

## 2. Installationspakete beisteuern

Pakete sind generische Praxisrezepte, die überall laufen, wo die genannte
Gegenseite vorhanden ist. Der Grundgedanke, die Parametrierung und das
Vertrauensmodell sind in [`packages/README.md`](packages/README.md)
beschrieben — bitte vorher lesen, dort stehen auch die Struktur- und
Meta-Regeln für ein Paket.

Kurzfassung:

- Vor dem eigenen Paket ein bestehendes als Muster lesen: `strompreis`
  (schlank) oder `home-assistant` (vollständig).
- Installations-spezifische Werte (Hosts, Tokens, Pfade) gehören in
  Parameter (`params` + `${key}`); nötige Beispielwerte sind erlaubt, müssen
  aber klar als Beispiel markiert sein.
- Beitrag per Pull Request gegen `packages/de/<id>/` — inklusive Eintrag in
  `packages/de/index.json`.
- **Sprachkanäle:** Es gibt `packages/de/` (Standard) und `packages/en/` mit
  denselben Paket-IDs; Referenz für den englischen Kanal ist
  [`packages/README.en.md`](packages/README.en.md).
- **Paritätspflicht:** Jede funktionale Änderung an `packages/de/<id>` braucht
  einen EN-Port in `packages/en/<id>` mit gleicher technischer Struktur
  (technische IDs/Keys, `rules`, `ruleDefaults`, `uses`, `allowTools`,
  Parameter-Keys/-Metadaten, Funktions-/Aktions-/Verbindungs-/Index-Namen,
  `function_ref`, Example-IDs/-`functions`, Server-Transport/Befehl/URL/Env-Keys,
  `minGatewayVersion`) sowie einen englischen `changelog`-Eintrag (beginnt mit
  der Version); Paritätstests und Index (`packages/en/index.json`) bleiben
  synchron.

## 3. Code beitragen

Für Gateway- und Lambda-Änderungen:

1. Issue aufmachen (oder ein bestehendes abonnieren), bevor größer gebaut
   wird — so stimmen wir über den Ansatz ab.
2. Entwicklungsumgebung und Tests: siehe
   [Deployment und lokale Entwicklung](doc/DEPLOYMENT.md#lokale-entwicklung-und-tests)
   (Docker-Dev-Modus oder direkt auf dem Host).
3. Pull Request mit Bezug zum Issue; die CI (Smoke-Tests) muss grün sein.
   Nennenswerte Änderungen zusätzlich unter `[Unreleased]` im
   [Changelog](CHANGELOG.md) eintragen.

Vor dem Commit laufen die Prüfungen in der Gate-Treppe (Details:
[Tests und Coverage](doc/TESTING.md)):

```bash
npm run gates:fast   # vor dem Commit: Typecheck, Test-Typecheck, Lint, Tests
npm run gates:full   # vor Merge/Release: fast + Coverage, Build, Audit, Dead-Code, Zyklen, Duplikate
```

`lint` (ESLint), `deadcode` (knip), `cycles` (madge) und `dupes` (jscpd,
Schwelle 3 %) müssen grün sein; eine Schwelle wird nicht gelockert, um ein Gate
zu bestehen. Maßgeblich für neue Änderungen ist die Diff-Coverage (≥ 90 %,
kritische Pfade 100 %); die globale Quote ist nur eine Regressionsbremse.
Messbasis und Schwellen stehen in [Tests und Coverage](doc/TESTING.md).

Dabei gelten drei Grundsätze:

- **Klein und testbar.** Gelieferter Code kommt in kleinen, testbaren
  Einheiten (Paketen) — inklusive Tests, wo möglich. `gateway/test/`
  zeigt das Muster; größere Vorhaben werden in Schritte zerlegt, die
  einzeln review- und testbar sind.
- **Wenig an Bestehendem ändern.** Bestehenden Code möglichst unverändert
  lassen: Jede Änderung am laufenden Code ist ein Regressionsrisiko.
  Erweiterungen bevorzugen — neues Modul, neue Funktion, neuer Test
  statt Umbau.
- **Keine Breaking Changes.** Änderungen dürfen bestehende Setups nicht
  brechen: Konfiguration, Env-Variablen, Paket-Manifeste und
  Schnittstellen bleiben abwärtskompatibel. Ist ein Bruch unvermeidlich,
  gehört er ins Issue und wird in der Doku deutlich markiert
  (Migrations-Hinweis).

Architektur-Regeln und Design-Entscheidungen stehen in
[doc/ARCHITECTURE.md](doc/ARCHITECTURE.md) — insbesondere das
Adapter-Muster (der Core kennt kein Alexa) und die Trennung von
generischen Inhalten (Pakete) und Infrastruktur.

## Versionierung

Zwei unabhängige Versionen, beide nach
[SemVer](https://semver.org/lang/de/):

| Achse | Ort | Wirkung |
|---|---|---|
| Gateway | `gateway/package.json` | wird beim Paket-Install gegen `minGatewayVersion` geprüft (erzwungen) |
| Paket | `manifest.json` **und** Eintrag in `packages/<lang>/index.json` (müssen übereinstimmen) | nur das jeweilige Paket im jeweiligen Sprachkanal |

Stufen:

- **PATCH** (`0.1.0 → 0.1.1`): Bugfixes, Doku, Dependency-Updates — kein
  Verhaltenswechsel.
- **MINOR** (`0.1.x → 0.2.0`): neue Features abwärtskompatibel — neue
  Template-Bausteine, Settings, Admin-Endpunkte, neue Pakete.
- **Breaking Changes** — Env-Variablen entfernt oder umbenannt,
  Antwortvertrag, DB-Schema, Paket-Parameter umbenannt. Ab `1.0.0` als
  **MAJOR**, darunter als **MINOR** (`0.x.0`), immer mit Migrations-Hinweis im
  Changelog. `0.6.2` hat solche Änderungen als PATCH ausgeliefert; das war eine
  dokumentierte Ausnahme (Breaking-Hinweis im Changelog) und ist nicht der
  Maßstab.

Ablauf Gateway-Release: Änderungen sammeln sich unter `[Unreleased]` im
[Changelog](CHANGELOG.md); beim Release Version heben, `[Unreleased]` zum
datierten Abschnitt machen, den `image:`-Tag in `compose.release.yaml` auf die
neue Version setzen und Tag `v*` pushen — `lambda-zip.yml` baut
dann automatisch ein versioniertes Release (neben dem rollenden
`latest`).

Ablauf Paket-Änderung: Manifest und Paket-README anpassen, danach
`node scripts/build-registry-index.mjs` ausführen (der Index übernimmt Version
und Hash aus den Manifesten) und einen Pull Request gegen den Branch
`pkg-next` stellen. Dort wird getestet; die Manifest-Version bleibt während des
Iterierens stehen. Erst bei der Übernahme nach `main` einmal `version` und
`changelog` heben (neueste Zeile oben) und den Index neu erzeugen. Funktionale
Änderungen an `packages/de/<id>` immer mit EN-Port in `packages/en/<id>`
(inklusive englischem `changelog`-Eintrag) einreichen. Details:
`packages/README.md` und `packages/README.en.md`.

Solange die Version unter `1.0.0` liegt: Features und Breaking Changes als
MINOR, Fixes als PATCH (siehe Grundsätze oben). `1.0.0` setzt
du bewusst, wenn der Env-/API-Vertrag eingefroren ist — es signalisiert,
dass bestehende Setups Updates überleben.

## Stil für Dokumentation

Doku-Änderungen sind ebenfalls Beiträge. Konventionen:

- Sprache: Deutsch. **Ausnahme:** `packages/en/**` und ausdrücklich englische
  Dateien (`*.en.md`, z. B. `README.en.md`, `packages/README.en.md`) werden auf
  Englisch geschrieben; die übrige Anwender- und Repo-Doku bleibt deutsch.
- Schreibprinzip: Ziel → Einrichtung → Prüfung → Hintergrund; jeder Schritt
  mit Prüfschritt.
- Code-Fakten vor Behauptungen: Was die Doku über Verhalten sagt, sollte im
  Code verifiziert sein.
- Umgangsformen: siehe [Verhaltenskodex](CODE_OF_CONDUCT.md).
