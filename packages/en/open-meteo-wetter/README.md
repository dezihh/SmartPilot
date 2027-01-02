# Weather (Open-Meteo)

Template for a weather capability (function **`${cap}_run`**, action
**`${cap}`**; technical name from the capability title): current weather and
forecast from today to the day after tomorrow from the
[Open-Meteo](https://open-meteo.com) forecast API (DWD ICON model, weather
codes as speakable text, temperatures with a decimal point). The location is
freely selectable, the default is Berlin.

> **Answer path:** deterministic (fixed, fast answer without LLM), hybrid
> (the AI words the weather data; request and weather data go to the LLM
> provider) or LLM (the AI uses `${cap}_run` as a tool and answers as JSON
> `{"speech":"…","keep_open":false}`; request and tool results go to the
> LLM provider). Source attribution is at the end by default; the default
> hybrid prompt names the source if it is in the data.

## What it needs (other side)

The Open-Meteo API. The **free API** without a key is intended for
**non-commercial use** (including home automation) within the limits
(< 10,000 requests/day, 5,000/hour, 600/minute per IP/application);
**commercial use** requires a **paid plan with a key**
(`customer-api.open-meteo.com`). Self-hosting is possible. The gateway
container needs internet access to `api.open-meteo.com`.

The weather data is under **CC BY 4.0**
(<https://creativecommons.org/licenses/by/4.0/>); source attribution is
enabled by default and can be adjusted or cleared in the capability settings.
Do not delete the source attribution if the source is not secured elsewhere in
the hybrid prompt/system — otherwise the source is missing from the hybrid
answer.

## Questions when creating a capability

| Parameter | Meaning | Default |
|---|---|---|
| `latitude` | Latitude (decimal with dot, -90 to 90) | `52.52` (Berlin) |
| `longitude` | Longitude (decimal with dot, -180 to 180) | `13.405` (Berlin) |
| `timezone` | Time zone: `auto` (location) or IANA name such as `Europe/Berlin` (not URL-encoded) | `auto` |
| `description` | Function description/inventory for the assistant | – |
| `triggers` | Triggers, comma-separated, specific/disjoint | – |
| `hybrid_prompt` | Prompt for AI wording (hybrid only; request and weather data go to the LLM provider, no secrets) | Default weather prompt |
| `llm_prompt` | Prompt for LLM mode (LLM only; the AI decides about the tool call `fn_${cap}_run`, uses only data from the tool results, invents no values and answers as JSON; request and tool results go to the LLM provider, no secrets) | Default LLM prompt |
| `attribution` | Source attribution as its own line; clearing the field hides it | `Source: Open-Meteo.com (CC BY 4.0)` |
| `forecast_days` | `1` = today only, `2` = today + tomorrow, `3` = today to the day after tomorrow; integer 1-3; the server rejects invalid values/changes with HTTP 400 (no silent clamping) | `3` |

**Validation:** Server and form check `latitude` (range -90..90), `longitude`
(-180..180) and `forecast_days` (integer 1-3) for decimal-point format and
range; invalid values or changes are rejected with HTTP 400 (never silently
clamped). Only the **AI assistant** checks the time zone and attribution
rules; form and server do **not** validate `timezone` and `attribution`
outside the assistant. Unchanged legacy values (e.g. `forecast_days` 9) remain
editable (grandfather); the template clamp to 1-3 remains harmless for legacy
snapshots.

The default location Berlin applies to new capabilities. The package values
can be changed in the **package basic settings**; this does **not** affect
capabilities that already exist. An empty coordinate field inherits the
package value on creation; per capability own coordinates and time zone are
possible (e.g. Munich `48.137`/`11.575`). For further locations create another
capability from the same template (own title, own coordinates, disjoint
triggers, e.g. "Weather Munich" with `weather munich, weather in munich`).

**Triggers:** Triggers are matched as a phrase — whole words in this order;
case and punctuation do not matter. `weather munich` therefore does **not**
match the question "What is the weather in Munich?" ("in" sits in between);
add e.g. `weather in munich` (or another matching phrase) instead. The AI
autofill suggests matching triggers. Combined questions are handled by the
assistant if needed. The preview shows trigger collisions with existing
triggers; exact collisions reject creation, very similar ones need explicit
confirmation.

The examples **"Weather today"** (`forecast_days: 1`) and **"Weather
forecast"** (`forecast_days: 3`) prefill the form. Asking before running is off
by default and can be enabled in the dialog. An explicitly empty optional field
(e.g. source attribution) stays empty; an empty required field (coordinates)
inherits the package value on creation. Switching examples keeps manual values
for fields the example does not set (e.g. coordinates or source attribution).

The AI suggestion ("Suggest with AI") prefills title, description, triggers,
latitude, longitude, time zone and source attribution (`hybrid_prompt`,
`llm_prompt` and `forecast_days` not). In 0.15.0 the coordinates are **estimated** by the LLM
from the location name; the warning "coordinates … estimated" appears in the
form — please check before creating. Open-Meteo geocoding is not integrated in
0.15.0 (follow-up).

If the source attribution is cleared, no source line appears; with CC BY 4.0
then name the source elsewhere (e.g. in the hybrid prompt/system).

**Existing 1.0.x:** Capabilities from older template versions (e.g. 1.0.x)
continue to run from their stored snapshot and receive **no** new action, no
triggers and no source attribution; LLM mode and the LLM prompt also apply
only to newly created capabilities. For the new features create a new
capability from this template; a template update does not change existing
capabilities, and editing uses the stored snapshot. Unchanged legacy values
(e.g. `forecast_days` 9) remain editable (grandfather); a change to an invalid
value is rejected.

## Check and test

1. Tab **Functions** → `${cap}_run` → **Run** (test the weather output
   including source attribution).
2. Optional: use **Preview** in the capability dialog to see the complete
   execution and test the action `${cap}` with `weather today` or `weather
   forecast` (see [practice recipes](../../../doc/RECIPES.md)); in LLM mode
   the AI decides itself whether to call `fn_${cap}_run` as a tool.
