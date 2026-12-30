# Example: LLM Action

Pure example recipe: an **LLM action** without a function and without tools.
Shows how a custom system prompt (instead of data retrieval) covers an action
class — and that a package can also bring only actions.

## Contains

- Action `${cap}` (mode `llm`, no tools): answers everyday questions concisely
  from general knowledge.

## After creating the capability

Creating a capability creates only the action `${cap}` (no function, no
tools).

1. Test: "explain to me why the sky is blue".
2. Adjust: tab **Actions** → `${cap}` → change the system prompt.
3. Extend: add further triggers or enter `tools` in the action so the LLM may
   use tools.

## Reference

Basic terms: [Concepts](../../../doc/CONCEPTS.md) · Package format:
[Package README](../../README.md) · Practice recipes: [RECIPES](../../../doc/RECIPES.md).
