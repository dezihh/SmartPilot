# Home Assistant Anbindung

Legt den Registry-Eintrag für den **ha-mcp**-Server, den **Entity-Index** (Standard-Index liest alle HA-States) und die **Schalten-Kaskade** als Agent-Inventory-Prompt an und hakt die HA-Werkzeuge in der Tool-Allowlist an.

> **Antwortweg:** Agent (LLM) — der Agent wählt die Werkzeuge selbst.

## Was es braucht (Gegenseite)

Home Assistant erreichbar und **ha-mcp** installiert — zwei Methoden:

- **Docker (HTTP server)** — die Methode, für die dieses Paket vorkonfiguriert ist:

  ```yaml
  ha-mcp:
    image: ghcr.io/homeassistant-ai/ha-mcp:latest
    container_name: ha-mcp
    restart: unless-stopped
    command: ha-mcp-web          # HTTP-Modus (Streamable HTTP)
    ports:
      - "8086:8086"              # Host-Port frei waehlen
    env_file:
      - ./mcp.env                # enthaelt das Home-Assistant-Long-Lived-Access-Token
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

- **HA-MCP Custom Component** (Home Assistant OS/Supervised): über HACS
  (`homeassistant-ai/ha-mcp-integration`), läuft in-process — einfacher, ohne
  Token-Verwaltung. **Nur eine Methode gleichzeitig betreiben.**

## Authentifizierung (optional)

Standardmäßig läuft die Verbindung **ohne Auth**: `http://<ha_host>:8086/mcp`,
das Gateway sendet keinen `Authorization`-Header. Drei Wege lassen sich
kombinieren:

1. **Ohne Auth** — `ha_token` leer lassen, `ha_path` bleibt `mcp`,
   `ha_scheme` bleibt `http`.
2. **Geheimer Pfad (`MCP_SECRET_PATH`)** — bei `ha-mcp-web` den Pfad im
   Container setzen (z. B. `MCP_SECRET_PATH=/geheim`) und im Paket unter
   `ha_path` eintragen (`geheim`, ohne führenden Schrägstrich). Der Pfad ist
   dann Teil der URL (`http://host:8086/geheim`).
3. **Bearer-Token (`ha_token`)** — z. B. bei `ha_auth`/OAuth oder einem
   vorgeschalteten Proxy. Das Gateway sendet `Authorization: Bearer <token>`.
   Der Parameter ist ein Secret und wird in API-Antworten/Backups maskiert.

Für **HTTPS** (z. B. hinter einem Reverse Proxy) `ha_scheme` auf `https`
und den passenden `ha_port` setzen.

### Wichtig: welcher Token wohin?

- Das **Home-Assistant-Long-Lived-Access-Token (LLAT)** gehört nur in die
  Container-Env (`mcp.env`) — der ha-mcp nutzt es selbst, um HA zu bedienen.
  Es ist **nicht** der Gateway-Token und gehört nicht in `ha_token`.
- **`MCP_SECRET_PATH`** schützt nur den MCP-Pfad (URL-Geheimnis), ersetzt
  aber keinen HA-Zugang; der HA-Token bleibt serverseitig in `mcp.env`.
- **`ha_token`** ist ein optionaler Bearer-Token zwischen Gateway und
  HA-MCP-Server.

## Parameter beim Install

| Parameter | Bedeutung | Default |
|---|---|---|
| `ha_host` | Hostname/IP des HA-MCP-Servers | — (erforderlich) |
| `ha_port` | Port des ha-mcp-HTTP-Endpunkts | `8086` |
| `ha_scheme` | Protokoll: `http` oder `https` | `http` |
| `ha_path` | Pfad des MCP-Endpunkts (z. B. geheimer Pfad) | `mcp` |
| `ha_token` | Optionaler Bearer-Token (Secret) | leer = keine Auth |

## Nach der Installation

1. Tool-Registry → **Tools abfragen** — die `ha_*`-Werkzeuge erscheinen.
2. Monitor/Test: „wie warm ist es im Wohnzimmer" / „mach das Licht im Bad aus".

Details: <https://github.com/homeassistant-ai/ha-mcp>
