# Beispiel: Home Assistant

Vorlage (Rezept) für die Funktion **`${cap}`** (Name aus dem Fähigkeits-Titel):
Sonnenstand (`sun.sun`) und Anwesenheit (`zone.home`) in einem fertigen Bericht.
Die Funktion entsteht erst beim Anlegen einer Fähigkeit. Beide Entities gibt es in
jeder Home-Assistant-Installation — das Rezept zeigt, wie man Index-Werte
deterministisch formuliert und dient als Vorlage für eigene Funktionen.

> **Antwortweg:** Agent (LLM) — nutzt `fn_${cap}`; optional als Vorgang
> mit Trigger `hausstatus`.

## Was es braucht (Gegenseite)

- Das Paket **`home-assistant`** (Entity-Index mit `sun.sun` und `zone.home`).
- Sonst nichts — die beiden Entities sind Standard.

## Fragen beim Anlegen einer Fähigkeit

Keine.

## Nach dem Anlegen der Fähigkeit

Beim Anlegen einer Fähigkeit entstehen die Funktion `${cap}` **und** der
Vorgang `${cap}` (Trigger `hausstatus`, Modus `deterministic`).

1. Funktion testen: Tab **Funktionen** → `${cap}` → **Ausführen**.
2. Vorgang testen: „wie ist der hausstatus".
3. Eigene Erweiterung: im Funktionen-Editor weitere Entities ergänzen
   (Muster siehe [Praxisrezepte](../../../doc/RECIPES.md)).
