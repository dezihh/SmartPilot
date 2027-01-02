// Texte fuer Experten/Server/Index (AP9).
// DE-Werte entsprechen exakt den bisherigen sichtbaren Texten in
// expert.js, expert-view.js, servers.js und indexes.js; EN folgt dem Glossar
// (server, tool registry, index source, expert mode, function, probe).
export const EXPERT_MESSAGES = {
  'expert.sidebar.userArea': { de: 'Anwenderbereich', en: 'User area' },
  'expert.sidebar.expertMenu': { de: 'Expertenmenü', en: 'Expert menu' },

  'expert.kind.driver': { de: 'Treiber', en: 'Driver' },
  'expert.kind.template': { de: 'Vorlage', en: 'Template' },
  'expert.kind.capability': { de: 'Fähigkeit', en: 'Capability' },
  'expert.kind.package': { de: 'Paket', en: 'Package' },

  'expert.item.function': { de: 'Funktion', en: 'Function' },
  'expert.item.action': { de: 'Vorgang', en: 'Action' },
  'expert.item.httpConnection': { de: 'HTTP-Verbindung', en: 'HTTP connection' },
  'expert.item.index': { de: 'Index-Quelle', en: 'Index source' },
  'expert.item.server': { de: 'MCP-Server', en: 'MCP server' },
  'expert.item.allowTools': { de: 'Allowlist', en: 'Allowlist' },
  'expert.item.element': { de: 'Element', en: 'Element' },

  'expert.context.kind': { de: 'Art', en: 'Kind' },
  'expert.context.id': { de: 'ID', en: 'ID' },
  'expert.context.title': { de: 'Titel', en: 'Title' },
  'expert.context.version': { de: 'Version', en: 'Version' },
  'expert.context.template': { de: 'Vorlage', en: 'Template' },
  'expert.context.templateVersion': { de: 'Vorlagenversion', en: 'Template version' },

  'expert.heading.nunjucksTemplate': { de: 'Nunjucks-Template', en: 'Nunjucks template' },
  'expert.heading.description': { de: 'Beschreibung', en: 'Description' },
  'expert.heading.inventoryLine': { de: 'Agent-Inventory-Zeile', en: 'Agent inventory line' },
  'expert.heading.indexEffect': { de: 'Wirkung auf Index', en: 'Effect on index' },
  'expert.heading.parametersJson': { de: 'Parameter (JSON)', en: 'Parameters (JSON)' },
  'expert.heading.mode': { de: 'Modus', en: 'Mode' },
  'expert.heading.triggerPhrases': { de: 'Trigger-Phrasen', en: 'Trigger phrases' },
  'expert.heading.functionRef': { de: 'Funktion (function_ref)', en: 'Function (function_ref)' },
  'expert.heading.systemPrompt': { de: 'System-Prompt', en: 'System prompt' },
  'expert.heading.inlineTemplate': { de: 'Inline-Template', en: 'Inline template' },
  'expert.heading.allowedTools': { de: 'Erlaubte Tools', en: 'Allowed tools' },
  'expert.heading.toolParametersJson': { de: 'Tool-Parameter (JSON)', en: 'Tool parameters (JSON)' },
  'expert.heading.baseUrl': { de: 'Basis-URL', en: 'Base URL' },
  'expert.heading.lanAccess': { de: 'LAN-Freigabe', en: 'LAN access' },
  'expert.heading.headersMasked': { de: 'Header (maskiert)', en: 'Headers (masked)' },
  'expert.heading.key': { de: 'Key', en: 'Key' },
  'expert.heading.configJson': { de: 'Config (JSON)', en: 'Config (JSON)' },
  'expert.heading.transport': { de: 'Transport', en: 'Transport' },
  'expert.heading.command': { de: 'Befehl', en: 'Command' },
  'expert.heading.url': { de: 'URL', en: 'URL' },
  'expert.heading.inventoryPrompt': { de: 'Agent-Inventory-Prompt', en: 'Agent inventory prompt' },

  'expert.none': { de: '(keine)', en: '(none)' },
  'expert.bool.yes': { de: 'ja', en: 'yes' },
  'expert.bool.no': { de: 'nein', en: 'no' },
  'expert.index.standard': { de: '(Standard)', en: '(default)' },
  'expert.allowlist.name': { de: 'Agent-Tool-Allowlist', en: 'Agent tool allowlist' },

  'expert.section.functions': {
    de: 'Funktionen (Nunjucks-Templates)',
    en: 'Functions (Nunjucks templates)',
  },
  'expert.section.actions': {
    de: 'Vorgänge (Trigger, Modus, function_ref)',
    en: 'Actions (trigger, mode, function_ref)',
  },
  'expert.section.httpConnections': { de: 'HTTP-Verbindungen', en: 'HTTP connections' },
  'expert.section.indexes': { de: 'Index-Quellen', en: 'Index sources' },
  'expert.section.servers': { de: 'MCP-Server', en: 'MCP servers' },
  'expert.section.allowTools': { de: 'Tool-Liste (Agent-Allowlist)', en: 'Tool list (agent allowlist)' },

  'expert.dialog.editInMenu': { de: 'Im Expertenmenü bearbeiten', en: 'Edit in expert menu' },
  'expert.dialog.includedItems': { de: 'Enthaltene Elemente', en: 'Included items' },
  'expert.dialog.noSections': {
    de: 'Keine enthaltenen Bausteine im Manifest gefunden.',
    en: 'No included building blocks found in the manifest.',
  },
  'expert.dialog.manifestHeading': { de: 'Manifest (JSON, read-only)', en: 'Manifest (JSON, read-only)' },
  'expert.dialog.manifestHint': {
    de: 'Änderungen an Vorlagen laufen über Vorlagen-Update/Import, an Fähigkeiten über das Fähigkeiten-Formular.',
    en: 'Changes to templates are made via template update/import, to capabilities via the capabilities form.',
  },
  'expert.dialog.titleWithName': { de: '{title} — Experten-Sicht', en: '{title} — Expert view' },
  'expert.dialog.title': { de: 'Experten-Sicht', en: 'Expert view' },
  'expert.dialog.loading': { de: 'Lade Experten-Sicht …', en: 'Loading expert view …' },
  'expert.dialog.loadFailed': {
    de: 'Experten-Sicht nicht ladbar: {message}',
    en: 'Could not load expert view: {message}',
  },

  'expert.action.edit': { de: 'Bearbeiten', en: 'Edit' },

  'expert.http.baseUrl': { de: 'Basis-URL', en: 'Base URL' },
  'expert.http.allowPrivate': { de: 'LAN-Freigabe', en: 'LAN access' },
  'expert.http.timeoutMs': { de: 'Timeout (ms, leer = Standard)', en: 'Timeout (ms, empty = default)' },
  'expert.http.description': { de: 'Beschreibung', en: 'Description' },
  'expert.http.headers': { de: 'Header (JSON)', en: 'Headers (JSON)' },
  'expert.http.headersHelp': {
    de: 'Maskierte Werte unverändert lassen = bestehende Header/Secrets bleiben; {} = alle Header leeren.',
    en: 'Leave masked values unchanged = existing headers/secrets remain; {} = clear all headers.',
  },
  'expert.http.help': {
    de: 'Änderungen wirken direkt auf die Verbindung. Parameter (base_url, api_key) im normalen Bearbeiten-Dialog bleiben der Standardweg für parametrisierte Vorlagen.',
    en: 'Changes apply directly to the connection. Parameters (base_url, api_key) in the normal edit dialog remain the standard path for parameterized templates.',
  },
  'expert.http.saved': { de: 'Verbindung gespeichert.', en: 'Connection saved.' },
  'expert.http.saveFailed': { de: 'Speichern fehlgeschlagen: {message}', en: 'Save failed: {message}' },
  'expert.http.error.invalidJson': {
    de: 'Header sind kein gültiges JSON-Objekt.',
    en: 'Headers are not a valid JSON object.',
  },

  'expert.functions.heading': { de: 'Funktionen dieser Fähigkeit', en: 'Functions of this capability' },
  'expert.functions.help': {
    de: 'Abgewählte Funktionen werden aus dieser Fähigkeit entfernt. Mindestens eine Funktion muss gewählt bleiben.',
    en: 'Deselected functions are removed from this capability. At least one function must remain selected.',
  },
  'expert.functions.error.minOne': {
    de: 'Bitte mindestens eine Funktion auswählen.',
    en: 'Please select at least one function.',
  },
  'expert.functions.saved': { de: 'Funktionsauswahl gespeichert.', en: 'Function selection saved.' },
  'expert.functions.saveFailed': { de: 'Speichern fehlgeschlagen: {message}', en: 'Save failed: {message}' },
  'expert.functions.dangerConfirm': {
    de: 'Änderung bestätigen und erneut speichern.',
    en: 'Confirm the change and save again.',
  },

  'expert.server.editTitle': { de: 'MCP-Server: {name}', en: 'MCP server: {name}' },
  'expert.server.newTitle': { de: 'Neuer MCP-Server', en: 'New MCP server' },
  'expert.server.saveFirst': { de: 'Bitte zuerst speichern.', en: 'Please save first.' },
  'expert.server.queryRunning': { de: 'Abfrage läuft…', en: 'Query running…' },
  'expert.server.deleteConfirm': { de: 'MCP-Server wirklich löschen?', en: 'Really delete MCP server?' },

  'expert.index.editTitle': { de: 'Index-Quelle: {key}', en: 'Index source: {key}' },
  'expert.index.editStandardTitle': { de: 'Index-Quelle: Standard', en: 'Index source: default' },
  'expert.index.newTitle': { de: 'Neue Index-Quelle', en: 'New index source' },
  'expert.index.error.invalidJson': { de: 'Config ist kein gültiges JSON', en: 'Config is not valid JSON' },
  'expert.index.error.missingTool': { de: 'Config braucht ein "tool"', en: 'Config requires a "tool"' },
  'expert.index.error.invalidKey': { de: 'Key: a-z 0-9 _, max. 30', en: 'Key: a-z 0-9 _, max. 30' },
  'expert.index.saveFailed': { de: 'Speichern fehlgeschlagen: {message}', en: 'Save failed: {message}' },
  'expert.index.deleteDefault': {
    de: 'Der Standard-Index kann nicht gelöscht werden — leere das Config-JSON statt dessen (per Speichern) oder lösche über die Settings-API.',
    en: 'The default index cannot be deleted — clear the config JSON instead (by saving) or delete via the settings API.',
  },
  'expert.index.deleteConfirm': { de: 'Index-Quelle "{key}" löschen?', en: 'Delete index source "{key}"?' },
  'expert.index.deleteFailed': { de: 'Löschen fehlgeschlagen: {message}', en: 'Delete failed: {message}' },
  'expert.index.rendering': { de: 'Rendere …', en: 'Rendering …' },
  'expert.index.noDataFetches': { de: '(keine Datenabrufe)', en: '(no data fetches)' },
  'expert.index.previewFailed': { de: 'Fehler: {message}', en: 'Error: {message}' },
};
