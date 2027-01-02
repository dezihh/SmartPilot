# Package Registry — English Channel

Canonical reference for the English package channel `packages/en/`. Layout,
parameterisation and the trust model are the same as in the German reference
[packages/README.md](README.md); this page covers the channel, switching
behaviour and the rules for English contributions. The German documentation
remains the main project documentation.

## Layout

```
packages/
  <lang>/                 BCP-47 language code: de, en
    index.json            package list for this language
    <id>/manifest.json    installation manifest
    <id>/README.md        setup and usage docs (English in packages/en)
    <id>/logo.svg|png     package logo (optional, data URI in the index)
    <id>/SOURCE.txt       origin and licence of the logo
```

- `packages/en/` mirrors `packages/de/` with the **same package IDs** (14
  packages: 5 drivers, 9 templates). `language` in the manifest is `"en"`.
- `language` is an optional manifest field (`de`/`en`, default `de`); every
  shipped manifest sets it to match its channel (`de` under `packages/de/`,
  `en` under `packages/en/`). It is stored in the installed snapshot and
  reported as `installed[].language` by `GET /admin/api/packages`.
- Technical IDs and keys are not translated: `id`, `${cap}` names,
  `function_ref`, `allowTools`, connection names, example IDs, `uses`, env
  keys, function/action/index names and `minGatewayVersion` stay identical to
  the German package.
- `README.md` inside `packages/en/<id>/` is English; `logo.svg`/`logo.png` and
  `SOURCE.txt` are byte-identical to the German package.
- Every manifest is listed in `packages/en/index.json` with `id`, `name`,
  `summary`, `version`, `kind`, `category`, `minGatewayVersion`, `logo` and
  `sha256` (hash of the manifest file bytes). Index and manifest must agree on
  kind and version.

## Registry URL and `registry_language`

- The gateway fetches one channel: `PACKAGES_REGISTRY_URL` + `/<lang>` +
  `/index.json` and `/<id>/manifest.json`. Default base is
  `https://raw.githubusercontent.com/dezihh/SmartPilot/main/packages`.
- The setting `registry_language` selects `<lang>`; the index is loaded from
  `packages/<registry_language>/index.json`. In the **extended settings** it is
  a select with `de` (German, default) and `en` (English); the repository
  provides these two channels. The backend reads the value tolerantly
  (`^[a-z]{2}(-[a-z]{2})?$`, whitespace trimmed, lower-cased, otherwise `de`).
  A foreign value set via API/DB (e.g. `fr`) stays active server-side (the
  registry returns 404 for `packages/fr/`); the select then shows `de` without
  a matching option and normalises to `de` on the next save of the extended
  settings.
- A channel folder that does not exist yields a 404 from the registry.
- `PACKAGES_REGISTRY_URL` can point to a branch (for example `pkg-next`) to
  test before merging. `packages/en/` is reachable through the default URL only
  after the merge to `main`.
- Index and manifest are verified: the manifest's SHA-256 must match the index
  entry; a missing hash is logged as a warning, a mismatch rejects the install.
- After editing a manifest, README or logo run
  `node scripts/build-registry-index.mjs` to regenerate the index (version and
  hash come from the manifests).

## Versions, hash and changelog

- Manifest `version` is SemVer `x.y.z`; each language channel versions
  independently. An English package starts at the German package's version and
  diverges from there.
- `changelog` starts with the version, newest entry first; an English port
  carries its own English changelog entry.
- Every functional change to `packages/de/<id>` requires an English port in
  `packages/en/<id>` with the same technical structure and an English
  changelog entry (see contribution rules below).
- `minGatewayVersion` is copied 1:1 from the German package.

## Parameter constraints (`minimum`, `maximum`, `integer`)

- `minimum` and `maximum` are optional finite numbers for `type: "number"`
  only (inclusive bounds, `minimum <= maximum`); `integer: true` (boolean)
  allows whole numbers only. Constraints without `type: "number"` and
  `pattern` are rejected by `validateManifest`.
- `paramValues` and all parameter routes validate numeric values as decimal
  strings with a dot (no comma, exponent, hex, `NaN` or `Infinity`), reject
  empty values and never clamp silently; invalid values map to HTTP 400 with
  `code: "invalid_param_value"` and `param`.
- When editing existing capabilities/packages, unchanged legacy values are
  grandfathered (only missing or changed keys are range-checked); a real
  change to an invalid value is rejected.
- Defaults of `type: "number"` parameters remain strings (e.g. `"52.52"`).
  The UI sets `min`/`max` and `step="1"` (integer) or `step="any"`.
- Weather template `open-meteo-wetter` **1.3.0** (`minGatewayVersion: 0.19.0`)
  validates `latitude` (-90..90), `longitude` (-180..180) and
  `forecast_days` (integer 1-3) on server and form; the template clamp to
  1-3 remains harmless for legacy snapshots. The six changed templates
  (`open-meteo-wetter` 1.3.0, `shell-command` 1.3.0,
  `beispiel-home-assistant` 1.1.0, `beispiel-http` 1.2.0, `strompreis` 1.1.0,
  `victoriametrics-telegraf` 1.3.0) offer all three work modes
  (`deterministic`, `hybrid`, `llm` with `llm_prompt`/`llm_system_prompt`/
  `llm_tools`). **Release checklist 0.20.0:** before publishing with gateway
  0.20.0 raise `minGatewayVersion` of these six templates in DE+EN to `0.20.0`
  and rerun `node scripts/build-registry-index.mjs`; 0.19.0 gateways do not
  know the new `llm` mode fields and reject such manifests.
- Free URL fields (`type: "url"`) are always `scope: "capability"` and live
  only in `httpConnections[].baseUrl` (never in template code); loopback and
  metadata targets are always blocked, private LAN targets only with checkbox
  and confirmation (`allowPrivate` in the capability form). MCP tools that
  fetch URLs (e.g. `web_url_read` in `searxng` 1.0.5 / `brave-search` 1.1.5)
  do **not** use the gateway `http()` SSRF protection — see the package
  READMEs for risks and mitigations.

## Switching channels

- **One channel per instance.** The gateway reads exactly one language
  channel; there is no merging of `de` and `en`.
- Switching `registry_language` (select `de`/`en` in the extended settings)
  changes only the registry source, list and preview (including manifest
  source, English names, package README link and manifest preview). There is
  no deregistration and no data loss; installed packages stay unchanged.
- **Installed packages do not switch automatically.** They keep their
  installed manifest (snapshot) until you reinstall each package individually
  ("Neu installieren" in the package detail dialog).
- If the manifest language of an installed snapshot (`language`) differs in
  its base code from the registry entry of the active channel, the package
  tile shows a mismatch chip ("Installiert: DE · Registry: EN" /
  "Installed: DE · Registry: EN"); the detail dialog shows installed vs.
  registry language and labels the button "Auf EN neu installieren" /
  "Reinstall in EN". No chip appears when the registry is offline or errors,
  for local packages without a registry entry, for legacy snapshots without
  `language` (`null`), or when the base codes match (`de-DE` vs. `de`). The
  banner `#pkg-language-notice` below the status line offers the button
  "Registry auf EN/DE umstellen" when `ui_language` != `registry_language`
  (sets only `registry_language` to the UI language; installed packages stay
  unchanged) and additionally points to existing mismatches with reinstall
  instructions.
- The English package starts at the German version: an installed German package
  therefore shows **no update badge** for the English channel. Use reinstall
  to switch.
- **Reinstall of the same version:** reinstall uses the manifest of the active
  channel; `expectedVersion` stays the installed version (no package version
  bump needed), and `dangerousAck`, `keep`/`take` and parameter validation stay
  unchanged. Reinstall is an upsert: for templates it replaces manifest, title
  and rules; for drivers it updates items. Locally changed items are reported
  per element (`keep` / `take`); locally changed items are kept without `take`.
- **Manifests/index/SHA unchanged:** channel switching and mismatch display are
  gateway/UI logic. Manifests under `packages/de|en/**`, `index.json` entries
  and their `sha256` values are not changed for this.
- **Existing capabilities remain snapshots:** they keep their stored German
  titles, triggers and templates. Switching back does not restore older
  capability texts either; create a new capability from the English template
  or edit the existing one manually.
- **Fresh first-start seed defaults to German** regardless of
  `registry_language` (the seed is part of the gateway image, not of the
  registry channel). `SEED_ASSISTANT_LANGUAGE=en` selects the English example
  weather manifest (`open-meteo-weather.manifest.json`) and sets the initial
  `assistant_language=en`; existing databases keep their value.
- **Separate language settings:** `registry_language` only selects the package
  channel. `assistant_language` controls the engine answers and `ui_language`
  controls the admin UI including AI fill-in and index assistants (`de`/`en`,
  default `de`); see [doc/CONFIGURATION.md](../doc/CONFIGURATION.md). Installed
  templates and triggers are **not** translated automatically.
- The admin UI and engine follow `ui_language`/`assistant_language` since
  0.17.0; system prompts and seeds remain German as the reference baseline (EN
  mode appends an English runtime instruction), and Alexa remains `de-DE`
  until step 4. Technical IDs and keys are identical in both channels.

## Triggers and phrases

Triggers are matched as **phrases**: whole words in this order, case and
punctuation ignored. A phrase matches only that word sequence, so `weather
today` does not match "what's the weather today". Pick a phrase that matches
the actual wording. The English engine/router supports language-specific
conjunctions (`and`/`as well as`/`also`/`plus`); configured trigger phrases
remain snapshots and are not translated. Example triggers in the English
packages are disjoint (no overlap between examples of the same template).

## Contribution rules

- **Glossary and parity:** package/driver/template/capability; action/function/
  trigger (phrase); mode/rules/preview/test run; create/ask before running/
  confirmation; source attribution/guidelines/notes; AI autofill; inventory;
  deterministic/hybrid/write unchanged.
- **Functional change in `packages/de/<id>` → English port required:** update
  `packages/en/<id>` with the same technical structure (IDs, `rules`,
  `ruleDefaults`, `uses`, `allowTools`, parameter keys and metadata,
  function/action/connection/index names, `function_ref`, example IDs and
  `functions`, server transport/command/URL/env keys), keep parity tests and
  changelog in sync, and regenerate `packages/en/index.json`.
- **English texts:** no umlauts, decimal point instead of decimal comma,
  English units; `now.weekday`/`now.date` are German-formatted and must not be
  used in English templates; SSML stays off; technical IDs such as
  `open-meteo-wetter`, `aufgabenliste` or `strompreis` remain unchanged.
- **README structure:** "What it needs (other side)" → "Parameters on
  install" → "After installation" (with a verification step).
- **Manifest metadata:** `author`, `license`, `changelog`; optional package
  logo (`logo.svg`/`logo.png` + `SOURCE.txt`) identical to the German package.
- Submit contributions per issue or pull request against `packages/en/<id>/`
  including the entry in `packages/en/index.json`; pull requests target the
  `pkg-next` branch. For changes to German packages, see the German reference
  [packages/README.md](README.md).

Signature checks and a separate, reviewed registry remain a later extension.
