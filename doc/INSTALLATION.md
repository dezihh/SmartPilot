# Installation

## Ziel

In dieser Anleitung entsteht Schritt für Schritt ein vollständiges
SmartPilot-Setup. Jeder Abschnitt endet mit einem funktionierenden,
überprüfbaren Zwischenstand. So lassen sich Fehler früh erkennen und der
Aufbau bleibt nachvollziehbar.

Zuerst läuft das Gateway lokal und beantwortet Fragen im Testmonitor. Danach
werden der öffentliche HTTPS-Zugang und die Alexa-Anbindung eingerichtet.
Passende Fähigkeiten kommen anschließend als Installationspakete hinzu.

## Zwei Teile eines Setups

Ein vollständiges Setup besteht aus zwei weitgehend getrennten Teilen:

| Teil | Aufgabe | Wird benötigt ab |
|---|---|---|
| Lokales Gateway | Gateway, Modell, Admin-Oberfläche und Testmonitor | jetzt |
| Alexa-Anbindung | öffentlicher HTTPS-Zugang, AWS Lambda und Alexa Skill | erst nach dem lokalen Test |

Das lokale Gateway ist ohne Alexa sinnvoll nutzbar und vollständig testbar.
Das ist absichtlich so: Für Einrichtung und Fehlersuche müssen weder ein Echo
noch ein AWS-Konto verfügbar sein.

Diese Trennung erlaubt außerdem, Alexa künftig durch einen anderen
Sprachkanal zu ersetzen, ohne das Gateway neu aufzubauen.

```mermaid
flowchart LR
   subgraph Lokal
      G[Gateway]
      L[LLM-Schnittstelle]
      P[Installationspakete]
      X[Externe Systeme]
      G --> L
      P --> G
      G --> X
   end

   subgraph Alexa
      E[Echo]
      A[Alexa-Plattform]
      W[AWS Lambda]
      E --> A --> W
   end

   W -->|HTTPS| G
```

## Was du grundsätzlich brauchst

| Bereich | Benötigt | Wann |
|---|---|---|
| Server | Rechner, VM oder Homeserver für das Gateway | sofort |
| Laufzeit | Docker (mit Compose-Plugin) | sofort |
| KI-Modell | erreichbare OpenAI-kompatible Chat-Completions-Schnittstelle | sofort |
| Konfiguration | langer, zufälliger Admin-Token | sofort |
| Alexa | Amazon-Konto, AWS-Konto und öffentliche HTTPS-Adresse | erst für Alexa |

Der getestete und dokumentierte Installationsweg verwendet Docker Compose.
Das Gateway kann grundsätzlich auch direkt mit Node.js betrieben werden,
dieser Weg ist jedoch nicht getestet.

### Hinweis: Konfiguration sichern

Alle Einstellungen, Funktionen, Vorgänge und Index-Quellen liegen in der
SQLite-Datenbank (`gateway/data/smartpilot.db`). Zwei Wege, das Setup zu
sichern:

- **Backup über die Admin-Oberfläche** (Tab „Paketmanagement“): lädt eine
  JSON-Sicherung der Konfiguration herunter; dieselbe Stelle bietet das
  Einspielen (Restore) zurück.
- **Datenvolume sichern**: den Ordner `gateway/data/` mit üblichen
  Mitteln (rsync, Snapshot) kopieren, während der Container gestoppt ist.

## Lokales Gateway

Diese Variablen liest der Gateway-Code beim Start:

| Variable | Pflicht | Bedeutung |
|---|---|---|
| `ADMIN_TOKEN` | ja | schützt nur den Admin-Bereich (`/admin/**`); in Produktion mindestens 24 Zeichen, Platzhalter werden abgelehnt |
| `API_TOKEN` | ja | schützt nur die Adapter-API (`/api/query`, `/api/lambda-trace`); gleiche Längenregel, muss sich von `ADMIN_TOKEN` unterscheiden |
| `LLM_BASE_URL` | ja | Basis-URL der OpenAI-kompatiblen Schnittstelle |
| `LLM_API_KEY` | ja | API-Schlüssel; der Prozess verlangt einen Wert |
| `DB_PATH` | nein | SQLite-Datei im persistierten Datenvolume, Standard `./data/smartpilot.db` |
| `BASE_PATH` | nein | Pfad-Prefix nur für die Admin-UI (leer = `/admin`); z. B. `/smartpilot` |
| `TRUST_PROXY` | nein | Express `trust proxy` (Hops, z. B. `1`, oder `loopback`); hinter dem Reverse-Proxy setzen, sonst gilt das Login-Rate-Limit für alle Clients gemeinsam |
| `LLM_MODEL` | ja | Name des LLM-Modells |
| `LLM_CHECK_ON_STARTUP` | nein | KI-Akzeptanztest beim Start steuern (leer = nur bei `NODE_ENV=production`, `0` = aus, `1` = auch in dev/test erzwingen); Details in der [Referenz](REFERENCE.md#ki-akzeptanztest-admin-api) |

Weitere optionale Variablen (Keepalive, Grenzen, MCP) sind in der
[Referenz](REFERENCE.md#laufzeitkonfiguration) aufgelistet. Betriebswerte wie
Token-Budget, Tool-Runden und Deadline stehen dagegen in den Erweiterten
Einstellungen der Admin-UI und haben bewusst keine Umgebungsvariable. Für die
Alexa-Anbindung über AWS Lambda benötigt das Gateway keine Alexa-spezifischen
Umgebungsvariablen. Die Lambda greift mit `API_TOKEN` auf `/api/query` zu.

### LLM-Endpoint bereitstellen

Das Gateway bringt kein eigenes Modell mit; es spricht jede **OpenAI-kompatible
Chat-Completions-Schnittstelle mit Tool-Calling** an. Zwei übliche Wege:

- **Lokal** auf eigener Hardware über einen OpenAI-kompatiblen Server (z. B.
  Ollama, LM Studio, vLLM oder einen `llama.cpp`-Server). Diese stellen den
  Endpunkt üblicherweise unter `http://<host>:<port>/v1` bereit.
- **Cloud** über einen Anbieter mit OpenAI-kompatibler API (z. B. OpenAI oder
  ein kompatibler Dienst).

Für `gateway/.env` gilt:

- `LLM_BASE_URL`: Basis-URL **bis einschließlich `/v1`** — das Gateway ruft
  `<LLM_BASE_URL>/chat/completions` auf.
- `LLM_API_KEY`: Schlüssel des Anbieters (lokale Server akzeptieren oft einen
  beliebigen Platzhalter).
- `LLM_MODEL`: Modellname genau so, wie ihn der Endpunkt erwartet.

Das Modell muss Tool-Aufrufe beherrschen; teste es anschließend im Testmonitor,
bevor du Pakete oder Alexa ergänzt. Ob der Endpunkt erreichbar ist, zeigt der
erste Aufruf im Monitor (Route und Fehler im Trace).

### LLM-Modell wählen

Das Modell muss Tool-Aufrufe und zuverlässige JSON-Antworten unterstützen.
Für Sprachdialoge sind zudem kurze Zeit bis zum ersten Token, geringe
Gesamtlatenz und ausreichend Kontext für System-Prompt, Tool-Definitionen und
Ergebnisse wichtig. Als schneller Einstieg bietet sich ein aktuelles
Flash-Modell an, etwa Gemini 3.x Flash, sofern es über den gewählten
OpenAI-kompatiblen Endpunkt Tool-Calling unterstützt.

Modelle mit umfangreichem Reasoning können komplexe Kaskaden besser lösen,
benötigen aber häufig mehr Zeit und ein höheres Ausgabe-Budget. Teste das
gewählte Modell zunächst im Testmonitor, bevor du Pakete oder Alexa ergänzt.

## Installation


### Voraussetzungen

- Docker auf dem Server
- Zugangsdaten für eine OpenAI-kompatible LLM-Schnittstelle

### Schritte

1. Repository klonen:

       git clone https://github.com/dezihh/SmartPilot.git
       cd SmartPilot

2. Konfiguration anlegen:

       cp gateway/.env.example gateway/.env

   Öffne anschließend `gateway/.env` und trage mindestens Folgendes ein:

   ```dotenv
   ADMIN_TOKEN=<langen-zufälligen-wert-eintragen>
   API_TOKEN=<anderer-langer-zufälliger-wert>
   LLM_BASE_URL=https://<llm-endpunkt>/v1
   LLM_API_KEY=<api-schlüssel>
   LLM_MODEL=<LLM-modellname>
   ```

   `ADMIN_TOKEN` und `API_TOKEN` müssen sich unterscheiden: Ersteres gilt für
   die Admin-Oberfläche, letzteres für den Alexa-Zugriff (`/api/query`).

   `DB_PATH` kann auf dem Standardwert bleiben. Die Compose bindet das
   Verzeichnis `gateway/data` als persistentes Volume ein; darin liegt die
   SQLite-Datenbank. Dieses Verzeichnis nicht löschen, wenn Konfiguration,
   Pakete, Funktionen und Vorgänge ein Update überleben sollen.

3. Container bauen und starten:

       docker compose up -d --build

   Port `3000` wird auf allen Interfaces veröffentlicht; die Admin-UI gehört
   nur ins vertrauenswürdige Netz. Für lokalen Betrieb das Mapping in einer
   `compose.override.yaml` auf `127.0.0.1:3000:3000` einschränken. Die
   Compose bringt einen Healthcheck mit.

4. Admin-Oberfläche öffnen: `http://<host>:3000/admin` — Login mit
   `ADMIN_TOKEN` (Login-Seite: `/admin/login.html`).

5. Testmonitor prüfen (Tab „Monitor / Test“): eine Frage stellen und eine
   Antwort erwarten.

Weitere Fähigkeiten installierst du später über Pakete im Tab
„Paketmanagement“ oder richtest sie manuell ein.

### Variante: fertiges Image statt lokaler Build

Für `amd64` und `arm64` liegt ein fertiges Image in GHCR. Dann entfällt der
Klon und der Build aus den Schritten 1–3 — es bleiben zwei Dateien und ein
Datenverzeichnis:

    mkdir smartpilot && cd smartpilot
    curl -LO https://github.com/dezihh/SmartPilot/releases/latest/download/compose.yaml
    curl -LO https://github.com/dezihh/SmartPilot/releases/latest/download/env.example
    mv env.example .env
    # .env ausfuellen: ADMIN_TOKEN, API_TOKEN, LLM_BASE_URL, LLM_API_KEY, LLM_MODEL
    docker compose up -d

`compose.yaml` und `.env`-Vorlage stammen aus dem GitHub-Release und gehoeren zu
genau dieser Version; die Image-Version steht in der Compose. Die Datenbank
liegt in `./data`.

- **Update:** die `compose.yaml` des neuen Releases laden, `pull`,
  `up -d`.
- **Anpassung oder Rollback:** `image:` in einer `compose.override.yaml`
  daneben setzen (oder den Port), dann `pull`, `up -d`.

Betrieb, Update, Rollback, Diagnose und der Weg zu Alexa stehen kompakt in
[DOCKER.md](DOCKER.md).
- **Vor jedem Update** `./data` sichern: Die Datenbank wird beim Start
  migriert; ein Rückschritt auf ein älteres Schema ist nicht garantiert.

Beide Architekturen prüfen:

    docker buildx imagetools inspect ghcr.io/dezihh/smartpilot:0.6.2

`armv7` (ältere Raspberry-Pi-Modelle) wird nicht gebaut. Wer einen Branch
testen will, nimmt weiter den Weg mit Klon und `--build`.

### Prüfen

- Monitor-Antwort auf „Wie heißt du?“ lautet „Ich bin Dein SmartPilot.“
   (Standard-Assistenten-Name; änderbar unter **Basiseinstellungen**).
- Ein Browser ohne Session wird zur Login-Seite umgeleitet; unberechtigte
   Admin-API-Aufrufe erhalten `401`.
- Nach `docker compose restart` bleiben die Daten erhalten.

## Netzwerk und HTTPS

Das Gateway funktioniert nun lokal. Bevor du Alexa vollständig einrichten und
mit dem Gateway verbinden kannst, benötigt es eine öffentlich erreichbare
HTTPS-Adresse.

Dafür werden benötigt:

- ein DNS-Eintrag, der auf eine statische öffentliche IP-Adresse oder einen
   aktuellen DynDNS-Namen zeigt,
- ein zum DNS-Namen passendes, öffentlich vertrauenswürdiges TLS-Zertifikat,
- eine Portweiterleitung für TCP 443 auf den TLS-Endpunkt und
- eine Trennung zwischen den wenigen öffentlichen URLs und dem internen
   Zugriff auf WebUI und Administration.

Leite den Gateway-Port `3000` nicht aus dem Internet weiter. Die öffentliche
Freigabe erfolgt ausschließlich über Port 443 der vorgeschalteten
TLS-Komponente; andernfalls ließen sich deren URL-Regeln umgehen.

Für den Admin-Zugriff hinter einem Reverse Proxy mit zentraler
Authentifizierung (z. B. tinyauth/Authelia) kann der Proxy das Bearer-Token
serverseitig setzen: die statische `<BASE_PATH>/admin`-UI und
`<BASE_PATH>/admin/api/*` (ohne `BASE_PATH` schlicht `/admin` bzw.
`/admin/api/*`) akzeptieren `Authorization: Bearer <ADMIN_TOKEN>` auch ohne
Session-Cookie. So entfällt der doppelte App-Login, und das Token gelangt nie in
den Browser. Im Proxy geschieht das mit der Zeile
`proxy_set_header Authorization "Bearer <ADMIN_TOKEN>";` — der Wert steht in
`gateway/.env`. Das ist das **Admin**-Token; die Lambda nutzt das getrennte
`API_TOKEN`.

Mit `BASE_PATH=/smartpilot` liegt die Admin-UI unter `/smartpilot/admin/` (die
UI-API unter `/smartpilot/admin/api/*`); die öffentliche Adapter-API bleibt unter
`/api/…`. Aufrufen kannst du sie dann unter
`https://<host>/smartpilot/admin/` (ohne `BASE_PATH`: `https://<host>/admin/`) –
nicht unter `/smartpilot/` allein, das ergibt 404. Der Proxy braucht **keine**
Pfad-Rewrites; das Admin-Location zeigt direkt auf das Gateway, wobei
`proxy_pass` **ohne** abschließenden Slash/Pfad stehen muss (mit einem URI wie
`http://<gateway>:3000/` ersetzt nginx das Prefix und der Gateway-Pfad geht
verloren → 404).

Das Gateway spricht selbst nur HTTP und kann TLS nicht terminieren. Deshalb ist
eine vorgelagerte TLS-Terminierung zwingend erforderlich. Das kann ein
Reverse-Proxy, eine Application Firewall, ein Load-Balancer oder ein
vergleichbarer HTTPS-Dienst übernehmen. Ein Reverse-Proxy ist also nur dann
optional, wenn bereits eine andere Komponente diese Aufgaben erfüllt. Eine
reine Portweiterleitung ohne TLS-Terminierung genügt nicht.

Router und klassische Firewalls können Port 443 weiterleiten. Eine Freigabe
nach URL-Pfaden benötigt dagegen eine Komponente auf Anwendungsebene, die den
entschlüsselten HTTP-Pfad auswertet. Öffentlich benötigt werden:

| URL | Erforderlich | Schutz |
|---|---|---|
| `/api/query` | ja | Bearer-Token (`API_TOKEN`); Rate-Limit im vorgelagerten Proxy |
| `/api/lambda-trace` | nur vorübergehend zur Diagnose | Bearer-Token (`API_TOKEN`); im Normalbetrieb gesperrt |

`/api/lambda-trace` meldet die Ereignisse `invoke` und `response_sent` sowie
die in der Lambda gemessene Dauer an das Gateway. Das erleichtert die
Abgrenzung von Fehlern zwischen Alexa, Lambda und Gateway. Das Gateway
speichert diese Meldungen nur, wenn `debug_logging` aktiviert ist; andernfalls
verwirft es sie. `response_sent` bedeutet dabei nur, dass die Lambda die
Gateway-Antwort verarbeitet hat, nicht dass Alexa sie erfolgreich ausgegeben
hat.

Für den normalen Betrieb sollte diese Route geschlossen bleiben. Die
Sprachabfrage funktioniert ohne sie vollständig, weil die Trace-Aufrufe
nebenläufig erfolgen. Die aktuelle Lambda versucht sie dennoch und schreibt
bei einer gesperrten Route eine Warnung in ihr CloudWatch-Log. Für eine
gezielte Fehlersuche kann die Route vorübergehend zusammen mit
`debug_logging` freigegeben werden.

Das Gateway selbst begrenzt nur den Admin-Login (`/admin/login`, 10 Versuche
pro Minute und IP). Das Rate-Limit für `/api/query` übernimmt der vorgelagerte
Proxy (`limit_req` im Beispiel unten).

Testmonitor, WebUI, Admin-Oberfläche und Admin-API bleiben ausschließlich im
internen Netz.

### Referenzaufbau mit nginx

Der öffentliche nginx-VHost beendet TLS und leitet nur die benötigten URLs an
das Gateway weiter. `limit_req_zone` gehört in den `http`-Block der
nginx-Konfiguration; der `server`-Block steht darin daneben.

```nginx
# Im http-Block, außerhalb des server-Blocks
limit_req_zone $binary_remote_addr zone=gateway_api:10m rate=5r/s;

server {
	listen 443 ssl;
	http2 on;
	server_name <gateway-host>;

	ssl_certificate     /etc/letsencrypt/live/<gateway-host>/fullchain.pem;
	ssl_certificate_key /etc/letsencrypt/live/<gateway-host>/privkey.pem;
	ssl_protocols TLSv1.2 TLSv1.3;

	# Im Normalbetrieb nur den erforderlichen Lambda-Aufruf veröffentlichen
	location = /api/query {
		limit_req zone=gateway_api burst=20 nodelay;
		client_max_body_size 1m;

		proxy_pass http://<gateway-intern>:3000;
		proxy_http_version 1.1;
		proxy_set_header Host $host;
		proxy_set_header X-Real-IP $remote_addr;
		proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
		proxy_set_header X-Forwarded-Proto $scheme;
		proxy_connect_timeout 5s;
		proxy_read_timeout 35s;
	}

	# WebUI, Admin-API und alle übrigen Gateway-Routen bleiben intern
	location / { return 404; }
}
```

Hinweise:

- `proxy_read_timeout 35s` lässt ausreichend Puffer für die auf 28 Sekunden
   konfigurierte Gateway-Anfrage der Lambda.
- Die Lambda kommt aus AWS und kann normalerweise nicht auf eine lokale
   IP-Allowlist beschränkt werden. Bearer-Token und Rate-Limit schützen daher
   `/api/query`.
- Das Zertifikat kann beispielsweise von Let's Encrypt oder einer anderen
   öffentlich vertrauenswürdigen Zertifizierungsstelle stammen.
- Die Lambda ruft `gateway_url` (Basisadresse) auf und ergänzt selbst den
   jeweiligen API-Pfad.
- Der interne Zugriff auf `/admin` erfolgt nicht über diesen öffentlichen
   VHost, sondern direkt im LAN oder über einen getrennten internen VHost.
- `location / { return 404; }` sperrt `/api/lambda-trace` und alles Übrige mit.
   Die Route nur für eine gezielte Fehlersuche vorübergehend ergänzen, nie
   dauerhaft veröffentlichen.
- `TRUST_PROXY=1` (ein Hop) setzen, damit das Gateway die echte Client-IP aus
   `X-Forwarded-For` liest. Ohne das teilen sich alle Clients ein
   Rate-Limit-Konto.

### Weitere Varianten (nur beschrieben)

Der Referenzaufbau oben ist die empfohlene Basis: TLS-Terminierung und nur
`/api/query` öffentlich. Weitere Aufbauten ergänzen ihn, ohne die Grundidee zu
ändern:

- **Ganze Instanz hinter TLS:** ein `location /` auf den Gateway-Port legt die
  gesamte Oberfläche inklusive `/admin/` offen; angemeldet wird sich dann über
  den App-Login (`ADMIN_TOKEN`). Nur mit einer IP-Einschränkung sinnvoll, weil
  sonst auch die Admin-UI öffentlich ist.
- **Zentrale Anmeldung:** ein `auth_request` (z. B. gegen tinyauth/Authelia) vor
  dem Admin-Location; zusätzlich `proxy_set_header Authorization "Bearer
  <ADMIN_TOKEN>";`. Dann entfällt der App-Login, und der Token bleibt
  serverseitig. Den Unteranfrage-Pfad des `auth_request` gibt der jeweilige
  Dienst vor.
- **Sub-Pfad (`BASE_PATH`):** das Admin-Location lautet dann
  `<BASE_PATH>/admin/`; `proxy_pass` ohne abschließenden Slash/Pfad, sonst wird
  das Prefix abgeschnitten (→ 404). Die öffentliche API bleibt `/api/query`.

### Sicherheitsziel

Im Normalbetrieb ist nur `/api/query` öffentlich erreichbar und durch den
Bearer-Token geschützt. Alle übrigen Routen einschließlich Admin-Oberfläche
und Admin-API gehören ins lokale Netz.

## Alexa anbinden

Gateway und öffentlicher HTTPS-Zugang sind nun vorbereitet. Im letzten Schritt
richtest du Skill und AWS Lambda ein. Die Skill-ID begrenzt dabei den
Alexa-Trigger der Lambda; die Lambda authentisiert sich mit `API_TOKEN` am
öffentlichen API-Weg des Gateways. Die vollständige Einrichtung von Skill,
Interaktionsmodell, AWS Lambda und Manifest ist in [Alexa anbinden](ALEXA.md)
beschrieben.

## Abnahme

Sprich: „Alexa, frage Smart Pilot, wie du heißt.“ Alexa gibt die Antwort des
Gateways aus. Damit ist der vollständige Weg von Alexa über AWS Lambda und den
öffentlichen HTTPS-Endpunkt bis zum Gateway geprüft. Im Gateway-Log erscheint
die Anfrage mit Route und Dauer.

## Nächster Schritt: Pakete installieren

Das Grundsystem ist damit vollständig installiert. Seine eigentlichen
Fähigkeiten erhält SmartPilot über Installationspakete. Öffne in der
Admin-Oberfläche den Tab **Paketmanagement**, wähle ein Paket für das
gewünschte Zielsystem und folge dessen Einrichtungshinweisen.

Eine Übersicht über Aufbau und Sicherheitsmodell der Paket-Registry steht
unter [Pakete](../packages/README.md).
