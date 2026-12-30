# Betrieb mit dem Docker-Image

Das Gateway gibt es als fertiges Container-Image für `linux/amd64` und
`linux/arm64` (Raspberry Pi 4/5, Rock64, NAS). Damit läuft die Installation
ohne Quellcode und ohne Build.

**Wichtigster Punkt vorab:** Nach dem Start ist das Gateway **sofort
benutzbar** — Admin-UI, Testmonitor, Vorgänge und Pakete. Für **Alexa** kommt
zusätzlich eine öffentlich erreichbare HTTPS-Adresse (Reverse-Proxy mit TLS)
sowie die Lambda bzw. der Alexa-hosted Skill dazu. Beides ist optional und
unabhängig vom Container.

## 1. Dateien besorgen

Beide Dateien liegen im GitHub-Release und gehören zu genau dieser Version:

```bash
mkdir smartpilot && cd smartpilot
curl -LO https://github.com/dezihh/SmartPilot/releases/latest/download/compose.yaml
curl -LO https://github.com/dezihh/SmartPilot/releases/latest/download/env.example
mv env.example .env
```

| Datei | Inhalt |
|---|---|
| `compose.yaml` | Startvorschrift mit festem Image-Tag der Version (der Tag wird mit jedem Release auf die zugehörige Version gepflegt) |
| `.env` | Laufzeit-Konfiguration (aus `env.example`) |

Die Image-Version steht in der Compose, nicht in der `.env`. Ein Update ist
deshalb immer ein Datei-Tausch, kein Variablen-Setzen.

## 2. `.env` ausfüllen

Pflicht sind fünf Werte:

```dotenv
ADMIN_TOKEN=<mind. 24 Zeichen, != API_TOKEN>
API_TOKEN=<mind. 24 Zeichen>
LLM_BASE_URL=https://api.openai.com/v1
LLM_API_KEY=<Schlüssel>
LLM_MODEL=<Modellname>
```

Alles Weitere ist optional und in `env.example` kommentiert. Betriebswerte
(Token-Budget, Tool-Runden, HTTP-Grenzen) stehen **nicht** in der `.env`,
sondern in der Admin-UI unter **Erweiterte Einstellungen**.

> Läuft der Start mit „Fehlende Umgebungsvariable" oder „mindestens 24 Zeichen"
> auf, fehlt ein Pflichtwert oder ein Token ist zu kurz.

## 3. Starten

```bash
docker compose up -d
```

Danach:

| Prüfung | Erwartung |
|---|---|
| `curl http://localhost:3000/healthz` | `{"ok":true,"schema_version":…}` |
| `http://<host>:3000/admin` | Login-Seite, Anmeldung mit `ADMIN_TOKEN` |
| Tab **Monitor / Test** | erste Frage wird beantwortet |

**Ab hier ist das Soforterlebnis da** — ohne Alexa, ohne Reverse-Proxy, ohne
weitere Dienste. Pakete (Wetter, Home Assistant, MQTT …) lassen sich im Tab
**Paketmanagement** nachinstallieren.

Im Verzeichnis liegen danach nur:

```
smartpilot/
├── compose.yaml
├── .env
└── data/        SQLite-Datenbank, Backups, installierte MCP-Server
```

### Beispieldaten beim Erststart

Beim **ersten** Start — genauer: solange `data/` noch keine Datenbank enthält —
installiert das Gateway die Beispiel-Vorlage **`open-meteo-wetter`**
(Beispielstandort **Berlin**, Open-Meteo Free API, ohne Key nur
nicht-kommerziell; kommerzielle Nutzung Paid-Plan mit Key):

Die Vorlage braucht **keine** Zugangsdaten und keine weiteren Dienste. Das
Manifest stammt aus dem Image (`/app/seed`), nicht aus dem Netz; die
Installation läuft über den normalen Paketpfad mit der Herkunft `seed`. Der
Seed legt nur die **Vorlage** an, keine Funktionen oder Vorgänge — die
Fähigkeit dazu entsteht im Tab **Fähigkeiten** („Neue Fähigkeit“ wählt die
installierte Vorlage aus).

**Abschalten:** in der `.env`

```dotenv
SEED_PROFILE=none
```

Ohne Eintrag gilt `example`. Der Schalter wirkt **nur bei leerer Datenbank** —
auf eine bestehende Installation hat er keinen Einfluss.

**Loswerden, wenn schon geseedet wurde:** Tab **Paketmanagement** → den
Eintrag `open-meteo-wetter` deinstallieren. Alternativ
`data/` leeren und mit `SEED_PROFILE=none` neu starten (löscht alle Daten).

**Marker:** Nach dem Seed steht `seed_profile` in den Einstellungen; ein
zweiter Start legt nichts doppelt an. Der Marker bleibt auch bei
„Defaults wiederherstellen“ erhalten.

**Sprache des Erstseeds:** Standard ist Deutsch. Mit
`SEED_ASSISTANT_LANGUAGE=en` (Default `de`; nur exakt `en` → `en`) legt der
Erstseed die englische Beispielvorlage `open-meteo-wetter` an (Manifest
`open-meteo-weather.manifest.json` im Image; Berlin-Werte unverändert) und
setzt `assistant_language` auf `en`; `ui_language` startet weiter `de`. Die
Variable wirkt nur beim Erstseed bzw. beim Anlegen fehlender Sprach-Keys — eine
bestehende Datenbank behält ihren Wert (Änderung in der Admin-UI unter
**Basiseinstellungen**). Fehlt die EN-Datei im Image, startet das Gateway ohne
Seed weiter.

## 4. Anpassungen ohne Änderung der Compose

Anderer Host-Port, andere Bind-Adresse oder ein abweichendes Image gehören in
eine `compose.override.yaml` neben der Compose:

```yaml
services:
  gateway:
    ports: !override
      - "192.0.2.10:8332:3000"
```

Compose lädt diese Datei automatisch, solange die Basisdatei `compose.yaml`
heißt. Ohne `!override` werden Ports **ergänzt** statt ersetzt.

Standardmäßig veröffentlicht die Compose Port `3000` auf allen Interfaces. Wer
das einschränken will, nimmt genau diesen Override mit `127.0.0.1:3000:3000`.

## 5. Update und Rollback

```bash
# neue compose.yaml aus dem Release laden, dann:
docker compose pull
docker compose up -d
```

**Rollback:** in der `compose.override.yaml` den alten Image-Tag setzen
(`image: ghcr.io/dezihh/smartpilot:<alte Version>`), dann `pull` und `up -d`.

Vor jedem Update `data/` sichern: Die Datenbank wird beim Start migriert, ein
Rückschritt auf ein älteres Schema ist nicht garantiert.

## 6. Wenn Alexa dazukommen soll

Das Gateway allein genügt dafür nicht. Zusätzlich nötig:

1. **Öffentliche HTTPS-Adresse** mit Reverse-Proxy (TLS-Terminierung) — das
   Gateway selbst spricht nur HTTP. Referenzaufbau mit nginx, Pfadregeln und
   Sicherheitszielen: [INSTALLATION.md](INSTALLATION.md#netzwerk-und-https)
   und [INSTALLATION.md](INSTALLATION.md#referenzaufbau-mit-nginx).
   Nur `/api/query` muss öffentlich sein; Admin-UI und `/metrics` bleiben intern.
2. **Alexa-Anbindung** — Skill, Interaktionsmodell und entweder eigene
   AWS-Lambda (`smartpilot-alexa-lambda.zip`) oder Alexa-hosted Skill
   (`smartpilot-alexa-hosted.zip`): [ALEXA.md](ALEXA.md).
3. **Token-Abgleich** — die Lambda nutzt `API_TOKEN` (nicht `ADMIN_TOKEN`),
   gesetzt als `api_token` in der Lambda-Konfiguration.

## 7. Betrieb

```bash
docker compose logs -f gateway     # Logs
docker compose ps                  # Status inkl. Healthcheck
docker compose restart gateway     # Neustart ohne Neu-Erzeugen
```

- Neustart-Politik: `unless-stopped` (übersteht Reboot, solange nicht bewusst
  gestoppt).
- Healthcheck: `/healthz` alle 30 s, 3 Fehlversuche.
- Logs enthalten keine Tokens; `http_headers` erscheint maskiert als
  `(gesetzt)`.

## 8. Kurzdiagnose

| Symptom | Ursache |
|---|---|
| Start bricht mit „Fehlende Umgebungsvariable" | Pflichtwert in `.env` leer |
| „muss in Produktion mindestens 24 Zeichen haben" | `ADMIN_TOKEN`/`API_TOKEN` zu kurz |
| `401` auf `/api/query` | `API_TOKEN` der Lambda ≠ Gateway |
| Container `unhealthy` | siehe `docker compose logs gateway` |
| Seite lädt, aber alte UI | Admin-Assets sind `no-store`; alten Tab neu laden / `Strg+Shift+R` |
| Alexa antwortet „Es tut mir leid" | Gateway nicht öffentlich erreichbar oder Token falsch |

Weitere Fälle: [TROUBLESHOOTING.md](TROUBLESHOOTING.md).

## Verweise

- Installation mit Klon und Build: [INSTALLATION.md](INSTALLATION.md)
- Konfiguration und Einstellungsebenen: [CONFIGURATION.md](CONFIGURATION.md)
- Betrieb, Sicherheit, Proxy-Regeln: [DEPLOYMENT.md](DEPLOYMENT.md)
- Alexa: [ALEXA.md](ALEXA.md)
- Template- und Umgebungsreferenz: [REFERENCE.md](REFERENCE.md)
