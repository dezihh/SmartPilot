# Websuche Brave

Legt den Registry-Eintrag für die **Brave-Search**-stdio-Brücke (offizielles
`@brave/brave-search-mcp-server`-Paket, provisioniert als stdio-Bin
`node_modules/.bin/brave-search-mcp-server` im Gateway-Container)
und die Funktion **`recherche`** an (Websuche + optionaler Feed-Lese in einem
Call, mit langer Auswertungs-Regel).

> **Antwortweg:** Agent (LLM) — der Agent ruft `fn_recherche` selbst.
>
> Die Auswertungs-Regel hängt `recherche` nur an, wenn Treffer oder
> Feed-Inhalt vorliegen. Bleibt die Suche leer oder sind die Suchwerkzeuge
> nicht verfügbar, liefert die Funktion einen kurzen Hinweis
> („recherche: keine Treffer oder Suchwerkzeuge nicht verfügbar.“) statt der
> LLM-Anweisung. Fehlt der Suchbegriff (`query`) oder ist er leer, ruft die
> Funktion keine Suchwerkzeuge auf und meldet
> „recherche: Suchbegriff fehlt. Bitte einen Suchbegriff angeben (query).“ —
> außer `url` ist gesetzt, dann liest sie nur den Feed.

## Was es braucht (Gegenseite)

Einen **Brave-Search-API-Key**: auf
[brave.com/search/api](https://brave.com/search/api/) erzeugen (Free-Tier
reicht für den Anfang).

## Parameter beim Install

| Parameter | Bedeutung | Default |
|---|---|---|
| `brave_api_key` | Brave-Search-API-Key | — (erforderlich) |

> Die übrigen Registry-Felder setzt das Paket automatisch: Transport `stdio`,
> Befehl `node_modules/.bin/brave-search-mcp-server`, `npmSpec`
> `@brave/brave-search-mcp-server@2.1.4` (der Provisioner installiert das
> Paket einmalig, kein Laufzeit-`npx`) und `BRAVE_API_KEY` unter den
> Umgebungsvariablen. Ändern bei Bedarf im MCP-Server-Editor
> (Tool-Registry) — Befehl und Umgebungsvariablen erscheinen beim Transport
> `stdio`.

## Nach der Installation

1. Tool-Registry → **Tools abfragen** — `brave_web_search` erscheint.
2. Monitor/Test: „aktuelles bei heise" — der Agent nutzt `fn_recherche`
   (Suche + `/rss`-Feed-Lese in einem Call).

Nützlich als **Kaskaden-Zweite Quelle**, wenn die Metasuche (SearXNG) leer
bleibt — Details in [Praxisrezepte](../../../doc/RECIPES.md).

## SSRF-Hinweis zu `web_url_read`

`web_url_read` ist ein MCP-Werkzeug der stdio-Brücke; auch `fn_recherche` ruft
es bei gesetztem `url` für den Feed-Abruf auf. Der SSRF-Schutz des Gateways für
`http()` (`type: "url"`, `allowPrivate`, Same-Origin, Sperre sensibler Hosts)
gilt nicht: Die Brücke ruft URLs aus LLM- bzw. Nutzerkontext direkt aus dem
Gateway-Container ab. Dadurch sind interne/LAN-Ziele sowie Prompt-Injection- und
Fremdinhalt-Risiken möglich.

Abhilfen: `web_url_read` aus `allowTools` entfernen (wenn kein URL-Abruf nötig
ist), den Container-Egress per Firewall/Docker-Netzwerk beschränken oder das
Paket bzw. Werkzeug nicht einsetzen.