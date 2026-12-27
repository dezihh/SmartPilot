# System-Info (Shell) — ⚠️ gefährliche Aktion

Vorlage (Rezept) für zwei **Shell-Funktionen**: Beim Anlegen einer Fähigkeit
daraus entstehen `${cap}_uptime` (System-/Host-Uptime des Kernels in Tagen via
`/proc/uptime`; im Container nicht zwingend die Gateway-Laufzeit) und
`${cap}_cpu_type` (CPU-Modell via `/proc/cpuinfo`). Die Vorlage selbst legt
noch keine Funktionen an.

> **Antwortweg:** deterministisch — Funktion liefert den Messwert direkt.

## Was es braucht (Gegenseite)

Nichts — die daraus angelegten Funktionen lesen lokale Dateien (`/proc`) im
Gateway-Container. Die `shell()`-Bausteine laufen mit **Timeout 5 s** und
**Ausgabe-Cap 4000 Zeichen**.

## ⚠️ Gefährliche Aktion

`shell()`-Templates führen Befehle im Gateway-Container aus. Das Paket ist
deshalb als **gefährlich** markiert: Der Paketdialog zeigt einen Hinweis, die
Vorlage wird aber **ohne Bestätigung** installiert und legt noch keine
Funktionen an. Die Bestätigung mit vollständiger Befehlsanzeige erfolgt erst
beim **Anlegen der Fähigkeit** (und bei Befehlsänderungen).

## Nach dem Anlegen der Fähigkeit

1. Monitor/Test: „wie lange läuft das System schon" (Kernel-Uptime; im
   Container nicht zwingend die Gateway-Laufzeit) / „welche CPU hat der
   Server".
2. Eigene Shell-Funktionen: Tab **Funktionen** → mit `{{ shell('...') }}`
   bauen — mit Bedacht: kein Logging, keine Interaktion, kurze Befehle. Die
   beiden festen Befehle der daraus angelegten Fähigkeit erwarten **keine
   Nutzerargumente** und sind nicht frei wählbar; ihre Ausführung kann aber im
   Trace erscheinen.
