# Music Assistant Integration

Creates the registry entry for the **ma-provider-mcp** plugin, the **playback
cascade including the ASR misrecognition rule** (agent inventory prompt), and
the function **`ma_players`** (player list in one call).

> **Answer path:** agent (LLM) — the agent chooses the tools itself.

## Setup

1. Music Assistant is running.
2. Enable MA settings → **Plugins** → **MCP Server**
   ([trudenboy/ma-provider-mcp](https://github.com/trudenboy/ma-provider-mcp)).
   The plugin hooks into the MA web server (`/mcp/v1`) — no extra port.
3. **Token**: in the plugin config panel click **Open Connect Wizard**. The
   wizard first asks **Network** or **Localhost/Loopback** (choose **Network**)
   and then the **AI client** (any choice, e.g. **Claude**) — only then does it
   create a client token (`MCP — <Client>`) and show a finished snippet (URL +
   Bearer header). Copy **only the token** from the snippet (the value after
   `Bearer `) and paste it into SmartPilot as `ma_token`. The token can be
   revoked individually under **Profile → Long-lived access tokens**;
   alternatively mint one there yourself (profile with **control** rights, e.g.
   "Home control").

## Parameters

| Parameter | Meaning | Default |
|---|---|---|
| `ma_url` | Full MCP URL with `http://` or `https://`, host and optional port | — (required) |
| `ma_token` | Bearer token from the wizard | — (required) |
| `ma_default_player` | player_id used by commands **without** a named device (optional) | empty → the currently playing player |

URL directly on the MA web server: `http://<host>:8095/mcp/v1`; behind a
reverse proxy with TLS: `https://<host>/mcp/v1`.

## After installation

1. Tool registry → **Query tools** — the direct MA tools from the allowlist
   appear: `library_search_tracks`, `library_search_albums`,
   `library_search_artists`, `library_get_artist_albums`,
   `library_list_library_playlists`, `library_list_library_radio`,
   `queue_get_active_queue`, `playback_*`, `players_list_players`,
   `players_set_power`, `volume_*` — plus the function `fn_ma_players`.
   The MCP plugin no longer offers `search_tools`, `get_tool_schema`, and
   `call_tool`.
2. Monitor/test: "play music by …", "play <title>", or "next title".

**Player list (`fn_ma_players`):** Returns all MA-native players as lines
`player_id=<ID> | <Name> | <State> | vol=<Volume>` — including inactive
players; `media_player.*` HA copies are hidden. If the answer is empty or
faulty, the function reports `no player`.

**Player selection (generic):** If a device is named (name or ID), its
`player_id` is used. Otherwise a set `ma_default_player` takes priority; only
when it is empty does the agent take the player with `state=playing` (if
several, the one with volume set, `volume_level` not `null`; otherwise it asks
back). "Should I use <Player>?" is often answered with just "yes" — then use
that player and do **not** ask again. If the answer is unusable (e.g. "yes" to
"Which player?"), the same question is not repeated; instead the offered or
most likely player is used and named in the answer.

**Playback and volume:** `queue_id` is identical to `player_id` in MA.
`queue_get_active_queue(player_id=<player_id>)` is only for lookup; if it
reports "no active queue" or an error, `playback_play_media(queue_id=<player_id>,
...)` is called directly. Next/previous title, pause, resume, and stop run via
`playback_next_track`, `playback_previous_track`, `playback_pause`,
`playback_resume`, or `playback_stop`. Volume/on-off via the `player_id`: "to
30" → `volume_volume_set(level=30)`, "louder"/"quieter" → `volume_volume_up`
or `volume_volume_down` **without** `level`, "mute" → `volume_volume_mute`,
"on/off" → `players_set_power`.

**Start music:** "Play music by <artist>" → `library_search_artists` →
`library_get_artist_albums` → choose an album (for "Best of"/"Greatest Hits"
this one, otherwise the first; empty album list → `library_search_albums`) →
`playback_play_media(queue_id=<player_id>, uri=<album URI>)` without `radio`.
"Play <title>" → `library_search_tracks` → `playback_play_media(...)`. A
matching playlist is preferred.

## Health check

The server health check additionally calls the `players_list_players` tool
(player list) after the MCP handshake. Older `ma-provider-mcp` plugin builds
without this tool report health red even though the handshake succeeds — update
the plugin then.

## Echo devices

MA-native Echo players use the **device name** as `player_id` (e.g. `Echo
Living Room`) and run via the MA Alexa provider (own skill, AudioPlayer). Use
exactly these players for music.

IDs with `media_player.` are **HA copies** (Alexa Media Player). Amazon does
not allow direct music streaming there; the Echo answers "Direct music
streaming isn't supported". Never pass such IDs to playback/queue/volume tools
and never use `ha_call_service`/`media_player.play_media` for music. If
`ma_default_player` holds an HA copy, it is ignored.
