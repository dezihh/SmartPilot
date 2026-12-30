# VictoriaMetrics/Telegraf Host-Status

## Was es braucht (Gegenseite)

- VictoriaMetrics oder eine Prometheus-kompatible TSDB.
- Telegraf-Metriken: `cpu_usage_user`, `mem_used_percent`, `disk_used_percent`, `system_uptime`.
- Kein Auth im LAN; der Gateway-Container muss die URL erreichen.
- Gateway 0.12.0 oder neuer (benannte HTTP-Verbindungen mit URL-Parametern, `minGatewayVersion` 0.12.0).
- Bei Prometheus mit `node_exporter` heißen die Metriken anders — dann das Template nach dem Anlegen der Fähigkeit anpassen.

## Fragen beim Anlegen einer Fähigkeit

| Parameter | Bedeutung | Beispiel |
|---|---|---|
| `metrics_url` | Basis-URL ohne `/api/v1/query` (`type: url`, Fähigkeits-Parameter, kein Standardwert) | `http://vm:8428` (Platzhalter, muss gesetzt werden) |
| `host` | Hostname im Metrik-Label `host` | `hotel` |

`metrics_url` hat keinen Standardwert und muss auf die eigene Instanz gesetzt werden; `host` ist ein Beispielwert und muss angepasst werden. Die URL kommt aus dem Fähigkeits-Parameter, nicht aus der Paket-Konfiguration, und wird über die benannte HTTP-Verbindung `${cap}_api` aufgerufen. Vor dem Speichern wird die URL geprüft: Loopback- und Metadaten-Adressen sind immer gesperrt; ein privates LAN-Ziel verlangt Haken und Bestätigung (`allowPrivate` setzt der Nutzer im Fähigkeitsformular, nicht im Manifest).

## Nach dem Anlegen der Fähigkeit

1. Testen: „Wie geht es dem Server?" oder „Wie voll ist die Platte?"
2. Die Funktion `${cap}` liefert CPU, RAM, Disk `/` und Uptime; die Quelle wird als `[VictoriaMetrics]` ausgewiesen. Fehlende Metriken werden einzeln als „nicht verfügbar“ gemeldet, bei komplett leeren Antworten meldet sie „keine Werte verfügbar“.
3. Die PromQL-Abfragen gehen als Query-Objekt über `http.request('${cap}_api', '/api/v1/query', { query: { query: ... } })`; die Verbindungs-URL steht nicht im Template, die Parameter werden einmal kodiert.

## Bestehende Fähigkeiten

Mit einer älteren Paketversion angelegte Fähigkeiten behalten ihren Snapshot mit literaler `http()`-URL. Sie funktionieren weiter, sind aber ungehärtet (Loopback-/Metadaten-Adressen werden von der URL-Parameter-Prüfung nicht gesperrt). Zum Härten die Fähigkeit mit dieser Version neu anlegen; bestehende Snapshots werden nicht automatisch umgeschrieben.

Die Funktion ist bewusst auf **einen** Host und die Telegraf-Metriknamen zugeschnitten. Für weitere Hosts entweder eine weitere Fähigkeit mit anderem `host` anlegen oder das Template im Editor erweitern.
