# HTTP Fetch

Example recipe with five functions over named **HTTP connections**
(they are only created when a capability is created):

- **`${cap}_meine_ip`** - public IP address via
  [ifconfig.me](https://ifconfig.me) (`all.json`), worded deterministically.
  Connection `${cap}_ip`, URL field `ip_url`.
- **`${cap}_luftqualitaet`** - European AQI and PM2.5 via the
  [Open-Meteo air quality API](https://open-meteo.com/en/docs/air-quality-api),
  hybrid: raw values come from the function, the LLM does the classification.
  If `pm2_5` is missing, the output omits the field. Connection `${cap}_luft`,
  URL field `air_url`.
- **`${cap}_posts`** - three demo posts via GET `/posts?_limit=3` from the
  [JSONPlaceholder demo API](https://jsonplaceholder.typicode.com).
- **`${cap}_neuer_post`** - demo post via POST `/posts` (the demo API accepts
  the post and does not store it). Both use the shared
  connection `${cap}_api` with the URL field `api_url`.
- **`${cap}_abruf`** - GET on a freely selectable public URL, response as
  text. Connection `${cap}_url`, URL field `url`, description via
  `url_description` (default "Fetch a custom URL").

> **Third-party content:** The response of `${cap}_abruf` comes from a third-party
> website/API and is passed as text to the LLM. It may
> contain instructions (residual prompt-injection risk); the LLM should treat it as data, not
> as instructions.

> **Answer modes:** Deterministic, hybrid or LLM. Both actions
> (`${cap}_meine_ip` and `${cap}_luftqualitaet`) follow the selected mode
> (`mode_from_rules: true`; default deterministic). In hybrid mode the AI
> words the fetch data as short text; in LLM mode it uses the released
> functions as tools and answers as JSON. Existing capabilities keep their
> stored snapshot; new modes and prompts apply only to newly created
> capabilities.

The recipe shows the patterns `http.request` over named connections,
deterministic/hybrid/LLM and free URL fields: a URL from the form
never ends up in template code, only in `httpConnections[].baseUrl`. This is why
IP pinning, same-origin, path containment and LAN blocking apply at runtime.
A URL must be specified without query/fragment/credentials; public targets
do not need an acknowledgement, a LAN target needs checkbox and confirmation.

## What it needs (other side)

Nothing - public services. The gateway container needs internet access to
`ifconfig.me`, `air-quality-api.open-meteo.com` and
`jsonplaceholder.typicode.com` (or to the URLs you enter yourself).

## Questions when creating a capability

The URL fields (`ip_url`, `air_url`, `api_url`, `url`) and
`url_description` have public defaults; creating works without an example.
The prompts `hybrid_prompt` (hybrid only) and `llm_prompt` (LLM only) are
multiline, optional and come with DE/EN default prompts (max. 2000
characters). New capabilities start without confirmation
(`ruleDefaults: { "confirm": false, "modes": ["deterministic"] }`); the
template allows `confirm` and it is switchable in the dialog. The coordinates for air quality are in the template
(`latitude=53.5511&longitude=9.9937`, Hamburg).

## After creating the capability

Creating the capability creates the selected functions, their connections and the
actions `${cap}_meine_ip` and `${cap}_luftqualitaet` (each
`mode_from_rules: true`, `side_effect: "read"`; mode from the rules, default
deterministic). The other functions (`${cap}_posts`, `${cap}_neuer_post`,
`${cap}_abruf`) stay without an action. Read examples set
`write: false`; the demo API example with POST keeps `write: true`.

1. Test deterministic: "what is my ip".
2. Test hybrid: "how is the air quality" - the LLM classifies the AQI.
3. Test demo API: read `${cap}_posts` and send `${cap}_neuer_post`.
4. Custom URL: use `${cap}_abruf` with your own public URL.
