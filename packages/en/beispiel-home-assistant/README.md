# Example: Home Assistant

Template (recipe) for the function **`${cap}`** (name from the capability
title): sun position (`sun.sun`) and occupancy (`zone.home`) in a ready report.
The function is created only when creating a capability. Both entities exist in
every Home Assistant installation — the recipe shows how to word index values
deterministically and serves as a template for custom functions.

> **Answer path:** agent (LLM) — uses `fn_${cap}`; optionally as an action
> with trigger `home status`.

## What it needs (other side)

- The **`home-assistant`** package (entity index with `sun.sun` and `zone.home`).
- Nothing else — the two entities are standard.

## Questions when creating a capability

None.

## After creating the capability

Creating a capability creates the function `${cap}` **and** the action
`${cap}` (trigger `home status`, mode `deterministic`).

1. Test function: tab **Functions** → `${cap}` → **Run**.
2. Test action: "how is the home status".
3. Custom extension: add further entities in the function editor
   (pattern see [practice recipes](../../../doc/RECIPES.md)).
