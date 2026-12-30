# Web search SearXNG

Creates the registry entry for the **mcp-searxng** stdio bridge (runs in the
gateway container, no extra container on the gateway side) and checks the
search tools in the allowlist.

> **Answer path:** agent (LLM) — the agent calls the search tools itself.

## What it needs (other side)

A **SearXNG instance** via Docker:

```yaml
searxng:
  image: searxng/searxng:latest
  container_name: searxng
  restart: unless-stopped
  ports:
    - "8080:8080"
  volumes:
    - ./searxng:/etc/searxng
```

**Important**: enable the JSON API in `searxng/settings.yml`, otherwise the
bridge only returns errors:

```yaml
search:
  formats:
    - html
    - json
```

## Parameters when creating a capability

| Parameter | Meaning | Default |
|---|---|---|
| `searxng_url` | Base URL of the instance with `http://`/`https://` and optional port, **without** `/search` (e.g. `http://<host>:8003`) | — (required) |

> The package sets the remaining registry fields automatically: transport
> `stdio`, command `node_modules/.bin/mcp-searxng`, empty arguments and
> `SEARXNG_URL` under the environment variables. Change them if needed in the
> MCP server editor (tool registry) — command, arguments and environment
> variables appear there as soon as the transport is `stdio`.

## After installation

1. Tool registry → **Query tools** — the search tools appear.
2. Monitor/test: "news from heise" or "what's new about the AI week".

## Health check

The health check only verifies the MCP handshake of the sidecar (`mcp-searxng`),
not the HTTP reachability of the SearXNG instance behind it.

## SSRF note on `web_url_read`

`web_url_read` is an MCP tool of the stdio bridge. The gateway SSRF protection
for `http()` (`type: "url"`, `allowPrivate`, same-origin, sensitive-host
blocking) does not apply: the bridge fetches URLs from LLM/user context directly
from the gateway container. Internal/LAN targets and prompt-injection and
foreign-content risks are therefore possible.

Mitigations: remove `web_url_read` from `allowTools` (if URL fetching is not
needed), restrict container egress via firewall/Docker network, or do not use
the package/tool.
