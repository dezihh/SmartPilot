# VictoriaMetrics Host Status

## What it needs (other side)

- VictoriaMetrics or a Prometheus-compatible TSDB.
- `telegraf` profile (default): Telegraf metrics `cpu_usage_user`, `mem_used_percent`, `disk_used_percent`, `system_uptime` with `host` label.
- `node-exporter` profile: Prometheus/node_exporter metrics (`node_cpu_seconds_total`, `node_memory_*`, `node_filesystem_*`, `node_boot_time_seconds`) with `job`, optional `instance` and `mountpoint`.
- No auth in the LAN; the gateway container must reach the URL.
- Gateway 0.19.0 or newer (three modes with `mode_from_rules`; named HTTP connections with URL parameters from 0.12.0, `minGatewayVersion` 0.19.0).
- Unknown `profile` values fall back safely to `telegraf`.

## Questions when creating a capability

| Parameter | Meaning | Example |
|---|---|---|
| `metrics_url` | Base URL without `/api/v1/query` (`type: url`, capability parameter, no default) | `http://vm:8428` (placeholder, must be set) |
| `profile` | Query profile: `telegraf` (default) or `node-exporter` | `telegraf` |
| `host` | Hostname in metric label `host` (`telegraf` profile only, no longer required) | `hotel` |
| `job` | Job label (`node-exporter` profile only) | `node-exporter` |
| `instance` | Instance label (`node-exporter` profile only, optional; empty = aggregate over all instances) | `10.0.0.5:9100` |
| `mountpoint` | Mountpoint for the disk query (`node-exporter` profile only) | `/` (playground: `/home`) |
| `triggers` | Triggers of the action `${cap}` (comma-separated, matched as a phrase) | `server status, how is the server doing, how full is the disk, cpu usage` |
| `hybrid_prompt` | Prompt for AI wording (hybrid only; source `[VictoriaMetrics]`; only data from the query) | Default hybrid prompt |
| `llm_prompt` | Prompt for LLM mode (LLM only; the AI uses `fn_${cap}` as a tool, source `[VictoriaMetrics]`, answers as JSON) | Default LLM prompt |

`metrics_url` has no default value and must be set to your own instance; `host` is an example value (default `hotel`) and is only used in the `telegraf` profile. The URL comes from the capability parameter, not from the package configuration, and is called through the named HTTP connection `${cap}_api`. Before saving, the URL is checked: loopback and metadata addresses are always blocked; a private LAN target requires the checkbox and confirmation (`allowPrivate` is set by the user in the capability form, not in the manifest). Parameter values (`host`, `job`, `instance`, `mountpoint`) are admin input and go into the PromQL query: do not use quotes, braces or line breaks.

## Examples

- `playground` (Playground demo): public VictoriaMetrics playground demo at `https://play.victoriametrics.com/select/0/prometheus` with profile `node-exporter`, `job=node-exporter`, `mountpoint=/home` and empty `instance` (aggregate). The URL is public (HTTPS, no auth, no LAN ack); `host` is not needed. The playground data is demo data, instances rotate, `host` labels there are ephemeral and are not used.

## After creating the capability

Creating a capability creates the action `${cap}` (`mode_from_rules: true`,
`side_effect: "read"`) with the triggers from `triggers`. Answer modes:
deterministic (fixed report), hybrid (AI wording) or LLM (AI uses the function
as a tool, JSON answer). New capabilities start deterministic and without
confirmation (`ruleDefaults: { "modes": ["deterministic"], "confirm": false }`).

1. Test: "How is the server doing?" or "How full is the disk?"
2. The function `${cap}` returns CPU, RAM, disk and uptime; the source is shown as `[VictoriaMetrics]`. `telegraf` profile: label `${host}`, disk `/`. `node-exporter` profile: label `node-exporter (aggregate)` or `node-exporter (<instance>)`, disk `<mountpoint>`. Missing metrics are reported individually as "not available"; for completely empty responses it reports "no values available".
3. The PromQL queries are passed as a query object via `http.request('${cap}_api', '/api/v1/query', { query: { query: ... } })`; the connection URL is not part of the template and the query parameters are encoded once.
4. Unknown `profile` values fall back to the Telegraf profile.

## Existing capabilities

Capabilities created with an older package version keep their snapshot with a literal `http()` URL. They keep working, but are unhardened (loopback/metadata addresses are not blocked by the URL parameter check). To harden, create a new capability from this version; there is no automatic rewrite of existing snapshots.

The function is tailored to one host (`telegraf` profile) or one job/optionally one instance (`node-exporter` profile). For further hosts or instances either create another capability with different parameters or extend the template in the editor.
