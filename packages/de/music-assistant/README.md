# Music Assistant Anbindung

Legt den Registry-Eintrag für das **ma-provider-mcp**-Plugin, die
**Wiedergabe-Kaskade samt ASR-Falscherkennungs-Regel** (Agent-Inventory-Prompt)
und die Funktion **`ma_players`** (Player-Liste in einem Call) an.

> **Antwortweg:** Agent (LLM) — der Agent wählt die Werkzeuge selbst.

## Was es braucht (Gegenseite)

1. Music Assistant läuft.
2. MA-Einstellungen → **Plugins** → **MCP Server** aktivieren
   ([trudenboy/ma-provider-mcp](https://github.com/trudenboy/ma-provider-mcp)).
   Das Plugin hängt sich in den MA-Webserver (`/mcp/v1`) — kein Extra-Port.
3. **Token**: im Plugin-Config-Panel auf **Open Connect Wizard**. Der Wizard
   fragt zuerst **Network** oder **Localhost/Loopback** (→ **Network** wählen)
   und danach den **AI-Client** (Auswahl egal, z. B. **Claude**) — erst dann
   erzeugt er ein Client-Token (`MCP — <Client>`) und zeigt einen fertigen
   Snippet (URL + Bearer-Header). Aus dem Snippet **nur den Token** kopieren
   (den Wert nach `Bearer `) und in SmartPilot als `ma_token` einfügen. Der
   Token ist einzeln widerrufbar unter **Profil → Long-lived access tokens**;
   alternativ dort selbst minten (Profil mit **control**-Rechten, z. B.
   „Home control“).

## Parameter beim Install

| Parameter | Bedeutung | Default |
|---|---|---|
| `ma_url` | Vollständige MCP-URL mit `http://` oder `https://`, Host und ggf. Port | — (erforderlich) |
| `ma_token` | Bearer-Token aus dem Wizard | — (erforderlich) |
| `ma_default_player` | player_id, auf die sich Befehle **ohne** genannte Geräte beziehen (optional) | leer → der gerade spielende Player |

URL direkt am MA-Webserver: `http://<host>:8095/mcp/v1`; hinter Reverse-Proxy mit
TLS: `https://<host>/mcp/v1`.

## Nach der Installation

1. Tool-Registry → **Tools abfragen** — die direkten MA-Werkzeuge aus der
   Allowlist erscheinen: `library_search_tracks`, `library_search_albums`,
   `library_search_artists`, `library_get_artist_albums`,
   `library_list_library_playlists`, `library_list_library_radio`,
   `queue_get_active_queue`, `playback_*`, `players_list_players`,
   `players_set_power`, `volume_*` — dazu die Funktion `fn_ma_players`.
   `search_tools`, `get_tool_schema` und `call_tool` bietet das MCP-Plugin
   nicht mehr.
2. Monitor/Test: „spiele Musik von …", „spiele <Titel>" bzw.
   „nächster Titel".

**Player-Liste (`fn_ma_players`):** Liefert alle MA-nativen Player als Zeilen
`player_id=<ID> | <Name> | <State> | vol=<Lautstärke>` — auch inaktive Player;
`media_player.*`-HA-Kopien werden ausgeblendet. Ist die Antwort leer oder
fehlerhaft, meldet die Funktion `kein Player`.

**Player-Wahl (generisch):** Ist ein Gerät genannt (Name oder ID), wird dessen
`player_id` genommen. Sonst hat ein gesetzter `ma_default_player` Vorrang; nur
wenn er leer ist, nimmt der Agent den Player mit `state=playing` (bei mehreren
den mit gesetzter Lautstärke, `volume_level` nicht `null`; sonst fragt er
nach). Auf „Soll ich <Player> nutzen?" folgt oft nur „ja" — dann diesen Player
nehmen und **nicht** erneut fragen. Ist die Antwort unbrauchbar (z. B. „ja" auf
„Welchen Player?"), wird nicht dieselbe Frage wiederholt, sondern der
angebotene bzw. naheliegendste Player genommen und in der Antwort genannt.

**Wiedergabe und Lautstärke:** `queue_id` ist in MA identisch mit der
`player_id`. `queue_get_active_queue(player_id=<player_id>)` dient nur zur
Ermittlung; meldet es „keine aktive Queue" oder einen Fehler, wird direkt
`playback_play_media(queue_id=<player_id>, ...)` aufgerufen. Nächster/vorheriger
Titel, Pause, Weiter und Stopp laufen über `playback_next_track`,
`playback_previous_track`, `playback_pause`, `playback_resume` bzw.
`playback_stop`. Lautstärke/Ein-Aus über die `player_id`: „auf 30" →
`volume_volume_set(level=30)`, „lauter"/„leiser" → `volume_volume_up` bzw.
`volume_volume_down` **ohne** `level`, „stumm" → `volume_volume_mute`,
„ein/aus" → `players_set_power`.

**Musik starten:** „Spiele Musik von <Künstler>" → `library_search_artists` →
`library_get_artist_albums` → ein Album wählen (bei „Best of"/„Greatest Hits"
dieses, sonst das erste; leere Albumliste → `library_search_albums`) →
`playback_play_media(queue_id=<player_id>, uri=<Album-URI>)` ohne `radio`.
„Spiele <Titel>" → `library_search_tracks` → `playback_play_media(...)`. Eine
passende Playlist wird bevorzugt.

## Health-Check

Der Health-Check des Servers prüft nach dem MCP-Handshake zusätzlich das
Werkzeug `players_list_players` (Player-Liste). Ältere Stände des
`ma-provider-mcp`-Plugins ohne dieses Werkzeug melden Health rot, obwohl der
Handshake steht — dann das Plugin aktualisieren.

## Echo-Geräte

MA-native Echo-Player haben als `player_id` den **Gerätenamen**
(z. B. `Echo Wohnzimmer`) und laufen über den MA-Alexa-Provider (eigener Skill,
AudioPlayer). Genau diese Player für Musik verwenden.

IDs mit `media_player.` sind **HA-Kopien** (Alexa Media Player). Amazon erlaubt
dort keinen direkten Musik-Stream; der Echo antwortet mit „Direct music
streaming isn't supported". Solche IDs niemals an Wiedergabe-/Queue-/Volume-
Tools geben und für Musik nie `ha_call_service`/`media_player.play_media`
nutzen. Steht in `ma_default_player` eine HA-Kopie, wird sie ignoriert.