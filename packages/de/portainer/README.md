# Portainer

Rezept für das Lesen von Containern, Stacks, Images und Systemstatus direkt
aus Portainer — ohne MCP-Sidecar. Beim Anlegen einer Fähigkeit werden
Portainer-URL, API-Key und Endpoint-ID pro Fähigkeit gesetzt und die benannte
HTTP-Verbindung `${cap}_api` erzeugt; alle Funktionen sind lesend. Jede
Fähigkeit kann ihre eigene Portainer-Instanz ansprechen.

## Fragen bei der Vorlagen-Installation

Die Vorlage speichert keine Verbindungsdaten. Bei der Installation der
Vorlage werden keine Portainer-Parameter abgefragt.

## Fragen beim Anlegen einer Fähigkeit

| Frage | Bedeutung |
|---|---|
| `base_url` | Portainer-URL ohne `/api`, z. B. `http://192.168.10.3:9000`; URL-Feld der Fähigkeit (kein Standardwert) |
| `api_key` | API-Key aus Portainer (My account → Access tokens); maskiert pro Fähigkeit gespeichert |
| `endpoint_id` | Umgebungs-ID der Fähigkeit, Standard `1` (in Portainer unter „Environments“/Endpunkte nachsehen) |

## Sicherheit

- Der API-Key wird pro Fähigkeit maskiert gespeichert und nur an die
  Verbindung gesendet. Beim Bearbeiten der Fähigkeit leer lassen = das
  gespeicherte Secret bleibt unverändert.
- `base_url` ist ein URL-Feld der Fähigkeit (`type: "url"`): Der Haken „Ziel
  liegt im lokalen Netz“ und eine Bestätigung sind pro Fähigkeit nötig, wenn
  Portainer im LAN läuft; das Manifest setzt kein `allowPrivate`. Loopback-
  und Metadaten-Adressen (`localhost`, `127.0.0.1`, `::1`, `169.254.169.254`)
  sind immer gesperrt.
- Die Verbindung darf nur die konfigurierte Base-URL erreichen; Pfade können
  den Host nicht verlassen.
- Mehrere Portainer-Instanzen lassen sich über mehrere Fähigkeiten mit
  jeweils eigener URL und eigenem API-Key ansprechen.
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

Die Beispiele setzen keine `params` (weder `base_url`/`api_key` noch
`endpoint_id`) und enthalten keine Secrets; die Fähigkeit nutzt die beim
Anlegen angegebenen Werte (Standard-Endpoint `1`).

## Endpoint-Hinweis

Offline- oder Edge-Endpoints können Fehler liefern (z. B. „No Edge agent
registered“ bei Edge-Endpoints ohne Agent). Die Endpoint-ID in Portainer unter
„Environments“ (Endpunkte) prüfen; nach dem Anlegen der Fähigkeit lässt sich
die Liste auch über die Funktion `${cap}_endpoints` abfragen.

## Nach dem Anlegen der Fähigkeit

1. Beim Anlegen der Fähigkeit `base_url`, `api_key` und die passende
   `endpoint_id` eintragen/prüfen (in Portainer unter „Environments“, meist
   `1`); ein LAN-Ziel braucht den Haken „Ziel liegt im lokalen Netz“ und die
   Bestätigung. Nach dem Anlegen optional `${cap}_endpoints` ausführen.
2. `${cap}_containers` oder `${cap}_stacks` abfragen.
3. Bei Bedarf die Parameter (z. B. `base_url`, `endpoint_id`) in der
   Fähigkeit bearbeiten; `api_key` leer lassen behält das gespeicherte Secret.
