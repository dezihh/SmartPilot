# VictoriaMetrics Host-Status

## Was es braucht (Gegenseite)

- VictoriaMetrics oder eine Prometheus-kompatible TSDB.
- Profil `telegraf` (Standard): Telegraf-Metriken `cpu_usage_user`, `mem_used_percent`, `disk_used_percent`, `system_uptime` mit `host`-Label.
- Profil `node-exporter`: Prometheus/node_exporter-Metriken (`node_cpu_seconds_total`, `node_memory_*`, `node_filesystem_*`, `node_boot_time_seconds`) mit `job`, optional `instance` und `mountpoint`.
- Kein Auth im LAN; der Gateway-Container muss die URL erreichen.
- Gateway 0.19.0 oder neuer (drei Arbeitsweisen mit `mode_from_rules`; benannte HTTP-Verbindungen mit URL-Parametern ab 0.12.0, `minGatewayVersion` 0.19.0).
- Unbekannte `profile`-Werte fallen sicher auf `telegraf` zurück.

## Fragen beim Anlegen einer Fähigkeit

| Parameter | Bedeutung | Beispiel |
|---|---|---|
| `metrics_url` | Basis-URL ohne `/api/v1/query` (`type: url`, Fähigkeits-Parameter, kein Standardwert) | `http://vm:8428` (Platzhalter, muss gesetzt werden) |
| `profile` | Abfrageprofil: `telegraf` (Standard) oder `node-exporter` | `telegraf` |
| `host` | Hostname im Metrik-Label `host` (nur Profil `telegraf`, nicht mehr Pflicht) | `hotel` |
| `job` | Job-Label (nur Profil `node-exporter`) | `node-exporter` |
| `instance` | Instanz-Label (nur Profil `node-exporter`, optional; leer = Aggregat über alle Instanzen) | `10.0.0.5:9100` |
| `mountpoint` | Mountpoint für die Disk-Abfrage (nur Profil `node-exporter`) | `/` (Playground: `/home`) |
| `triggers` | Auslöser des Vorgangs `${cap}` (kommagetrennt, als Wortfolge/Phrase erkannt) | `serverstatus, wie geht es dem server, wie voll ist die platte, cpu auslastung` |
| `hybrid_prompt` | Prompt für KI-Formulierung (nur Hybrid; Quelle `[VictoriaMetrics]`; nur Daten aus der Abfrage) | Standardprompt Hybrid |
| `llm_prompt` | Prompt für den LLM-Modus (nur LLM; die KI nutzt `fn_${cap}` als Werkzeug, Quelle `[VictoriaMetrics]`, antwortet als JSON) | Standardprompt LLM |

`metrics_url` hat keinen Standardwert und muss auf die eigene Instanz gesetzt werden; `host` ist ein Beispielwert (Standard `hotel`) und wird nur im Profil `telegraf` verwendet. Die URL kommt aus dem Fähigkeits-Parameter, nicht aus der Paket-Konfiguration, und wird über die benannte HTTP-Verbindung `${cap}_api` aufgerufen. Vor dem Speichern wird die URL geprüft: Loopback- und Metadaten-Adressen sind immer gesperrt; ein privates LAN-Ziel verlangt Haken und Bestätigung (`allowPrivate` setzt der Nutzer im Fähigkeitsformular, nicht im Manifest). Parameterwerte (`host`, `job`, `instance`, `mountpoint`) sind Admin-Eingaben und gehen in die PromQL-Abfrage ein: keine Anführungszeichen, Klammern oder Zeilenumbrüche verwenden.

## Beispiele

- `playground` (Playground-Demo): öffentliche VictoriaMetrics-Playground-Demo unter `https://play.victoriametrics.com/select/0/prometheus` mit Profil `node-exporter`, `job=node-exporter`, `mountpoint=/home` und leerer `instance` (Aggregat). Die URL ist öffentlich (HTTPS, keine Auth, kein LAN-Ack); `host` wird nicht gebraucht. Die Playground-Daten sind Demo-Daten, die Instanzen rotieren, `host`-Labels sind dort flüchtig und werden nicht verwendet.

## Nach dem Anlegen der Fähigkeit

Beim Anlegen entsteht der Vorgang `${cap}` (`mode_from_rules: true`,
`side_effect: "read"`) mit den Auslösern aus `triggers`. Antwortarten:
deterministisch (fester Bericht), hybrid (KI formuliert) oder LLM (KI nutzt
die Funktion als Werkzeug, JSON-Antwort). Neue Fähigkeiten starten
deterministisch und ohne Rückfrage (`ruleDefaults: { "modes":
["deterministic"], "confirm": false }`).

1. Testen: „Wie geht es dem Server?" oder „Wie voll ist die Platte?"
2. Die Funktion `${cap}` liefert CPU, RAM, Disk und Uptime; die Quelle wird als `[VictoriaMetrics]` ausgewiesen. Profil `telegraf`: Label `${host}`, Disk `/`. Profil `node-exporter`: Label `node-exporter (Aggregat)` oder `node-exporter (<instance>)`, Disk `<mountpoint>`. Fehlende Metriken werden einzeln als „nicht verfügbar“ gemeldet, bei komplett leeren Antworten meldet sie „keine Werte verfügbar“.
3. Die PromQL-Abfragen gehen als Query-Objekt über `http.request('${cap}_api', '/api/v1/query', { query: { query: ... } })`; die Verbindungs-URL steht nicht im Template, die Parameter werden einmal kodiert.
4. Unbekannte `profile`-Werte fallen auf das Telegraf-Profil zurück.

## Bestehende Fähigkeiten

Mit einer älteren Paketversion angelegte Fähigkeiten behalten ihren Snapshot mit literaler `http()`-URL. Sie funktionieren weiter, sind aber ungehärtet (Loopback-/Metadaten-Adressen werden von der URL-Parameter-Prüfung nicht gesperrt). Zum Härten die Fähigkeit mit dieser Version neu anlegen; bestehende Snapshots werden nicht automatisch umgeschrieben.

Die Funktion ist auf einen Host (Profil `telegraf`) bzw. einen Job/optional eine Instanz (Profil `node-exporter`) zugeschnitten. Für weitere Hosts oder Instanzen entweder eine weitere Fähigkeit mit anderen Parametern anlegen oder das Template im Editor erweitern.
