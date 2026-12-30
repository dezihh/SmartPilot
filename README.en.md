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
   (only applies while no database exists).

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

## Language status in 0.16.0

- **English package registry channel:** the setting `registry_language`
  (default `de`) selects the channel; `registry_language=en` reads
  `packages/en/`, which holds all **15 packages** with the same IDs as
  `packages/de/`,
  English names, summaries, prompts, triggers, template outputs and package
  READMEs, plus its own index `packages/en/index.json`.
- **Still German in 0.16.0:** the admin UI, the router/engine, system prompts
  and seeds, the AI autofill helper and the Alexa integration. English UI,
  engine and Alexa locales follow in later steps.
- **One channel per instance:** switching `registry_language` changes only the
  registry list and preview; installed packages stay as they are until you
  reinstall them individually. A fresh first-start seed remains German
  regardless of `registry_language`. Technical IDs and keys stay identical.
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
