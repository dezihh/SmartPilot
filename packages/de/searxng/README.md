# Websuche SearXNG

Legt den Registry-Eintrag für die **mcp-searxng**-stdio-Brücke an (läuft im
Gateway-Container, kein Extra-Container auf Gateway-Seite) und hakt die
Such-Werkzeuge in der Allowlist an.

> **Antwortweg:** Agent (LLM) — der Agent ruft die Such-Werkzeuge selbst.

## Was es braucht (Gegenseite)

Eine **SearXNG-Instanz** per Docker:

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

**Wichtig**: in `searxng/settings.yml` die JSON-API freischalten, sonst
liefert die Brücke nur Fehler:

```yaml
search:
  formats:
    - html
    - json
```

## Parameter beim Install

| Parameter | Bedeutung | Default |
|---|---|---|
| `searxng_url` | Basis-URL der Instanz mit `http://`/`https://` und ggf. Port, **ohne** `/search` (z. B. `http://<host>:8003`) | — (erforderlich) |

> Die übrigen Registry-Felder setzt das Paket automatisch: Transport `stdio`,
> Befehl `node_modules/.bin/mcp-searxng`, leere Argumente und `SEARXNG_URL`
> unter den Umgebungsvariablen. Ändern bei Bedarf im MCP-Server-Editor
> (Tool-Registry) — dort erscheinen Befehl, Argumente und Umgebungsvariablen,
> sobald der Transport `stdio` ist.

## Nach der Installation

1. Tool-Registry → **Tools abfragen** — die Such-Werkzeuge erscheinen.
2. Monitor/Test: „Neuigkeiten bei heise" oder „was gibt es Neues zur Ki-Woche".

## Health-Check

Der Health-Check prüft nur den MCP-Handshake des Sidecars (`mcp-searxng`),
nicht die HTTP-Erreichbarkeit der SearXNG-Instanz dahinter.

## SSRF-Hinweis zu `web_url_read`

`web_url_read` ist ein MCP-Werkzeug der stdio-Brücke. Der SSRF-Schutz des
Gateways für `http()` (`type: "url"`, `allowPrivate`, Same-Origin, Sperre
sensibler Hosts) gilt nicht: Die Brücke ruft URLs aus LLM- bzw. Nutzerkontext
direkt aus dem Gateway-Container ab. Dadurch sind interne/LAN-Ziele sowie
Prompt-Injection- und Fremdinhalt-Risiken möglich.

Abhilfen: `web_url_read` aus `allowTools` entfernen (wenn kein URL-Abruf nötig
ist), den Container-Egress per Firewall/Docker-Netzwerk beschränken oder das
Paket bzw. Werkzeug nicht einsetzen.