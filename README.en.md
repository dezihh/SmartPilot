# SmartPilot

**One router for questions: any source in, spoken answer out.**

Deutsche Hauptdokumentation: [README.md](README.md).

SmartPilot takes a question, decides where the answer comes from, and returns
it — today via **Alexa** or in the **web UI**. Everything runs self-hosted in
Docker; sources are connected **by configuration**, not by code.

## Quick start

Requirements: Docker with the Compose plugin and an **OpenAI-compatible LLM
endpoint with tool calling** (base URL, API key, model name — cloud or local).

```bash
mkdir smartpilot && cd smartpilot
curl -LO https://github.com/dezihh/SmartPilot/releases/latest/download/compose.yaml
curl -LO https://github.com/dezihh/SmartPilot/releases/latest/download/env.example
mv env.example .env
# fill in .env: ADMIN_TOKEN, API_TOKEN, LLM_BASE_URL, LLM_API_KEY, LLM_MODEL
docker compose up -d
```

Runs on `amd64` and `arm64`. Afterwards the directory only contains
`compose.yaml`, `.env` and `data/`.

1. Open `http://<host>:3000/admin` and log in with `ADMIN_TOKEN`.
2. Tab **Monitor / Test**: ask the first question.
3. On first start the template `open-meteo-wetter` (example location Berlin)
   is already installed — no further credentials needed. Create the matching
   capability in the tab **Fähigkeiten**. `SEED_PROFILE=none` starts empty
   (only applies while no database exists). The seed defaults to German;
   `SEED_ASSISTANT_LANGUAGE=en` selects the English example template and sets
   `assistant_language` to `en` for a fresh database.

- **Update:** download the new `compose.yaml` from the release, `pull`, `up -d`.
- **Customisation** (other port, other image): put a `compose.override.yaml`
  next to it.
- **Build yourself** and all operational details:
  [doc/INSTALLATION.md](doc/INSTALLATION.md), [doc/DOCKER.md](doc/DOCKER.md).

> Port `3000` is open on the network — keep the admin UI inside a trusted
> network only. Restrict it locally with `127.0.0.1:3000:3000` in the
> override. With `BASE_PATH` the UI lives under `/<BASE_PATH>/admin/`.

## What it can do

| Source | Examples |
|---|---|
| **MCP** | Home Assistant, Music Assistant, web search, further MCP servers |
| **HTTP / REST** | Weather, electricity price, traffic, Portainer, own services |
| **MQTT** | Read topics, switch released topics (e.g. ioBroker) |
| **Shell** | Commands in the gateway environment |
| **LLM** | Single question or chat mode with memory |

Three answer paths, one router: **deterministic** (recognised question, fixed
run, no LLM), **hybrid** (data fixed from the source, the LLM only words the
sentence) and **agent** (open questions, own tool choice, follow-up questions).
Output is formatted with Jinja templates (Nunjucks) — no programming required.

## Language status in 0.17.0

Three independent settings (`de`/`en`, default `de`) select the language:

- `assistant_language` — engine answers: speech texts, LLM language
  instruction, hybrid, help, router/classification, time context and the AI
  check; takes effect on the next request without reload. `POST /api/query`
  accepts an optional `language` (`de`/`en`) that overrides
  `assistant_language` (HTTP 400 `invalid_language` before engine/LLM/tool
  calls; response contract unchanged).
- `ui_language` — admin UI including fields, dialogs, hints, date and number
  formatting, AI fill-in assistant and index assistant; a change applies on
  save and reloads the page. The login page has no language switch: it follows
  the base setting `ui_language` (only exact `de` → German, everything else →
  English; missing/invalid/unreadable → English), with English as the static
  HTML/JS fallback. A fresh database has `ui_language=de`, so the login starts
  in German there. The public endpoint `GET /admin/login-config` returns only
  the language code (`no-store`); the login frontend does not use
  `localStorage`. Public login assets including `js/i18n.js` and the
  `i18n-dict-*.js` modules are reachable without a session. Details:
  [reference](doc/REFERENCE.md).
- `registry_language` — the package registry channel (see below), separate
  from the other two.

`SEED_ASSISTANT_LANGUAGE` (`de`/`en`, default `de`; only exact `en` yields
`en`) sets the initial `assistant_language` when the row is fresh/missing and
selects the English weather template for the first-start seed
(`open-meteo-weather.manifest.json` in the image); a missing EN file does not
block startup. `SEED_PROFILE`, `seed_profile` and the Berlin example values
stay unchanged. Details: [doc/CONFIGURATION.md](doc/CONFIGURATION.md).

- **English package registry channel:** `registry_language=en` reads
  `packages/en/`, which holds all **14 packages** with the same IDs as
  `packages/de/`, English names, summaries, prompts, triggers, template
  outputs and package READMEs, plus its own index `packages/en/index.json`.
- **One channel per instance:** switching `registry_language` changes only the
  registry list and preview; installed packages stay as they are until you
  reinstall them individually. Technical IDs and keys stay identical.
- **Fresh first-start seed defaults to German** regardless of
  `registry_language` (the seed is part of the gateway image, not of the
  registry channel). `SEED_ASSISTANT_LANGUAGE=en` selects the English example
  weather manifest and the initial `assistant_language=en`; existing databases
  keep their value.
- **Limits:** installed capabilities, packages, templates and triggers are
  **not** translated (snapshots); install the EN package from `packages/en`
  (with `registry_language=en`) or create a new capability from the English
  template. User-edited DB prompts and descriptions are not rewritten (an EN
  runtime instruction at the end of the prompt overrides the default language;
  check hard-coded format rules). Backend API raw texts remain German; the EN
  UI translates client-side via error codes and anchored patterns and otherwise
  shows a generic English status message (`rawText` is kept). **Alexa remains
  `de-DE` until step 4:** with `assistant_language=en` the gateway returns the
  English core while the Lambda still frames it in German (German voice/texts);
  test EN via monitor/API. Database schema stays 13 (no migration; missing
  language keys are inserted idempotently).
- **Triggers are phrases:** whole words in order. `weather today` does not
  match "what's the weather today"; choose a phrase that matches the wording.
  Example triggers of the English packages are disjoint.

English package reference (layout, registry, channel switching, contribution
rules): [packages/README.en.md](packages/README.en.md). German reference:
[packages/README.md](packages/README.md).

## Security

- **Two separate tokens:** `API_TOKEN` only for `/api/*` (Alexa Lambda),
  `ADMIN_TOKEN` only for the admin UI. They must differ, otherwise startup
  aborts.
- **Public only through an HTTPS proxy:** only `/api/query` exposed, never the
  admin UI. Set `TRUST_PROXY`, otherwise the login rate limit is global.
- **Secrets only in `.env`**, not in the repository; admin responses mask them.
- **Packages are not signed:** `shell()` and stdio servers require
  confirmation before installation. Only use registry sources you trust.

## Documentation and status

The detailed documentation is currently German: [doc/](doc/) (start with
[doc/CONFIGURATION.md](doc/CONFIGURATION.md) and
[doc/TROUBLESHOOTING.md](doc/TROUBLESHOOTING.md)), plus
[CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md).

Young software, actively maintained. Back up `data/` before updates (the
database is migrated). Licence: [AGPL-3.0](LICENSE).
