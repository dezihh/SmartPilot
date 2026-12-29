# Shell-Aufrufe — ⚠️ gefährliche Aktion

Vorlage (Rezept, Version 1.1.3) für **eine** Fähigkeit mit **einem** frei
wählbaren Shell-Befehl: Beim Anlegen der Fähigkeit entsteht `${cap}_run`, die
den beim Anlegen hinterlegten Befehl im Gateway-Container ausführt. Die Vorlage
selbst legt noch keine Funktion an. Beispiele füllen Beschreibung und Befehl
für **Uptime**, **CPU-Typ** oder **Speicherplatz** vor; alternativ schlägt die
KI auf einen Wunsch hin Titel, Beschreibung und Befehl vor. Alles bleibt
änderbar.

> **Antwortweg:** deterministisch — die Funktion liefert die Ausgabe des
> Befehls direkt (bis 4000 Zeichen, Timeout 5 s).

## Was es braucht (Gegenseite)

Nichts — der Befehl läuft im **Gateway-Container**. Es gibt **keine Sandbox**:
Der Befehl kann Dateien lesen und verändern sowie den Containerzustand
beeinflussen. Die Umgebung ist reduziert (`PATH`, `HOME`, `LANG`/`LC_ALL`,
`TMPDIR`); Dateien im Container bleiben trotzdem lesbar. **Keine Secrets,
Tokens oder Passwörter in den Befehl schreiben** — er ist vollständig sichtbar
und wird in der Fähigkeit gespeichert.

## Parameter beim Anlegen einer Fähigkeit

- **Beschreibung** (Pflicht): wofür Befehl bzw. Ausgabe gut sind; geht in
  Funktionsbeschreibung und Nachschlagewerk ein.
- **Shell-Befehl** (Pflicht): einzeilig, max. 2000 Zeichen. Er wird **nicht**
  an der Vorlage gespeichert, sondern erst beim Anlegen einer Fähigkeit
  erhoben und mit ausdrücklicher Bestätigung gesichert.

Die Vorlage selbst wird **ohne** Befehl und **ohne** Installationsbestätigung
installiert; die Bestätigung wegen `shell()` erfolgt erst beim Anlegen bzw.
Ändern der Fähigkeit. Ein Befehl gehört immer zu genau einer Fähigkeit; für
einen zweiten Befehl eine weitere Fähigkeit mit eigenem Titel anlegen.

## Beispiele

| Beispiel | Befehl (Auszug) | Ausgabe |
|---|---|---|
| Uptime | `/proc/uptime` per `awk` | „Die System-Uptime beträgt 2,5 Tage.“ (Dezimalkomma, Fehlersatz) |
| CPU-Typ | `/proc/cpuinfo` per `awk` | „Die CPU ist ….“ (Fehlersatz) |
| Speicherplatz | `df -h /` per `awk` | „Der Speicherplatz auf /: … frei von … (… belegt).“ (Fehlersatz) |

Die Befehle verwenden keine `${…}`-Shellvariablen und sind lesend; die
Beispiele setzen `write: false`.

## KI-Ausfüllhilfe und Leitlinien

- **KI-Ausfüllhilfe:** „Mit der KI vorschlagen“ ist nur bei bestandenem
  KI-Akzeptanztest (`passed`) bedienbar. Der Vorschlag ist **ungeprüft** und
  trägt am Befehlsfeld den Hinweis „KI-Vorschlag, ungeprüft – bitte lesen“, bis
  der Befehl geändert oder ein Beispiel gewählt wird. Der Admin übernimmt den
  Vorschlag ausdrücklich oder verwirft ihn; Vorschau, Bestätigung
  (`dangerousAck`), Testlauf und Anlegen bleiben Pflicht. Die KI speichert und
  führt nichts aus und ändert keine Regeln.
- **Leitlinien / Hinweise:** Das Manifest-Feld `guide` zeigt die Admin-UI im
  Anlegen-/Bearbeiten-Dialog standardmäßig eingeklappt als Abschnitt
  „Leitlinien / Hinweise“ (Zeilen als Absätze, `- `-Einträge als echte Liste,
  HTML-maskiert). Die Hinweise sind reine Admin-UI und fließen nicht in
  Agent-Prompt, Inventory oder Tool-Beschreibungen ein.

## ⚠️ Gefährliche Aktion und Bestätigung

- Beim **Anlegen** zeigt der Dialog den vollständigen Befehl und verlangt
  einen Bestätigungshaken. Ohne Bestätigung lehnt der Server die Anlage ab
  (`dangerous_ack`) und legt nichts an.
- Beim **Ändern** ist der Befehl sichtbar bearbeitbar; eine Befehlsänderung
  zeigt **alt → neu** und verlangt erneut eine Bestätigung. Nur Titel,
  Beschreibung oder Regeln zu ändern braucht keine neue Befehlsbestätigung.
- Die Bestätigung gilt dem Befehl selbst (Anlegen/Ändern), nicht der
  Ausführung: Die Vorlage hat keine Vorgänge; ein LLM-Tool-Aufruf von
  `${cap}_run` läuft ohne Rückfrage.

## Nach dem Anlegen der Fähigkeit

1. Auf der Seite **Fähigkeiten** → **Neue Fähigkeit** die Vorlage
   „Shell-Aufrufe“ wählen (die Vorlage ist bereits ohne Bestätigung
   installiert).
2. Im Abschnitt „Vorlage ausfüllen“ per Radio „Beispiel der Vorlage“ wählen
   (z. B. „Uptime“), „Mit der KI vorschlagen“ nutzen oder „Selbst entwerfen“
   und Titel, Beschreibung und Befehl frei eintragen, z. B. `df -h` für freien
   Speicher oder `ls -la /app` für das Arbeitsverzeichnis. Die Warnung mit dem
   vollständigen Befehl bestätigen.
3. Prüfen: „Wie viel Speicher ist im Gateway-Container frei?“ — die Antwort
   kommt aus dem hinterlegten Befehl.

`systemctl` oder andere Host-Werkzeuge sind im Container meist nicht verfügbar;
Befehle vorher im Container testen.

## Änderungen

Den Befehl änderst du über die **Fähigkeits-Konfiguration** (mit Warnung und
Bestätigung alt → neu). Ein neuer Titel erzeugt keinen neuen Befehl; der
technische Name bleibt stabil. Für einen anderen Zweck lieber eine neue
Fähigkeit anlegen.
