# HTTP-Abruf

Beispiel-Rezept mit fünf Funktionen über benannte **HTTP-Verbindungen**
(sie entstehen erst beim Anlegen einer Fähigkeit):

- **`${cap}_meine_ip`** — öffentliche IP-Adresse über
  [ifconfig.me](https://ifconfig.me) (`all.json`), deterministisch formuliert.
  Verbindung `${cap}_ip`, URL-Feld `ip_url`.
- **`${cap}_luftqualitaet`** — europäischer AQI und PM2,5 über die
  [Open-Meteo-Luftqualitäts-API](https://open-meteo.com/en/docs/air-quality-api),
  hybrid: die Rohwerte kommen aus der Funktion, die Einordnung macht das LLM.
  Fehlt `pm2_5`, lässt die Ausgabe das Feld weg. Verbindung `${cap}_luft`,
  URL-Feld `air_url`.
- **`${cap}_posts`** — drei Demo-Beiträge per GET `/posts?_limit=3` von der
  [JSONPlaceholder-Demo-API](https://jsonplaceholder.typicode.com).
- **`${cap}_neuer_post`** — Demo-Beitrag per POST `/posts` (die Demo-API nimmt
  den Beitrag an und speichert ihn nicht). Beide nutzen die gemeinsame
  Verbindung `${cap}_api` mit dem URL-Feld `api_url`.
- **`${cap}_abruf`** — GET auf eine frei wählbare öffentliche URL, Antwort als
  Text. Verbindung `${cap}_url`, URL-Feld `url`, Beschreibung über
  `url_description` (Default „Abruf einer eigenen URL“).

> **Fremdinhalt:** Die Antwort von `${cap}_abruf` stammt von einer fremden
> Webseite/API und wird als Text an das LLM gegeben. Sie kann Anweisungen
> enthalten (Prompt-Injection-Restrisiko); das LLM soll sie als Daten, nicht
> als Anweisung behandeln.

> **Antwortwege:** Deterministisch, hybrid oder LLM. Beide Vorgänge
> (`${cap}_meine_ip` und `${cap}_luftqualitaet`) folgen der gewählten
> Arbeitsweise (`mode_from_rules: true`; Standard deterministisch). Bei
> Hybrid formuliert die KI die Abrufdaten als kurzen Text, bei LLM nutzt sie
> die freigegebenen Funktionen als Werkzeuge und antwortet als JSON. Ältere
> Fähigkeiten behalten ihren gespeicherten Snapshot; neue Arbeitsweisen und
> Prompts gelten nur für neu angelegte Fähigkeiten.

Das Rezept zeigt die Muster `http.request` über benannte Verbindungen,
deterministisch/hybrid/LLM und freie URL-Felder: Eine URL aus dem Formular
landet nie im Template-Code, sondern nur in `httpConnections[].baseUrl`. Damit
gelten IP-Pinning, Same-Origin, Pfad-Containment und LAN-Sperre zur Laufzeit.
Eine URL ist ohne Query/Fragment/Zugangsdaten anzugeben; öffentliche Ziele
brauchen keinen Ack, ein LAN-Ziel braucht Haken und Bestätigung.

## Was es braucht (Gegenseite)

Nichts — öffentliche Dienste. Der Gateway-Container braucht Internetzugang zu
`ifconfig.me`, `air-quality-api.open-meteo.com` und
`jsonplaceholder.typicode.com` (oder zu den selbst eingetragenen URLs).

## Fragen beim Anlegen einer Fähigkeit

Die URL-Felder (`ip_url`, `air_url`, `api_url`, `url`) und
`url_description` haben öffentliche Defaults; ohne Beispiel funktioniert das
Anlegen. Die Prompts `hybrid_prompt` (nur Hybrid) und `llm_prompt` (nur LLM)
sind mehrzeilig, optional und mit Standardprompten DE/EN hinterlegt (max.
2000 Zeichen). Neue Fähigkeiten starten ohne Rückfrage
(`ruleDefaults: { "confirm": false, "modes": ["deterministic"] }`); die
Vorlage erlaubt `confirm` und im Dialog ist sie einschaltbar. Die Koordinaten für die Luftqualität stehen im Template
(`latitude=53.5511&longitude=9.9937`, Hamburg).

## Nach dem Anlegen der Fähigkeit

Beim Anlegen entstehen die gewählten Funktionen, ihre Verbindungen und die
Vorgänge `${cap}_meine_ip` und `${cap}_luftqualitaet` (jeweils
`mode_from_rules: true`, `side_effect: "read"`; Arbeitsweise aus den Regeln,
Standard deterministisch). Die übrigen Funktionen (`${cap}_posts`,
`${cap}_neuer_post`, `${cap}_abruf`) bleiben ohne Vorgang. Lesende
Beispiele setzen `write: false`; das Demo-API-Beispiel mit POST behält
`write: true`.

1. Deterministik testen: „wie ist meine ip".
2. Hybrid testen: „wie ist die luftqualitaet" — das LLM ordnet den AQI ein.
3. Demo-API testen: `${cap}_posts` lesen und `${cap}_neuer_post` senden.
4. Eigene URL: `${cap}_abruf` mit eigener öffentlicher URL nutzen.
