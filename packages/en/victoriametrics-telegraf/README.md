# VictoriaMetrics/Telegraf Host Status

## What it needs (other side)

- VictoriaMetrics or a Prometheus-compatible TSDB.
- Telegraf metrics: `cpu_usage_user`, `mem_used_percent`, `disk_used_percent`, `system_uptime`.
- No auth in the LAN; the gateway container must reach the URL.
- With Prometheus and `node_exporter` the metric names differ — adjust the template after creating the capability.

## Questions when creating a capability

| Parameter | Meaning | Example |
|---|---|---|
| `metrics_url` | Base URL without `/api/v1/query` | `http://vm:8428` (placeholder, must be set) |
| `host` | Hostname in metric label `host` | `hotel` |

`metrics_url` has no default value and must be set to your own instance; `host` is an example value and must be adjusted.

## After creating the capability

1. Test: "How is the server doing?" or "How full is the disk?"
2. The function `${cap}` returns CPU, RAM, disk `/` and uptime; the source is shown as `[VictoriaMetrics]`. Missing metrics are reported individually as "not available"; for completely empty responses it reports "no values available".
3. The PromQL queries are URL-encoded. This is intentional: the `http()` URL stays a static literal and private LAN URLs are not blocked by the SSRF guard.

The function is deliberately tailored to **one** host and the Telegraf metric names. For further hosts either create another capability with a different `host` or extend the template in the editor.
