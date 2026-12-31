# Portainer

Recipe for reading containers, stacks, images and system status directly
from Portainer - without MCP sidecar. Creating a capability creates the
named HTTP connection `${cap}_api`; all functions are read-only.

## Questions when creating a capability

| Question | Meaning |
|---|---|
| `base_url` | Portainer URL without `/api`, e.g. `http://192.168.10.3:9000` |
| `api_key` | API key from Portainer (My account -> Access tokens) |
| `endpoint_id` | Environment ID, usually `1` (see "Environments"/endpoints in Portainer) |

## Security

- The API key is stored masked and sent only to the connection.
- `allowPrivate` is set because Portainer typically runs on the LAN. The
  connection may only reach the configured base URL; paths cannot leave the
  host.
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

## Examples

| ID | Title | Functions |
|---|---|---|
| `system-status` | Portainer status | `${cap}_system`, `${cap}_endpoints` |
| `containers` | Container overview | `${cap}_containers` |
| `container-details` | Container details | `${cap}_containers`, `${cap}_container_inspect` |
| `images` | Images | `${cap}_images` |

The examples do not override `base_url`, `api_key` or `endpoint_id`; the
installed values (endpoint ID defaults to `1`) are kept.

## Endpoint note

Offline or Edge endpoints may return errors (e.g. "No Edge agent registered"
for Edge endpoints without an agent). Check the endpoint ID in Portainer under
"Environments" (endpoints); after creating the capability the list can also
be queried via the function `${cap}_endpoints`.

## After creating the capability

1. Check the matching `endpoint_id` in Portainer under "Environments" (usually
   `1`); optionally run `${cap}_endpoints`.
2. Query `${cap}_containers` or `${cap}_stacks`.
3. If needed, edit the parameters in the capability.
