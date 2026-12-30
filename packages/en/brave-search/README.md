# Web Search Brave

Creates the registry entry for the **Brave Search** stdio bridge (official
`@brave/brave-search-mcp-server` package, provisioned as stdio bin
`node_modules/.bin/brave-search-mcp-server` in the gateway container)
and the function **`recherche`** (web search + optional feed read in one
call, with a long evaluation rule).

> **Answer path:** agent (LLM) — the agent calls `fn_recherche` itself.
>
> The evaluation rule is attached by `recherche` only when hits or feed content
> are present. If the search stays empty or the search tools are not
> available, the function returns a short note ("recherche: no hits or search
> tools not available.") instead of the LLM instruction. If the search term
> (`query`) is missing or empty, the function calls no search tools and reports
> "recherche: search term missing. Please provide a search term (query)." —
> unless `url` is set, in which case it only reads the feed.

## Setup

A **Brave Search API key**: create one at

[brave.com/search/api](https://brave.com/search/api/) (free tier

is enough to start).

## Parameters

| Parameter | Meaning | Default |
|---|---|---|
| `brave_api_key` | Brave Search API key | — (required) |

> The package sets the remaining registry fields automatically: transport
> `stdio`, command `node_modules/.bin/brave-search-mcp-server`, `npmSpec`
> `@brave/brave-search-mcp-server@2.1.4` (the provisioner installs the package
> once, no runtime `npx`), and `BRAVE_API_KEY` under the environment variables.
> Change them if needed in the MCP server editor (tool registry) — command and
> environment variables appear for transport `stdio`.

## After installation

1. Tool registry → **Query tools** — `brave_web_search` appears.
2. Monitor/test: "latest at heise" — the agent uses `fn_recherche`
   (search + `/rss` feed read in one call).

Useful as a **cascade second source** when the metasearch (SearXNG) stays
empty — details in [practice recipes](../../../doc/RECIPES.md).

## SSRF note on `web_url_read`

`web_url_read` is an MCP tool of the stdio bridge; `fn_recherche` also calls it
for the feed fetch when `url` is set. The gateway SSRF protection for `http()`
(`type: "url"`, `allowPrivate`, same-origin, sensitive-host blocking) does not
apply: the bridge fetches URLs from LLM/user context directly from the gateway
container. Internal/LAN targets and prompt-injection and foreign-content risks
are therefore possible.

Mitigations: remove `web_url_read` from `allowTools` (if URL fetching is not
needed), restrict container egress via firewall/Docker network, or do not use
the package/tool.
