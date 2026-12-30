# Home Assistant Integration

Creates the registry entry for the **ha-mcp** server, the **entity index**
(standard index reads all HA states), and the **switching cascade** as an agent
inventory prompt, and hooks the HA tools into the tool allowlist.

> **Answer path:** agent (LLM) — the agent chooses the tools itself.

## Setup

Home Assistant reachable and **ha-mcp** installed — two methods:

- **Docker (HTTP server)** — the method this package is preconfigured for:

  ```yaml
  ha-mcp:
    image: ghcr.io/homeassistant-ai/ha-mcp:latest
    container_name: ha-mcp
    restart: unless-stopped
    command: ha-mcp-web          # HTTP mode (Streamable HTTP)
    ports:
      - "8086:8086"              # pick any free host port
    env_file:
      - ./mcp.env                # contains the Home-Assistant-Long-Lived-Access-Token
    volumes:
      - ./data:/home/mcpuser/.ha-mcp
    environment:
      - TZ=Europe/Berlin
    healthcheck:
      test: ["CMD", "python", "-c", "import urllib.request; urllib.request.urlopen('http://localhost:8086/mcp/settings', timeout=5)"]
      interval: 60s
      timeout: 10s
      retries: 3
      start_period: 30s
  ```

- **HA-MCP Custom Component** (Home Assistant OS/Supervised): via HACS
  (`homeassistant-ai/ha-mcp-integration`), runs in-process — simpler, without
  token management. **Run only one method at a time.**

## Authentication (optional)

By default the connection runs **without auth**: `http://<ha_host>:8086/mcp`,
the gateway sends no `Authorization` header. Three options can be combined:

1. **Without auth** — leave `ha_token` empty, `ha_path` stays `mcp`,
   `ha_scheme` stays `http`.
2. **Secret path (`MCP_SECRET_PATH`)** — for `ha-mcp-web`, set the path in the
   container (e.g. `MCP_SECRET_PATH=/secret`) and enter it in the package under
   `ha_path` (`secret`, without leading slash). The path is then part of the URL
   (`http://host:8086/secret`).
3. **Bearer token (`ha_token`)** — e.g. with `ha_auth`/OAuth or an upstream
   proxy. The gateway sends `Authorization: Bearer <token>`. The parameter is
   a secret and is masked in API responses/backups.

For **HTTPS** (e.g. behind a reverse proxy) set `ha_scheme` to `https` and the
matching `ha_port`.

### Important: which token goes where?

- The **Home Assistant long-lived access token (LLAT)** belongs only in the
  container env (`mcp.env`) — ha-mcp uses it itself to control HA. It is
  **not** the gateway token and does not belong in `ha_token`.
- **`MCP_SECRET_PATH`** only protects the MCP path (URL secret), but does not
  replace HA access; the HA token stays server-side in `mcp.env`.
- **`ha_token`** is an optional bearer token between the gateway and the
  HA-MCP server.

## Parameters

| Parameter | Meaning | Default |
|---|---|---|
| `ha_host` | Hostname/IP of the HA-MCP server | — (required) |
| `ha_port` | Port of the ha-mcp HTTP endpoint | `8086` |
| `ha_scheme` | Protocol: `http` or `https` | `http` |
| `ha_path` | Path of the MCP endpoint (e.g. secret path) | `mcp` |
| `ha_token` | Optional bearer token (secret) | empty = no auth |

## After installation

1. Tool registry → **Query tools** — the `ha_*` tools appear.
2. Monitor/test: "how warm is it in the living room" / "turn off the light in
   the bathroom".

Details: <https://github.com/homeassistant-ai/ha-mcp>
