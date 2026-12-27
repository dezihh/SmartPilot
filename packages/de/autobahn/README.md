# Autobahn-Verkehr

Vorlage (Rezept) für die Funktion **`${cap}`** (technischer Name aus dem Fähigkeits-Titel): Stau, Baustellen und Warnungen je
Autobahn aus der öffentlichen Autobahn-App-API des Bundes (keyless), gefiltert
auf eine Geo-Box um Zuhause. Die Funktion entsteht erst beim Anlegen einer
Fähigkeit.

> **Antwortweg:** deterministisch — Vorgang → Funktion spricht direkt
> (hybrid möglich).

## Was es braucht (Gegenseite)

Nichts — öffentliche API, kein Key. Der Gateway-Container braucht
Internetzugang zu `verkehr.autobahn.de`.

## ⚠️ Anpassung auf die eigene Region (Pflicht)

Die Funktion ist auf die **Referenz-Region Hamburg** eingestellt. Nach dem
Anlegen der Fähigkeit im Funktionen-Editor (Tab **Funktionen** → `${cap}`)
anpassen:

1. **Autobahn-Nummern** in den `http()`-URLs und den `pick()`-Aufrufen
   (Standard: `A1, A7, A20, A24, A25`).
2. **Geo-Box** (Breite/Länge-Grenzen) im `block()`-Makro auf die eigene
   Region — sie filtert die Meldungen auf Zuhause.

Das ist bewusst keine Frage beim Anlegen: die Struktur ist hartkodiert (5
Blöcke) und in der Template-Datei direkt editierbar.

## Nach dem Anlegen der Fähigkeit

1. Tab **Funktionen** → `${cap}` → **Ausführen** (Test).
2. Optional: Vorgang „Verkehr auf der A1" mit Trigger `autobahn,stau,verkehr`
   und `args.road` = `A1`.

Fehlgeschlagene Abrufe meldet die Funktion als „konnte nicht geprüft werden“
(für die betroffenen Autobahnen) statt als frei; bei Teilerfolgen werden die
übrigen Autobahnen normal genannt.