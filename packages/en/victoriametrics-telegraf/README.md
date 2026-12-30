# VictoriaMetrics/Telegraf Host Status

## What it needs (other side)

- VictoriaMetrics or a Prometheus-compatible TSDB.
- Telegraf metrics: `cpu_usage_user`, `mem_used_percent`, `disk_used_percent`, `system_uptime`.
- No auth in the LAN; the gateway container must reach the URL.
- Gateway 0.12.0 or newer (named HTTP connections with URL parameters, `minGatewayVersion` 0.12.0).
- With Prometheus and `node_exporter` the metric names differ — adjust the template after creating the capability.

## Questions when creating a capability

| Parameter | Meaning | Example |
|---|---|---|
| `metrics_url` | Base URL without `/api/v1/query` (`type: url`, capability parameter, no default) | `http://vm:8428` (placeholder, must be set) |
| `host` | Hostname in metric label `host` | `hotel` |

`metrics_url` has no default value and must be set to your own instance; `host` is an example value and must be adjusted. The URL comes from the capability parameter, not from the package configuration, and is called through the named HTTP connection `${cap}_api`. Before saving, the URL is checked: loopback and metadata addresses are always blocked; a private LAN target requires the checkbox and confirmation (`allowPrivate` is set by the user in the capability form, not in the manifest).

## After creating the capability

1. Test: "How is the server doing?" or "How full is the disk?"
2. The function `${cap}` returns CPU, RAM, disk `/` and uptime; the source is shown as `[VictoriaMetrics]`. Missing metrics are reported individually as "not available"; for completely empty responses it reports "no values available".
3. The PromQL queries are passed as a query object via `http.request('${cap}_api', '/api/v1/query', { query: { query: ... } })`; the connection URL is not part of the template and the query parameters are encoded once.

## Existing capabilities

Capabilities created with an older package version keep their snapshot with a literal `http()` URL. They keep working, but are unhardened (loopback/metadata addresses are not blocked by the URL parameter check). To harden, create a new capability from this version; there is no automatic rewrite of existing snapshots.

The function is deliberately tailored to **one** host and the Telegraf metric names. For further hosts either create another capability with a different `host` or extend the template in the editor.
