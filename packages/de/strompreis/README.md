# Strompreis (aWATTar/EPEX)

## Was es braucht (Gegenseite)

- Internetzugang des Gateway-Containers zu `api.awattar.de`.
- Kein API-Key, kein Konto.
- Fair-Use: 100 Requests/Tag. Die Funktion cached 15 Minuten.

## Fragen beim Anlegen einer Fähigkeit

| Parameter | Bedeutung | Default |
|---|---|---|
| `triggers` | Auslöser des Vorgangs `${cap}` (kommagetrennt, als Wortfolge/Phrase erkannt) | `strompreis, strompreis jetzt, was kostet der strom, aktueller strompreis` |
| `hybrid_prompt` | Prompt für KI-Formulierung (nur Hybrid; Börsenpreis ≠ Endkundenpreis; nur Daten aus der Abfrage) | Standardprompt Hybrid |
| `llm_prompt` | Prompt für den LLM-Modus (nur LLM; die KI nutzt `fn_${cap}` als Werkzeug, Börsenpreis ≠ Endkundenpreis, antwortet als JSON) | Standardprompt LLM |

Beim Anlegen entsteht der Vorgang `${cap}` (`mode_from_rules: true`,
`side_effect: "read"`) mit den Auslösern aus `triggers`. Antwortarten:
deterministisch (fester Bericht), hybrid (KI formuliert) oder LLM (KI nutzt
die Funktion als Werkzeug, JSON-Antwort). Neue Fähigkeiten starten
deterministisch und ohne Rückfrage (`ruleDefaults: { "modes":
["deterministic"], "confirm": false }`).

## Nach dem Anlegen der Fähigkeit

1. Im Funktionen-Editor die Funktion `${cap}` prüfen.
2. Testen: „Wie teuer ist der Strom gerade?" oder „Wann ist der Strom am billigsten?"
3. Die Antwort nennt den aktuellen Börsenpreis sowie günstigsten und teuersten Slot der nächsten 24 Stunden in ct/kWh (lokale Zeit Europe/Berlin).
4. Sind keine Daten abrufbar, meldet die Funktion „der Preis ist gerade nicht abrufbar“.

**Wichtig:** Das ist der Börsenpreis (EPEX Spot, EUR/MWh), nicht der Endkundenpreis inklusive Netzentgelten, Steuern und Abgaben.

Bei `429 Too Many Requests`: 15-Minuten-Cache greift; nicht in kurzen Abständen neu abfragen.

Bestehende Fähigkeiten aus älteren Vorlagenständen behalten ihren gespeicherten Snapshot; Vorlagen-Updates ändern sie nicht, Vorgang und neue Arbeitsweisen gelten nur für neu angelegte Fähigkeiten.
