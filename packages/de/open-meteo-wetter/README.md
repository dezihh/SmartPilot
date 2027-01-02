# Wetter (Open-Meteo)

Vorlage für eine Wetter-Fähigkeit (Funktion **`${cap}_run`**, Vorgang
**`${cap}`**; technischer Name aus dem Fähigkeits-Titel): aktuelles Wetter und
Vorhersage für heute bis übermorgen aus der
[Open-Meteo](https://open-meteo.com)-Forecast-API (DWD-ICON-Modell,
Wettercodes als sprechbare Texte, Temperaturen mit Komma). Der Ort ist frei
wählbar, Standard ist Berlin.

> **Antwortweg:** deterministisch (feste, schnelle Antwort ohne LLM), hybrid
> (die KI formuliert die Wetterdaten; Anfrage und Wetterdaten gehen an den
> LLM-Anbieter) oder LLM (die KI nutzt `${cap}_run` als Werkzeug und
> antwortet als JSON `{"speech":"…","keep_open":false}`; Anfrage und
> Werkzeugergebnisse gehen an den LLM-Anbieter). Die Quellenangabe steht
> standardmäßig am Ende; der Standard-Hybrid-Prompt nennt die Quelle, wenn sie
> in den Daten steht.

## Was es braucht (Gegenseite)

Die Open-Meteo-API. Die **Free API** ist ohne Key nur für **nicht-kommerzielle
Nutzung** (inklusive Home Automation) innerhalb der Limits gedacht
(< 10.000 Anfragen/Tag, 5.000/Stunde, 600/Minute pro IP/Anwendung);
**kommerzielle Nutzung** braucht einen **Paid-Plan mit Key**
(`customer-api.open-meteo.com`). Self-Hosting ist möglich. Der
Gateway-Container braucht Internetzugang zu `api.open-meteo.com`.

Die Wetterdaten stehen unter **CC BY 4.0**
(<https://creativecommons.org/licenses/by/4.0/>); die Quellenangabe ist
standardmäßig aktiv und kann in den Fähigkeits-Einstellungen angepasst oder
geleert werden. Die Quellenangabe nicht löschen, wenn die Quelle nicht
anderweitig im Hybrid-Prompt/System gesichert ist — sonst fehlt die Quelle in
der Hybrid-Antwort.

## Fragen beim Anlegen einer Fähigkeit

| Parameter | Bedeutung | Default |
|---|---|---|
| `latitude` | Breitengrad (Dezimal mit Punkt, −90 bis 90) | `52.52` (Berlin) |
| `longitude` | Längengrad (Dezimal mit Punkt, −180 bis 180) | `13.405` (Berlin) |
| `timezone` | Zeitzone: `auto` (Standort) oder IANA-Name wie `Europe/Berlin` (nicht URL-encodiert) | `auto` |
| `description` | Funktionsbeschreibung/Inventory für den Assistenten | – |
| `triggers` | Auslöser, kommagetrennt, spezifisch/disjunkt | – |
| `hybrid_prompt` | Prompt für die KI-Formulierung (nur Hybrid; Anfrage und Wetterdaten gehen an den LLM-Anbieter, keine Secrets) | Standardprompt Wetter |
| `llm_prompt` | Prompt für den LLM-Modus (nur LLM; die KI entscheidet über den Werkzeugaufruf `fn_${cap}_run`, verwendet nur Daten aus den Werkzeugergebnissen, erfindet keine Werte und antwortet als JSON; Anfrage und Werkzeugergebnisse gehen an den LLM-Anbieter, keine Secrets) | Standardprompt LLM |
| `attribution` | Quellenangabe als eigene Zeile; Feld leeren blendet sie aus | `Quelle: Open-Meteo.com (CC BY 4.0)` |
| `forecast_days` | `1` = nur heute, `2` = heute + morgen, `3` = heute bis übermorgen; ganze Zahl 1–3; ungültige Werte/Änderungen lehnt der Server mit HTTP 400 ab (kein stilles Begrenzen) | `3` |

**Validierung:** Server und Formular prüfen `latitude` (Bereich −90..90),
`longitude` (−180..180) und `forecast_days` (ganze Zahl 1–3) auf
Punkt-Dezimalformat und Bereich; ungültige Werte oder Änderungen werden mit
HTTP 400 abgelehnt (nie still begrenzt). Die Zeitzonen- und Attributionsregeln
prüft **nur der KI-Assistent**; Formular und Server validieren `timezone` und
`attribution` außerhalb des Assists **nicht**. Unveränderte Altwerte (z. B.
`forecast_days` 9) bleiben per Großvater beim Bearbeiten erlaubt; die
Template-Klemmung auf 1–3 bleibt für Alt-Snapshots harmlos.

Der Standardort Berlin gilt für neue Fähigkeiten. Die Paketwerte lassen sich
in den **Grundeinstellungen des Pakets** ändern; das wirkt **nicht rückwirkend**
für bereits angelegte Fähigkeiten. Ein leeres Koordinatenfeld übernimmt beim
Anlegen den Paketwert; je Fähigkeit sind eigene Koordinaten und Zeitzone
möglich (z. B. München `48.137`/`11.575`). Für weitere Orte legst du eine
weitere Fähigkeit aus derselben Vorlage an (eigener Titel, eigene Koordinaten,
disjunkte Auslöser, z. B. „Wetter München“ mit `wetter münchen, wetter in
münchen`).

**Auslöser (Trigger):** Auslöser werden als Wortfolge (Phrase) erkannt — ganze
Wörter in dieser Reihenfolge; Groß-/Kleinschreibung und Satzzeichen sind egal.
`wetter münchen` trifft die Frage „Wie ist das Wetter in München?“ deshalb
**nicht** (dazwischen liegt „in“); dafür z. B. `wetter in münchen` (oder eine
andere passende Phrase) hinterlegen. Die KI-Ausfüllhilfe schlägt passende
Auslöser vor. Kombinierte Fragen mit „und“ gehen an den Assistenten. Die
Vorschau zeigt Trigger-Kollisionen mit vorhandenen Auslösern; exakt gleiche
Auslöser lehnt das Anlegen ab, sehr ähnliche brauchen eine ausdrückliche
Bestätigung.

Die Beispiele **„Wetter heute“** (`forecast_days: 1`) und
**„Wettervorhersage“** (`forecast_days: 3`) füllen das Formular vor. Die
Rückfrage vor dem Ausführen ist standardmäßig aus und im Dialog einschaltbar.
Ein explizit leeres optionales Feld (z. B. Quellenangabe) bleibt leer; ein
leeres Pflichtfeld (Koordinaten) erbt beim Anlegen den Paketwert. Beim Wechsel
des Beispiels bleiben manuelle Werte für Felder erhalten, die das Beispiel
nicht setzt (z. B. Koordinaten oder Quellenangabe).

Der KI-Vorschlag („Mit der KI vorschlagen“) füllt Titel, Beschreibung,
Auslöser, Breitengrad, Längengrad, Zeitzone und Quellenangabe vor
(`hybrid_prompt`, `llm_prompt` und `forecast_days` nicht). Die Koordinaten werden in 0.15.0
vom LLM aus der Ortsangabe **geschätzt**; die Warnung „Koordinaten … geschätzt“
erscheint im Formular — bitte vor dem Anlegen prüfen. Ein Open-Meteo-Geocoding
ist in 0.15.0 nicht eingebunden (Folgepunkt).

Wird die Quellenangabe geleert, erscheint keine Quellenzeile; bei CC BY 4.0
nenne die Quelle dann anderweitig (z. B. im Hybrid-Prompt/System).

**Altbestand 1.0.x:** Fähigkeiten aus älteren Vorlagenständen (z. B. 1.0.x)
arbeiten aus ihrem gespeicherten Snapshot weiter und erhalten **keine** neue
Aktion, keine Trigger und keine Quellenangabe; auch die Arbeitsweise LLM und
der LLM-Prompt gelten nur für neu angelegte Fähigkeiten. Für die neuen Funktionen lege
eine neue Fähigkeit aus dieser Vorlage an; ein Vorlagen-Update ändert
bestehende Fähigkeiten nicht, und Bearbeiten nutzt den gespeicherten Snapshot.
Unveränderte Altwerte (z. B. `forecast_days` 9) bleiben beim Bearbeiten
erlaubt (Großvater); eine Änderung auf einen ungültigen Wert wird abgelehnt.

## Prüfen und testen

1. Tab **Funktionen** → `${cap}_run` → **Ausführen** (Test der Wetterausgabe
   inklusive Quellenangabe).
2. Optional: im Fähigkeiten-Dialog mit **Vorschau** die komplette Ausführung
   ansehen und den Vorgang `${cap}` mit `wetter heute` oder `wettervorhersage`
   testen (siehe [Praxisrezepte](../../../doc/RECIPES.md)); bei Arbeitsweise
   LLM prüft die KI selbst, ob sie `fn_${cap}_run` als Werkzeug aufruft.
