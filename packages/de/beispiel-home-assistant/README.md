# Beispiel: Home Assistant

Vorlage (Rezept) für die Funktion **`${cap}`** (Name aus dem Fähigkeits-Titel):
Sonnenstand (`sun.sun`) und Anwesenheit (`zone.home`) in einem fertigen Bericht.
Die Funktion entsteht erst beim Anlegen einer Fähigkeit. Beide Entities gibt es in
jeder Home-Assistant-Installation — das Rezept zeigt, wie man Index-Werte
deterministisch formuliert und dient als Vorlage für eigene Funktionen.

> **Antwortwege:** Deterministisch (fester Bericht aus den Index-Werten),
> Hybrid (die KI formuliert die Werte; Anfrage und Daten gehen an den
> LLM-Anbieter) oder LLM (die KI nutzt `fn_${cap}` als Werkzeug und antwortet
> als JSON `{"speech":"…","keep_open":false}`). Der Vorgang `${cap}` hat den
> Trigger `hausstatus` und folgt der gewählten Arbeitsweise (Standard
> deterministisch).

## Was es braucht (Gegenseite)

- Das Paket **`home-assistant`** (Entity-Index mit `sun.sun` und `zone.home`).
- Sonst nichts — die beiden Entities sind Standard.

## Fragen beim Anlegen einer Fähigkeit

| Parameter | Bedeutung | Default |
|---|---|---|
| `hybrid_prompt` | Prompt für KI-Formulierung im Hybrid-Modus (nur Hybrid; die KI formuliert Sonnenstand und Anwesenheit aus den Daten, schaltet keine Geräte) | Standardprompt Hybrid |
| `llm_prompt` | Prompt für den LLM-Modus (nur LLM; die KI nutzt `fn_${cap}` als Werkzeug, formuliert nur aus den Werkzeugdaten, schaltet keine Geräte und antwortet als JSON) | Standardprompt LLM |

Die Prompts sind mehrzeilig und optional (max. 2000 Zeichen); leer oder
weggelassen gilt der Standardprompt. Neue Fähigkeiten starten mit der
Arbeitsweise deterministisch (`ruleDefaults`).

## Nach dem Anlegen der Fähigkeit

Beim Anlegen einer Fähigkeit entstehen die Funktion `${cap}` **und** der
Vorgang `${cap}` (Trigger `hausstatus`, `mode_from_rules: true`, Arbeitsweise
aus den Regeln; Standard deterministisch). Ein Vorlagen-Update ändert
bestehende Fähigkeiten nicht (gespeicherter Snapshot); neue Arbeitsweisen und
Prompts gelten nur für neu angelegte Fähigkeiten.

1. Funktion testen: Tab **Funktionen** → `${cap}` → **Ausführen**.
2. Vorgang testen: „wie ist der hausstatus".
3. Eigene Erweiterung: im Funktionen-Editor weitere Entities ergänzen
   (Muster siehe [Praxisrezepte](../../../doc/RECIPES.md)).
