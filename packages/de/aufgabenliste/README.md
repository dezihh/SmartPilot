# Aufgabenliste (Home Assistant)

Liest und schreibt Todo-Listen aus Home Assistant — Einkaufslisten, Aufgaben,
Packing-Listen. Das Paket bringt **keinen eigenen MCP-Server** mit: es nutzt den
`ha-mcp`-Server der Home-Assistant-Anbindung und ergänzt ihn um die
Todo-Werkzeuge.

## Voraussetzungen

- Paket **Home Assistant Anbindung** (`home-assistant`) ist installiert, der
  `ha-mcp`-Server erreichbar.
- In Home Assistant existiert mindestens eine Todo-Liste, z. B. über
  **Einstellungen → Geräte & Dienste → Integration hinzufügen → „Local To-do“**.
  Deren `entity_id` (z. B. `todo.einkaufsliste`) findest du später in
  `ha_get_todo()`.
- **`ha-mcp` bringt die drei Todo-Werkzeuge mit.** Sie sind seit mindestens
  **v7.9.0** enthalten (bis dorthin geprüft); empfohlen ist **v9.1.0 oder
  neuer**, weil dort die Schreibzugriffe auf die Core-Todo-Services umgestellt
  wurden. Fehlen die Werkzeuge, bleibt der Vorgang ohne Ergebnis — eine
  Fehlermeldung gibt es dann nicht.

## Was beim Anlegen einer Fähigkeit entsteht

| Artefakt | Inhalt |
|---|---|
| Vorgang `${cap}` | LLM-Vorgang mit den Werkzeugen `ha_get_todo`, `ha_set_todo_item`, `ha_remove_todo_item` |
| `allowTools` | ergänzt die globale Allowlist (`agent_tools`) um dieselben drei Werkzeuge |

Der Vorgang wird über Trigger-Phrasen wie „Einkaufsliste“, „was steht auf der
Liste“, „setz auf die Einkaufsliste“, „abhaken“ oder „von der Liste streichen“
getroffen. Die freie Agent-Frage kann die Listen ebenfalls lesen und schreiben,
weil die Werkzeuge in `agent_tools` stehen.

## Werkzeuge (vom ha-mcp-Server)

| Werkzeug | Zweck | Wichtige Parameter |
|---|---|---|
| `ha_get_todo` | Listen oder Einträge lesen | `entity_id` (leer = alle Listen), `status` (`needs_action` / `completed`) |
| `ha_set_todo_item` | Eintrag anlegen, ändern, umbenennen | `entity_id`, `summary` (neu), `item` (bestehend), `status`, `rename`, `description`, `due_date`, `due_datetime` |
| `ha_remove_todo_item` | Eintrag entfernen | `entity_id`, `item` (UID oder exakter Text) |

Geprüft am 2026-11-08 gegen **ha-mcp 9.0.0** (77 Tools): alle drei Werkzeuge
vorhanden; `remove_completed` und `move_after` gibt es in diesem Schema nicht.
Die Bestätigung vor dem Löschen erzwingt das Gateway nur im Vorgang
„Aufgabenliste“ (schreibender Vorgang mit Bestätigung) — nicht bei freien
Agent-Fragen, die dieselben Werkzeuge über `agent_tools` erreichen. Zusätzlich
ist pro Werkzeug eine Parameter-Allowlist im Manifest hinterlegt (nur die
genannten Felder); das Gateway weist zusätzliche Argumente zur Laufzeit ab.

Details: <https://homeassistant-ai.github.io/ha-mcp/tools> (Kategorie „Todo Lists“).

## Sicherheitshinweis

Das Paket ist als **gefährlich** markiert: Der Vorgang ändert und entfernt
Todo-Einträge (`ha_set_todo_item`, `ha_remove_todo_item`). Als **Vorlage**
(Rezept) wird es ohne Installationsbestätigung installiert und legt noch keine
Funktionen an; beim **Anlegen einer Fähigkeit** verlangt das Gateway wegen der
Gefahrenhinweise eine ausdrückliche Bestätigung (`dangerous_ack`). Der Vorgang
„Aufgabenliste“ ist schreibend mit Bestätigung deklariert — bei Auslösung über
den Vorgang fragt das Gateway vor dem Ausführen nach und startet erst nach
einem „ja“. Bei freien Agent-Fragen über `agent_tools` (siehe oben) greift
diese Bestätigung nicht; dort gilt die Rückfrage-Regel im System-Prompt.

## Beispiele

- „Was steht auf der Einkaufsliste?“ → offene Punkte vorlesen.
- „Setz Milch und Brot auf die Einkaufsliste.“ → zwei Einträge anlegen.
- „Hak Milch ab.“ → `status=completed`.
- „Streiche Brot von der Liste.“ → entfernen.
- „Streiche alle erledigten Punkte.“ → erledigte Punkte mit
  `ha_get_todo(status='completed')` auflisten und anschließend jeden Eintrag
  einzeln mit `ha_remove_todo_item` entfernen (nur nach ausdrücklicher
  Bestätigung).

## Grenzen

- Das Paket ändert immer nur eine Liste pro Befehl. Bei mehreren plausiblen
  Listen fragt der Agent nach, statt eine `entity_id` zu raten.
- Löschen ist endgültig; „erledigt“ ist der Weg, einen Punkt zu behalten.
- Die Todo-Werkzeuge müssen im installierten `ha-mcp` vorhanden sein (aktuelle
  Version; ältere Stände kennen sie nicht).
