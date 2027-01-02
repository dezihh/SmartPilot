# Example: Home Assistant

Template (recipe) for the function **`${cap}`** (name from the capability
title): sun position (`sun.sun`) and occupancy (`zone.home`) in a ready report.
The function is created only when creating a capability. Both entities exist in
every Home Assistant installation — the recipe shows how to word index values
deterministically and serves as a template for custom functions.

> **Answer modes:** Deterministic (fixed report from the index values),
> hybrid (the AI words the values; request and data go to the LLM provider) or
> LLM (the AI uses `fn_${cap}` as a tool and answers as JSON
> `{"speech":"…","keep_open":false}`). The action `${cap}` has the trigger
> `home status` and follows the selected mode (default deterministic).

## What it needs (other side)

- The **`home-assistant`** package (entity index with `sun.sun` and `zone.home`).
- Nothing else — the two entities are standard.

## Questions when creating a capability

| Parameter | Meaning | Default |
|---|---|---|
| `hybrid_prompt` | Prompt for AI wording in hybrid mode (hybrid only; the AI words sun position and occupancy from the data, switches no devices) | Default hybrid prompt |
| `llm_prompt` | Prompt for LLM mode (LLM only; the AI uses `fn_${cap}` as a tool, words only from the tool data, switches no devices and answers as JSON) | Default LLM prompt |

The prompts are multiline and optional (max. 2000 characters); empty or
omitted uses the default prompt. New capabilities start with the deterministic
mode (`ruleDefaults`).

## After creating the capability

Creating a capability creates the function `${cap}` **and** the action
`${cap}` (trigger `home status`, `mode_from_rules: true`, mode from the
rules; default deterministic). A template update does not change existing
capabilities (stored snapshot); new modes and prompts apply only to newly
created capabilities.

1. Test function: tab **Functions** → `${cap}` → **Run**.
2. Test action: "how is the home status".
3. Custom extension: add further entities in the function editor
   (pattern see [practice recipes](../../../doc/RECIPES.md)).
