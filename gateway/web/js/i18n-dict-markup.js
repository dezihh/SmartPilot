// Texte fuer Markup/Login (AP5).
// DE bleibt bestandsgleich zu den bisherigen sichtbaren Texten in index.html
// und login.html; EN folgt dem Glossar (capability, action, trigger, package,
// rules, preview, test run, expert menu). Fachinhalte wie Paket-Manifeste und
// Prompts sind Daten und stehen nicht hier.
export const MARKUP_MESSAGES = {
  'markup.pageTitle': { de: 'SmartPilot Admin', en: 'SmartPilot Admin' },

  'markup.new': { de: 'Neu', en: 'New' },
  'markup.refresh': { de: 'Aktualisieren', en: 'Refresh' },

  'markup.nav.userArea': { de: 'Anwenderbereich', en: 'User area' },
  'markup.nav.monitor': { de: 'Monitor / Test', en: 'Monitor / Test' },
  'markup.nav.capabilities': { de: 'Fähigkeiten', en: 'Capabilities' },
  'markup.nav.basicSettings': { de: 'Basiseinstellungen', en: 'Basic settings' },
  'markup.nav.packages': { de: 'Paketmanagement', en: 'Package management' },
  'markup.nav.expertMenu': { de: 'Expertenmenü', en: 'Expert menu' },
  'markup.nav.advancedSettings': { de: 'Erweiterte Einstellungen', en: 'Advanced settings' },
  'markup.nav.actions': { de: 'Vorgänge', en: 'Actions' },
  'markup.nav.functions': { de: 'Funktionen', en: 'Functions' },
  'markup.nav.indexes': { de: 'Index-Quellen', en: 'Index sources' },
  'markup.nav.tools': { de: 'Tool-Registry', en: 'Tool registry' },
  'markup.nav.logs': { de: 'Logs', en: 'Logs' },

  'markup.header.tokenPlaceholder': { de: 'Admin-Token', en: 'Admin token' },

  'markup.table.name': { de: 'Name', en: 'Name' },
  'markup.table.mode': { de: 'Modus', en: 'Mode' },
  'markup.table.trigger': { de: 'Trigger', en: 'Trigger' },
  'markup.table.active': { de: 'Aktiv', en: 'Active' },
  'markup.table.url': { de: 'URL', en: 'URL' },
  'markup.table.description': { de: 'Beschreibung', en: 'Description' },
  'markup.field.name': { de: 'Name', en: 'Name' },

  'markup.settings.title': { de: 'Basiseinstellungen', en: 'Basic settings' },
  'markup.settings.save': { de: 'Einstellungen speichern', en: 'Save settings' },
  'markup.settings.llmTestTitle': { de: 'KI-Akzeptanztest', en: 'AI acceptance test' },
  'markup.settings.llmStatusIdle': { de: '○ Nicht geprüft', en: '○ Not checked' },
  'markup.settings.llmHelp': {
    de: 'Der KI-Akzeptanztest prüft, ob das eingerichtete KI-Modell die künftigen Komfortfunktionen zuverlässig beherrscht, zum Beispiel KI-gestütztes Einrichten und Erstellen. Gilt für Komfortfunktionen – normale Funktionen bleiben ohne Test nutzbar. Wird beim Start automatisch geprüft, manuell jederzeit möglich.',
    en: 'The AI acceptance test checks whether the configured AI model reliably handles the upcoming convenience features, for example AI-assisted setup and creation. Applies to convenience features – normal functions remain usable without the test. Runs automatically at startup and can be triggered manually at any time.',
  },
  'markup.settings.llmHelpAria': { de: 'Hilfe zu KI-Akzeptanztest', en: 'Help for AI acceptance test' },
  'markup.settings.llmTasksSummary': { de: 'Aufgaben anzeigen', en: 'Show tasks' },
  'markup.settings.llmRun': { de: 'KI-Akzeptanztest starten', en: 'Start AI acceptance test' },

  'markup.advanced.title': { de: 'Erweiterte Einstellungen', en: 'Advanced settings' },
  'markup.advanced.restoreDefaults': { de: 'Defaults wiederherstellen', en: 'Restore defaults' },

  'markup.prompt.title': { de: 'Agent-Prompt', en: 'Agent prompt' },
  'markup.prompt.helpAria': { de: 'Hilfe zu Agent-Prompt', en: 'Help for agent prompt' },
  'markup.prompt.help': {
    de: 'agent_system: Grundverhalten, Identität und Antwortformat des Agenten — wird bei jeder Agent-Antwort verwendet. agent_inventory: Nachschlagewerk, welches Tool wofür zuständig ist — wird automatisch an den Systemprompt angehängt. Der Platzhalter {assistant_name} wird durch den Assistenten-Namen ersetzt. Änderungen greifen sofort, ohne Neustart.',
    en: 'agent_system: base behaviour, identity and response format of the agent — used for every agent answer. agent_inventory: reference of which tool is responsible for what — automatically appended to the system prompt. The {assistant_name} placeholder is replaced with the assistant name. Changes take effect immediately, without a restart.',
  },
  'markup.prompt.keyLabel': { de: 'Prompt-Schlüssel', en: 'Prompt key' },
  'markup.prompt.contentLabel': { de: 'Inhalt', en: 'Content' },
  'markup.prompt.save': { de: 'Prompt speichern', en: 'Save prompt' },
  'markup.prompt.restore': { de: 'Original (Installation)', en: 'Original (installation)' },

  'markup.monitor.title': { de: 'Query simulieren', en: 'Simulate query' },
  'markup.monitor.inputPlaceholder': { de: 'z. B. Wie ist der Hausstatus?', en: 'e.g. What is the house status?' },
  'markup.monitor.send': { de: 'Senden', en: 'Send' },
  'markup.monitor.rawTitle': {
    de: 'Antwort unverändert mit SSML-/XML-Tags anzeigen',
    en: 'Show response unchanged with SSML/XML tags',
  },
  'markup.monitor.rawLabel': { de: 'Rohdaten (raw)', en: 'Raw data (raw)' },
  'markup.monitor.traceToggleTitle': {
    de: 'Technische Schritte der letzten Anfrage einblenden',
    en: 'Show technical steps of the last request',
  },
  'markup.monitor.traceLabel': { de: 'Trace anzeigen', en: 'Show trace' },
  'markup.monitor.traceTitle': { de: 'Trace', en: 'Trace' },

  'markup.actions.title': { de: 'Vorgänge', en: 'Actions' },
  'markup.actions.editTitle': { de: 'Vorgang bearbeiten', en: 'Edit action' },
  'markup.actions.nameHelp': {
    de: 'Freier Name, dient der Übersicht in der Admin-Oberfläche. Der Nutzer spricht ihn nie.',
    en: 'Free-form name used for overview in the admin interface. The user never speaks it.',
  },
  'markup.actions.nameHelpAria': { de: 'Hilfe zu Name', en: 'Help for name' },
  'markup.actions.nameHelpDetail': {
    de: 'Frei wählbarer interner Name. Er taucht weder in Sprachantworten noch in Trigger-Erkennung auf.',
    en: 'Freely chosen internal name. It appears neither in spoken answers nor in trigger matching.',
  },
  'markup.actions.modeHelp': {
    de: 'deterministic = nur Template (schnell, kein LLM). llm = Agent mit optionalem eigenen Prompt. hybrid = Template liefert Daten, das LLM formuliert die Antwort.',
    en: 'deterministic = template only (fast, no LLM). llm = agent with optional custom prompt. hybrid = template supplies data, the LLM phrases the answer.',
  },
  'markup.actions.modeHelpAria': { de: 'Hilfe zu Modus', en: 'Help for mode' },
  'markup.actions.modeHelpDetail': {
    de: 'deterministic: Die gewählte Funktion wird gerendert und ihre Ausgabe direkt als Antwort gesprochen — kein LLM-Aufruf, schnell und kostengünstig. llm: Der Agent beantwortet die Anfrage frei, optional mit eigenem System-Prompt und eingeschränkten Tools. hybrid: Die Funktion sammelt zuerst die Daten, das LLM formuliert daraus eine sprechbare Antwort.',
    en: 'deterministic: the selected function is rendered and its output is spoken directly as the answer — no LLM call, fast and low-cost. llm: the agent answers the request freely, optionally with its own system prompt and restricted tools. hybrid: the function first collects the data, and the LLM phrases a speakable answer from it.',
  },
  'markup.actions.modeDeterministic': { de: 'deterministisch (Template)', en: 'deterministic (template)' },
  'markup.actions.modeLlm': { de: 'nur LLM', en: 'LLM only' },
  'markup.actions.modeHybrid': { de: 'beides (Template + LLM)', en: 'both (template + LLM)' },
  'markup.actions.triggersLabel': { de: 'Trigger-Phrasen (eine pro Zeile)', en: 'Trigger phrases (one per line)' },
  'markup.actions.triggersHelp': {
    de: 'Muster-Sätze, die diesen Vorgang auslösen. Eine Phrase je Zeile; erkannt wird auch sinngemäß (Fuzzy).',
    en: 'Sample sentences that trigger this action. One phrase per line; similar wording is also recognised (fuzzy).',
  },
  'markup.actions.triggersHelpAria': { de: 'Hilfe zu Trigger-Phrasen', en: 'Help for trigger phrases' },
  'markup.actions.triggersHelpDetail': {
    de: 'Je Zeile eine typische Nutzerfrage, z. B. „Wie ist der Hausstatus?". Der Router erkennt auch Abweichungen (siehe Fuzzy-Schwellwert). Ohne Treffer geht die Anfrage an den allgemeinen Agenten.',
    en: 'One typical user question per line, e.g. “What is the house status?”. The router also recognises variations (see fuzzy threshold). Without a match, the request goes to the general agent.',
  },
  'markup.actions.thresholdLabel': { de: 'Fuzzy-Schwellwert (0–1)', en: 'Fuzzy threshold (0–1)' },
  'markup.actions.thresholdHelp': {
    de: 'Wie ähnlich muss die Frage einer Trigger-Phrase sein? Höher = strenger. Leer = globaler Wert.',
    en: 'How similar must the question be to a trigger phrase? Higher = stricter. Empty = global value.',
  },
  'markup.actions.thresholdHelpAria': { de: 'Hilfe zu Fuzzy-Schwellwert', en: 'Help for fuzzy threshold' },
  'markup.actions.thresholdHelpDetail': {
    de: '0–1, höher = strenger (z. B. 0.95 = fast wörtlich). Leer lassen = globaler Schwellwert aus den Basiseinstellungen („Ähnlichkeitserkennung“). Typisch: 0.8–0.9.',
    en: '0–1, higher = stricter (e.g. 0.95 = almost verbatim). Leave empty = global threshold from the basic settings (“similarity detection”). Typical: 0.8–0.9.',
  },
  'markup.actions.systemPromptLabel': {
    de: 'Eigenes System-Prompt (leer = Agent-Prompt)',
    en: 'Custom system prompt (empty = agent prompt)',
  },
  'markup.actions.systemPromptHelp': {
    de: 'Ersetzt den globalen agent_system-Prompt in den LLM-Modi. {assistant_name} wird ersetzt.',
    en: 'Replaces the global agent_system prompt in the LLM modes. {assistant_name} is replaced.',
  },
  'markup.actions.systemPromptHelpAria': { de: 'Hilfe zu Eigenes System-Prompt', en: 'Help for custom system prompt' },
  'markup.actions.systemPromptHelpDetail': {
    de: 'Gilt nur für llm/hybrid. Leer lassen, um den globalen Agent-Prompt zu verwenden. Der Platzhalter {assistant_name} wird durch den Assistenten-Namen ersetzt. Das Tool-Inventory (agent_inventory) wird weiterhin angehängt.',
    en: 'Applies only to llm/hybrid. Leave empty to use the global agent prompt. The {assistant_name} placeholder is replaced with the assistant name. The tool inventory (agent_inventory) is still appended.',
  },
  'markup.actions.functionDataLabel': { de: 'Daten aus Funktion', en: 'Data from function' },
  'markup.actions.functionDataHelp': {
    de: 'Pflicht im deterministischen/hybriden Modus: wähle eine Funktion aus dem Funktionen-Tab.',
    en: 'Required in deterministic/hybrid mode: select a function from the functions tab.',
  },
  'markup.actions.functionDataHelpAria': { de: 'Hilfe zu Daten aus Funktion', en: 'Help for data from function' },
  'markup.actions.functionDataHelpDetail': {
    de: 'Im deterministic/hybrid-Modus rendert dieser Vorgang die gewählte Funktion (index.find/state/get, mcp.call, http, shell + Jinja — pflegbar und testbar im Funktionen-Tab). Neue Funktionen dort anlegen, dann hier auswählen. Im reinen LLM-Modus nicht nötig.',
    en: 'In deterministic/hybrid mode this action renders the selected function (index.find/state/get, mcp.call, http, shell + Jinja — maintained and testable in the functions tab). Create new functions there, then select them here. Not needed in pure LLM mode.',
  },
  'markup.actions.functionPlaceholder': { de: '— Funktion wählen —', en: '— Select function —' },
  'markup.actions.allowedToolsLabel': { de: 'Erlaubte Tools', en: 'Allowed tools' },
  'markup.actions.allowedToolsHelp': {
    de: 'Angehakt = in den LLM-Modi (llm/hybrid) erlaubt. Keins angehakt = keine Tool-Specs (z. B. reine Formulierung). Das Template im deterministic-Modus ruft Tools unabhängig davon über mcp.call auf.',
    en: 'Checked = allowed in the LLM modes (llm/hybrid). None checked = no tool specs (e.g. pure phrasing). The template in deterministic mode calls tools via mcp.call independently of this.',
  },
  'markup.actions.allowedToolsHelpAria': { de: 'Hilfe zu Erlaubte Tools', en: 'Help for allowed tools' },
  'markup.actions.allowedToolsHelpDetail': {
    de: 'Angehakt = in den LLM-Modi (llm/hybrid) erlaubt; das Modell sieht dann ausschließlich diese Tools. Keins angehakt = keine Tool-Specs (Vorgang läuft ohne Tools, z. B. reine Formulierung). Gespeichert wird immer die explizite Liste. Das Template im deterministic-Modus ruft Tools unabhängig davon über mcp.call auf.',
    en: 'Checked = allowed in the LLM modes (llm/hybrid); the model then sees only these tools. None checked = no tool specs (action runs without tools, e.g. pure phrasing). The explicit list is always saved. The template in deterministic mode calls tools via mcp.call independently of this.',
  },
  'markup.actions.toolsPickerSummary': { de: 'Tools auswählen', en: 'Select tools' },
  'markup.actions.toolParamsLabel': { de: 'Tool-Parameter (JSON, optional)', en: 'Tool parameters (JSON, optional)' },
  'markup.actions.toolParamsHelp': {
    de: 'Beschränkt pro Tool die erlaubten Parameter, z. B. {"ha_set_todo_item": ["entity_id", "item", "status"]}. Leer = keine Einschränkung; das Gateway weist zusätzliche Argumente zur Laufzeit ab.',
    en: 'Restricts the allowed parameters per tool, e.g. {"ha_set_todo_item": ["entity_id", "item", "status"]}. Empty = no restriction; the gateway rejects additional arguments at runtime.',
  },
  'markup.actions.toolParamsHelpAria': { de: 'Hilfe zu Tool-Parameter', en: 'Help for tool parameters' },
  'markup.actions.toolParamsHelpDetail': {
    de: 'Nur für die LLM-Modi: Das Modell sieht und nutzt nur die hier erlaubten Felder. Format: JSON-Objekt Tool → Liste der Parameter-Keys. Leer lassen = alle Parameter des Tools erlaubt.',
    en: 'For the LLM modes only: the model sees and uses only the fields allowed here. Format: JSON object tool → list of parameter keys. Leave empty = all parameters of the tool allowed.',
  },
  'markup.actions.toolParamsPlaceholder': {
    de: '{"ha_set_todo_item": ["entity_id", "item", "status"]}',
    en: '{"ha_set_todo_item": ["entity_id", "item", "status"]}',
  },
  'markup.actions.sideEffectLabel': { de: 'Wirkung', en: 'Effect' },
  'markup.actions.sideEffectHelp': {
    de: 'read = nur lesend; write = kann Daten ändern (Standard). Bei schreibenden Vorgängen lässt sich eine Bestätigung erzwingen.',
    en: 'read = read-only; write = may change data (default). Confirmation can be enforced for write actions.',
  },
  'markup.actions.sideEffectHelpAria': { de: 'Hilfe zu Wirkung', en: 'Help for effect' },
  'markup.actions.sideEffectHelpDetail': {
    de: '„Nur lesend“ kennzeichnet Vorgänge ohne Datenänderung (z. B. Statusabfragen). „Schreibend“ ist der Standard und deckt alle Änderungen ab. Nur schreibende Vorgänge können eine Bestätigung verlangen.',
    en: '“Read-only” marks actions without data changes (e.g. status queries). “Write” is the default and covers all changes. Only write actions can require confirmation.',
  },
  'markup.sideEffect.write': { de: 'schreibend (Standard)', en: 'write (default)' },
  'markup.sideEffect.read': { de: 'nur lesend', en: 'read-only' },
  'markup.sideEffect.writeReload': {
    de: 'schreibend (Index nach dem Aufruf neu laden)',
    en: 'write (reload index after the call)',
  },
  'markup.sideEffect.readKeep': {
    de: 'nur lesend (Index-Cache behalten)',
    en: 'read-only (keep index cache)',
  },
  'markup.actions.confirmLabel': {
    de: 'Bestätigung vor dem Ausführen (nur schreibend)',
    en: 'Confirm before executing (write only)',
  },

  'markup.functions.intro1': {
    de: 'Wiederverwendbare Jinja-Bausteine mit Datenabruf (index.find/state/get, mcp.call, http, shell). In Templates aufrufen mit ',
    en: 'Reusable Jinja building blocks with data fetch (index.find/state/get, mcp.call, http, shell). Call in templates with ',
  },
  'markup.functions.intro2': { de: '.', en: '.' },
  'markup.functions.editTitle': { de: 'Funktion bearbeiten', en: 'Edit function' },
  'markup.functions.nameHelp': {
    de: "Kleingeschrieben, a-z 0-9 _ — Aufruf im Template als {{ fn('name') }}.",
    en: "Lowercase, a-z 0-9 _ — call in templates as {{ fn('name') }}.",
  },
  'markup.functions.nameHelpDetail': {
    de: "Der Aufrufname der Funktion. Kleingeschrieben, 2-40 Zeichen, nur a-z, 0-9 und Unterstrich. Nutzung: {{ fn('name') }} in Vorgangs-Templates oder in anderen Funktionen.",
    en: "The call name of the function. Lowercase, 2-40 characters, only a-z, 0-9 and underscore. Usage: {{ fn('name') }} in action templates or in other functions.",
  },
  'markup.functions.descriptionHelp': {
    de: 'Freitext für die Übersicht; ab Stufe 2 zusätzlich als Tool-Beschreibung für das LLM.',
    en: 'Free text for the overview; from level 2 also as tool description for the LLM.',
  },
  'markup.functions.descriptionHelpAria': { de: 'Hilfe zu Beschreibung', en: 'Help for description' },
  'markup.functions.descriptionHelpDetail': {
    de: 'Freitext für die Übersicht. Ab Stufe 2 wird die Beschreibung dem LLM als Tool-Beschreibung der dynamischen Funktion angezeigt.',
    en: 'Free text for the overview. From level 2 the description is shown to the LLM as the tool description of the dynamic function.',
  },
  'markup.functions.inventoryLabel': { de: 'Agent-Inventory-Zeile', en: 'Agent inventory line' },
  'markup.functions.inventoryHelp': {
    de: 'Wie nutzt der Agent diese Funktion? Erscheint automatisch im Agent-System-Prompt (Werkzeuge-Katalog) - keine Pflege in agent_inventory noetig. Nur fuern Agent-faehige Funktionen (agent_tools).',
    en: 'How does the agent use this function? Appears automatically in the agent system prompt (tool catalogue) - no maintenance in agent_inventory needed. Only for agent-capable functions (agent_tools).',
  },
  'markup.functions.inventoryHelpAria': { de: 'Hilfe zu Agent-Inventory-Zeile', en: 'Help for agent inventory line' },
  'markup.functions.inventoryHelpDetail': {
    de: "Wann soll der Agent diese Funktion rufen und mit welchem Ergebnis? 1-2 Saetze, evtl. 1 Beispielkommando. Beispiel: 'Nachrichten/Recherche zu jedem Thema: liefert Treffer + URLs'. Leer = Funktion erscheint nicht im Agent-Katalog (Vorgangs-Bausteine brauchen keinen Eintrag).",
    en: "When should the agent call this function and with what result? 1-2 sentences, possibly 1 example command. Example: 'News/research on any topic: returns hits + URLs'. Empty = function does not appear in the agent catalogue (action building blocks need no entry).",
  },
  'markup.functions.sideEffectLabel': { de: 'Wirkung auf den Index', en: 'Effect on the index' },
  'markup.functions.sideEffectHelp': {
    de: "Bestimmt, ob der Agent nach dieser Funktion den Index-Cache neu laedt. 'schreibend' bei Funktionen, die Zustaende aendern (z. B. via mcp.call); 'nur lesend' spart das Neuladen bei reinen Abfragen.",
    en: "Determines whether the agent reloads the index cache after this function. 'write' for functions that change state (e.g. via mcp.call); 'read-only' saves the reload for pure queries.",
  },
  'markup.functions.sideEffectHelpAria': { de: 'Hilfe zu Wirkung auf den Index', en: 'Help for effect on the index' },
  'markup.functions.sideEffectHelpDetail': {
    de: "Schreibende Funktionen veraendern den Index-Zustand - der Agent verwirft danach seinen Index-Cache und liest frisch. Reine Lesefunktionen auf 'nur lesend' stellen: das vermeidet unnoetiges Neuladen.",
    en: "Write functions change the index state - the agent then discards its index cache and reads fresh. Set pure read functions to 'read-only': this avoids unnecessary reloads.",
  },
  'markup.functions.templateLabel': { de: 'Template', en: 'Template' },
  'markup.functions.templateHelp': {
    de: "Wie Vorgangs-Templates: index.state('id'), index.find('suche'), mcp.call('toolname', {…}), http('url', ttlMs?), shell('befehl') + Jinja. Der gerenderte Text ist das Ergebnis der Funktion.",
    en: "Like action templates: index.state('id'), index.find('search'), mcp.call('toolname', {…}), http('url', ttlMs?), shell('command') + Jinja. The rendered text is the result of the function.",
  },
  'markup.functions.templateHelpAria': { de: 'Hilfe zu Template', en: 'Help for template' },
  'markup.functions.templateHelpDetail': {
    de: "Gleiches Repertoire wie Vorgangs-Templates: {{ index.state('sensor.x') }} → Zustand einer Entität, {{ index.find('wohnzimmer licht') }} → Fuzzy-Suche (max. 8 Treffer), {{ mcp.call('toolname', {...}) }} → MCP-Tool aufrufen, {{ http('https://…', 60000) }} → HTTP-GET (5 s, 100 KB; ttlMs = Cache), {{ shell('befehl') }} → Shell im Gateway-Container (5 s Timeout, 4000 Zeichen). Jinja-Logik und Filter erlaubt. Das gerenderte Ergebnis ist der Rückgabewert der Funktion.",
    en: "Same repertoire as action templates: {{ index.state('sensor.x') }} → state of an entity, {{ index.find('living room light') }} → fuzzy search (max. 8 hits), {{ mcp.call('toolname', {...}) }} → call MCP tool, {{ http('https://…', 60000) }} → HTTP GET (5 s, 100 KB; ttlMs = cache), {{ shell('command') }} → shell in the gateway container (5 s timeout, 4000 characters). Jinja logic and filters allowed. The rendered result is the return value of the function.",
  },
  'markup.functions.testArgsLabel': { de: 'Test-Argumente (JSON)', en: 'Test arguments (JSON)' },
  'markup.functions.testArgsHelp': {
    de: 'Argumente fuer den Testlauf als JSON-Objekt, z. B. {"query": "aktuelle Nachrichten"}. Vorbelegt aus dem Parameter-Schema der Funktion, wird nicht gespeichert.',
    en: 'Arguments for the test run as a JSON object, e.g. {"query": "current news"}. Prefilled from the function\'s parameter schema, not saved.',
  },
  'markup.functions.testArgsHelpAria': { de: 'Hilfe zu Test-Argumenten', en: 'Help for test arguments' },
  'markup.functions.testArgsHelpDetail1': {
    de: 'Argumente fuer den Testlauf als JSON-Objekt. Vorbelegt aus dem Parameter-Schema der Funktion (Pflichtfelder und Defaults); beim Klick auf „Test“ als ',
    en: 'Arguments for the test run as a JSON object. Prefilled from the function\'s parameter schema (required fields and defaults); when clicking “Test” sent as ',
  },
  'markup.functions.testArgsHelpDetail2': {
    de: ' an die Vorschau gesendet. Leer oder ',
    en: ' to the preview. Empty or ',
  },
  'markup.functions.testArgsHelpDetail3': {
    de: ' = keine Argumente. Wird nicht gespeichert.',
    en: ' = no arguments. Not saved.',
  },
  'markup.functions.testArgsPlaceholder': { de: '{"query": ""}', en: '{"query": ""}' },
  'markup.functions.previewTitle': {
    de: 'Template live rendern — Ergebnis + Trace-Schritte werden darunter angezeigt',
    en: 'Render template live — result + trace steps are shown below',
  },
  'markup.functions.testButton': { de: 'Test', en: 'Test' },

  'markup.indexes.intro1': {
    de: 'Benannte Snapshot-Indexe: Ein MCP-Tool liefert pro TTL-Fenster eine Liste, Suche/Scoring laufen lokal im RAM. Universell einsetzbar (HA-Entitäten, Music-Assistant-Player, künftige Quellen) — Templates greifen mit ',
    en: 'Named snapshot indexes: an MCP tool supplies a list per TTL window, search/scoring run locally in RAM. Universally usable (HA entities, Music Assistant players, future sources) — templates access them with ',
  },
  'markup.indexes.intro2': {
    de: ' zu, ohne Key gilt der Standard-Index.',
    en: '; without a key the default index applies.',
  },
  'markup.indexes.tableKey': { de: 'Key', en: 'Key' },
  'markup.indexes.tableTool': { de: 'Tool', en: 'Tool' },
  'markup.indexes.tableTtl': { de: 'TTL', en: 'TTL' },
  'markup.indexes.editTitle': { de: 'Index-Quelle bearbeiten', en: 'Edit index source' },
  'markup.indexes.keyHelp': {
    de: "Leer = Standard-Index (Haus). Benannt: a-z 0-9 _, greift via index.find('…', 'key'). Beispiels-Key: ma.",
    en: "Empty = default index (house). Named: a-z 0-9 _, accessed via index.find('…', 'key'). Example key: ma.",
  },
  'markup.indexes.keyHelpAria': { de: 'Hilfe zu Key', en: 'Help for key' },
  'markup.indexes.keyHelpDetail': {
    de: "Leer = der Standard-Index (bislang Haus). Benannte Keys werden im Template als zweites Argument angesprochen: index.find('suche', 'key') — z. B. index.find('lautsprecher küche', 'ma').",
    en: "Empty = the default index (previously house). Named keys are addressed in templates as the second argument: index.find('search', 'key') — e.g. index.find('kitchen speaker', 'ma').",
  },
  'markup.indexes.keyPlaceholder': { de: '(Standard)', en: '(default)' },
  'markup.indexes.descriptionHelp': {
    de: 'Freitext für die Übersicht; landet im Config-JSON als desc (vom Index-Loader ignoriert).',
    en: 'Free text for the overview; stored in the config JSON as desc (ignored by the index loader).',
  },
  'markup.indexes.descriptionHelpDetail': {
    de: 'Freitext für die Tabellen-Übersicht. Wird als „desc"-Feld im Config-JSON gespeichert und vom Index-Loader ignoriert.',
    en: 'Free text for the table overview. Stored as the “desc” field in the config JSON and ignored by the index loader.',
  },
  'markup.indexes.configLabel': { de: 'Config (JSON)', en: 'Config (JSON)' },
  'markup.indexes.configHelp': {
    de: 'tool + args (Extraktions-Template oder transform), ttlMs, aliases, domainHints, stopwords. Frei erweiterbar — der Loader liest nur bekannte Felder.',
    en: 'tool + args (extraction template or transform), ttlMs, aliases, domainHints, stopwords. Freely extensible — the loader reads only known fields.',
  },
  'markup.indexes.configHelpAria': { de: 'Hilfe zu Config', en: 'Help for config' },
  'markup.indexes.configHelpDetail': {
    de: 'JSON mit: tool (MCP-Toolname), args (freies Argument-Objekt — beim HA-Tool steckt das Extraktions-Template im Argument), optional transform (nunjucks, JSON → Pipe-Zeilen), ttlMs (Cache-Fenster), aliases, domainHints ([{re, domains}]), stopwords. Ein weiteres benanntes System = eine weitere Zeile, kein Code.',
    en: 'JSON with: tool (MCP tool name), args (free argument object — for the HA tool the extraction template lives in the argument), optional transform (nunjucks, JSON → pipe lines), ttlMs (cache window), aliases, domainHints ([{re, domains}]), stopwords. One more named system = one more line, no code.',
  },
  'markup.indexes.probeLabel': { de: 'Probe-Abfrage', en: 'Probe query' },
  'markup.indexes.probeHelp': {
    de: 'index.find mit dieser Suchphrase rendern — Ergebnis + Trace unter dem Editor.',
    en: 'Render index.find with this search phrase — result + trace below the editor.',
  },
  'markup.indexes.probeHelpAria': { de: 'Hilfe zu Probe-Abfrage', en: 'Help for probe query' },
  'markup.indexes.probeHelpDetail': {
    de: "Rendert index.find('<Probe>'[, '<Key>']) live: Ergebnis + Trace-Schritte erscheinen unter dem Editor (steht der Index gerade kalt, dauert der erste Call den TTL-Fetch lang).",
    en: "Renders index.find('<probe>'[, '<key>']) live: result + trace steps appear below the editor (if the index is cold, the first call takes the TTL fetch).",
  },
  'markup.indexes.probePlaceholder': { de: 'z. B. Stehlampe Wohnzimmer', en: 'e.g. living room floor lamp' },
  'markup.indexes.previewTitle': {
    de: 'index.find mit der Probe-Abfrage live rendern',
    en: 'Render index.find with the probe query live',
  },
  'markup.indexes.runButton': { de: 'Ausführen', en: 'Run' },

  'markup.mcp.title': { de: 'MCP-Server', en: 'MCP servers' },
  'markup.mcp.editTitle': { de: 'MCP-Server bearbeiten', en: 'Edit MCP server' },
  'markup.mcp.transportLabel': { de: 'Transport', en: 'Transport' },
  'markup.mcp.transportHttp': { de: 'Streamable HTTP', en: 'Streamable HTTP' },
  'markup.mcp.transportStdio': { de: 'stdio (lokal gestartet)', en: 'stdio (started locally)' },
  'markup.mcp.stdioHint1': {
    de: 'stdio startet einen lokalen Prozess ',
    en: 'stdio starts a local process ',
  },
  'markup.mcp.stdioHintStrong': { de: 'im Gateway-Container', en: 'inside the gateway container' },
  'markup.mcp.stdioHint2': {
    de: ' — es gibt keine URL. Trage den Befehl so ein, wie er im Container verfügbar ist (z. B. ',
    en: ' — there is no URL. Enter the command as it is available in the container (e.g. ',
  },
  'markup.mcp.stdioHint3': {
    de: '), Argumente als Komma-Liste und nötige Umgebungsvariablen als ',
    en: '), arguments as a comma-separated list and required environment variables as ',
  },
  'markup.mcp.stdioHint4': {
    de: ' je Zeile. Der Prozess läuft mit den Rechten des Containers — nur vertrauenswürdige Befehle eintragen.',
    en: ' per line. The process runs with the container\'s privileges — enter only trusted commands.',
  },
  'markup.mcp.urlLabel': { de: 'URL (Streamable HTTP)', en: 'URL (Streamable HTTP)' },
  'markup.mcp.urlPlaceholder': {
    de: 'https://<home-assistant-host>/api/mcp',
    en: 'https://<home-assistant-host>/api/mcp',
  },
  'markup.mcp.tokenLabel': {
    de: 'Bearer-Token (z. B. HA-LLAT, leer = keiner)',
    en: 'Bearer token, e.g. HA LLAT, empty = none',
  },
  'markup.mcp.headersLabel': {
    de: 'Zusätzliche HTTP-Header (Name: Wert je Zeile, leer = unverändert)',
    en: 'Additional HTTP headers (name: value per line, empty = unchanged)',
  },
  'markup.mcp.headersPlaceholder': {
    de: 'X-Portainer-API-Key: ptr_…',
    en: 'X-Portainer-API-Key: ptr_…',
  },
  'markup.mcp.commandLabel': { de: 'Befehl (im Container)', en: 'Command (in container)' },
  'markup.mcp.commandPlaceholder': {
    de: 'node_modules/.bin/mcp-searxng',
    en: 'node_modules/.bin/mcp-searxng',
  },
  'markup.mcp.argsLabel': { de: 'Argumente (Komma-getrennt)', en: 'Arguments (comma-separated)' },
  'markup.mcp.envLabel': {
    de: 'Umgebungsvariablen (KEY=WERT je Zeile)',
    en: 'Environment variables (KEY=VALUE per line)',
  },
  'markup.mcp.envPlaceholder': {
    de: 'SEARXNG_URL=http://<searxng-host>:8003',
    en: 'SEARXNG_URL=http://<searxng-host>:8003',
  },
  'markup.mcp.npmSpecLabel': {
    de: 'npm-Paket (optional, wird beim Start provisioniert)',
    en: 'npm package (optional, provisioned at startup)',
  },
  'markup.mcp.npmSpecPlaceholder': { de: '@scope/paket@1.2.3', en: '@scope/paket@1.2.3' },
  'markup.mcp.inventoryPromptLabel': {
    de: 'Agent-Inventory-Prompt (Systeme-Katalog)',
    en: 'Agent inventory prompt (system catalogue)',
  },
  'markup.mcp.inventoryPromptPlaceholder': {
    de: 'Wann nutzt der Agent dieses System und wie (Kaskaden, Eigenheiten)?',
    en: 'When does the agent use this system and how (cascades, quirks)?',
  },
  'markup.mcp.queryTools': { de: 'Tools abfragen', en: 'Query tools' },

  'markup.packages.title': { de: 'Installationspakete und Vorlagen', en: 'Installation packages and templates' },
  'markup.packages.intro1': { de: 'Installiere fertige ', en: 'Install ready-made ' },
  'markup.packages.introDrivers': { de: 'Treiber', en: 'drivers' },
  'markup.packages.intro2': {
    de: ' (verbinden SmartPilot mit einem System) und ',
    en: ' (connect SmartPilot to a system) and ',
  },
  'markup.packages.introTemplates': { de: 'Vorlagen', en: 'templates' },
  'markup.packages.intro3': { de: ' (Rezepte für Fähigkeiten) aus der ', en: ' (recipes for capabilities) from the ' },
  'markup.packages.introRegistry': { de: 'Registry', en: 'registry' },
  'markup.packages.intro4': {
    de: '. Klicke eine Kachel für Details, Konfiguration und Updates. Fähigkeiten aus Vorlagen verwaltest du auf der Seite „Fähigkeiten“.',
    en: '. Click a tile for details, configuration and updates. Capabilities from templates are managed on the “Capabilities” page.',
  },
  'markup.packages.searchPlaceholder': {
    de: 'Pakete und Vorlagen durchsuchen …',
    en: 'Search packages and templates …',
  },
  'markup.packages.searchAria': {
    de: 'Pakete und Vorlagen durchsuchen',
    en: 'Search packages and templates',
  },
  'markup.packages.filterAll': { de: 'Alle', en: 'All' },
  'markup.packages.filterAllTitle': {
    de: 'Alle Treiber und Vorlagen anzeigen',
    en: 'Show all drivers and templates',
  },
  'markup.packages.filterDrivers': { de: 'Treiber', en: 'Drivers' },
  'markup.packages.filterDriversTitle': { de: 'Nur Treiber anzeigen', en: 'Show drivers only' },
  'markup.packages.filterTemplates': { de: 'Vorlagen', en: 'Templates' },
  'markup.packages.filterTemplatesTitle': { de: 'Nur Vorlagen anzeigen', en: 'Show templates only' },
  'markup.packages.filterUpdates': { de: 'Updates (0)', en: 'Updates (0)' },
  'markup.packages.filterUpdatesTitle': {
    de: 'Nur Pakete mit verfügbarem Update anzeigen',
    en: 'Show only packages with an available update',
  },
  'markup.packages.registryRefresh': { de: 'Registry prüfen', en: 'Check registry' },
  'markup.packages.refreshTitle': {
    de: 'Registry neu abfragen und Update-Hinweise aktualisieren',
    en: 'Query the registry again and update update notices',
  },
  'markup.packages.refreshAria': {
    de: 'Registry prüfen: Registry neu abfragen und Update-Hinweise aktualisieren',
    en: 'Check registry: query the registry again and update update notices',
  },
  'markup.packages.installedHeading': { de: 'Installiert', en: 'Installed' },
  'markup.packages.availableHeading': { de: 'Verfügbar', en: 'Available' },
  'markup.packages.devtoolsSummary': { de: 'Erweitert & Sicherung', en: 'Advanced & backup' },
  'markup.packages.offlineImportHeading': { de: 'Offline-Import', en: 'Offline import' },
  'markup.packages.offlineImportHelp': {
    de: 'Manifest-JSON direkt einfügen (ohne Registry-Komfort). Gedacht für Entwicklung und Tests.',
    en: 'Paste manifest JSON directly (without registry convenience). Intended for development and tests.',
  },
  'markup.packages.previewButton': { de: 'Vorschau', en: 'Preview' },
  'markup.packages.backupHeading': { de: 'Sicherung und Rücksicherung', en: 'Backup and restore' },
  'markup.packages.backupHelp': {
    de: 'Logischer Export der Konfiguration (Settings, Prompts, Server, Funktionen, Vorgänge) — ohne Logs.',
    en: 'Logical export of the configuration (settings, prompts, servers, functions, actions) — without logs.',
  },
  'markup.packages.backupDownload': { de: 'Sicherung herunterladen', en: 'Download backup' },
  'markup.packages.backupTokensLabel': {
    de: 'Server-Auth-Tokens einschließen',
    en: 'Include server auth tokens',
  },
  'markup.packages.restoreFileLabel': { de: 'Sicherung einspielen (JSON)', en: 'Import backup (JSON)' },
  'markup.packages.restoreButton': { de: 'Rücksicherung ausführen', en: 'Run restore' },

  'markup.capabilities.newButton': { de: 'Neue Fähigkeit', en: 'New capability' },
  'markup.capabilities.intro': {
    de: 'Eine Fähigkeit ist das, was SmartPilot tatsächlich tut — angelegt aus einer Vorlage der Seite „Paketmanagement“. Vorlagen-Updates ändern bestehende Fähigkeiten nicht.',
    en: 'A capability is what SmartPilot actually does — created from a template on the “Package management” page. Template updates do not change existing capabilities.',
  },
  'markup.capabilities.searchPlaceholder': {
    de: 'Fähigkeiten durchsuchen …',
    en: 'Search capabilities …',
  },
  'markup.capabilities.searchAria': { de: 'Fähigkeiten durchsuchen', en: 'Search capabilities' },

  'markup.logs.time': { de: 'Zeit', en: 'Time' },
  'markup.logs.route': { de: 'Route', en: 'Route' },
  'markup.logs.query': { de: 'Query', en: 'Query' },
  'markup.logs.answer': { de: 'Antwort', en: 'Answer' },
  'markup.logs.duration': { de: 'Dauer', en: 'Duration' },
  'markup.logs.tokens': { de: 'Tokens', en: 'Tokens' },

  'markup.login.pageTitle': { de: 'SmartPilot Admin – Login', en: 'SmartPilot Admin – Login' },
  'markup.login.title': { de: 'SmartPilot Admin', en: 'SmartPilot Admin' },
  'markup.login.accessTokenLabel': { de: 'Access-Token', en: 'Access token' },
  'markup.login.tokenPlaceholder': { de: 'ADMIN_TOKEN eingeben', en: 'Enter ADMIN_TOKEN' },
  'markup.login.submit': { de: 'Anmelden', en: 'Sign in' },
  'markup.login.languageSwitchAria': { de: 'Sprache auswählen', en: 'Choose language' },
  'markup.login.langDe': { de: 'Deutsch', en: 'Deutsch' },
  'markup.login.langEn': { de: 'English', en: 'English' },
  'markup.login.failed': { de: 'Anmeldung fehlgeschlagen', en: 'Sign-in failed' },
  'markup.login.error': { de: 'Fehler beim Anmelden', en: 'Error while signing in' },
};
