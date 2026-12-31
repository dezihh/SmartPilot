# Portainer

Rezept für das Lesen von Containern, Stacks, Images und Systemstatus direkt
aus Portainer — ohne MCP-Sidecar. Beim Anlegen einer Fähigkeit entsteht die
benannte HTTP-Verbindung `${cap}_api`; alle Funktionen sind lesend.

## Fragen beim Anlegen einer Fähigkeit

| Frage | Bedeutung |
|---|---|
| `base_url` | Portainer-URL ohne `/api`, z. B. `http://192.168.10.3:9000` |
| `api_key` | API-Key aus Portainer (My account → Access tokens) |
| `endpoint_id` | Umgebungs-ID, meist `1` (in Portainer unter „Environments“/Endpunkte nachsehen) |

## Sicherheit

- Der API-Key wird maskiert gespeichert und nur an die Verbindung gesendet.
- `allowPrivate` ist gesetzt, weil Portainer typischerweise im LAN läuft. Die
  Verbindung darf nur die konfigurierte Base-URL erreichen; Pfade können den
  Host nicht verlassen.
- Bei einer Rotation den Key in Portainer erneuern und die Fähigkeit mit dem
  neuen Parameter bearbeiten oder neu anlegen.

## Funktionen

| Funktion | Inhalt |
|---|---|
| `${cap}_system` | Version und Erreichbarkeit |
| `${cap}_endpoints` | Umgebungen mit Name, URL, Status |
| `${cap}_containers` | Container inkl. gestoppter |
| `${cap}_stacks` | Stacks mit Status |
| `${cap}_images` | Docker-Images |
| `${cap}_container_inspect` | Details zu einem Container (`id`) |

## Beispiele

| ID | Titel | Funktionen |
|---|---|---|
| `system-status` | Portainer-Status | `${cap}_system`, `${cap}_endpoints` |
| `containers` | Container-Übersicht | `${cap}_containers` |
| `container-details` | Container-Details | `${cap}_containers`, `${cap}_container_inspect` |
| `images` | Images | `${cap}_images` |

Die Beispiele überschreiben `base_url`, `api_key` und `endpoint_id` nicht; die
installierten Werte (Endpoint-ID standardmäßig `1`) bleiben erhalten.

## Endpoint-Hinweis

Offline- oder Edge-Endpoints können Fehler liefern (z. B. „No Edge agent
registered“ bei Edge-Endpoints ohne Agent). Die Endpoint-ID in Portainer unter
„Environments“ (Endpunkte) prüfen; nach dem Anlegen der Fähigkeit lässt sich
die Liste auch über die Funktion `${cap}_endpoints` abfragen.

## Nach dem Anlegen der Fähigkeit

1. In Portainer unter „Environments“ die passende `endpoint_id` prüfen (meist
   `1`); optional `${cap}_endpoints` ausführen.
2. `${cap}_containers` oder `${cap}_stacks` abfragen.
3. Bei Bedarf die Parameter in der Fähigkeit bearbeiten.
