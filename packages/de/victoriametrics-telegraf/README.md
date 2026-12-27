# VictoriaMetrics/Telegraf Host-Status

## Was es braucht (Gegenseite)

- VictoriaMetrics oder eine Prometheus-kompatible TSDB.
- Telegraf-Metriken: `cpu_usage_user`, `mem_used_percent`, `disk_used_percent`, `system_uptime`.
- Kein Auth im LAN; der Gateway-Container muss die URL erreichen.
- Bei Prometheus mit `node_exporter` heißen die Metriken anders — dann das Template nach dem Anlegen der Fähigkeit anpassen.

## Fragen beim Anlegen einer Fähigkeit

| Parameter | Bedeutung | Beispiel |
|---|---|---|
| `metrics_url` | Basis-URL ohne `/api/v1/query` | `http://vm:8428` (Platzhalter, muss gesetzt werden) |
| `host` | Hostname im Metrik-Label `host` | `hotel` |

`metrics_url` hat keinen Standardwert und muss auf die eigene Instanz gesetzt werden; `host` ist ein Beispielwert und muss angepasst werden.

## Nach dem Anlegen der Fähigkeit

1. Testen: „Wie geht es dem Server?" oder „Wie voll ist die Platte?"
2. Die Funktion `${cap}` liefert CPU, RAM, Disk `/` und Uptime; die Quelle wird als `[VictoriaMetrics]` ausgewiesen. Fehlende Metriken werden einzeln als „nicht verfügbar“ gemeldet, bei komplett leeren Antworten meldet sie „keine Werte verfügbar“.
3. Die PromQL-Abfragen sind URL-kodiert. Das ist Absicht: So bleibt die `http()`-URL ein statisches Literal und private LAN-URLs werden nicht vom SSRF-Schutz blockiert.

Die Funktion ist bewusst auf **einen** Host und die Telegraf-Metriknamen zugeschnitten. Für weitere Hosts entweder eine weitere Fähigkeit mit anderem `host` anlegen oder das Template im Editor erweitern.
