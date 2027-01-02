# Portainer

Recipe for reading containers, stacks, images and system status directly
from Portainer - without MCP sidecar. Creating a capability sets the Portainer
URL, API key, endpoint ID and triggers per capability and creates the named
HTTP connection `${cap}_api`; all functions are read-only, the LLM query is
fixed to LLM mode (no mode selection per capability). Each capability can
target its own Portainer instance. The template is version 1.5.1.

## Questions during template installation

The template stores no connection data. No Portainer parameters are asked for
when installing the template.

## Questions when creating a capability

| Question | Meaning |
|---|---|
| `base_url` | Portainer URL without `/api`, e.g. `http://192.168.10.3:9000`; URL field of the capability (no default) |
| `api_key` | API key from Portainer (My account -> Access tokens); stored masked per capability |
| `endpoint_id` | Environment ID of the capability, default `1` (see "Environments"/endpoints in Portainer) |
| `triggers` | Comma-separated triggers/phrases for the LLM query, e.g. `portainer, which containers are running`; default is the previous fixed Portainer triggers (single-line text field) |

## Security

- The API key is stored masked per capability and sent only to the
  connection. Leave it empty when editing the capability = the stored secret
  stays unchanged.
- `base_url` is a URL field of the capability (`type: "url"`): the "target is
  on the local network" checkbox and a confirmation are required per
  capability if Portainer runs on the LAN; the manifest does not set
  `allowPrivate`. Loopback and metadata addresses (`localhost`, `127.0.0.1`,
  `::1`, `169.254.169.254`) are always blocked.
- The connection may only reach the configured base URL; paths cannot leave
  the host.
- Triggers are configurable per capability in the `triggers` field
  (comma-separated; default = the previous fixed triggers). An exact collision
  with the triggers of another capability prevents creation. For a second
  Portainer instance assign your own disjoint triggers (e.g.
  `portainer two, lab containers`), enter its own URL and its own API key.
- On rotation, renew the key in Portainer and edit or recreate the capability with the
  new parameter.

## Functions

| Function | Content |
|---|---|
| `${cap}_system` | Version and reachability |
| `${cap}_endpoints` | Environments with name, URL, status |
| `${cap}_containers` | Containers including stopped ones |
| `${cap}_stacks` | Stacks with status |
| `${cap}_images` | Docker images |
| `${cap}_container_inspect` | Details for a container (`id`) |

## LLM query

The template includes a dedicated action `${cap}` (`mode: "llm"`, read-only,
no confirmation): it answers free-form questions about system status,
environments (endpoints), containers, stacks and images exclusively via the
approved Portainer functions (see tool list); the action tool list is fixed
to the Portainer functions. The mode is fixed to `llm` (no mode selection per capability); the
triggers come from the `triggers` field (comma-separated, default = previous
fixed triggers, e.g. `portainer, which containers are running`). If the user
does not name an endpoint ID, it uses the `${endpoint_id}` configured in the
capability. If the connection is missing or access fails, it answers honestly
instead of guessing and never outputs API keys, tokens or internal URLs.
Example requests: "Ask Portainer which containers are running", "What is the
Portainer status?", "List images", "List stacks". The AI autofill suggests a
title and triggers when creating a capability (unchecked suggestion; review
and apply it in the form).

## Examples

| ID | Title | Functions | Triggers (`params.triggers`) |
|---|---|---|---|
| `system-status` | Portainer status | `${cap}_system`, `${cap}_endpoints` | Portainer status and environments |
| `containers` | Container overview | `${cap}_containers` | Container list and state |
| `container-details` | Container details | `${cap}_containers`, `${cap}_container_inspect` | Details for one container |
| `images` | Images | `${cap}_images` | Image list |

The examples are client presets and contain no secrets, no `base_url`/`api_key`
and no `endpoint_id`; each example ships its own disjoint `params.triggers`
matching its function set. All fields (including `triggers`, `base_url`,
`api_key` and `endpoint_id`) can be edited in the form before creation; otherwise
the capability uses the values entered on creation (default endpoint `1`). For
a second Portainer instance enter your own disjoint triggers.

## Endpoint note

Offline or Edge endpoints may return errors (e.g. "No Edge agent registered"
for Edge endpoints without an agent). Check the endpoint ID in Portainer under
"Environments" (endpoints); after creating the capability the list can also
be queried via the function `${cap}_endpoints`.

## Template update

Existing capabilities and snapshots remain unchanged. For the configurable
triggers and the fixed LLM query, update the template and then create a new
capability from the template (or recreate the capability from the updated
template); only then does the capability receive the action `${cap}` with the
approved Portainer tools and the `triggers` field.

## Preview/execution check

In the capability dialog's preview area, **"Preview"** executes the complete
unsaved capability (first `/preview`, then `/preview/execute` with the same
payload) and shows the actual output inline in the same card (input, mode,
tools, duration) with the current form values (e.g. `base_url`, `api_key`,
`endpoint_id`): nothing is saved, no DB connection is used, and the preview
connections' HTTP cache is not used; neither trace nor secrets are returned.
For `llm`/`hybrid`, the AI acceptance test must have passed
(`llm_check_required`). A LAN target requires the "target is on the local
network" checkbox and confirmation; danger/write/shell/MCP cases require the
confirmation checkbox (`dangerous_ack`). A test-target dropdown or a separate
single-command run no longer exists.

## After creating the capability

1. Enter/check `base_url`, `api_key`, the matching `endpoint_id` (in Portainer
   under "Environments", usually `1`) and the `triggers` when creating the
   capability (own triggers for a second Portainer instance); a LAN target
   requires the "target is on the local network" checkbox and the
   confirmation. After creation optionally run `${cap}_endpoints`.
2. Query `${cap}_containers` or `${cap}_stacks`, or use the LLM query `${cap}`
   directly (e.g. "Ask Portainer which containers are running").
3. If needed, edit the parameters (e.g. `base_url`, `endpoint_id`,
   `triggers`) in the capability; leaving `api_key` empty keeps the stored
   secret.
