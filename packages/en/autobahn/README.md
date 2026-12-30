# Autobahn Traffic

Template (recipe) for the function **`${cap}`** (technical name from the capability title): traffic jams, roadworks and warnings per
autobahn from the public Autobahn App API of the federal government (keyless), filtered
to a geo box around home. The function is only created when a
capability is created.

> **Answer path:** deterministic - action -> function speaks directly
> (hybrid possible).

## What it needs (other side)

Nothing - public API, no key. The gateway container needs
internet access to `verkehr.autobahn.de`.

## ⚠️ Adapt to your own region (required)

The function is set to the **reference region Hamburg**. After creating
the capability in the Functions editor (tab **Functions** -> `${cap}`)
adapt:

1. **Autobahn numbers** in the `http()` URLs and the `pick()` calls
   (default: `A1, A7, A20, A24, A25`).
2. **Geo box** (latitude/longitude bounds) in the `block()` macro to your own
   region - it filters the reports to home.

This is deliberately not a question when creating: the structure is hard-coded (5
blocks) and directly editable in the template file.

## After creating the capability

1. Tab **Functions** -> `${cap}` -> **Run** (test).
2. Optional: action "Traffic on the A1" with trigger `autobahn,stau,verkehr`
   and `args.road` = `A1`.

Failed fetches are reported by the function as "could not be checked"
(for the affected autobahns) instead of clear; on partial success the
remaining autobahns are named normally.
