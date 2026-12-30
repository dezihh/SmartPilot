# Architektur

## Zentrale Architekturregel: Lieferanten-Muster (Adapter)

Der Core kennt **kein Alexa** und generell **keinen Sprachclient**. Alles
Client-spezifische (Request-Typen, JSON-Strukturen, Cards, APL, SSML-Wrapping)
liegt ausschließlich im Adapter **außerhalb** des Gateways:

```text
Sprachclient (Lieferant) ──▶ Adapter ──▶ VoiceQuery ─────────▶ Gateway-Core
Sprachclient (Lieferant) ◀── Adapter ◀── AssistantResponse ◀──┘
            (SSML / Card / APL)
```

Der Übergabepunkt ist die generische HTTP-Route `POST /api/query`:

```typescript
interface VoiceQuery {
  sessionId: string;
  userId?: string;
  text: string;
  channel?: 'monitor' | 'alexa' | 'api';  // formuliert Hilfetexte passend
}

interface AssistantResponse {
  speech: string;            // für Sprachausgabe immer gesetzt
  ssml?: boolean;            // true: speech enthält fertiges SSML (Passthrough)
  display?: DisplayPayload;  // optional, siehe unten
  followUp?: boolean;        // true: Session offen halten (Rückfrage)
  followupPrompt?: string;   // konkrete Rückfrage der Engine (situativ)
  keepOpen?: boolean;        // LLM-Signal, dass die Antwort nachfrageoffen ist
}
```

### Lieferanten-Agnostik (Design-Prinzip)

Das Gateway weiß **nicht**, von wem ein Auftrag kommt — es bekommt eine
`VoiceQuery` und liefert eine `AssistantResponse`. „Lieferant" ist damit
austauschbar:

- **Heute implementiert:** der **Alexa-Adapter** (AWS Lambda, `alexa/`, siehe
  unten). Er übersetzt Alexa-Requests in `POST /api/query` und die Antwort
  zurück in SSML/Card/APL.
- **Konzeptionell möglich, heute nicht vorhanden:** jeder weitere Lieferant,
  z. B. ein **Google-Assistant-Adapter**, ein Web-Adapter, ein eigener
  Voice-Adapter oder ein API-Client. Er müsste nur seine Eingaben auf
  `VoiceQuery` abbilden und `POST /api/query` aufrufen — **der Core bleibt
  unverändert**.

Voraussetzung dafür ist, dass weder Core noch MCP-/Template-Schicht
Client-Wissen enthalten. Deshalb existiert im Gateway keine Alexa-Route und
keine Alexa-Signaturprüfung; diese Verantwortung liegt vollständig beim
Adapter.

## Komponenten und Repo-Layout

| Pfad | Rolle |
|---|---|
| `gateway/` | Node-26-Gateway (TypeScript ESM, Express 5, better-sqlite3, nunjucks): Core, MCP-/LLM-Anbindung, Admin-API/-UI |
| `alexa/` | Alexa-Adapter: `lambda/` (Python, ask-sdk), `skill-package/` (Interaktionsmodell + Manifest), `scripts/` (Skill-Sync) |
| `packages/` | Installationspakete, sprachspezifisch unter `packages/<lang>/<id>/` (Registry für die Admin-UI) |
| `doc/` | Diese Dokumentation |

Gateway-Module unter `gateway/src/`:

- `server.ts`, `config.ts`, `auth.ts`, `rateLimit.ts`, `version.ts`, `types.ts`
- `routes/{query,admin,mcp,packages,capabilities,httpConnections}.ts`
- `core/{engine,router,template,extract,response,session,tools,inventory,indexTools,entityIndex,indexAssistant,packages,httpCache,normalize,usage,llmCheck}.ts`
- `llm/client.ts`, `mcp/{client,stdio,registry}.ts`
- `db/schema.ts` + `db/{actions,functions,mcpServers,settings,logs,packages}.ts`
- `web/` — Admin-UI (Vanilla JS)

## Pipeline (`core/engine.ts` → `processQuery`)

```text
POST /api/query  (VoiceQuery)
  ▼
1. Chat-/OneShot-Umschaltung (Regex, Session-Zustand) ──▶ route "chat"
  ▼
2. Router: Action-Treffer? (Bigram-Ähnlichkeit, Fuzzy global, Kombi-Erkennung)
  │   ├─ Treffer ──▶ executeAction ──▶ route "action"
  │   │       deterministic: nur Funktion rendern
  │   │       llm:           Tool-Loop mit system_prompt + Tool-Allowlist
  │   │       hybrid:        Funktion rendern, LLM formuliert sprachlich um
  │   └─ kein Treffer ──▶ runAgent ──▶ route "agent"  (freier Tool-Loop)
  ▼
3. Nachbereitung: withSsmlBreaks → withDisplay
  ▼
4. FollowUp-Entscheidung (Chat-Modus bzw. Setting session_followup)
  ▼
5. addLog(...) mit Route, Latenz, Trace, Token-Usage
  ▼
EngineResult { response, route, actionId?, score?, durationMs, trace }
```

- **Router** (`core/router.ts`): normalisiert (lowercase, Satzzeichen weg),
  Treffer per Gleichheit/Enthaltensein/Bigram-Ähnlichkeit; kombinierte
  Anfragen („und/sowie/&“/Komma) überspringen deterministische Actions und
  gehen an den Agenten.
- **Kombinierte Anfragen** nutzen das Tool-Inventory des Agenten.
- **`POST /admin/api/query`** ruft denselben Handler (für Tests/UI).

## Agent-Tool-Loop und LLM

- **LLM-Client** (`llm/client.ts`): eigener OpenAI-kompatibler Client gegen
  `POST {LLM_BASE_URL}/chat/completions` (mit Tool-Calling).
  Das Modell kommt ausschließlich aus der `.env` (`LLM_MODEL`, optional
  `TOOL_MODEL` für Werkzeugrunden). Token-Budget und Reasoning sind
  Betriebswerte und stammen aus den DB-Settings (`llm_max_tokens`,
  `llm_reasoning_effort`) mit Code-Default; eine Env-Variable gibt es dafür
  bewusst nicht.
- **Tool-Loop** (`runToolLoop`): baut Tool-Specs (`buildTools`), schickt sie
  mit System-Prompt + Gedächtnis an das LLM, führt Tool-Calls **parallel** aus,
  zählt Budgets pro Tool, respektiert ein Gesamt-Deadline
  (`tool_deadline_ms`, Hälfte für Tool-Runden, Hälfte für Formulierung) und
  erzwingt in der letzten Runde die finale Formulierung. Timeouts werden
  abgefangen (ein Retry-Round, sonst Zeitüberschreitungs-Antwort).
- **Tool-Quellen** (`core/tools.ts`):
  1. **Basis-Werkzeuge** `fn_find_entities` / `fn_get_entity` (fest im Code,
     immer angeboten, außer bei explizit leerer Allowlist),
  2. **MCP-Tools** aus der Registry (Namensbereinigung, serverpräfixte Namen
     bei Kollisionen, hart geblockte Tools via `LLM_BLOCKED_TOOLS`),
  3. **registrierte Funktionen** als `fn_<name>` mit optionalem Parameter-Schema.
- **Allowlist-Semantik** (Setting `agent_tools`): nicht gesetzt / `alle` = alle
  Tools, `keine` = keine, sonst Komma-Liste. Actions haben zusätzlich ihre
  eigene `tools`-Liste. Budgets (`budget`-Spalte) begrenzen Aufrufe pro Frage.
- **Sicherheitsattribute je Action** (Issue #4): `side_effect` (`read`/`write`,
  Default `write`), `confirm` und optional `tool_params` (Tool → erlaubte
  Parameter). Ein schreibender Vorgang mit `confirm` führt nicht sofort aus:
  Das Gateway merkt sich die Anfrage in der Session (`CONFIRM_TTL_MS` = 60 s)
  und startet erst nach einem „ja"; „nein" oder eine andere Äußerung verwirft
  sie. Trace: `action.confirm_pending`, `action.confirmed`, `action.cancelled`.
  `tool_params` kürzt das Tool-Schema und blockt zusätzliche Argumente zur
  Laufzeit (`tool.param_blocked`).
- **Agent-Antwortformat**: JSON `{ "needs_clarification", "speech", "keep_open" }`
  (`parseAgentAnswer`, toleriert Text-Reste und filtet Leaks).
- **KI-Akzeptanztest** (`core/llmCheck.ts`): deterministische Prüfung des
  konfigurierten Modells mit fünf synthetischen Aufgaben; bewertet wird im
  Gateway, nicht durch das Modell. Das Ergebnis liegt als Setting
  `llm_check_result` (inkl. Fingerprint aus Modell, gehashter Endpoint-URL und
  Prüfversion; kein Zeitablauf). Beim Start stößt `startLlmCheckOnStartup()`
  den Test im Hintergrund an: automatisch nur bei `NODE_ENV=production`
  (Docker-Image), gesteuert über `LLM_CHECK_ON_STARTUP` (`0`/`false`/`off`/`no`
  = aus, `1`/`true`/`on`/`yes` = auch in dev/test erzwingen). Status/Ergebnis:
  `GET /admin/api/llm/check`, manueller Lauf: `POST /admin/api/llm/check`.

## MCP-Schicht (`mcp/`)

- **Transporte**: **Streamable HTTP** (`McpClient`, Bearer-Token optional,
  `mcp-session-id`, SSE-Antworten) und **stdio** (`McpStdioClient`, spawnt
  Prozess, JSON-RPC über stdin/stdout, Timeout 60 s).
- **Registry** (`getMcpContext`): lädt je aktivem Server `initialize` +
  `tools/list`, hält sie im Cache („serve-stale": liefert sofort den letzten
  Stand, aktualisiert im Hintergrund nach 300 s) und isoliert Fehler pro
  Server. `side_effect: read|write` steuert die Index-Invalidierung.
- **Discovery-Vertrag**: Tools werden automatisch zu LLM-Specs und
  Admin-UI-Einträgen; Zielsysteme liefern vollständige JSON-Schemas.

## Funktionen, Templates und Bausteine

Jinja2/nunjucks bekommt **keinen direkten MCP-Zugriff**, sondern feste
Bausteine. Der Template-`preheat` (`core/extract.ts` + `core/template.ts`)
findet alle datenholenden Aufrufe statisch und führt sie **parallel** vor dem
Rendern aus:

- `index.find` / `index.state` / `index.get` — lokale, gecachte Lesesicht
- `mcp.call(tool, args, { fallback }?)` — gezielter MCP-Aufruf (auch mit
  dynamischen Args); optionales Ersatz-Tool, das nur bei leerem Primär-Ergebnis
  greift (Kaskade)
- `http(url, ttlMs?)` — generischer GET (Timeout + Größen-Cap; **dynamische**
  URLs mit SSRF-Schutz gegen private Netze; TTL-Cache)
- `http.request(name, path, opts?)` — HTTP über eine benannte Verbindung;
  `path === ''` ruft exakt die Base-URL als vollen Endpunkt ab
- `shell(command)` — Admin-only, läuft im Gateway-Container ohne Sandbox mit
  **reduzierter Umgebung** (`PATH`, `HOME=/tmp`, `LANG`/`LC_ALL=C.UTF-8`,
  `TMPDIR=/tmp`; `process.env` wird nicht geerbt), Timeout 5 s + Output-Cap
  4000 Zeichen; Befehl und Fehler stehen im Klartext im Trace
  (`template.shell`/`template.shell.error`). Der Befehl läuft als eigene
  Prozessgruppe (`detached`, POSIX/Linux); Timeout oder 1-MB-Bufferlimit
  beenden die gesamte Prozessgruppe (Shell + Kinder) per `SIGKILL`, ein
  Hard-Timer bis zum Promise-Settle verhindert Hänger durch geerbte Pipes
  von Hintergrundjobs. Es bleibt **keine Sandbox** (Container-Rechte, minimale
  Umgebung, keine Dateisystem-/Netz-Isolation); `setsid`/daemonisierende
  Prozesse können sich der Gruppe entziehen. `shell()` ist nur in der
  Vorlage `shell-command` („Shell-Aufrufe“) vertraglich erlaubt.
- `fn(name)` — Einbettung anderer Funktionen (Tiefe ≤ 3, Zyklus-Erkennung)
- `args`, `now` — Argumente bzw. Gateway-Zeit

**`command`-Parameter und Kodierung:** Ein Manifest-Parameter `type:
"command"` (einzeilig, max. 2000 Zeichen, kein `default`/`secret`) darf nur
als einziges Argument von `shell('${key}')` in einem Funktions-Template
stehen. Beim Parameter-Einsetzen (`substituteManifest`) wird sein Wert
base64-kodiert als String-Literal `spcmd64:<base64>` ins Template geschrieben,
damit Quotes, Backslashes und Template-Syntax den Quelltext nicht verlassen;
der Preheat dekodiert `decodeShellCommand` vor `runShell` und die
Gefahrenanzeige (`shellCommandsOf`) wiederum für die Anzeige. Parameter mit
`scope: "capability"` oder `type: "command"` bleiben beim Vorlagen-Install
unaufgelöst im gespeicherten Manifest stehen (`templateKeepKeys`), werden
nicht abgefragt/gespeichert und erst beim Anlegen/Bearbeiten einer Fähigkeit
erhoben.

**`url`-Parameter, LAN-Freigabe und Vorlagen-Beispiele:** Ein Manifest-Parameter
`type: "url"` hat immer `scope: "capability"`, ist nie `secret` und darf nur
einmal als vollständige `httpConnections[].baseUrl` vorkommen; diese Verbindung
setzt im Manifest kein `allowPrivate`. `validateUrlValue` lehnt Zugangsdaten,
Query, Fragment, Steuer-/Leerzeichen, `${` sowie sensible Hosts (Loopback,
Link-Local/Metadaten, `0.0.0.0/8`, Broadcast) immer ab und normalisiert über
`normalizeBaseUrl`. Die LAN-Freigabe kommt aus dem Formular (`allowPrivate`
als Key-Liste) und wird von `applyLanTargets` im Fähigkeits-Snapshot an der
zugehörigen Verbindung gesetzt; der Ack-Text nennt die URL, `dangerSignature`
enthält die `baseUrl` (neues Ack bei Zieländerung), und PATCH liefert
`urlChanges` alt → neu. Vorlagen dürfen `examples` tragen (max. 10, nur
UI-Vorbefüllung; der Server filtert beim Anlegen mit `selectFunctions` nach
dem optionalen Body-Feld `functions`, entfernt `examples` aus dem Snapshot und
speichert kein `exampleId`). `selectFunctions` entfernt abgewählte Funktionen,
zugehörige Vorgänge/`allowTools`/ungenutzte Verbindungen/Params und Indizes;
die Funktion mit dem `command`-Parameter ist nicht abwählbar.

Rückgabe: `AssistantResponse`. Erkennt der Renderer `<speak>…</speak>` oder
ein `{"speech": …}`-Objekt, setzt er `ssml: true` bzw. übernimmt Display-Daten
(inkl. Unwrap alter Envelope-Formen).

## Entity-Index (`core/entityIndex.ts`, `core/indexTools.ts`)

- **Generisch und systemneutral**: pro Index wird **ein** parametrierter
  MCP-Call je TTL-Fenster ausgeführt (Default 60 s) und lokal interpretiert.
- **Robustheit** (`getIndexSnapshot`): parallele Kaltabrufe desselben Index
  teilen sich **einen** Tool-Call (Single-Flight). Schlägt ein Abruf fehl,
  dient der letzte bekannte Stand weiter („stale-while-error") — aber nur
  innerhalb einer Altersgrenze `max(10 × ttlMs, 5 min)`; danach wird der Fehler
  durchgereicht. Der Rückgriff wird geloggt (F-38).
- **Datenvertrag** pro Zeile: `id|area|state|unit|name|key=value;key=value…`.
- **Configuration statt Code**: Setting `entity_index` (Default-Index) bzw.
  `entity_index_<key>` (Multi-Index, z. B. `ma`) enthält `tool`, `args`,
  optional `transform` (nunjucks: JSON → Pipe-Zeilen für reine JSON-Server),
  `ttlMs`, `aliases`, `domainHints`, `stopwords`. Der Code-Default ist **leer**
  (kein Tool) — die Anbindung eines Systems (HA, Music Assistant, …) ist reine
  Konfiguration, kein Sonderfall.
- **Fuzzy-Suche** (Umlaut-Folding, Aliase, Domain-Hints, Stopwords) läuft im
  RAM (< 1 ms); Treffer werden sprechbar formatiert.
- **Basis-Werkzeuge** `fn_find_entities` / `fn_get_entity` sind fest im Code
  (nicht mehr geseedet) und unzerstörbar.
- **Index-Assistent** (`core/indexAssistant.ts`, `POST /admin/api/index/assist`
  + `/index/apply`): das LLM entwirft ein Draft, ein **deterministischer
  Validator** prüft es live gegen Server und Datenvertrag (nur erkennbar
  lesende Tools, max. 3 Self-Correction-Iterationen); gespeichert wird erst
  nach Admin-Bestätigung.

## Tool-Inventory und Prompts

- Der Fähigkeits-Katalog des Agenten wird **generiert** (`core/inventory.ts`):
  aus dem `inventory_prompt` der registrierten Funktionen und dem
  `inventory_prompt` der MCP-Server. Der Prompt `agent_inventory` ist der
  Regel-Block mit Marker `{{AGENT_FNS}}`.
- Prompts liegen in der DB (`prompts`): `agent_system`, `agent_inventory`.
  Der Assistenten-Name kommt aus dem Setting `assistant_name` (Platzhalter
  `{assistant_name}`). Seed-Texte für frische Installationen:
  `db/seeds.ts`.
- **Hilfe** (`core/help.ts`): Die geseedete Hilfe (`hilfe`, Marker
  „Hilfe-Anfrage") bekommt statt des Inventars einen vollständigen Katalog der
  für den Agenten freigegebenen Funktionen (Beschreibung + Parameter) und
  Systeme; das LLM formuliert daraus je Tool eine verständliche Zeile mit
  Nutzung. Den MCP-Kontext lädt die Hilfe nur bei eingeschränkter Allowlist
  (sonst spart sie den Kaltstart). `renderHelpFallback` liefert den
  deterministischen Text für den
  Leer-Fall bzw. bei LLM-Fehler. Die Formulierung der Grundfunktionen steht
  bewusst doppelt — hier als Sprechtext und als LLM-Anweisung im Seed-Prompt
  (`db/seeds.ts`) — weil der Seed-Prompt nutzereditierbar ist und nicht an den
  Code gekoppelt werden darf; bei Änderungen beide Stellen pflegen.

## SSML, Display und Response-Nachbearbeitung

- **Der Core arbeitet sprachneutral**; `AssistantResponse.speech` ist
  standardmäßig Klartext. Enthält eine Quelle fertiges SSML, wird `ssml: true`
  gesetzt und unverändert durchgereicht.
- **`withSsmlBreaks`** (`core/response.ts`) wandelt mehrteiligen Klartext
  (Absätze/Listen bzw. lange Sätze ≥ 150 Zeichen) in
  `<speak>…<break/>…</speak>` um.
- **`withDisplay`** füllt `display` (Titel aus Setting `display_title`, Text
  aus speech, SSML zu Klartext bereinigt).
- **Das SSML-/Card-/APL-Wrapping macht der Adapter** (Alexa-Lambda), nicht der
  Core — kein Doppel-Wrapping, kein Escaping von gültigem SSML.

## Authentifizierung: getrennte Ebenen

| Ebene | Umsetzung im Code |
|---|---|
| **Client-Auth** (Sprachclient → Adapter) | liegt beim Adapter: die Alexa-Lambda nutzt den eingebauten ask-sdk-Skill-ID-Verifier (`applicationId` gegen `alexa_skill_id`). Das Gateway hat **keinen** Client-Endpunkt. |
| **API-Auth** (`/api/*`) | **eigener** Bearer-Token `API_TOKEN` (constant-time via `timingSafeEqual`); keine Admin-Session. Wer das API-Token hat, erhält **keinen** Admin-Zugang. |
| **Admin-Auth** (`/admin/*`) | Bearer-Token `ADMIN_TOKEN` (constant-time); Admin-UI zusätzlich per Session-Cookie (`HttpOnly`, `SameSite=Lax`, `Path=/admin`, 12 h) |
| **Admin-Login** (`POST /admin/login`) | Token → Session-Cookie, rate-limited (10 Versuche/Minute pro IP) |
| **Öffentliche Login-Seite** | Ohne Session: `login.html`, `css/login.css`, `js/login.js` sowie explizit `js/i18n.js` und die sieben `i18n-dict-*.js`-Module (Liste in [Referenz](REFERENCE.md#sprach-settings); keine Wildcard, CSP unverändert). `GET /admin/login-config` (unter `BASE_PATH`, außerhalb `/admin/api`, vor dem Guard) liefert nur `{ "ui_language": "de" \| "en" }` mit `Cache-Control: no-store`, bei DB-Fehler 200 `en`. Alle übrigen Admin-Assets und `/admin/api/*` bleiben geschützt. |
| **MCP-Server-Auth** (Gateway → MCP) | je Server: ohne Token (LAN-intern) oder Bearer-Token in der Registry; stdio über `env` |

Beide Ebenen sind bewusst getrennt: Client-Authentifizierung sagt „welcher
Skill/Lieferant“, die API-Auth „welcher Aufrufer darf das Gateway nutzen“. Eine
spätere Trennung von Client-Auth und User-Identität bleibt möglich.

## Berechtigungen

```text
Quellsystem (z. B. Home Assistant)
└── Welche Entities/States darf MCP sehen?   (Steuerung des Quellsystems)

Gateway
└── Welche Tools darf das LLM nutzen?         (agent_tools / Action-tools / fn_Budgets)
```

Das Gateway baut **keine zweite Entity-Berechtigungsschicht** nach. Zusätzlich
blockt `LLM_BLOCKED_TOOLS` einzelne Tool-Namen hart aus dem Agent-Katalog.

## Datenmodell (SQLite)

Schema in `db/schema.ts` (Init + idempotente Migrationen inline):

| Tabelle | Inhalt |
|---|---|
| `mcp_servers` | MCP-Registry (Name, URL, Token, `headers` als zusaetzliche HTTP-Header, `transport` http/stdio + command/args/env, `inventory_prompt`, `side_effect`, aktiv) |
| `actions` | Vorgänge: `mode` (deterministic/llm/hybrid), Trigger, `system_prompt`, `function_ref` + `function_args`, `tools`, Flags |
| `tpl_functions` | Funktions-Registry: `template`, Parameter-Schema, `budget`, `inventory_prompt`, `side_effect` |
| `prompts` | `agent_system`, `agent_inventory` |
| `settings` | Laufzeit-Einstellungen (u. a. `assistant_name`, `fuzzy_global`, `session_followup`, `memory_turns`/`memory_minutes`, `agent_tools`, `entity_index*`, `registry_language`, `llm_check_result`) |
| `packages` / `package_items` | Provenienz installierter Pakete (Version, Quelle, `manifest` als persistiertes, aufgelöstes Manifest, Hashes der angelegten Artefakte; seit Migration 12 `enabled`; seit Migration 13 `kind`/`template_id`/`title`/`rules`/`attention` für Treiber/Vorlage/Fähigkeit) |
| `http_connections` | benannte HTTP-Verbindungen (Name, `base_url`, maskierte Header, `allow_private`, `timeout_ms`, `enabled`; Migration 11) |
| `logs` | Request-Log (Route, Latenz, Trace, Token-Usage) |

Credentials pragmatisch per `.env`/Env-Vars; MCP-Token in der Registry.

## Admin-API und Admin-UI

- Routen unter `/admin/api/*` (alle mit `requireAdminAuth`): `bootstrap`,
  `settings` (+ `restore-defaults`), `actions`, `functions` (+ `preview`),
  `indexes` (+ `index/assist`, `index/apply`), `mcp-servers` (+ `health`),
  `tools`, `prompts`, `logs`, `usage`, `llm/check` (Status und manueller
  KI-Akzeptanztest), `packages/*` (+ `backup`/`restore`), `capabilities/*`
  (+ `preview`, `:id/ack`), `http-connections` (+ `:id`).
- Statische Admin-UI (`web/`) hinter Session-Auth; ausgenommen sind nur die
  explizit gelisteten öffentlichen Login-Assets (`login.html`, `login.css`,
  `login.js`, `js/i18n.js`, sieben `i18n-dict-*.js`-Module) und
  `GET /admin/login-config`; es gibt keine Wildcard-Freigabe, CSP bleibt
  unverändert. Admin-Zugriff bedeutet
  bewusst weitreichende Kontrolle (Templates mit `shell`, stdio-MCP). Die
  Fähigkeiten-UI zeigt Shell-Befehle vollständig (HTML-maskiert) und bei
  Änderungen alt → neu mit Bestätigungs-Checkbox; manuelle Shell-Funktionen im
  Funktionen-Tab bleiben Expertenweg ohne Fähigkeits-Ack.

## Installationspakete (`packages/`, `core/packages.ts`, `db/packages.ts`)

- **Zweck**: fertige, generische Rezepte (MCP-Server + Index + Funktionen +
  Allowlist) statt Handarbeit. Treiber verbinden ein System; Vorlagen sind
  Rezepte (z. B. `shell-command`, `beispiel-http`) und legen erst beim Anlegen
  einer Fähigkeit ihre Artefakte an. Quelle: das Repo selbst über
  `raw.githubusercontent.com/.../packages/<lang>/<id>/` (Setting
  `registry_language`, Default `de`), alternativ **Offline-Import**.
- **Manifest** (`manifest.json`): `id`/`version` (semver), Anzeige- und
  Vertrauensfelder (`author`, `license`, `homepage`, `changelog`),
  `category` (`driver`/`function`/`mixed`, sonst aus den Artefakten
  abgeleitet), `minGatewayVersion` (erzwungen), `params` (`${key}`-Substitution,
  optional `help`/`type`/`secret`; `type: "url"` nur als `httpConnections[].baseUrl`),
  `examples` (nur Vorlagen, UI-Vorbefüllung beim Anlegen), `servers` (inkl.
  `headers`), `functions`/`indexes`, `allowTools`.
- **Persistenz**: Das beim Install aufgelöste Manifest liegt in
  `packages.manifest` (Migration 6). Die Konfigurationsansicht
  (`GET`/`PATCH /admin/api/packages/:id/config`, `configOnly`) arbeitet damit
  ohne Registry-Zugriff und ändert nur Parameter — Version, Quelle,
  `registry_url` und `installed_at` bleiben. Die Konfigurationsansicht liefert
  zusätzlich `examples`, `functions` (`[{ name, description, params }]`) und
  bei Fähigkeiten `allowPrivate` (URL-Parameter-Keys mit LAN-Freigabe).
- **Sicherheit/Vorschau**: `shell()`-Templates und `httpConnections.allowPrivate`
  gelten als **gefährlich**; `http()` als Info. Bei freien URL-Feldern
  (`type: "url"`) brauchen öffentliche Ziele keinen Ack; LAN-Ziele verlangen
  Haken und Ack (Text nennt die URL, `dangerSignature` enthält die `baseUrl`),
  sensible Hosts werden immer abgelehnt; Verbindungen aus URL-Feldern entstehen
  nie aus Template-Code. **Treiber** verlangen bei Install/Update eine
  Bestätigung (`dangerousAck`); **Vorlagen** werden ohne Installations-Ack
  installiert (nur Hinweis in der UI), ihre Bestätigung erfolgt beim Anlegen
  und Ändern einer Fähigkeit (siehe unten). Vorschau/Diff liefern
  `installAckRequired` artabhängig (`false` für Vorlagen). Installation
  ist Dry-Run-fähig, Upsert mit Konflikt-Entscheidungen pro Element
  (`know`-Abgleich über `content_hash`), Deinstallation, JSON-Backup/Restore
  (inkl. persistiertem Manifest). Ein `configOnly`-Speichern bei Treibern
  verlangt erneut ein Ack, sobald sich der Inhalt eines gefährlichen Feldes
  ändert (`dangerSignature`), nicht erst bei geänderter Anzahl der
  Gefahrenpunkte; Vorlagen speichern auch hier nur das Manifest ohne Ack.
  Ausnahme in der Signatur: Steht ein Secret-Parameter exakt als `${param}`
  in einer `env`-Variable, deren Name auf `KEY`, `TOKEN`, `PASSWORD` oder
  `SECRET` endet, zählt der Platzhalter statt des Rohwerts — ein reiner
  Wertwechsel ändert die Signatur nicht
  ([`packages/README.md`](../packages/README.md)).
- **Fähigkeiten-Anlegen/-Ändern**: `POST /admin/api/capabilities` verlangt bei
  gefährlichem aufgelöstem Manifest (z. B. `shell()`/`command`) immer
  `dangerousAck: true`, sonst HTTP 400 `code: dangerous_ack` mit `commands`
  (`[{ name, command }]`, dekodiert), `dangerousItems` und `infoItems` und
  ohne Schreibwirkung. `PATCH /admin/api/capabilities/:id` vergleicht die
  `dangerSignature` des gespeicherten Snapshots mit dem neuen Stand
  (`shellCommandChanges`) und verlangt ein Ack nur bei inhaltlicher
  Gefahrenänderung (z. B. neuer Befehl); die Ablehnung nennt `changes`
  (`[{ name, from, to }]`). Titel-, Beschreibungs- oder Regeländerungen ohne
  Befehlswechsel brauchen kein neues Command-Ack.

## Externe Dienste und Konfiguration

- **LLM**: OpenAI-kompatibler Endpunkt (`chat/completions`) — Env
  `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` (Pflicht).
- **MCP-Server**: beliebige Server (HTTP oder stdio), die per Registry
  angebunden werden. Home Assistant, Music Assistant usw. kommen als Paket.
- **`.env`** (Pflicht): `ADMIN_TOKEN`, `API_TOKEN`, `LLM_BASE_URL`,
  `LLM_API_KEY`, `LLM_MODEL`. **Optional**: `DB_PATH`, `PORT`, `TRUST_PROXY`,
  `TOOL_MODEL`, `LLM_CHECK_ON_STARTUP`, Rate-Limits, MCP- und Keepalive-Werte.
- **DB-Settings** (Basiseinstellungen/Erweiterte Einstellungen) tragen alle Betriebswerte — u. a.
  Token-Budget, Tool-Runden, Deadline, Fuzzy, Gedächtnis, Followup. Sie haben
  keine Umgebungsvariable; ein Parameter hat also immer genau eine Quelle.

Fachliche Dienste (Wetter, Verkehr, Suche …) sind bewusst **nur allgemein**
über Template-Bausteine bzw. Pakete angebunden und austauschbar; konkrete
Endpunkte/Rezepte stehen in [Praxisrezepte](RECIPES.md).

## Conversation State und Gedächtnis

- In-Memory-History pro `sessionId` (`core/session.ts`): gekappt
  (`HISTORY_MAX_MESSAGES`), TTL 2 h, harter Session-Deckel; zusätzlich ein
  Chat-Modus-Flag.
- **DB-Recall** über die letzten Agent-Logs (`recentAgentTurns`), wenn keine
  In-Memory-History vorliegt; ältere Turns werden als „alt“ markiert.
- **Bewusste Entscheidung — Single-User:** Der DB-Recall ist *absichtlich*
  session-übergreifend. SmartPilot ist für Single-User-Instanzen gedacht (ein
  Haushalt, ein Token-Satz), daher teilen sich alle Personen dasselbe
  Gedächtnis. Für Mehrbenutzer-Betrieb müsste `recentAgentTurns` auf
  `session_id` gefiltert werden; die „alt“-Markierung mildert Verwechslungen ab.
- Steuerung über Settings `memory_turns`, `memory_minutes` und
  `session_followup` (`yes`/`no`/`llm`; Altwerte `0`→`no`, `beides`→`llm`,
  `keyword`→`yes`; `session_keywords` bleibt Fallback im Modus `llm`).
  Fähigkeiten können mit `rules.followUp` (`inherit`/`yes`/`no`/`llm`) und
  `rules.followUpKeywords` eigene Werte setzen; die Engine ordnet die Antwort
  über Route/`actionId` bzw. aufgerufene Funktionen der besitzenden Fähigkeit
  zu und fällt sonst auf die globalen Werte zurück. Der Chat-Modus
  („starte chat modus“ / „chat beenden“, Regex in der Engine) hält die Session
  offen.

## Trace und Logging

Jede Anfrage wird geloggt (`logs`): Query, Route, Action/Score, Latenz,
Antwort und `trace` (u. a. `route.*`, `tool.call/error/budget_hit`, `llm.usage`,
`template.mcp/http/shell/index/state`, `fn.*`). `llm.usage`-Events speisen die
Token-/Cache-Auswertung (`summarizeUsage`, Admin `GET /admin/api/usage`).

## Alexa-Adapter (heutiger Lieferant, `alexa/`)

- **Lambda** (`lambda_function.py`, Python, ask-sdk): ruft `POST /api/query`
  mit Bearer-Token auf, übersetzt `EngineResult`/`AssistantResponse` zurück.
  Watchdog + Warteton (Progressive Response), Timeouts gegen das
  8-s-/Alexa-Fenster; lediglich die primäre Locale ist de-DE (weitere Sprache =
  zusätzlicher `STRINGS`-Eintrag + Interaktionsmodell).
- **Anzeige**: SimpleCard immer, APL-Dokument für Echo-Show-Geräte (das sich
  nach `apl_exit_delay_ms` selbst beendet); rohe Request-Interfaces werden für
  die APL-Erkennung gepuffert.
- **Client-Auth**: eingebauter Skill-ID-Verifier (`alexa_skill_id`) — autoritativ
  in der Lambda. Der an das Gateway gesendete Header `X-Alexa-Skill-Id` ist
  **nicht** vertrauenswürdig (frei setzbar) und dient nur Log/Trace.
- **`/api/lambda-trace`**: Fire-and-forget-Lebenszyklus-Log (Invoke/Antwort),
  nur bei Setting `debug_logging=1` persistiert.

## Betrieb und Tests

- **Docker**: Wurzel-`docker-compose.yaml` (Runtime-Target, Port fest
  `3000:3000`), `gateway/docker-compose.yml` (Dev-Target, tsx-watch,
  Volume-Mount `.:/app`). Eigene Host-Ports oder Bind-Adressen stehen in einer
  nicht versionierten `compose.override.yaml` (`ports: !override`).
- **Tests**: `gateway/test/*.test.ts` mit `node:test`/`node:assert/strict`
  (`npm test`), Typecheck `npm run typecheck`, Build `npm run build`. Der
  Lambda-Adapter hat eigene Python-Tests unter `alexa/lambda/`.
