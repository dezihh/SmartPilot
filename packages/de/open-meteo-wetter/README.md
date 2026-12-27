# Wetter (Open-Meteo)

Vorlage (Rezept) für die Funktion **`${cap}`** (technischer Name aus dem Fähigkeits-Titel): aktuelles Wetter und 3-Tage-Vorhersage aus
der [Open-Meteo](https://open-meteo.com)-Forecast-API (DWD-ICON-Modell,
Wettercodes als sprechbare Texte, Temperaturen mit Komma). Die Funktion
entsteht erst beim Anlegen einer Fähigkeit.

> **Antwortweg:** deterministisch — Vorgang → Funktion spricht direkt
> (hybrid möglich).

## Was es braucht (Gegenseite)

Nichts — öffentliche API, kein Key. Der Gateway-Container braucht
Internetzugang zu `api.open-meteo.com`.

## Fragen beim Anlegen einer Fähigkeit

| Parameter | Bedeutung | Default |
|---|---|---|
| `latitude` | Breitengrad des Standorts | `53.6653` (Referenz-Haus — **bitte anpassen!**) |
| `longitude` | Längengrad des Standorts | `10.2826` (Referenz-Haus — **bitte anpassen!**) |
| `timezone` | Zeitzone, URL-encodiert | `Europe%2FBerlin` |

> Die Default-Koordinaten gehören zur Referenz-Installation. Trage beim
> Anlegen einer Fähigkeit deine eigenen Koordinaten ein (z. B. aus
> [open-meteo.com](https://open-meteo.com) — dort zeigt der Kartenklick die
> Koordinaten der eigenen Suche).

## Nach dem Anlegen der Fähigkeit

1. Tab **Funktionen** → `${cap}` → **Ausführen** (Test).
2. Optional: eigenen Vorgang anlegen — „Wetter heute" als Trigger → Modus
   `deterministic`, Funktion `${cap}` (siehe [Praxisrezepte](../../../doc/RECIPES.md)).