# Electricity price in Germany (aWATTar/EPEX)

## What it needs (other side)

- Internet access from the gateway container to `api.awattar.de`.
- No API key, no account.
- Fair use: 100 requests/day. The function caches for 15 minutes.

## Questions when creating a capability

None.

## After creating the capability

1. Check the function `${cap}` in the Functions editor.
2. Test: "How expensive is electricity right now?" or "When is electricity cheapest?"
3. The answer states the current wholesale price as well as the cheapest and most expensive slot of the next 24 hours in ct/kWh (local time Europe/Berlin).
4. If no data is available, the function reports "the price is currently not available".

**Important:** This is the wholesale price (EPEX Spot, EUR/MWh), not the retail price including grid fees, taxes and levies.

On `429 Too Many Requests`: the 15-minute cache applies; do not query again at short intervals.
