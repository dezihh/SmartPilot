// Texte fuer die Faehigkeiten-UI (AP8) sowie die zentralen Assist-Feldlabels.
export const CAPABILITIES_MESSAGES = {
  'assist.field.title': { de: 'Titel', en: 'Title' },
  'assist.field.description': { de: 'Beschreibung', en: 'Description' },
  'assist.field.command': { de: 'Shell-Befehl', en: 'Shell command' },
  'assist.field.triggers': { de: 'Auslöser', en: 'Triggers' },
  'assist.field.latitude': { de: 'Breitengrad (Standort)', en: 'Latitude (location)' },
  'assist.field.longitude': { de: 'Längengrad (Standort)', en: 'Longitude (location)' },
  'assist.field.timezone': { de: 'Zeitzone', en: 'Time zone' },
  'assist.field.attribution': { de: 'Quellenangabe', en: 'Attribution' },

  'capabilities.tile.template': { de: 'Vorlage: {title}', en: 'Template: {title}' },
  'capabilities.tile.followUp': { de: 'Nachfrage: {label}', en: 'Follow-up: {label}' },
  'capabilities.loadError': {
    de: 'Fähigkeiten nicht ladbar: {message}',
    en: 'Capabilities could not be loaded: {message}',
  },
  'capabilities.empty': {
    de: 'Noch keine Fähigkeiten angelegt. Eine Fähigkeit entsteht aus einer Vorlage — lade eine Vorlage auf der Seite „Paketmanagement“ und erstelle hier daraus eine Fähigkeit.',
    en: 'No capabilities created yet. A capability is created from a template — load a template on the “Package management” page and create a capability from it here.',
  },
  'capabilities.emptyNoTemplate': {
    de: ' Es ist noch keine Vorlage installiert.',
    en: ' No template is installed yet.',
  },
  'capabilities.searchEmpty': {
    de: 'Keine Fähigkeiten für die Suche gefunden.',
    en: 'No capabilities found for this search.',
  },

  'capabilities.rules.intro': {
    de: 'Die Vorlage legt fest, was erlaubt ist und welche Einstellung voreingestellt ist. Schutzregeln kannst du nur enger einschränken; wo die Vorlage Arbeitsweisen zur Auswahl stellt, ist „Deterministisch“ immer aktiv und weitere von der Vorlage erlaubte Arbeitsweisen kannst du zusätzlich anhaken; „Vorher nachfragen“ und die Nachfrage-Einstellung sind frei wählbar. Bei Vorlagen mit mode_from_rules-Aktion steuert die Arbeitsweise den erzeugten Vorgang (deterministisch oder hybrid) und „Vorher nachfragen“ die Rückfrage bei erkanntem Auslöser; freie Fragen des Assistenten fragen nicht nach. Bei Vorlagen ohne mode_from_rules-Aktion bleibt die Arbeitsweise ein zulässiger Rahmen und die Vorlage legt den Modus je Vorgang fest; die übrigen Regelschalter (z. B. „Darf auch schalten“, Betonung) bleiben Metadaten. Kommando/Shell ist kein Schalter in dieser Liste; erlaubt die Vorlage Shell, bestätigst du das Risiko unten mit dem Haken.',
    en: 'The template defines what is allowed and which setting is preset. You can only tighten protection rules; where the template offers modes to choose from, “Deterministic” is always active and you can additionally tick other modes allowed by the template; “Ask before running” and the follow-up setting can be chosen freely. For templates with a mode_from_rules action, the mode controls the generated action (deterministic or hybrid) and “Ask before running” controls the confirmation for a recognised trigger; free-form questions to the assistant do not ask for confirmation. For templates without a mode_from_rules action, the mode remains an allowed frame and the template sets the mode per action; the remaining rule switches (e.g. “May also switch”, emphasis) remain metadata. Command/shell is not a switch in this list; if the template allows shell, you confirm the risk below with the checkbox.',
  },
  'capabilities.rules.locked': { de: ' (gesperrt: {reason})', en: ' (locked: {reason})' },
  'capabilities.rules.shellWarning': {
    de: '⚠️ Kommando/Shell ist eingeschaltet: SmartPilot darf die von der Vorlage erlaubten Befehle im Container ausführen — das kann Daten verändern. Einschalten nur mit Bestätigung.',
    en: '⚠️ Command/shell is enabled: SmartPilot may run the commands allowed by the template in the container — this can change data. Enable only with confirmation.',
  },
  'capabilities.rules.shellAck': {
    de: 'Ich habe das Risiko verstanden und erlaube Kommando/Shell.',
    en: 'I understand the risk and allow command/shell.',
  },
  'capabilities.rules.modeHeading': { de: 'Arbeitsweise', en: 'Mode' },
  'capabilities.rules.modeHelpAria': { de: 'Hilfe zu Arbeitsweise', en: 'Help on mode' },
  'capabilities.rules.followUpHeading': { de: 'Nachfrage offen halten', en: 'Keep follow-up open' },
  'capabilities.rules.followUpHelpAria': {
    de: 'Hilfe zu Nachfrage offen halten',
    en: 'Help on keep follow-up open',
  },
  'capabilities.rules.followUpHelp': {
    de: 'Standard = globaler Schalter aus den Basiseinstellungen; jede Option ist frei wählbar, die Vorlage liefert nur die Voreinstellung.',
    en: 'Default = global switch from the basic settings; every option can be chosen freely, the template only provides the preset.',
  },
  'capabilities.rules.followUpKeywords': { de: 'Weiter-Wörter', en: 'Follow-up words' },
  'capabilities.rules.followUpKeywordsAria': {
    de: 'Hilfe zu Weiter-Wörter',
    en: 'Help on follow-up words',
  },
  'capabilities.rules.followUpKeywordsPlaceholder': {
    de: 'z. B. liste, noch mehr, weitere',
    en: 'e.g. list, more, further',
  },
  'capabilities.rules.followUpKeywordsHelp': {
    de: 'Komma-getrennt; leere Liste = globale Session-Keywords als Fallback.',
    en: 'Comma-separated; empty list = global session keywords as fallback.',
  },

  'capabilities.dialog.chooseTemplate': {
    de: 'Neue Fähigkeit — Vorlage wählen',
    en: 'New capability — choose template',
  },
  'capabilities.dialog.newCapability': { de: 'Neue Fähigkeit', en: 'New capability' },
  'capabilities.dialog.createFrom': {
    de: 'Neue Fähigkeit aus „{name}“',
    en: 'New capability from “{name}”',
  },
  'capabilities.loadingTemplates': { de: 'Lade Vorlagen …', en: 'Loading templates …' },
  'capabilities.loadingTemplate': { de: 'Lade Vorlage …', en: 'Loading template …' },
  'capabilities.chooser.loadFirst': {
    de: 'Vorlage zuerst auf der Pakete-Seite laden.',
    en: 'Load a template on the packages page first.',
  },
  'capabilities.chooser.noneInstalled': {
    de: 'Es ist noch keine Vorlage installiert. Lade eine Vorlage auf der Seite „Paketmanagement“ und komm danach hierher zurück.',
    en: 'No template is installed yet. Load a template on the “Package management” page and then return here.',
  },
  'capabilities.chooser.toPackages': { de: 'Zu den Paketen', en: 'Go to packages' },
  'capabilities.chooser.chooseHint': {
    de: 'Wähle eine installierte Vorlage. Fehlt eine Vorlage: zuerst auf der Seite „Paketmanagement“ laden.',
    en: 'Choose an installed template. If a template is missing: load it first on the “Package management” page.',
  },
  'capabilities.kind.template': { de: 'Vorlage', en: 'Template' },

  'capabilities.fill.chooseExample': { de: 'Beispiel wählen', en: 'Choose example' },
  'capabilities.fill.examplePlaceholder': { de: 'Beispiel wählen …', en: 'Choose example …' },
  'capabilities.fill.selfHint': {
    de: 'Fülle die Felder innerhalb der Vorlage manuell aus (Felder sind leer, außer URL und API-Key) und prüfe sie mit „Vorschau“.',
    en: 'Fill in the fields within the template manually (fields are empty except URL and API key) and check them with “Preview”.',
  },
  'capabilities.fill.heading': { de: 'Vorlage ausfüllen', en: 'Fill from template' },
  'capabilities.fill.help': {
    de: 'Wähle, wie du das Formular vorbefüllen möchtest – alles bleibt danach änderbar.',
    en: 'Choose how you want to prefill the form – everything remains editable afterwards.',
  },
  'capabilities.fill.radioExample': { de: 'Beispiel der Vorlage', en: 'Template example' },
  'capabilities.fill.radioAssist': { de: 'Mit der KI vorschlagen', en: 'Suggest with AI' },
  'capabilities.fill.radioSelf': { de: 'Selbst entwerfen', en: 'Write it yourself' },
  'capabilities.heading.functions': { de: 'Funktionen', en: 'Functions' },
  'capabilities.heading.questions': { de: 'Fragen der Vorlage', en: 'Template questions' },
  'capabilities.heading.rules': { de: 'Regeln', en: 'Rules' },
  'capabilities.field.title': { de: 'Titel', en: 'Title' },
  'capabilities.title.placeholder': { de: 'z. B. Titel der Fähigkeit', en: 'e.g. Capability title' },
  'capabilities.title.placeholder.shell': { de: 'z. B. Speicherplatz prüfen', en: 'e.g. Check disk space' },
  'capabilities.title.placeholder.weather': { de: 'z. B. Wetter Berlin', en: 'e.g. Weather Berlin' },
  'capabilities.title.placeholder.http': { de: 'z. B. Öffentliche IP', en: 'e.g. Public IP' },
  'capabilities.title.placeholder.metrics': { de: 'z. B. Server-Status', en: 'e.g. Server status' },
  'capabilities.title.placeholder.todo': { de: 'z. B. Einkaufsliste', en: 'e.g. Shopping list' },
  'capabilities.title.placeholder.home': { de: 'z. B. Hausstatus', en: 'e.g. Home status' },
  'capabilities.title.placeholder.llm': { de: 'z. B. Allgemeine Frage', en: 'e.g. General question' },
  'capabilities.title.placeholder.portainer': { de: 'z. B. Container-Status', en: 'e.g. Container status' },
  'capabilities.title.placeholder.electricity': { de: 'z. B. Strompreis heute', en: 'e.g. Electricity price today' },
  'capabilities.title.help': {
    de: 'So heißt die Fähigkeit in der Übersicht. Der Titel wird einmal in einen festen Namen umgewandelt, der beim späteren Umbenennen bleibt.',
    en: 'This is the capability name in the overview. The title is converted once into a fixed name that remains when renaming later.',
  },
  'capabilities.create.noQuestions': {
    de: 'Diese Vorlage stellt keine Fragen.',
    en: 'This template asks no questions.',
  },
  'capabilities.action.preview': { de: 'Vorschau', en: 'Preview' },
  'capabilities.action.create': { de: 'Fähigkeit anlegen', en: 'Create capability' },

  'capabilities.assist.applied': { de: 'Vorschlag übernommen.', en: 'Suggestion applied.' },
  'capabilities.assist.wishEmpty': {
    de: 'Bitte einen Wunsch eingeben.',
    en: 'Please enter a wish.',
  },
  'capabilities.assist.wishTooLong': {
    de: 'Der Wunsch darf höchstens {max} Zeichen lang sein.',
    en: 'The wish must be at most {max} characters long.',
  },
  'capabilities.assist.generatingShort': { de: 'Wird erzeugt …', en: 'Generating …' },
  'capabilities.assist.generating': {
    de: 'Wird erzeugt … (bis zu 60 s)',
    en: 'Generating … (up to 60 s)',
  },
  'capabilities.assist.failed': {
    de: 'Vorschlag konnte nicht erzeugt werden.',
    en: 'Suggestion could not be generated.',
  },
  'capabilities.assist.regenerate': { de: 'Neu vorschlagen', en: 'Suggest again' },
  'capabilities.assist.generate': { de: 'Vorschlag erzeugen', en: 'Generate suggestion' },

  'capabilities.example.note': {
    de: 'Beispiel – vor dem Anlegen prüfen',
    en: 'Example – check before creating',
  },
  'capabilities.confirm.switchFillMode': {
    de: 'Modus wechseln? Eingaben außer URL, API-Key und LAN-Haken werden geleert.',
    en: 'Switch mode? Inputs except URL, API key and LAN checkbox will be cleared.',
  },
  'capabilities.confirm.applyExample': {
    de: 'Beispiel anwenden? Eingaben außer URL, API-Key und LAN-Haken werden ersetzt.',
    en: 'Apply example? Inputs except URL, API key and LAN checkbox will be replaced.',
  },

  'capabilities.preview.check': { de: 'Bitte prüfen', en: 'Please check' },
  'capabilities.preview.result': { de: 'Das entsteht', en: 'What will be created' },
  'capabilities.preview.noOutput': {
    de: 'Es entstehen keine Funktionen oder Vorgänge.',
    en: 'No functions or actions will be created.',
  },
  'capabilities.preview.similar': { de: 'Ähnliche Einträge', en: 'Similar entries' },
  'capabilities.preview.note': { de: 'Hinweis', en: 'Note' },
  'capabilities.preview.similarAck': {
    de: 'Namen sind sich ähnlich — ich möchte trotzdem anlegen.',
    en: 'Names are similar — I still want to create it.',
  },
  'capabilities.preview.similarAckNotNeeded': {
    de: 'Bestätigungshaken nicht nötig: Die Anlage ist so nicht möglich.',
    en: 'Confirmation checkbox not needed: creation is not possible like this.',
  },
  'capabilities.error.shellAck': {
    de: 'Bitte das Risiko für Kommando/Shell bestätigen.',
    en: 'Please confirm the risk for command/shell.',
  },
  'capabilities.error.title': { de: 'Bitte einen Titel angeben.', en: 'Please enter a title.' },
  'capabilities.testrun.running': { de: 'Wird ausgeführt …', en: 'Running …' },
  'capabilities.testrun.rerun': { de: 'Bitte Vorschau erneut ausführen.', en: 'Please run the preview again.' },
  'capabilities.testrun.failed': { de: 'Testlauf fehlgeschlagen.', en: 'Test run failed.' },
  'capabilities.create.noticeCheck': {
    de: 'Bitte die Hinweise unter „Bitte prüfen“ beachten.',
    en: 'Please follow the notes under “Please check”.',
  },
  'capabilities.create.similarHint': {
    de: 'Es gibt ähnliche Einträge — bitte den Bestätigungshaken setzen und erneut anlegen.',
    en: 'Similar entries exist — please tick the confirmation checkbox and create again.',
  },
  'capabilities.create.shellWarning': {
    de: 'Bitte die Warnung zum Shell-Befehl lesen und bestätigen.',
    en: 'Please read and confirm the warning about the shell command.',
  },
  'capabilities.create.warning': {
    de: 'Bitte die Warnung lesen und bestätigen.',
    en: 'Please read and confirm the warning.',
  },
  'capabilities.create.alertCreated': {
    de: 'Fähigkeit „{title}“ angelegt.',
    en: 'Capability “{title}” created.',
  },
  'capabilities.create.dangerAckError': {
    de: 'Bestätigung erforderlich (dangerous_ack).',
    en: 'Confirmation required (dangerous_ack).',
  },

  'capabilities.edit.loading': { de: 'Lade Fähigkeit …', en: 'Loading capability …' },
  'capabilities.edit.noTemplate': { de: 'ohne Vorlage', en: 'no template' },
  'capabilities.edit.attention': {
    de: 'Diese Fähigkeit bitte prüfen: Ein verwendeter Treiber wurde geändert oder deaktiviert.',
    en: 'Please check this capability: a driver it uses was changed or disabled.',
  },
  'capabilities.edit.done': { de: 'Erledigt', en: 'Done' },
  'capabilities.edit.active': { de: 'Aktiv', en: 'Active' },
  'capabilities.edit.disabled': { de: 'Deaktiviert', en: 'Disabled' },
  'capabilities.edit.renameHelp': {
    de: 'Umbenennen ändert nur den sichtbaren Titel; der feste Name bleibt unverändert.',
    en: 'Renaming only changes the visible title; the fixed name stays unchanged.',
  },
  'capabilities.edit.current': { de: 'Aktuell:', en: 'Current:' },
  'capabilities.edit.expert': { de: 'Experten-Sicht', en: 'Expert view' },
  'capabilities.edit.disable': { de: 'Deaktivieren', en: 'Disable' },
  'capabilities.edit.enable': { de: 'Aktivieren', en: 'Enable' },
  'capabilities.edit.remove': { de: 'Entfernen', en: 'Remove' },
  'capabilities.edit.saved': { de: 'Fähigkeit gespeichert.', en: 'Capability saved.' },
  'capabilities.edit.dangerConfirm': {
    de: 'Die Änderung muss bestätigt werden — bitte die Warnung alt → neu bestätigen und erneut speichern.',
    en: 'The change must be confirmed — please confirm the warning old → new and save again.',
  },
  'capabilities.edit.similarAck': {
    de: 'Namen sind sich ähnlich — ich möchte trotzdem so nennen.',
    en: 'Names are similar — I still want this name.',
  },
  'capabilities.edit.disableConfirm': {
    de: 'Fähigkeit „{title}“ deaktivieren? Sie bleibt gespeichert und wird vom Assistenten nicht mehr benutzt; Aktivieren ist ein Klick.',
    en: 'Disable capability “{title}”? It stays saved and is no longer used by the assistant; enabling is one click.',
  },
  'capabilities.edit.enabledAlert': {
    de: 'Fähigkeit wieder aktiviert.',
    en: 'Capability enabled again.',
  },
  'capabilities.edit.disabledAlert': {
    de: 'Fähigkeit deaktiviert. Sie bleibt gespeichert.',
    en: 'Capability disabled. It stays saved.',
  },
  'capabilities.edit.removeConfirm': {
    de: 'Fähigkeit „{title}“ endgültig entfernen?\n\nDie Vorlage bleibt installiert. Die Fähigkeit wird samt ihren Elementen gelöscht; der Rückweg ist die Sicherung. Lokal geänderte Elemente bleiben erhalten und werden danach gemeldet.',
    en: 'Remove capability “{title}” permanently?\n\nThe template remains installed. The capability is deleted together with its elements; the backup is the way back. Locally modified elements are preserved and reported afterwards.',
  },
  'capabilities.edit.removed': { de: 'Entfernt: {items}', en: 'Removed: {items}' },
  'capabilities.edit.kept': {
    de: 'Lokal geändert, deshalb behalten: {items}',
    en: 'Locally modified, therefore kept: {items}',
  },
  'capabilities.edit.removedCapability': { de: 'Fähigkeit entfernt.', en: 'Capability removed.' },
};
