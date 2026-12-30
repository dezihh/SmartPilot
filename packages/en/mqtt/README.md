# MQTT Broker

Creates the registry entry for the **internal MQTT server**. It runs as a
stdio process in the gateway container (`dist/mcp/mqtt-server.js`) — no extra
container, no npm package to install afterwards.

> **Answer path:** agent (LLM) — the agent reads topics and switches only
> allowed topics.

## What it provides

| Tool | Effect |
|---|---|
| `mqtt_snapshot` | all known topics with last value (max. 50 lines) |
| `mqtt_get` | value of a topic from the last-value cache |
| `mqtt_set` | sets an **allowed** topic (retained, QoS 1) |

The cache holds at most 1000 topics, 4 KB per value; the oldest entry is
dropped first. After connecting it waits 1.5 s for retained messages; an empty
snapshot reports this before that.

## Setup

A reachable MQTT broker, e.g. Mosquitto:


```yaml
mosquitto:
  image: eclipse-mosquitto:2
  container_name: mosquitto
  restart: unless-stopped
  volumes:
    - ./mosquitto.conf:/mosquitto/config/mosquitto.conf:ro
```


Important: the gateway container must be able to reach the broker. Put both in
the same Docker network or specify the IP of the broker host.

## Parameters

| Field | Meaning |
|---|---|
| `mqtt_url` | `mqtt://host:1883` or `mqtts://host:8883` (required) |
| `mqtt_username` / `mqtt_password` | Credentials, only needed if the broker requires them |
| `mqtt_prefix` | Name start without `#`/`*`, e.g. `home/` or `home/smartpilot/`; only topics below it are subscribed (empty = all) |
| `mqtt_allow_write` | switchable topics, comma-separated: `home/light/kitchen`, `home/heating/#` (empty = no topic switchable) |

## Security

- **Writing is locked by default.** An open publish tool would be a remote
  control for all devices on the network — therefore only explicit topics or
  prefixes with `#`/`*`.
- Every allowed topic lets SmartPilot set it on request: keep the list
  deliberately small.
- The server runs as a stdio process in the gateway container (like `searxng`);
  the package points to `dist/mcp/mqtt-server.js`.

## Example


```text
User:    "How warm is it in the basement?"
Tool:    mqtt_get { topic: "basement/temperature" }
→        [MQTT] basement/temperature=21.5

User:    "Turn on the light in the kitchen."
Tool:    mqtt_set { topic: "light/kitchen", value: "ON" }
→        [MQTT] light/kitchen=ON
```
