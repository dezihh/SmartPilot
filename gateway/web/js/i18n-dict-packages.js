// Texte fuer die Paket-UI (AP7): Kacheln, Dialoge, Diff, Regeln, Assist,
// Testlauf und Backup-Hinweise. Daten aus Paketmanifesten bleiben unuebersetzt.
export const PACKAGES_MESSAGES = {
  // ---- Zustaende, Art, Quelle ----
  'packages.state.update': { de: 'Update verfügbar', en: 'Update available' },
  'packages.state.blocked': { de: 'gesperrt', en: 'blocked' },
  'packages.state.current': { de: 'aktuell', en: 'up to date' },
  'packages.state.local': { de: 'lokal', en: 'local' },
  'packages.state.unknown': { de: 'unbekannt', en: 'unknown' },
  'packages.state.available': { de: 'verfügbar', en: 'available' },
  'packages.tile.disabled': { de: 'Deaktiviert', en: 'Disabled' },
  'packages.tile.updateStatusUnknown': {
    de: 'Update-Status unbekannt',
    en: 'Update status unknown',
  },
  'packages.tile.blockedWithReason': { de: 'Gesperrt: {reason}', en: 'Blocked: {reason}' },
  'packages.tile.missingRequirement': {
    de: 'Voraussetzung fehlt',
    en: 'Requirement missing',
  },
  'packages.tile.updateBadge': {
    de: 'Update v{version} verfügbar',
    en: 'Update v{version} available',
  },
  'packages.tile.updateLabel': {
    de: 'Update verfügbar: v{from} → v{to}',
    en: 'Update available: v{from} → v{to}',
  },
  'packages.tile.languageMismatch': {
    de: 'Installiert: {installed} · Registry: {registry}',
    en: 'Installed: {installed} · Registry: {registry}',
  },
  'packages.languageNotice.channelDiff': {
    de: 'Registry-Sprache ({registry}) weicht von der Oberflächen-Sprache ({ui}) ab. Neue Pakete kommen aus dem Kanal {registry}.',
    en: 'Registry language ({registry}) differs from the UI language ({ui}). New packages come from the {registry} channel.',
  },
  'packages.languageNotice.installedMismatch.one': {
    de: '{count} installiertes Paket hat eine andere Sprache als der Registry-Kanal ({registry}). Im Paketdialog neu installieren, um die Sprache zu wechseln.',
    en: '{count} installed package has a different language than the registry channel ({registry}). Reinstall it from the package dialog to switch.',
  },
  'packages.languageNotice.installedMismatch.other': {
    de: '{count} installierte Pakete haben eine andere Sprache als der Registry-Kanal ({registry}). Im Paketdialog neu installieren, um die Sprache zu wechseln.',
    en: '{count} installed packages have a different language than the registry channel ({registry}). Reinstall them from the package dialog to switch.',
  },
  'packages.languageNotice.switchToUi': {
    de: 'Registry auf {ui} umstellen',
    en: 'Switch registry to {ui}',
  },
  'packages.languageNotice.switched': {
    de: 'Registry-Sprache auf {language} umgestellt. Installierte Pakete sind unverändert.',
    en: 'Registry language switched to {language}. Installed packages are unchanged.',
  },
  'packages.languageNotice.switchFailed': {
    de: 'Registry-Sprache konnte nicht umgestellt werden: {error}',
    en: 'Could not switch registry language: {error}',
  },
  'packages.dialog.languageMismatchLine': {
    de: 'Installierte Sprache: {installed} · Registry-Sprache: {registry}',
    en: 'Installed language: {installed} · Registry language: {registry}',
  },
  'packages.dialog.reinstallLanguage': {
    de: 'Auf {language} neu installieren',
    en: 'Reinstall in {language}',
  },
  'packages.reason.registryUnavailable': {
    de: 'Registry nicht erreichbar',
    en: 'Registry unreachable',
  },
  'packages.reason.needsGateway': {
    de: 'Paket benötigt Gateway >= {min} (installiert: {gateway})',
    en: 'Package requires gateway >= {min} (installed: {gateway})',
  },

  'packages.kind.driver': { de: 'Treiber', en: 'Driver' },
  'packages.kind.template': { de: 'Vorlage', en: 'Template' },
  'packages.kind.function': { de: 'Funktion', en: 'Function' },
  'packages.kind.action': { de: 'Vorgang', en: 'Action' },
  'packages.kind.server': { de: 'Server', en: 'Server' },
  'packages.kind.index': { de: 'Index', en: 'Index' },
  'packages.kind.httpConnection': { de: 'HTTP-Verbindung', en: 'HTTP connection' },
  'packages.kind.allowTools': { de: 'Allowlist', en: 'Allowlist' },
  'packages.kind.element': { de: 'Element', en: 'Element' },
  'packages.name.capability': { de: 'Fähigkeit', en: 'Capability' },
  'packages.name.trigger': { de: 'Auslöser', en: 'Trigger' },
  'packages.name.entry': { de: 'Eintrag', en: 'Entry' },

  'packages.search.disabled': { de: 'deaktiviert', en: 'disabled' },

  // ---- Parameterformular ----
  'packages.param.helpAria': { de: 'Hilfe zu {label}', en: 'Help on {label}' },
  'packages.param.secretSet': {
    de: '(gesetzt – leer lassen zum Behalten)',
    en: '(set – leave empty to keep)',
  },
  'packages.param.lanTarget': {
    de: 'Ziel liegt im lokalen Netz',
    en: 'Target is on the local network',
  },
  'packages.param.hybridSenderHint': {
    de: 'Befehlsausgabe und Anfrage gehen an den LLM-Anbieter. Keine Secrets in Befehl, Ausgabe oder Prompt.',
    en: 'Command output and request are sent to the LLM provider. No secrets in the command, output or prompt.',
  },

  // ---- Vorlage / Hinweise ----
  'packages.template.label': { de: 'Vorlage:', en: 'Template:' },
  'packages.guide.heading': { de: 'Leitlinien / Hinweise', en: 'Guidelines / notes' },
  'packages.hint.templateDialog': {
    de: 'Eine Vorlage ist nur das Rezept und legt noch keine Funktion an. Nach dem Installieren erstellst du auf der Seite „Fähigkeiten“ eine Fähigkeit daraus. Die Leitlinien der Vorlage gelten für diese Fähigkeit.',
    en: 'A template is only the recipe and does not create any function yet. After installing, you create a capability from it on the “Capabilities” page. The template guidelines apply to that capability.',
  },
  'packages.hint.templateShell': {
    de: 'Sicherheitshinweis: Shell-Befehle laufen im Gateway-Container und sind grundsätzlich sicherheitskritisch.',
    en: 'Security note: shell commands run in the gateway container and are always security-critical.',
  },
  'packages.hint.legacyCapability': {
    de: 'Alt-Fähigkeit ohne gespeicherte Konfiguration. Parameter sind hier nicht änderbar; Inhalte kannst du in der Experten-Sicht bearbeiten. Beim Entfernen ist eine Neuanlage nur möglich, wenn eine passende Vorlage existiert.',
    en: 'Legacy capability without saved configuration. Parameters cannot be changed here; you can edit the contents in the expert view. When removing, re-creating is only possible if a matching template exists.',
  },
  'packages.questions.heading': { de: 'Fragen der Vorlage', en: 'Template questions' },
  'packages.questions.none': {
    de: 'Diese Vorlage stellt keine Fragen.',
    en: 'This template asks no questions.',
  },

  // ---- Abhaengigkeiten / Auswirkungen ----
  'packages.dep.staysActiveBecause': {
    de: ' - bleibt aktiv, weil {others} es ebenfalls besitzt',
    en: ' - stays active because {others} also owns it',
  },
  'packages.dep.staysActive': { de: ' - bleibt aktiv', en: ' - stays active' },
  'packages.dep.via': {
    de: 'Vorgang {action} nutzt {target} ({via})',
    en: 'Action {action} uses {target} ({via})',
  },
  'packages.effects.warn': {
    de: 'Achtung — betroffene Fähigkeiten',
    en: 'Caution — affected capabilities',
  },
  'packages.effects.stays': { de: 'Bleibt nutzbar', en: 'Remains usable' },
  'packages.effects.hint': { de: 'Hinweis zu Fähigkeiten', en: 'Note on capabilities' },
  'packages.effect.withDetail': { de: '„{title}“: {detail}', en: '“{title}”: {detail}' },
  'packages.effect.plain': { de: '„{title}“', en: '“{title}”' },
  'packages.dependents.stops': { de: 'Hört auf zu funktionieren', en: 'Stops working' },
  'packages.dependents.shared': { de: 'Bleibt aktiv (geteilt)', en: 'Stays active (shared)' },
  'packages.dependents.list': {
    de: 'Abhängigkeiten im Paket',
    en: 'Dependencies in the package',
  },
  'packages.dependents.none': {
    de: 'Keine abhängigen Elemente gefunden.',
    en: 'No dependent elements found.',
  },

  // ---- KI-Ausfuellhilfe ----
  'packages.assist.privacyHint': {
    de: 'Wunsch und aktuelle Formularwerte der genannten Felder gehen an das Sprachmodell. URL, API-Key und Secrets werden nicht an die KI gesendet. Auf Wunsch führt der Server lesende Testabfragen mit der Verbindung aus und gibt nur gekürzte Ergebnisse an die KI zurück.',
    en: 'The wish and current form values of the listed fields are sent to the language model. URL, API key and secrets are not sent to the AI. On request, the server runs read-only test queries against the connection and returns only shortened results to the AI.',
  },
  'packages.assist.disabledHint': {
    de: 'KI-Ausfüllhilfe nicht verfügbar: Der KI-Akzeptanztest ist nicht bestanden. Bitte zuerst in den Einstellungen den KI-Akzeptanztest ausführen.',
    en: 'AI fill assist unavailable: the AI acceptance test has not been passed. Please run the AI acceptance test in the settings first.',
  },
  'packages.assist.unverified': {
    de: 'KI-Vorschlag, ungeprüft – bitte lesen',
    en: 'AI suggestion, unverified – please read',
  },
  'packages.assist.wishEmpty': { de: 'Bitte einen Wunsch eingeben.', en: 'Please enter a wish.' },
  'packages.assist.wishTooLong': {
    de: 'Der Wunsch darf höchstens {max} Zeichen lang sein.',
    en: 'The wish must be at most {max} characters long.',
  },
  'packages.assist.field.title': { de: 'Titel', en: 'Title' },
  'packages.assist.field.description': { de: 'Beschreibung', en: 'Description' },
  'packages.assist.field.command': { de: 'Befehl', en: 'Command' },
  'packages.assist.field.triggers': { de: 'Auslöser', en: 'Triggers' },
  'packages.assist.field.latitude': { de: 'Breitengrad (Standort)', en: 'Latitude (location)' },
  'packages.assist.field.longitude': { de: 'Längengrad (Standort)', en: 'Longitude (location)' },
  'packages.assist.field.timezone': { de: 'Zeitzone', en: 'Time zone' },
  'packages.assist.field.attribution': { de: 'Quellenangabe', en: 'Attribution' },
  'packages.assist.wishLabel': {
    de: 'Was soll die Fähigkeit tun?',
    en: 'What should the capability do?',
  },
  'packages.assist.wishPlaceholder': {
    de: 'z. B. Beschreibe, was die Fähigkeit tun soll',
    en: 'e.g. Describe what the capability should do',
  },
  'packages.assist.wishPlaceholder.shell': {
    de: 'z. B. Zeige den freien Speicherplatz auf /',
    en: 'e.g. Show free disk space on /',
  },
  'packages.assist.wishPlaceholder.weather': {
    de: 'z. B. Wie wird das Wetter morgen in Berlin?',
    en: 'e.g. What will the weather be like tomorrow in Berlin?',
  },
  'packages.assist.wishPlaceholder.portainer': {
    de: 'z. B. Zeige den Status meiner Container',
    en: 'e.g. Show the status of my containers',
  },
  'packages.assist.generate': { de: 'Vorschlag erzeugen', en: 'Generate suggestion' },
  'packages.assist.replacedNote': {
    de: 'Beim Übernehmen werden ersetzt: {labels}.',
    en: 'Replaced on apply: {labels}.',
  },
  'packages.assist.functionsLabel': { de: 'Funktionen:', en: 'Functions:' },
  'packages.assist.functionsNote': {
    de: 'Beim Übernehmen wird die Funktionsauswahl gesetzt: {functions}.',
    en: 'On apply, the function selection is set to: {functions}.',
  },
  'packages.assist.dangerousAck': {
    de: 'Lesende Testabfragen an diese Verbindung erlaubt',
    en: 'Read-only test queries to this connection allowed',
  },
  'packages.assist.testRuns.heading': { de: 'Testabfragen:', en: 'Test queries:' },
  'packages.assist.testRuns.okOne': {
    de: '1 Testabfrage ausgeführt.',
    en: '1 test query executed.',
  },
  'packages.assist.testRuns.okOther': {
    de: '{count} Testabfragen ausgeführt.',
    en: '{count} test queries executed.',
  },
  'packages.assist.testRuns.mixed': {
    de: '{ok} Testabfragen ausgeführt, {failed} fehlgeschlagen.',
    en: '{ok} test queries executed, {failed} failed.',
  },
  'packages.assist.noSuggestion': {
    de: 'Die KI hat keinen Vorschlag geliefert.',
    en: 'The AI provided no suggestion.',
  },
  'packages.assist.warnings': { de: 'Warnungen:', en: 'Warnings:' },
  'packages.assist.emptyHidden': {
    de: '(leer – wird ausgeblendet)',
    en: '(empty – will be hidden)',
  },
  'packages.assist.manualConnectionHint': {
    de: 'Einige Angaben (z. B. URL, API-Key) werden nicht an die KI gesendet – bitte unten im Abschnitt „Fragen der Vorlage“ manuell eintragen.',
    en: 'Some details (e.g. URL, API key) are not sent to the AI – please enter them manually below in the “Template questions” section.',
  },
  'packages.assist.gotoManualFields': {
    de: 'Zu den manuellen Feldern',
    en: 'Go to manual fields',
  },
  'packages.assist.cardTitle': { de: 'KI-Vorschlag', en: 'AI suggestion' },
  'packages.assist.pending': {
    de: 'Noch nicht übernommen – mit „In Felder übernehmen“ in das Formular schreiben.',
    en: 'Not applied yet – use “Apply to fields” to write it into the form.',
  },
  'packages.assist.explanation': { de: 'Erklärung:', en: 'Explanation:' },
  'packages.assist.apply': { de: 'In Felder übernehmen', en: 'Apply to fields' },
  'packages.assist.discard': { de: 'Verwerfen', en: 'Discard' },

  // ---- Shell-Risiko ----
  'packages.risk.shellExecuted': {
    de: 'Dieser Shell-Befehl wird im Gateway-Container ausgeführt.',
    en: 'This shell command is executed in the gateway container.',
  },
  'packages.risk.confirmAction': {
    de: 'Diese Aktion erfordert eine Bestätigung.',
    en: 'This action requires confirmation.',
  },
  'packages.risk.shellTitle': {
    de: '⚠️ Shell-Befehl im Gateway-Container (keine Sandbox):',
    en: '⚠️ Shell command in the gateway container (no sandbox):',
  },
  'packages.risk.shellAck': {
    de: 'Ich habe den Befehl vollständig gelesen und verstehe, dass er im Gateway-Container ausgeführt wird.',
    en: 'I have read the command completely and understand that it is executed in the gateway container.',
  },
  'packages.risk.confirmTitle': { de: '⚠️ Bestätigung erforderlich:', en: '⚠️ Confirmation required:' },
  'packages.risk.confirmAck': {
    de: 'Ich habe die Hinweise gelesen und bestätige die Aktion.',
    en: 'I have read the notes and confirm the action.',
  },

  // ---- Vorschau-Ausfuehrung im Erstelldialog ----
  'packages.previewRun.running': { de: 'Vorschau wird ausgeführt …', en: 'Preview is running …' },
  'packages.previewRun.outputHeading': { de: 'Antwort der Fähigkeit', en: 'Capability output' },
  'packages.previewRun.noOutput': {
    de: 'Die Fähigkeit hat keine Ausgabe geliefert.',
    en: 'The capability returned no output.',
  },
  'packages.previewRun.modeLabel': { de: 'Modus', en: 'Mode' },
  'packages.previewRun.duration': { de: 'Dauer: {durationMs} ms', en: 'Duration: {durationMs} ms' },
  'packages.previewRun.inputHeading': { de: 'Testanfrage', en: 'Test request' },
  'packages.previewRun.noInput': { de: '(keine Testanfrage)', en: '(no test request)' },
  'packages.previewRun.toolsHeading': { de: 'Verwendete Funktionen', en: 'Functions used' },
  'packages.previewRun.toolOk': { de: 'erfolgreich', en: 'succeeded' },
  'packages.previewRun.toolFailed': { de: 'fehlgeschlagen', en: 'failed' },
  'packages.previewRun.noTools': { de: 'Keine Funktionen verwendet.', en: 'No functions used.' },
  'packages.previewRun.failed': { de: 'Vorschau fehlgeschlagen.', en: 'Preview failed.' },
  'packages.previewRun.error.dangerousAck': {
    de: 'Bitte zuerst die Gefahren-Bestätigung oben setzen und die Vorschau erneut starten.',
    en: 'Please tick the danger confirmation above first and start the preview again.',
  },
  'packages.previewRun.error.rateLimited': {
    de: 'Zu viele Vorschau-Ausführungen – bitte kurz warten und erneut versuchen.',
    en: 'Too many preview runs – please wait a moment and try again.',
  },
  'packages.previewRun.error.stale': {
    de: 'Die Vorschau ist veraltet – bitte Vorschau erneut ausführen.',
    en: 'The preview is out of date – please run the preview again.',
  },
  'packages.previewRun.error.invalid': {
    de: 'Die Vorschau ist ungültig – bitte Eingaben prüfen.',
    en: 'The preview is invalid – please check the inputs.',
  },
  'packages.previewRun.error.timeout': {
    de: 'Zeitüberschreitung – die Vorschau hat nicht rechtzeitig geantwortet.',
    en: 'Timeout – the preview did not respond in time.',
  },
  'packages.previewRun.error.network': {
    de: 'Netzwerkfehler – der Server ist nicht erreichbar.',
    en: 'Network error – the server is unreachable.',
  },

  // ---- Gefahren / Konfiguration ----
  'packages.config.dangerIntro': {
    de: '⚠️ Dieses Paket führt Befehle im Container aus. Änderungen an sicherheitsrelevanten Feldern verlangen eine Bestätigung.',
    en: '⚠️ This package runs commands in the container. Changes to security-relevant fields require confirmation.',
  },
  'packages.config.dangerHeading': {
    de: '⚠️ Sicherheitsrelevante Einstellungen:',
    en: '⚠️ Security-relevant settings:',
  },
  'packages.config.dangerHelp': {
    de: 'Beim Ändern dieser Felder (z. B. Befehl oder Umgebung) kann eine Bestätigung erforderlich sein.',
    en: 'When changing these fields (e.g. command or environment), a confirmation may be required.',
  },
  'packages.config.dangerAckLabel': {
    de: 'Ich bestätige diese Änderung ausdrücklich',
    en: 'I explicitly confirm this change',
  },
  'packages.config.dangerDetected': {
    de: '⚠️ Sicherheitsrelevante Änderung erkannt — Bestätigung erforderlich.',
    en: '⚠️ Security-relevant change detected — confirmation required.',
  },
  'packages.config.dangerConfirm': {
    de: 'Sicherheitsrelevante Änderung — bitte ausdrücklich bestätigen.',
    en: 'Security-relevant change — please confirm explicitly.',
  },
  'packages.config.templateHeading': { de: 'Parameter der Vorlage', en: 'Template parameters' },
  'packages.config.heading': { de: 'Konfiguration', en: 'Configuration' },
  'packages.config.templateHelp': {
    de: 'Neue Fähigkeiten übernehmen diese Werte, solange du sie beim Anlegen nicht änderst. Sie gelten nur für die Vorlage, nicht rückwirkend für bestehende Fähigkeiten.',
    en: 'New capabilities adopt these values unless you change them when creating. They apply only to the template, not retroactively to existing capabilities.',
  },
  'packages.config.sourceLine': { de: '{id} · Quelle: {source}', en: '{id} · Source: {source}' },
  'packages.config.manifestFromRegistry': {
    de: ' · Manifest aus der Registry geladen (kein lokales)',
    en: ' · manifest loaded from the registry (not local)',
  },
  'packages.config.templateNoValues': {
    de: 'Diese Vorlage hat keine einstellbaren Werte.',
    en: 'This template has no adjustable values.',
  },
  'packages.config.templateCapabilityParams': {
    de: 'Verbindungsdaten und weitere Angaben (URL, API-Key, …) werden pro Fähigkeit beim Anlegen auf der Seite „Fähigkeiten“ erfasst.',
    en: 'Connection data and other details (URL, API key, …) are recorded per capability when creating it on the “Capabilities” page.',
  },
  'packages.config.saveTemplate': {
    de: 'Vorlagen-Werte speichern',
    en: 'Save template values',
  },
  'packages.config.save': { de: 'Konfiguration speichern', en: 'Save configuration' },
  'packages.config.saved': { de: 'Konfiguration gespeichert.', en: 'Configuration saved.' },
  'packages.config.loadError': {
    de: 'Konfiguration nicht ladbar.',
    en: 'Configuration could not be loaded.',
  },

  // ---- Update / Restart / Vorschau ----
  'packages.update.installed': { de: 'v{version} installiert', en: 'v{version} installed' },
  'packages.update.notice.one': {
    de: 'v{version} installiert, 1 Element lokal abweichend',
    en: 'v{version} installed, 1 element differs locally',
  },
  'packages.update.notice.other': {
    de: 'v{version} installiert, {count} Elemente lokal abweichend',
    en: 'v{version} installed, {count} elements differ locally',
  },
  'packages.restart.requiredNamed': {
    de: 'Container-Neustart erforderlich: npm-Paket {names} wird erst beim nächsten Start provisioniert (z. B. ./compose.sh restart).',
    en: 'Container restart required: npm package {names} is only provisioned on the next start (e.g. ./compose.sh restart).',
  },
  'packages.restart.required': {
    de: 'Container-Neustart erforderlich, damit das npm-Paket provisioniert wird (z. B. ./compose.sh restart).',
    en: 'Container restart required so the npm package is provisioned (e.g. ./compose.sh restart).',
  },
  'packages.summary.added': { de: '{count} neu', en: '{count} new' },
  'packages.summary.changed': { de: '{count} geändert', en: '{count} changed' },
  'packages.summary.removed': { de: '{count} entfernt', en: '{count} removed' },
  'packages.summary.restored': { de: '{count} wiederhergestellt', en: '{count} restored' },
  'packages.summary.keptLocal': { de: '{count} lokal behalten', en: '{count} kept locally' },
  'packages.summary.keptShared': {
    de: '{count} von anderen Paketen genutzt',
    en: '{count} used by other packages',
  },
  'packages.summary.kept': { de: '{count} behalten', en: '{count} kept' },
  'packages.summary.conflicts.one': { de: '{count} Konflikt', en: '{count} conflict' },
  'packages.summary.conflicts.other': { de: '{count} Konflikte', en: '{count} conflicts' },
  'packages.line.new': { de: 'Neu: {label}', en: 'New: {label}' },
  'packages.line.changed': { de: 'Geändert: {label}', en: 'Changed: {label}' },
  'packages.line.removed': { de: 'Entfernt: {label}', en: 'Removed: {label}' },
  'packages.line.restored': { de: 'Wiederhergestellt: {label}', en: 'Restored: {label}' },
  'packages.line.conflict': {
    de: 'Konflikt (lokal): {label} — Standard: lokale Änderung behalten',
    en: 'Conflict (local): {label} — default: keep local change',
  },
  'packages.line.keptLocal': { de: 'Lokal behalten: {label}', en: 'Kept locally: {label}' },
  'packages.line.keptShared': {
    de: 'Von anderen Paketen genutzt, behalten: {label}',
    en: 'Used by other packages, kept: {label}',
  },
  'packages.diff.emptyBetween': {
    de: 'Keine inhaltlichen Änderungen zwischen v{from} und v{to} – nur Version/Metadaten.',
    en: 'No content changes between v{from} and v{to} – version/metadata only.',
  },
  'packages.diff.empty': {
    de: 'Keine inhaltlichen Änderungen — bereits auf Registry-Stand.',
    en: 'No content changes — already at registry state.',
  },
  'packages.diff.chars': { de: '({a}/{b} Zeichen)', en: '({a}/{b} chars)' },
  'packages.diff.old': { de: 'alt:  ', en: 'old:  ' },
  'packages.diff.new': { de: 'neu:  ', en: 'new:  ' },
  'packages.diff.showDeviations': {
    de: 'Abweichungen anzeigen ({count})',
    en: 'Show deviations ({count})',
  },
  'packages.diff.noDangerNotes': {
    de: 'Gefahrenhinweise nicht ladbar (Registry nicht erreichbar) — Aktion derzeit nicht möglich.',
    en: 'Danger notes could not be loaded (registry unreachable) — action currently not possible.',
  },
  'packages.diff.loadingPreview': { de: 'Lade Vorschau …', en: 'Loading preview …' },
  'packages.diff.updateHeading': { de: 'Update', en: 'Update' },
  'packages.diff.updateTo': { de: 'Update auf v{target}', en: 'Update to v{target}' },
  'packages.diff.reinstall': { de: 'Neu installieren', en: 'Reinstall' },
  'packages.diff.templateUpdateTo': {
    de: 'Vorlagen-Update auf v{target} — Vorschau',
    en: 'Template update to v{target} — preview',
  },
  'packages.diff.updatePreviewHeading': {
    de: 'Update auf v{target} — Vorschau',
    en: 'Update to v{target} — preview',
  },
  'packages.diff.reinstallPreviewHeading': {
    de: 'Neu installieren — Vorschau',
    en: 'Reinstall — preview',
  },
  'packages.diff.changes': { de: 'Änderungen', en: 'Changes' },
  'packages.diff.templateUpdateHint': {
    de: 'Vorlage aktualisieren ändert nur die Vorlage. Bestehende Fähigkeiten bleiben unverändert; die neue Vorlage wirkt erst bei neu angelegten Fähigkeiten.',
    en: 'Updating the template changes only the template. Existing capabilities remain unchanged; the new template only takes effect for newly created capabilities.',
  },
  'packages.diff.newDanger.one': {
    de: '{count} neue Gefahr gegenüber der installierten Version',
    en: '{count} new danger compared to the installed version',
  },
  'packages.diff.newDanger.other': {
    de: '{count} neue Gefahren gegenüber der installierten Version',
    en: '{count} new dangers compared to the installed version',
  },
  'packages.diff.runsCommands': {
    de: 'Dieses Paket führt Befehle im Container aus',
    en: 'This package runs commands in the container',
  },
  'packages.diff.ackUpdate': {
    de: 'Ich habe die Gefahrenhinweise gelesen und bestätige die Aktualisierung ausdrücklich.',
    en: 'I have read the danger notes and explicitly confirm the update.',
  },
  'packages.diff.ackReinstall': {
    de: 'Ich habe die Gefahrenhinweise gelesen und bestätige die Neuinstallation ausdrücklich.',
    en: 'I have read the danger notes and explicitly confirm the reinstallation.',
  },
  'packages.diff.updateTemplateGo': {
    de: 'Vorlage auf v{target} aktualisieren',
    en: 'Update template to v{target}',
  },
  'packages.diff.updateGo': {
    de: 'Update auf v{target} ausführen',
    en: 'Run update to v{target}',
  },
  'packages.diff.busyUpdate': { de: 'Wird aktualisiert …', en: 'Updating …' },
  'packages.diff.busyReinstall': { de: 'Wird neu installiert …', en: 'Reinstalling …' },
  'packages.diff.runningUpdate': { de: 'Update läuft …', en: 'Update running …' },
  'packages.diff.runningReinstall': {
    de: 'Neuinstallation läuft …',
    en: 'Reinstallation running …',
  },

  // ---- Regeln / Arbeitsweise / Nachfrage ----
  'packages.rules.mode.deterministic': { de: 'Deterministisch', en: 'Deterministic' },
  'packages.rules.mode.hybrid': { de: 'Hybrid', en: 'Hybrid' },
  'packages.rules.mode.llm': { de: 'KI (LLM)', en: 'AI (LLM)' },
  'packages.rules.modeDesc.deterministic': {
    de: 'Ohne KI: Die fest hinterlegte Funktion bzw. Rohdaten liefern die Antwort direkt – keine LLM-Kosten.',
    en: 'No AI: the fixed function or raw data provides the answer directly – no LLM costs.',
  },
  'packages.rules.modeDesc.hybrid': {
    de: 'Die Vorlage holt die Daten, die KI formuliert daraus die Antwort – genau ein LLM-Aufruf ohne Werkzeuge.',
    en: 'The template fetches the data, the AI phrases the answer – exactly one LLM call without tools.',
  },
  'packages.rules.modeDesc.llm': {
    de: 'Die KI entscheidet selbst und ruft freigegebene Funktionen als Werkzeuge auf – ein bis mehrere LLM-Aufrufe.',
    en: 'The AI decides itself and calls approved functions as tools – one or more LLM calls.',
  },
  'packages.rules.modeScopeNote': {
    de: 'Die Wahl steuert den erzeugten Vorgang bei Auslöser-Treffer. Freie oder kombinierte Fragen beantwortet weiterhin der allgemeine Assistent über seine Tool-Allowlist.',
    en: 'The choice controls the generated action when a trigger matches. Free-form or combined questions are still answered by the general assistant via its tool allowlist.',
  },
  'packages.rules.modePreview.deterministic': { de: 'deterministisch', en: 'deterministic' },
  'packages.rules.modePreview.hybrid': { de: 'hybrid', en: 'hybrid' },
  'packages.rules.modePreview.llm': { de: 'KI', en: 'AI' },
  'packages.rules.followUp.inherit': { de: 'Standard (global)', en: 'Default (global)' },
  'packages.rules.followUp.llm': { de: 'Modell entscheidet', en: 'Model decides' },
  'packages.rules.followUpHelp': {
    de: 'Ob SmartPilot nach dieser Antwort nachfragt. „Standard (global)“ nutzt die Einstellung in den Basiseinstellungen; „Ja“ hält immer offen, „Nein“ nie, „Modell entscheidet“ öffnet bei der Rückfrage des Modells oder bei einem Weiter-Wort.',
    en: 'Whether SmartPilot asks a follow-up after this answer. “Default (global)” uses the setting in the basic settings; “Yes” always keeps it open, “No” never, “Model decides” opens on the model’s follow-up question or on a continue word.',
  },
  'packages.rules.followUpKeywordsHelp': {
    de: 'Komma-getrennte Weiter-Wörter (z. B. liste, noch mehr, weitere). Enthält die gestellte Frage eines davon, bleibt die Session im Modus „Modell entscheidet“ offen. Leer = die globalen Session-Keywords aus den Erweiterten Einstellungen gelten als Fallback.',
    en: 'Comma-separated continue words (e.g. list, more, further). If the question asked contains one of them, the session stays open in “Model decides” mode. Empty = the global session keywords from the advanced settings apply as fallback.',
  },
  'packages.rules.modesHelp': {
    de: 'Arbeitsweise für den erzeugten Vorgang bei Auslöser-Treffer. Deterministisch: Die feste Funktion bzw. Rohdaten liefern die Antwort direkt – ohne KI und ohne LLM-Kosten. Hybrid: Die Vorlage holt die Daten, die KI formuliert daraus die Antwort – genau ein LLM-Aufruf ohne Werkzeuge. KI (LLM): Die KI entscheidet selbst und ruft freigegebene Funktionen als Werkzeuge auf – ein bis mehrere LLM-Aufrufe. Freie oder kombinierte Fragen beantwortet weiterhin der allgemeine Assistent über seine Tool-Allowlist. Nur von der Vorlage erlaubte Arbeitsweisen sind wählbar.',
    en: 'Mode of operation for the generated action when a trigger matches. Deterministic: the fixed function or raw data provides the answer directly – no AI and no LLM costs. Hybrid: the template fetches the data, the AI phrases the answer – exactly one LLM call without tools. AI (LLM): the AI decides itself and calls approved functions as tools – one or more LLM calls. Free-form or combined questions are still answered by the general assistant via its tool allowlist. Only modes allowed by the template can be selected.',
  },
  'packages.rules.modeFixedStatus': {
    de: 'Feste Arbeitsweise: {mode} – {reason}',
    en: 'Fixed mode of operation: {mode} – {reason}',
  },
  'packages.rules.fixedReason.portainer': {
    de: 'Mehrere Werkzeuge und Container-Details brauchen die Endpoint- bzw. Container-ID; die KI wählt sie über die freigegebenen Werkzeuge.',
    en: 'Several tools and container details need the endpoint or container ID; the AI selects them via the approved tools.',
  },
  'packages.rules.fixedReason.aufgabenliste': {
    de: 'Listen und Aktionen laufen über die Home-Assistant-Werkzeuge.',
    en: 'Lists and actions run via the Home Assistant tools.',
  },
  'packages.rules.fixedReason.beispielLlm': {
    de: 'Reiner Sprachvorgang ohne Funktion und ohne Werkzeuge.',
    en: 'Pure language action without a function and without tools.',
  },
  'packages.rules.fixedReason.generic': {
    de: 'Die Vorlage sieht diese Arbeitsweise fest vor.',
    en: 'The template fixes this mode of operation.',
  },
  'packages.rules.legacyFixedMode': {
    de: 'Fest: {mode} (durch gespeicherten Vorlagenstand vorgegeben)',
    en: 'Fixed: {mode} (preset by the stored template version)',
  },
  'packages.rules.legacyMixedModes': {
    de: 'Mehrere fest verdrahtete Vorgänge mit eigenen Arbeitsweisen; zum gemeinsamen Umschalten aus aktualisierter Vorlage neu anlegen.',
    en: 'Several hard-wired actions with different modes; create anew from the updated template to switch them together.',
  },
  'packages.rules.legacyFunctionsOnly': {
    de: 'Funktion für den Assistenten, kein eigener Vorgang; für Umschaltung neu anlegen.',
    en: 'Function for the assistant, no action of its own; create anew to switch.',
  },
  'packages.rules.legacyNoSnapshot': {
    de: 'Arbeitsweise je Vorgang im Expertenmenü.',
    en: 'Mode per action in the expert menu.',
  },
  'packages.rules.shellLlmWarning': {
    de: '⚠️ KI-Arbeitsweise mit Shell: Die KI entscheidet, ob der fest hinterlegte Shell-Befehl ausgeführt wird; Ausgabe und Anfrage gehen an den KI-Anbieter; nach einer etwaigen Rückfrage erfolgt keine weitere Einzelbestätigung.',
    en: '⚠️ AI mode with shell: the AI decides whether the fixed shell command is executed; output and request are sent to the AI provider; after any confirmation there is no further single confirmation.',
  },
  'packages.rules.write.label': { de: 'Darf auch schalten', en: 'May also switch' },
  'packages.rules.write.help': {
    de: 'Aus = nur lesen. Ein = darf Geräte schalten und etwas ändern.',
    en: 'Off = read only. On = may switch devices and change things.',
  },
  'packages.rules.confirm.label': { de: 'Vorher nachfragen', en: 'Ask before running' },
  'packages.rules.confirm.help': {
    de: 'Bei Vorlagen mit mode_from_rules-Aktion steuert diese Einstellung, ob der erzeugte Vorgang vor der Ausführung nachfragt (bei erkanntem Auslöser). Freie Fragen des Assistenten fragen nicht nach. Vorlagen-Beispiele setzen die Rückfrage aus (confirm:false), eigene Befehle erben die Vorgabe der Vorlage (standardmäßig an).',
    en: 'For templates with a mode_from_rules action, this setting controls whether the generated action asks before execution (when a trigger is recognised). Free questions to the assistant do not ask. Template examples disable the follow-up (confirm:false), own commands inherit the template default (on by default).',
  },
  'packages.rules.ssml.label': { de: 'Sprachausgabe mit Betonung', en: 'Speech output with emphasis' },
  'packages.rules.ssml.help': {
    de: 'Antworten dürfen mit Sprechpausen und Betonung gestaltet werden.',
    en: 'Answers may be shaped with speech pauses and emphasis.',
  },
  'packages.rules.askWhenUnsure.label': { de: 'Bei Unsicherheit nachfragen', en: 'Ask when unsure' },
  'packages.rules.askWhenUnsure.help': {
    de: 'Wenn etwas unklar ist, fragt SmartPilot lieber nach, statt zu raten.',
    en: 'When something is unclear, SmartPilot prefers to ask instead of guessing.',
  },
  'packages.rules.index.label': { de: 'Geräteliste benutzen', en: 'Use device list' },
  'packages.rules.index.help': {
    de: 'Darf die lokale Geräteliste zum Suchen von Geräten nutzen.',
    en: 'May use the local device list to find devices.',
  },
  'packages.rules.internet.label': { de: 'Internet benutzen', en: 'Use internet' },
  'packages.rules.internet.help': {
    de: 'Darf Daten aus dem Internet abrufen.',
    en: 'May fetch data from the internet.',
  },
  'packages.rules.shell.label': { de: 'Kommando/Shell erlauben', en: 'Allow command/shell' },
  'packages.rules.shell.help': {
    de: 'Nur die von der Vorlage erlaubten Befehle; Einschalten nur mit Bestätigung.',
    en: 'Only the commands allowed by the template; enable only with confirmation.',
  },
  'packages.rules.readOnly': { de: 'Nur lesen', en: 'Read only' },
  'packages.rules.lockedByTemplate': {
    de: 'Die Vorlage erlaubt das nicht.',
    en: 'The template does not allow this.',
  },
  'packages.rules.modeNotAllowed': {
    de: 'Von der Vorlage nicht erlaubt',
    en: 'Not allowed by the template',
  },
  'packages.rules.modeSnapshotNotAllowed': {
    de: 'Durch gespeicherten Vorlagenstand nicht freigegeben, ggf. neu anlegen',
    en: 'Not enabled by the stored template version, create anew if needed',
  },
  'packages.rules.summary.confirm': {
    de: 'Vorher nachfragen: {label}',
    en: 'Ask before running: {label}',
  },
  'packages.rules.summary.ssml': {
    de: 'Sprachausgabe mit Betonung: {label}',
    en: 'Speech output with emphasis: {label}',
  },
  'packages.rules.summary.modes': { de: 'Arbeitsweise: {modes}', en: 'Mode: {modes}' },
  'packages.rules.summary.followUp': {
    de: 'Nachfrage offen halten: {label}',
    en: 'Keep follow-up open: {label}',
  },
  'packages.rules.summary.keywords': { de: 'Weiter-Wörter: {words}', en: 'Follow-up words: {words}' },
  'packages.rules.summary.usesDevices': {
    de: 'Nutzt Geräteliste (Angabe der Vorlage)',
    en: 'Uses device list (from template)',
  },
  'packages.rules.summary.usesInternet': {
    de: 'Nutzt Internet (Angabe der Vorlage)',
    en: 'Uses internet (from template)',
  },
  'packages.rules.selectAtLeastOne': {
    de: 'Bitte mindestens eine Arbeitsweise wählen.',
    en: 'Please choose at least one mode.',
  },
  'packages.rules.selectAllowed': {
    de: 'Bitte eine von der Vorlage erlaubte Arbeitsweise wählen.',
    en: 'Please choose a mode allowed by the template.',
  },
  'packages.rules.templateHeading': {
    de: 'Regeln der Vorlage (Vorgabe)',
    en: 'Template rules (default)',
  },

  // ---- Experten-Aktionseditor (Modus-Synchronisation) ----
  'packages.action.rulesSynced': {
    de: 'Gespeichert; die Arbeitsweise der Fähigkeit wurde übernommen.',
    en: 'Saved; the capability’s mode of operation was updated as well.',
  },
  'packages.action.modeNotAllowedByRules': {
    de: 'Diese Arbeitsweise ist für den Vorgang nicht erlaubt. Erlaubt: {allowed}.',
    en: 'This mode is not allowed for the action. Allowed: {allowed}.',
  },
  'packages.action.modeNotAllowedNoList': {
    de: 'Diese Arbeitsweise ist von den Regeln der Fähigkeit nicht erlaubt.',
    en: 'This mode is not allowed by the capability rules.',
  },
  'packages.action.rulesModeHelp': {
    de: 'Bei einem Vorgang mit mode_from_rules schaltet ein Moduswechsel hier auch die Arbeitsweise der Fähigkeit um. Lokal geänderte Vorgänge werden beim Moduswechsel auf der Fähigkeitskarte für Modus, Prompt und Tools nachgezogen.',
    en: 'For an action with mode_from_rules, changing the mode here also switches the capability’s mode of operation. Locally modified actions are updated for mode, prompt and tools when the mode is switched on the capability card.',
  },

  // ---- Faehigkeiten-Kacheln / Namenspruefung / Vorschau ----
  'packages.cap.templateNone': { de: 'ohne Vorlage', en: 'no template' },
  'packages.cap.hintTemplateMissing': {
    de: 'Vorlage ist nicht mehr installiert — die Fähigkeit bleibt nutzbar.',
    en: 'Template is no longer installed — the capability remains usable.',
  },
  'packages.cap.hintTemplateNewer': {
    de: 'Die Vorlage ist neuer als diese Fähigkeit — die Fähigkeit bleibt unverändert.',
    en: 'The template is newer than this capability — the capability remains unchanged.',
  },
  'packages.cap.active': { de: 'Aktiv', en: 'Active' },
  'packages.cap.disabled': { de: 'Deaktiviert', en: 'Disabled' },
  'packages.cap.attention': { de: 'bitte prüfen', en: 'please check' },
  'packages.cap.templateNewer': { de: 'Vorlage ist neuer', en: 'Template is newer' },
  'packages.cap.templateMissing': { de: 'Vorlage fehlt', en: 'Template missing' },
  'packages.similar.scored': {
    de: '{kind} {value} ist sehr ähnlich wie {existing} {other} (Ähnlichkeit {score})',
    en: '{kind} {value} is very similar to {existing} {other} (similarity {score})',
  },
  'packages.similar.taken': {
    de: '{kind} {value} ist schon vergeben ({existing} {other})',
    en: '{kind} {value} is already taken ({existing} {other})',
  },
  'packages.quote': { de: '„{value}“', en: '“{value}”' },
  'packages.preview.function': { de: 'Funktion {name}', en: 'Function {name}' },
  'packages.preview.action': {
    de: 'Vorgang {name} (Modus: {mode})',
    en: 'Action {name} (mode: {mode})',
  },
  'packages.preview.actionTriggers': { de: ' — Auslöser: {triggers}', en: ' — triggers: {triggers}' },
  'packages.preview.connection': {
    de: 'Verbindung {name}: {url}{lan}',
    en: 'Connection {name}: {url}{lan}',
  },
  'packages.preview.connectionNoUrl': { de: 'Verbindung {name}', en: 'Connection {name}' },
  'packages.preview.index': { de: 'Nachschlageliste {name}', en: 'Lookup list {name}' },
  'packages.preview.rules': { de: 'Regeln: {rules}', en: 'Rules: {rules}' },
  'packages.preview.lan': { de: ' · LAN', en: ' · LAN' },

  // ---- Dialoge (Paketliste) ----
  'packages.list.emptyInstalledFiltered': {
    de: 'Keine installierten Pakete oder Vorlagen für Suche/Filter.',
    en: 'No installed packages or templates for search/filter.',
  },
  'packages.list.emptyInstalled': {
    de: 'Noch keine Pakete oder Vorlagen installiert.',
    en: 'No packages or templates installed yet.',
  },
  'packages.list.emptyAvailableRegistryError': {
    de: 'Registry nicht erreichbar — „Registry prüfen“ versucht es erneut.',
    en: 'Registry unreachable — “Check registry” tries again.',
  },
  'packages.list.emptyAvailableFiltered': {
    de: 'Keine verfügbaren Pakete oder Vorlagen für Suche/Filter.',
    en: 'No available packages or templates for search/filter.',
  },
  'packages.list.emptyAvailable': {
    de: 'Keine Pakete oder Vorlagen in der Registry.',
    en: 'No packages or templates in the registry.',
  },
  'packages.list.noElements': { de: 'Keine Elemente.', en: 'No elements.' },
  'packages.registry.updatesFilter': { de: 'Updates ({count})', en: 'Updates ({count})' },
  'packages.registry.check': { de: 'Registry prüfen', en: 'Check registry' },
  'packages.registry.checking': { de: 'Prüfe …', en: 'Checking …' },
  'packages.registry.querying': { de: 'Registry wird abgefragt …', en: 'Querying registry …' },
  'packages.registry.checkedUpdates.one': {
    de: 'Registry geprüft: {count} Update verfügbar.',
    en: 'Registry checked: {count} update available.',
  },
  'packages.registry.checkedUpdates.other': {
    de: 'Registry geprüft: {count} Updates verfügbar.',
    en: 'Registry checked: {count} updates available.',
  },
  'packages.registry.checkedCurrent': {
    de: 'Registry geprüft: alles aktuell.',
    en: 'Registry checked: everything up to date.',
  },
  'packages.registry.checkFailed': {
    de: 'Registry prüfen fehlgeschlagen: {error}',
    en: 'Registry check failed: {error}',
  },
  'packages.registry.unknownError': { de: 'unbekannter Fehler', en: 'unknown error' },
  'packages.registry.unreachableStatus': {
    de: 'Registry nicht erreichbar: {error} — Update-Status unbekannt.',
    en: 'Registry unreachable: {error} — update status unknown.',
  },

  'packages.field.command': { de: 'Kommando', en: 'Command' },
  'packages.field.args': { de: 'Argumente', en: 'Arguments' },
  'packages.field.env': { de: 'Umgebungsvariablen', en: 'Environment variables' },
  'packages.field.npm_spec': { de: 'Paket (npm)', en: 'Package (npm)' },
  'packages.field.url': { de: 'URL', en: 'URL' },
  'packages.field.auth_token': { de: 'Token', en: 'Token' },
  'packages.field.transport': { de: 'Transport', en: 'Transport' },
  'packages.field.inventory_prompt': { de: 'Inventory-Prompt', en: 'Inventory prompt' },
  'packages.field.side_effect': { de: 'Wirkung auf Index', en: 'Effect on index' },
  'packages.field.enabled': { de: 'Aktiv', en: 'Active' },
  'packages.field.name': { de: 'Name', en: 'Name' },
  'packages.field.description': { de: 'Beschreibung', en: 'Description' },
  'packages.field.template': { de: 'Vorlage/Template', en: 'Template' },
  'packages.field.parameters': { de: 'Parameter', en: 'Parameters' },
  'packages.field.budget': { de: 'Budget', en: 'Budget' },
  'packages.field.mode': { de: 'Modus', en: 'Mode' },
  'packages.field.trigger_phrases': { de: 'Trigger-Phrasen', en: 'Trigger phrases' },
  'packages.field.fuzzy_threshold': { de: 'Fuzzy-Schwelle', en: 'Fuzzy threshold' },
  'packages.field.system_prompt': { de: 'System-Prompt', en: 'System prompt' },
  'packages.field.function_ref': { de: 'Funktion', en: 'Function' },
  'packages.field.function_args': { de: 'Funktions-Args', en: 'Function args' },
  'packages.field.tools': { de: 'Tools', en: 'Tools' },
  'packages.value.empty': { de: '(leer)', en: '(empty)' },

  'packages.meta.author': { de: 'Autor: {value}', en: 'Author: {value}' },
  'packages.meta.license': { de: 'Lizenz: {value}', en: 'License: {value}' },
  'packages.meta.language': { de: 'Sprache: {value}', en: 'Language: {value}' },
  'packages.meta.minGateway': { de: 'min. Gateway {value}', en: 'min. gateway {value}' },
  'packages.docs.changelog': { de: 'Changelog', en: 'Changelog' },
  'packages.docs.setup': { de: 'Einrichtung Gegenseite', en: 'Counterpart setup' },
  'packages.link.readme': { de: 'Installations-Doku', en: 'Installation docs' },

  'packages.dialog.loadingDetails': { de: 'Lade Paketdetails …', en: 'Loading package details …' },
  'packages.dialog.warnPrefix': { de: '⚠️ Hinweis:', en: '⚠️ Note:' },
  'packages.dialog.dangerConfirm': {
    de: '⚠️ Gefährliche Aktion — Bestätigung erforderlich:',
    en: '⚠️ Dangerous action — confirmation required:',
  },
  'packages.dialog.securityShort.template': {
    de: 'enthält shell()-Bausteine — Shell-Befehle im Gateway-Container, sicherheitskritisch',
    en: 'contains shell() blocks — shell commands in the gateway container, security-critical',
  },
  'packages.dialog.securityShort.driver': {
    de: '⚠️ führt Befehle im Container aus (Bestätigung nötig)',
    en: '⚠️ runs commands in the container (confirmation required)',
  },
  'packages.dialog.securityShort.info': {
    de: 'ruft externe Dienste auf (Info)',
    en: 'calls external services (info)',
  },
  'packages.dialog.securityShort.readonly': {
    de: 'nur lesend / unkritisch',
    en: 'read-only / uncritical',
  },
  'packages.dialog.collisionsHeading': { de: 'Lokal bereits vorhanden', en: 'Already present locally' },
  'packages.dialog.collisionsHelp': {
    de: 'Diese Namen existieren lokal und gehören nicht zu diesem Paket. Standard: die lokale Version behalten; „Paket-Version übernehmen“ überschreibt sie.',
    en: 'These names exist locally and do not belong to this package. Default: keep the local version; “Take package version” overwrites them.',
  },
  'packages.dialog.decisionAria': { de: 'Entscheidung für {name}', en: 'Decision for {name}' },
  'packages.dialog.keepLocalVersion': { de: 'Lokale Version behalten', en: 'Keep local version' },
  'packages.dialog.takePackageVersion': { de: 'Paket-Version übernehmen', en: 'Take package version' },
  'packages.dialog.keepLocalChange': { de: 'Lokale Änderung behalten', en: 'Keep local change' },
  'packages.dialog.localChangesHeading': {
    de: 'Lokale Änderungen erkannt',
    en: 'Local changes detected',
  },
  'packages.dialog.localChangesHelp': {
    de: 'Standard: deine lokale Version behalten. Wähle „Paket-Version übernehmen“, um sie durch das Paket zu ersetzen.',
    en: 'Default: keep your local version. Choose “Take package version” to replace it with the package.',
  },
  'packages.dialog.requires': { de: 'Benötigt:', en: 'Required:' },
  'packages.dialog.security': { de: 'Sicherheit: {text}', en: 'Security: {text}' },
  'packages.dialog.contains': { de: 'Enthält', en: 'Contains' },
  'packages.dialog.parameters': { de: 'Parameter', en: 'Parameters' },
  'packages.dialog.noParams': {
    de: 'Dieses Paket hat keine konfigurierbaren Parameter.',
    en: 'This package has no configurable parameters.',
  },
  'packages.dialog.installAck': {
    de: 'Ich habe die Gefahrenhinweise gelesen und bestätige die Installation ausdrücklich.',
    en: 'I have read the danger notes and explicitly confirm the installation.',
  },
  'packages.dialog.install': { de: 'Installieren', en: 'Install' },
  'packages.dialog.testTitle': {
    de: 'MCP-Verbindung des Pakets prüfen',
    en: 'Check the package’s MCP connection',
  },
  'packages.dialog.test': { de: 'Testen', en: 'Test' },
  'packages.dialog.noServerHint': {
    de: 'Kein MCP-Server im Paket — Funktionen im Tab „Funktionen“ (Vorschau), Vorgänge im „Monitor“ prüfen.',
    en: 'No MCP server in the package — check functions in the “Functions” tab (preview), actions in the “Monitor”.',
  },
  'packages.dialog.createCapability': { de: 'Fähigkeit erstellen', en: 'Create capability' },
  'packages.dialog.expert': { de: 'Experten-Sicht', en: 'Expert view' },
  'packages.dialog.disable': { de: 'Deaktivieren', en: 'Disable' },
  'packages.dialog.enable': { de: 'Aktivieren', en: 'Enable' },
  'packages.dialog.remove': { de: 'Entfernen', en: 'Remove' },
  'packages.dialog.updateTemplate': { de: 'Vorlage aktualisieren', en: 'Update template' },
  'packages.dialog.loadingUpdatePreview': {
    de: 'Lade Update-Vorschau …',
    en: 'Loading update preview …',
  },
  'packages.dialog.installedAt': { de: ' · installiert {date}', en: ' · installed {date}' },
  'packages.dialog.registry': { de: 'Registry: {name}', en: 'Registry: {name}' },

  'packages.toggle.reactivateConfirm': {
    de: 'Paket "{id}" wieder aktivieren?',
    en: 'Re-enable package "{id}"?',
  },
  'packages.toggle.loadingDeps': { de: 'Lade Abhängigkeiten …', en: 'Loading dependencies …' },
  'packages.toggle.depsLoadError': {
    de: 'Abhängigkeiten nicht ladbar: {message}',
    en: 'Dependencies could not be loaded: {message}',
  },
  'packages.toggle.disableTemplate': { de: 'Vorlage deaktivieren', en: 'Disable template' },
  'packages.toggle.disablePackage': { de: 'Paket deaktivieren', en: 'Disable package' },
  'packages.toggle.disableHelpTemplate': {
    de: 'Deaktivieren ist weich: Die Vorlage bleibt installiert und lässt sich mit einem Klick wieder aktivieren. Bestehende Fähigkeiten bleiben nutzbar, weil sie ihren gespeicherten Stand verwenden.',
    en: 'Disabling is soft: the template remains installed and can be re-enabled with one click. Existing capabilities remain usable because they use their saved state.',
  },
  'packages.toggle.disableHelpPackage': {
    de: 'Deaktivieren ist weich: Die Konfiguration bleibt erhalten und lässt sich mit einem Klick wieder aktivieren. Solange das Paket deaktiviert ist, stehen seine Tools, Funktionen, Vorgänge und Indizes dem Agenten nicht zur Verfügung; ein deaktivierter Trigger fällt gegebenenfalls an den Agenten durch. Entfernen löscht die Konfiguration dagegen endgültig (Backup-Rückweg).',
    en: 'Disabling is soft: the configuration is kept and can be re-enabled with one click. While the package is disabled, its tools, functions, actions and indexes are not available to the agent; a disabled trigger may fall through to the agent. Removing, by contrast, deletes the configuration permanently (backup restore path).',
  },
  'packages.toggle.ack': {
    de: 'Ich habe die Hinweise gelesen und will das Paket deaktivieren.',
    en: 'I have read the notes and want to disable the package.',
  },
  'packages.toggle.confirm': { de: 'Deaktivieren bestätigen', en: 'Confirm disable' },
  'packages.toggle.disabledAlert': {
    de: 'Paket "{id}" deaktiviert. Die Konfiguration bleibt erhalten; jederzeit wieder aktivierbar.',
    en: 'Package "{id}" disabled. The configuration is kept; it can be re-enabled at any time.',
  },

  'packages.remove.loadingEffects': { de: 'Lade Auswirkungen …', en: 'Loading effects …' },
  'packages.remove.effectsLoadError': {
    de: 'Auswirkungen nicht ladbar: {message}',
    en: 'Effects could not be loaded: {message}',
  },
  'packages.remove.templateHeading': { de: 'Vorlage entfernen', en: 'Remove template' },
  'packages.remove.packageHeading': { de: 'Paket entfernen', en: 'Remove package' },
  'packages.remove.help': {
    de: 'Entfernen ist endgültig (Rückweg: Sicherung). Nur unveränderte Elemente werden gelöscht; lokal geänderte Elemente bleiben erhalten und werden danach gemeldet.',
    en: 'Removing is permanent (way back: backup). Only unchanged elements are deleted; locally modified elements are kept and reported afterwards.',
  },
  'packages.remove.helpTemplateSuffix': {
    de: ' Bestehende Fähigkeiten bleiben nutzbar, weil sie ihren gespeicherten Stand verwenden.',
    en: ' Existing capabilities remain usable because they use their saved state.',
  },
  'packages.remove.ackTemplate': {
    de: 'Ich habe die Hinweise gelesen und will die Vorlage wirklich entfernen.',
    en: 'I have read the notes and really want to remove the template.',
  },
  'packages.remove.ackPackage': {
    de: 'Ich habe die Hinweise gelesen und will das Paket wirklich entfernen.',
    en: 'I have read the notes and really want to remove the package.',
  },
  'packages.remove.confirm': { de: 'Entfernen bestätigen', en: 'Confirm remove' },
  'packages.remove.removed': { de: 'Entfernt: {items}', en: 'Removed: {items}' },
  'packages.remove.kept': {
    de: 'Behalten (lokal geändert): {items}',
    en: 'Kept (locally modified): {items}',
  },
  'packages.remove.done': { de: 'Entfernt.', en: 'Removed.' },

  'packages.backup.failed': {
    de: 'Sicherung fehlgeschlagen (HTTP {status})',
    en: 'Backup failed (HTTP {status})',
  },
  'packages.backup.chooseFile': {
    de: 'Bitte Sicherungsdatei wählen.',
    en: 'Please choose a backup file.',
  },
  'packages.backup.invalidJson': { de: 'Keine gültige JSON-Datei.', en: 'Not a valid JSON file.' },
  'packages.backup.confirmReplace': {
    de: 'Achtung: Die aktuelle Konfiguration (Settings, Prompts, Server, Funktionen, Vorgänge, Paket-Provenienz) wird KOMPLETT ersetzt. Fortfahren?',
    en: 'Warning: the current configuration (settings, prompts, servers, functions, actions, package provenance) will be COMPLETELY replaced. Continue?',
  },
  'packages.backup.restored': { de: 'Rücksicherung abgeschlossen.', en: 'Restore completed.' },
};
