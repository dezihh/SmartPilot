// Texte fuer Monitor/Logs/LLM-Check/Funktionstest (AP10).
// Jeder Eintrag traegt beide Sprachen; DE ist bestandsgleich.
export const MONITOR_MESSAGES = {
  'monitor.result.route': { de: 'Route', en: 'Route' },
  'monitor.result.score': { de: 'Score', en: 'Score' },
  'monitor.result.duration': { de: 'Dauer', en: 'Duration' },
  'monitor.result.followUp': {
    de: '· Rückfrage (Session offen)',
    en: '· Follow-up (session open)',
  },
  'monitor.status.processing': { de: 'Verarbeite…', en: 'Processing…' },

  'monitor.package.functionsHint': {
    de: '{count} Funktion(en) — Vorschau im Tab „Funktionen" (lesend)',
    en: '{count} function(s) — preview in the “Functions” tab (read-only)',
  },
  'monitor.package.actionsHint': {
    de: '{count} Vorgang(e) — im Monitor bewusst auslösen',
    en: '{count} action(s) — trigger deliberately in the monitor',
  },
  'monitor.package.noServer': {
    de: 'Kein MCP-Server im Paket.',
    en: 'No MCP server in the package.',
  },
  'monitor.package.nothingToCheck': {
    de: 'Nichts zu prüfen.',
    en: 'Nothing to check.',
  },
  'monitor.package.notFound': {
    de: '{name}: nicht gefunden',
    en: '{name}: not found',
  },
  'monitor.package.ok': {
    de: '{name}: ok — {count} Werkzeug(e)',
    en: '{name}: ok — {count} tool(s)',
  },
  'monitor.package.error': {
    de: '{name}: Fehler — {reason}',
    en: '{name}: error — {reason}',
  },
  'monitor.package.unknown': {
    de: 'unbekannt',
    en: 'unknown',
  },
  'monitor.package.checkResult': {
    de: 'MCP-Prüfung (lesend):\n{lines}',
    en: 'MCP check (read-only):\n{lines}',
  },

  'monitor.logs.usage.requests': { de: 'LLM-Requests', en: 'LLM requests' },
  'monitor.logs.usage.tokensTotal': { de: 'Tokens gesamt', en: 'Total tokens' },
  'monitor.logs.usage.prompt': { de: 'Prompt', en: 'Prompt' },
  'monitor.logs.usage.completion': { de: 'Completion', en: 'Completion' },
  'monitor.logs.usage.cacheHits': {
    de: 'davon Cache-Hits',
    en: 'of which cache hits',
  },
  'monitor.logs.usage.empty': {
    de: 'Noch keine LLM-Tokens erfasst.',
    en: 'No LLM tokens recorded yet.',
  },
  'monitor.logs.loadFailed': {
    de: 'Logs fehlgeschlagen: {message}',
    en: 'Failed to load logs: {message}',
  },

  'monitor.llmCheck.status.missing': {
    de: 'Kein Modell konfiguriert',
    en: 'No model configured',
  },
  'monitor.llmCheck.status.unchecked': {
    de: 'Nicht geprüft',
    en: 'Not checked',
  },
  'monitor.llmCheck.status.passed': { de: 'Bestanden', en: 'Passed' },
  'monitor.llmCheck.status.failed': { de: 'Nicht bestanden', en: 'Failed' },
  'monitor.llmCheck.status.stale': { de: 'Veraltet', en: 'Stale' },

  'monitor.llmCheck.hint.missing': {
    de: 'Es ist kein KI-Modell eingerichtet. Normale Funktionen arbeiten ohne KI.',
    en: 'No AI model is configured. Regular features work without AI.',
  },
  'monitor.llmCheck.hint.unchecked': {
    de: 'Noch nicht geprüft. Wird beim Start automatisch geprüft, manuell jederzeit möglich.',
    en: 'Not checked yet. Checked automatically on startup, or manually at any time.',
  },
  'monitor.llmCheck.hint.passed': {
    de: 'Das Modell hat die Prüfung bestanden. Komfortfunktionen sind freigegeben.',
    en: 'The model passed the check. Convenience features are enabled.',
  },
  'monitor.llmCheck.hint.failed': {
    de: 'Das Modell hat die Prüfung nicht bestanden. Komfortfunktionen sind nicht freigegeben.',
    en: 'The model did not pass the check. Convenience features are disabled.',
  },
  'monitor.llmCheck.hint.stale': {
    de: 'Modell, Endpoint, Prüfversion oder aktive Sprache hat sich seit dem Test geändert. Bitte den Test erneut starten.',
    en: 'Model, endpoint, test version or active language has changed since the test. Please run the test again.',
  },

  'monitor.llmCheck.task.json_schema': { de: 'JSON-Antwort', en: 'JSON answer' },
  'monitor.llmCheck.task.params_extract': {
    de: 'Parameter aus Satz',
    en: 'Parameters from sentence',
  },
  'monitor.llmCheck.task.template_choice': { de: 'Vorlagenwahl', en: 'Template choice' },
  'monitor.llmCheck.task.clarify': {
    de: 'Nachfragen statt Erfinden',
    en: 'Ask instead of making things up',
  },
  'monitor.llmCheck.task.template_output': { de: 'Vorlagenausgabe', en: 'Template output' },

  'monitor.llmCheck.showTasks': {
    de: 'Aufgaben anzeigen ({count})',
    en: 'Show tasks ({count})',
  },
  'monitor.llmCheck.meta.model': { de: 'Modell: {model}', en: 'Model: {model}' },
  'monitor.llmCheck.meta.testedAt': { de: 'geprüft am {date}', en: 'tested on {date}' },

  'monitor.functionTest.invalidJson': {
    de: 'Test-Argumente: ungültiges JSON ({message})',
    en: 'Test arguments: invalid JSON ({message})',
  },
  'monitor.functionTest.expectsObject': {
    de: 'Test-Argumente: erwartet wird ein JSON-Objekt, z. B. {"query": "…"}.',
    en: 'Test arguments: a JSON object is expected, e.g. {"query": "…"}.',
  },
  'monitor.functionTest.noTrace': { de: '(keine Datenabrufe)', en: '(no data requests)' },
  'monitor.functionTest.toolFallback': { de: 'Werkzeug', en: 'Tool' },
  'monitor.functionTest.toolFailed': {
    de: 'Ein Werkzeug war nicht erreichbar/fehlgeschlagen: {details}',
    en: 'A tool was unreachable/failed: {details}',
  },
  'monitor.functionTest.traceLabel': { de: 'Trace:', en: 'Trace:' },
};
