# Portainer

Recipe for reading containers, stacks, images and system status directly
from Portainer - without MCP sidecar. Creating a capability sets the Portainer
URL, API key and endpoint ID per capability and creates the named HTTP
connection `${cap}_api`; all functions are read-only. Each capability can
target its own Portainer instance.

## Questions during template installation

The template stores no connection data. No Portainer parameters are asked for
when installing the template.

## Questions when creating a capability

| Question | Meaning |
|---|---|
| `base_url` | Portainer URL without `/api`, e.g. `http://192.168.10.3:9000`; URL field of the capability (no default) |
| `api_key` | API key from Portainer (My account -> Access tokens); stored masked per capability |
| `endpoint_id` | Environment ID of the capability, default `1` (see "Environments"/endpoints in Portainer) |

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
- Multiple Portainer instances can be addressed via multiple capabilities,
  each with its own URL and API key.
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

The examples set no `params` (neither `base_url`/`api_key` nor `endpoint_id`)
and contain no secrets; the capability uses the values entered on creation
(default endpoint `1`).

## Endpoint note

Offline or Edge endpoints may return errors (e.g. "No Edge agent registered"
for Edge endpoints without an agent). Check the endpoint ID in Portainer under
"Environments" (endpoints); after creating the capability the list can also
be queried via the function `${cap}_endpoints`.

## After creating the capability

1. Enter/check `base_url`, `api_key` and the matching `endpoint_id` when
   creating the capability (in Portainer under "Environments", usually `1`); a
   LAN target requires the "target is on the local network" checkbox and the
   confirmation. After creation optionally run `${cap}_endpoints`.
2. Query `${cap}_containers` or `${cap}_stacks`.
3. If needed, edit the parameters (e.g. `base_url`, `endpoint_id`) in the
   capability; leaving `api_key` empty keeps the stored secret.
