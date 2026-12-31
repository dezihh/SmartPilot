// Stabiler Vertrag fuer die Client-Fehlergrenze (web/js/api-errors.js).
// Reihenfolge der EN-Aufloesung:
//   1. `code` aus dem JSON-Body -> API_ERROR_CODE_MESSAGES (hat Vorrang,
//      Lookup nur ueber Own-Properties auf einem null-prototypisierten Objekt).
//   2. Textmuster aus API_ERROR_PATTERNS (geordnet, je { pattern: RegExp,
//      message: string }; pattern ist verankert (^...$) und wird ohne /g-Flag
//      gegen den deutschen Originaltext getestet). Platzhalter {1}, {2}, ...
//      werden aus den Capture-Gruppen als reine Strings eingesetzt (kein
//      String.replace mit $-Mustern, keine HTML-Erzeugung).
//   3. Generische EN-Statusmeldung nach Statusklasse (ohne deutschen Rohtext).
// Pflicht fuer neue Backend-Fehler ab 0.17.0: immer einen stabilen `code`
// liefern; die Textmuster sind Uebergangs-/Prioritaetsabdeckung fuer den
// bestehenden DE-Bestand und werden nicht als Ersatz fuer Codes erweitert.
export const API_ERROR_CODE_MESSAGES = Object.assign(Object.create(null), {
  invalid_language: "Invalid language. Use 'de' or 'en'.",
  invalid_param_value: 'Parameter value is out of range or not a valid number.',
  name_conflict_exact: 'Name conflicts with an existing entry.',
  name_conflict_similar: 'Similar entries exist - confirmation required (confirmSimilar).',
  invalid_action_mode_for_rules: 'Action mode is not allowed by the capability rules (mode_from_rules).',
  dangerous_ack: 'Dangerous action: confirmation required (dangerous_ack).',
  preview_stale: 'Command not found in the current preview - please run the preview again.',
  hybrid_unavailable: 'Hybrid formulation is not available for this command.',
  assist_bad_request: 'Invalid request for the AI fill-in assistant.',
  assist_unsupported_template: 'Template is not supported for the AI fill-in assistant.',
  llm_check_required: 'AI check not passed; please run the AI check in the settings first.',
  assist_llm_error: 'The model call failed.',
  assist_invalid_response: 'The model did not return a valid response even after a repair attempt.',
  preview_invalid: 'The preview is invalid.',
  function_not_found: 'Function not found in the preview.',
  function_not_testable: 'Function cannot be tested (read-only GET-only HTTP functions without required arguments only).',
  invalid_test_args: 'Invalid test arguments (strings only, max. 2 KB total).',
  preview_test_rate_limited: 'Too many preview tests, please try again later.',
  method_not_allowed: 'Only GET requests are allowed in the test run.',
  render_failed: 'The function test failed.',
  lan_or_ssrf_blocked: 'Target blocked (private network or SSRF protection). Check LAN checkbox and URL target.',
  auth_failed: 'Authentication failed (HTTP 401/403). Check API key and permissions.',
  not_found: 'Resource not found (HTTP 404). Check URL and path.',
  http_status: 'The upstream service returned an error status.',
  timeout: 'The request timed out.',
  dns_failed: 'Host could not be resolved (DNS).',
  unreachable: 'Connection failed (network error).',
  connection_not_bound: 'HTTP connection is not bound.',
});

function rule(pattern, message) {
  return { pattern, message };
}

// Verschiebt numerische Platzhalter in einer EN-Meldung um die Zahl der
// Capture-Gruppen eines hinzugefuegten Wrappers (z. B. "Beispiel \"...\": ").
function shiftTemplate(message, offset) {
  return message.replace(/\{(\d+)\}/g, (_token, index) => `{${Number(index) + offset}}`);
}

// Geordnete Muster: spezifische Texte vor allgemeineren Varianten.
const PATTERNS = [];

// --- Auth, Rate-Limit, Query, App-Fehler ---
PATTERNS.push(
  rule(/^unauthorized$/, 'Unauthorized'),
  rule(/^zu viele Anfragen, spaeter erneut$/, 'Too many requests, please try again later'),
  rule(/^zu viele Versuche, spaeter erneut$/, 'Too many attempts, please try again later'),
  rule(/^Anfrage zu gross$/, 'Request too large'),
  rule(/^Ungueltige Anfrage$/, 'Invalid request'),
  rule(/^Interner Fehler$/, 'Internal server error'),
  rule(/^text erforderlich$/, 'text is required'),
  rule(/^text zu lang \(max\. (\d+) Zeichen\)$/, 'text too long (max. {1} characters)'),
  rule(/^language muss de oder en sein$/, "language must be 'de' or 'en'"),
  rule(/^assistant\/ui language muss de oder en sein$/, "assistant/ui language must be 'de' or 'en'"),
);

// --- Settings, Prompts, Funktionen, Aktionen, Indexe ---
PATTERNS.push(
  rule(/^settings-Objekt erforderlich$/, 'settings object is required'),
  rule(/^ungueltige ID$/, 'Invalid ID'),
  rule(/^Ungültige ID$/, 'Invalid ID'),
  rule(/^nicht gefunden$/, 'Not found'),
  rule(/^Funktion nicht gefunden$/, 'Function not found'),
  rule(/^Funktion "([^"]*)" nicht gefunden$/, 'Function "{1}" not found'),
  rule(/^Funktion ([^ ]+) nicht gefunden oder inaktiv$/, 'Function {1} not found or inactive'),
  rule(/^Tool ([^ ]+) auf keinem MCP-Server gefunden$/, 'Tool {1} not found on any MCP server'),
  rule(/^content erforderlich$/, 'content is required'),
  rule(/^Name: 2-40 Zeichen, nur a-z, 0-9, _$/, 'Name: 2-40 characters, only a-z, 0-9, _'),
  rule(/^Template fehlt$/, 'Template is missing'),
  rule(/^Draft fehlt$/, 'Draft is missing'),
  rule(/^Config ist kein gültiges JSON$/, 'Config is not valid JSON'),
  rule(/^Config braucht ein "tool"$/, 'Config requires a "tool"'),
  rule(/^Ungültiger Key \(a-z 0-9 _ -, max\. 30\)$/, 'Invalid key (a-z 0-9 _ -, max. 30)'),
  rule(
    /^Nur benannte Indexe löschbar \(Default-Index leeren statt löschen\)$/,
    'Only named indexes can be deleted (clear the default index instead)',
  ),
  rule(/^KI-Akzeptanztest fehlgeschlagen$/, 'AI acceptance test failed'),
  rule(
    /^Kein KI-Modell konfiguriert \(LLM_MODEL und LLM_BASE_URL fehlen\)\.$/,
    'No AI model configured (LLM_MODEL and LLM_BASE_URL are missing).',
  ),
  rule(/^Action konnte nicht gelesen werden$/, 'Action could not be read'),
  rule(/^Funktion konnte nicht gelesen werden$/, 'Function could not be read'),
);

// --- Input-Normalisierung Funktionen/Aktionen/Header ---
PATTERNS.push(
  rule(/^Ungültiger Modus: (.*)$/, 'Invalid mode: {1}'),
  rule(/^Ungültiger side_effect: (.*)$/, 'Invalid side_effect: {1}'),
  rule(/^tool_params: ungueltiges JSON$/, 'tool_params: invalid JSON'),
  rule(/^tool_params muss ein Objekt sein$/, 'tool_params must be an object'),
  rule(/^tool_params: ungueltiger Tool-Name (.*)$/, 'tool_params: invalid tool name {1}'),
  rule(
    /^tool_params\.([A-Za-z0-9_-]+): nicht-leeres Array aus Parameter-Keys erwartet$/,
    'tool_params.{1}: expected a non-empty array of parameter keys',
  ),
  rule(/^headers: ungültiges JSON$/, 'headers: invalid JSON'),
  rule(/^headers: JSON-Objekt erwartet$/, 'headers: JSON object expected'),
  rule(/^headers: Zeile ohne "Name: Wert": (.*)$/, 'headers: line without "Name: Value": {1}'),
  rule(
    /^headers: Objekt, JSON oder "Name: Wert"-Zeilen erwartet$/,
    'headers: expected an object, JSON, or "Name: Value" lines',
  ),
  rule(/^headers: ungültiger Name "([^"]*)"$/, 'headers: invalid name "{1}"'),
  rule(/^headers: Wert für "([^"]*)" enthält Zeilenumbruch$/, 'headers: value for "{1}" contains a line break'),
);

// --- MCP-Server ---
PATTERNS.push(
  rule(/^command ist für Transport stdio erforderlich$/, 'command is required for stdio transport'),
  rule(/^name ist erforderlich$/, 'name is required'),
  rule(/^name und url sind erforderlich$/, 'name and url are required'),
  rule(/^stdio MCP-Server hat sich beendet$/, 'stdio MCP server has exited'),
  rule(/^stdio Puffer zu gross \(kein Zeilenumbruch\)$/, 'stdio buffer too large (no line break)'),
);

// --- HTTP-Verbindungen, Base-URLs, http_headers ---
PATTERNS.push(
  rule(/^name: 2-40 Zeichen, nur a-z, 0-9, _$/, 'name: 2-40 characters, only a-z, 0-9, _'),
  rule(/^base_url: gueltige http\(s\)-URL erwartet$/, 'base_url: valid http(s) URL expected'),
  rule(/^base_url: nur http\/https$/, 'base_url: only http/https'),
  rule(
    /^base_url: Zugangsdaten gehoeren in headers, nicht in die URL$/,
    'base_url: credentials belong in headers, not in the URL',
  ),
  rule(/^base_url: ohne Query\/Fragment$/, 'base_url: no query/fragment'),
  rule(
    /^base_url zeigt ins private Netz; allow_private muss ausdruecklich gesetzt sein$/,
    'base_url points to a private network; allow_private must be set explicitly',
  ),
  rule(/^timeout_ms: 100-60000 oder leer$/, 'timeout_ms: 100-60000 or empty'),
  rule(/^path muss ein String sein$/, 'path must be a string'),
  rule(/^path muss mit genau einem \/ beginnen$/, 'path must start with a single /'),
  rule(/^path enthaelt Steuerzeichen$/, 'path contains control characters'),
  rule(/^path darf keine \.\.-Segmente enthalten$/, 'path must not contain .. segments'),
  rule(/^path verlaesst die Verbindungs-Origin$/, 'path leaves the connection origin'),
  rule(/^path verlaesst das Base-Prefix$/, 'path leaves the base prefix'),
  rule(/^ungueltiger Port "([^"]*)"$/, 'invalid port "{1}"'),
  rule(/^ungueltiger Host "([^"]*)"$/, 'invalid host "{1}"'),
  rule(/^http_headers: ungueltiges JSON$/, 'http_headers: invalid JSON'),
  rule(/^http_headers: JSON-Objekt erwartet$/, 'http_headers: JSON object expected'),
  rule(/^http_headers: Header-Objekt fuer "([^"]*)" erwartet$/, 'http_headers: expected a header object for "{1}"'),
  rule(
    /^http_headers: ungueltiger Header-Name "([^"]*)" \(([^)]*)\)$/,
    'http_headers: invalid header name "{1}" ({2})',
  ),
  rule(
    /^http_headers: Wert fuer "([^"]*)" \(([^)]*)\) muss String sein$/,
    'http_headers: value for "{1}" ({2}) must be a string',
  ),
  rule(
    /^Wert fuer "([^"]*)" \(([^)]*)\) enthaelt Steuerzeichen$/,
    'value for "{1}" ({2}) contains control characters',
  ),
  rule(/^HTTP-Verbindung "([^"]*)" unbekannt$/, 'HTTP connection "{1}" is unknown'),
  rule(/^HTTP-Verbindung "([^"]*)" ist deaktiviert$/, 'HTTP connection "{1}" is disabled'),
  rule(/^HTTP-Verbindung "([^"]*)" hat keine LAN-Freigabe$/, 'HTTP connection "{1}" has no LAN permission'),
  rule(/^query muss ein Objekt sein$/, 'query must be an object'),
  rule(/^query\.([A-Za-z0-9_.-]+) muss ein Skalar sein$/, 'query.{1} must be a scalar'),
);

// --- Pakete: Registry, Installation, Konfiguration, Backup ---
PATTERNS.push(
  rule(/^enabled muss boolean sein$/, 'enabled must be a boolean'),
  rule(/^kind muss driver, template oder capability sein$/, 'kind must be driver, template, or capability'),
  rule(
    /^Paket "([^"]*)" ist nicht installiert \(erwartet war Version ([^)]*)\)\. Bitte Vorschau neu laden\.$/,
    'Package "{1}" is not installed (expected version {2}). Please reload the preview.',
  ),
  rule(
    /^Paket "([^"]*)" ist in Version ([^ ]+) installiert, erwartet war Version ([^)]*)\. Bitte Vorschau neu laden\.$/,
    'Package "{1}" is installed in version {2}, expected version {3}. Please reload the preview.',
  ),
  rule(/^Paket "([^"]*)" ist nicht installiert$/, 'Package "{1}" is not installed'),
  rule(
    /^Paket ([a-z0-9_-]+) benoetigt Gateway >= ([0-9.]+) \(installiert: ([0-9.]+)\)\. Bitte zuerst das Gateway aktualisieren\.$/,
    'Package {1} requires Gateway >= {2} (installed: {3}). Please update the gateway first.',
  ),
  rule(
    /^"([^"]*)" ist eine Faehigkeit und wird nicht ueber die Registry-Installation aktualisiert\.$/,
    '"{1}" is a capability and cannot be updated via the registry installation.',
  ),
  rule(
    /^"([^"]*)" ist eine Faehigkeit und wird nicht ueber die Paket-Konfiguration bearbeitet\.$/,
    '"{1}" is a capability and is not edited via the package configuration.',
  ),
  rule(
    /^"([^"]*)" ist eine Faehigkeit und wird nicht ueber die Paket-Installation aktualisiert$/,
    '"{1}" is a capability and is not updated via the package installation',
  ),
  rule(/^"([^"]*)" ist als ([a-z]+) installiert, das Manifest ist ([a-z]+)\.$/, '"{1}" is installed as {2}, the manifest is {3}.'),
  rule(/^"([^"]*)" ist als ([a-z]+) installiert, das Manifest ist ([a-z]+)$/, '"{1}" is installed as {2}, the manifest is {3}'),
  rule(/^"([^"]*)" ist als ([a-z]+) installiert, keine Faehigkeit$/, '"{1}" is installed as {2}, not a capability'),
  rule(/^Faehigkeit "([^"]*)" ist nicht installiert$/, 'Capability "{1}" is not installed'),
  rule(/^Faehigkeit "([^"]*)" existiert bereits$/, 'Capability "{1}" already exists'),
  rule(/^Paket-ID "([^"]*)" ist bereits vergeben$/, 'Package ID "{1}" is already taken'),
  rule(/^Kollision mit bestehenden Eintraegen: (.*)$/, 'Collision with existing entries: {1}'),
  rule(/^Kollision mit bestehendem Eintrag: (.*)$/, 'Collision with existing entry: {1}'),
  rule(/^Manifest-id "([^"]*)" passt nicht zu "([^"]*)"$/, 'Manifest id "{1}" does not match "{2}"'),
  rule(/^Art des Manifests passt nicht zur Installation \(([^)]*)\)$/, 'Manifest kind does not match the installation ({1})'),
  rule(
    /^Registry-Eintrag ([^ ]+) ist als ([a-z]+) markiert, das Manifest ist ([a-z]+)$/,
    'Registry entry {1} is marked as {2}, the manifest is {3}',
  ),
  rule(/^HTTP (\d+) bei (.+)$/, 'HTTP {1} at {2}'),
  rule(/^Ungueltiges JSON bei (.+)$/, 'Invalid JSON at {1}'),
  rule(/^Paket fehlt im Registry-Index \(index\.json\)$/, 'Package is missing from the registry index (index.json)'),
  rule(/^Manifest von ([^ ]+) passt nicht zum Hash in index\.json$/, 'Manifest of {1} does not match the hash in index.json'),
  rule(/^Index nennt Version ([^,]+), Manifest ([^ ]+)$/, 'Index lists version {1}, manifest {2}'),
  rule(/^Manifest nicht ladbar \(HTTP (\d+) bei (.+)\)$/, 'Manifest could not be loaded (HTTP {1} at {2})'),
  rule(/^Manifest nicht ladbar \(Ungueltiges JSON bei (.+)\)$/, 'Manifest could not be loaded (invalid JSON at {1})'),
  rule(
    /^Manifest nicht ladbar \(Paket fehlt im Registry-Index \(index\.json\)\)$/,
    'Manifest could not be loaded (package is missing from the registry index (index.json))',
  ),
  rule(
    /^Manifest nicht ladbar \(Manifest von ([^ ]+) passt nicht zum Hash in index\.json\)$/,
    'Manifest could not be loaded (manifest of {1} does not match the hash in index.json)',
  ),
  rule(
    /^Manifest nicht ladbar \(Index nennt Version ([^,]+), Manifest ([^ ]+)\)$/,
    'Manifest could not be loaded (index lists version {1}, manifest {2})',
  ),
  rule(/^Diff nicht moeglich \(HTTP (\d+) bei (.+)\)$/, 'Diff not possible (HTTP {1} at {2})'),
  rule(/^Diff nicht moeglich \(Ungueltiges JSON bei (.+)\)$/, 'Diff not possible (invalid JSON at {1})'),
  rule(/^Diff nicht moeglich \(Manifest ist kein gueltiges JSON\)$/, 'Diff not possible (manifest is not valid JSON)'),
  rule(
    /^httpConnection "([^"]*)": baseUrl muss http\(s\) sein$/,
    'httpConnection "{1}": baseUrl must be http(s)',
  ),
  rule(
    /^httpConnection "([^"]*)": privates Ziel braucht allowPrivate \(LAN-Freigabe\/Haken setzen\)$/,
    'httpConnection "{1}": private target requires allowPrivate (set LAN permission/checkbox)',
  ),
  rule(/^Bestaetigung erforderlich \(confirm: true\)$/, 'Confirmation required (confirm: true)'),
  rule(/^Keine gueltige Sicherung \(kind fehlt\)$/, 'No valid backup (kind missing)'),
  rule(/^Nicht unterstuetzte formatVersion: (.*)$/, 'Unsupported formatVersion: {1}'),
);

// --- Faehigkeiten: Anlage, Vorschau, Bearbeitung, Testlauf, Assist ---
PATTERNS.push(
  rule(/^Body muss ein JSON-Objekt sein$/, 'Body must be a JSON object'),
  rule(/^templateId fehlt$/, 'templateId is missing'),
  rule(/^templateId ist zu lang$/, 'templateId is too long'),
  rule(/^title fehlt$/, 'title is missing'),
  rule(/^title darf nicht leer sein$/, 'title must not be empty'),
  rule(/^params muss ein Objekt sein$/, 'params must be an object'),
  rule(/^params\.([A-Za-z0-9_.-]+) muss ein Text- oder Zahlenwert sein$/, 'params.{1} must be a text or numeric value'),
  rule(/^decisions muss ein Objekt sein$/, 'decisions must be an object'),
  rule(/^decisions\.([A-Za-z0-9_.-]+) muss "take" oder "keep" sein$/, 'decisions.{1} must be "take" or "keep"'),
  rule(/^Vorlage "([^"]*)" ist nicht installiert$/, 'Template "{1}" is not installed'),
  rule(/^Vorlage "([^"]*)" wird nicht unterstuetzt$/, 'Template "{1}" is not supported'),
  rule(/^"([^"]*)" ist keine Vorlage \(kind=([a-z]+)\)$/, '"{1}" is not a template (kind={2})'),
  rule(/^"([^"]*)" ist keine Faehigkeit \(kind=([a-z]+)\)$/, '"{1}" is not a capability (kind={2})'),
  rule(/^Manifest der Vorlage "([^"]*)" ist nicht lesbar$/, 'Manifest of template "{1}" is not readable'),
  rule(/^ID "([^"]*)" ist bereits vergeben$/, 'ID "{1}" is already taken'),
  rule(
    /^Aehnliche Eintraege vorhanden - Bestaetigung erforderlich \(confirmSimilar\)$/,
    'Similar entries exist - confirmation required (confirmSimilar)',
  ),
  rule(
    /^Manifest-Hash weicht ab \(erwartet ([^,]*), aktuell (.*)\)$/,
    'Manifest hash differs (expected {1}, current {2})',
  ),
  rule(
    /^Parameter koennen bei einer Faehigkeit ohne gespeichertes Manifest nicht geaendert werden$/,
    'Parameters cannot be changed for a capability without a stored manifest',
  ),
  rule(
    /^LAN-Freigaben koennen bei einer Faehigkeit ohne gespeichertes Manifest nicht geaendert werden$/,
    'LAN permissions cannot be changed for a capability without a stored manifest',
  ),
  rule(
    /^Entscheidungen sind bei einer Faehigkeit ohne gespeichertes Manifest nicht erlaubt$/,
    'Decisions are not allowed for a capability without a stored manifest',
  ),
  rule(
    /^Befehl nicht in der aktuellen Vorschau gefunden - Vorschau bitte erneut ausfuehren$/,
    'Command not found in the current preview - please run the preview again',
  ),
  rule(/^formulateHybrid muss ein Boolescher Wert sein$/, 'formulateHybrid must be a boolean value'),
  rule(/^testQuestion muss ein String sein$/, 'testQuestion must be a string'),
  rule(/^testQuestion darf hoechstens (\d+) Zeichen lang sein$/, 'testQuestion must be at most {1} characters long'),
  rule(
    /^Hybrid-Formulierung ist fuer diesen Befehl nicht verfuegbar$/,
    'Hybrid formulation is not available for this command',
  ),
  rule(
    /^KI-Test nicht bestanden; bitte zuerst den KI-Test in den Einstellungen ausfuehren$/,
    'AI check not passed; please run the AI check in the settings first',
  ),
  rule(
    /^Gefaehrliche Aktion: Bestaetigung erforderlich \(dangerous_ack\)$/,
    'Dangerous action: confirmation required (dangerous_ack)',
  ),
  rule(
    /^Gefaehrliche Aktion geaendert: Bestaetigung erforderlich \(dangerous_ack\)$/,
    'Dangerous action changed: confirmation required (dangerous_ack)',
  ),
  rule(/^Vorschau ungueltig$/, 'Preview is invalid'),
  rule(/^wunsch darf nicht leer sein$/, 'wish must not be empty'),
  rule(/^wunsch darf hoechstens (\d+) Zeichen lang sein$/, 'wish must be at most {1} characters long'),
  rule(/^current muss ein Objekt sein$/, 'current must be an object'),
  rule(/^current\.([A-Za-z0-9_.-]+) ist unbekannt$/, 'current.{1} is unknown'),
  rule(/^current\.([A-Za-z0-9_.-]+) muss ein String sein$/, 'current.{1} must be a string'),
  rule(
    /^current\.([A-Za-z0-9_.-]+) ist zu lang \(hoechstens (\d+) Zeichen\)$/,
    'current.{1} is too long (at most {2} characters)',
  ),
  rule(/^Der Modellaufruf ist fehlgeschlagen\.$/, 'The model call failed.'),
  rule(
    /^Das Modell lieferte auch nach einem Reparaturversuch keine gueltige Antwort\.$/,
    'The model did not return a valid response even after a repair attempt.',
  ),
  rule(/^Titel ergibt keinen gueltigen technischen Namen \(Slug leer\)$/, 'Title does not produce a valid technical name (slug empty)'),
  rule(
    /^Titel ist zu lang fuer einen technischen Namen \(max\. (\d+) Zeichen nach Umwandlung\)$/,
    'Title is too long for a technical name (max. {1} characters after conversion)',
  ),
);

// --- Manifest-Validierung (Pakete/Faehigkeiten) ---
PATTERNS.push(
  rule(/^Manifest ist kein Objekt$/, 'Manifest is not an object'),
  rule(/^Manifest ist kein gueltiges JSON$/, 'Manifest is not valid JSON'),
  rule(/^id fehlt oder ungueltig$/, 'id is missing or invalid'),
  rule(/^version fehlt oder kein semver$/, 'version is missing or not semver'),
  rule(/^name fehlt$/, 'name is missing'),
  rule(/^summary fehlt$/, 'summary is missing'),
  rule(/^language muss ein Sprachkuerzel wie "de" sein$/, 'language must be a language code such as "de"'),
  rule(/^author muss ein String sein$/, 'author must be a string'),
  rule(/^license muss ein String sein$/, 'license must be a string'),
  rule(/^minGatewayVersion muss semver \(x\.y\.z\) sein$/, 'minGatewayVersion must be semver (x.y.z)'),
  rule(/^category muss driver, function oder mixed sein$/, 'category must be driver, function, or mixed'),
  rule(
    /^logo muss eine data:image\/\(svg\+xml\|png\);base64-URI mit max\. 16384 Zeichen sein$/,
    'logo must be a data:image/(svg+xml|png);base64 URI with max. 16384 characters',
  ),
  rule(/^guide muss ein String mit max\. 4000 Zeichen sein$/, 'guide must be a string with max. 4000 characters'),
  rule(/^servers muss ein Array sein$/, 'servers must be an array'),
  rule(/^server ohne name$/, 'server without name'),
  rule(/^server "([^"]*)": transport muss http oder stdio sein$/, 'server "{1}": transport must be http or stdio'),
  rule(/^server "([^"]*)": url erforderlich$/, 'server "{1}": url is required'),
  rule(/^server "([^"]*)": command erforderlich$/, 'server "{1}": command is required'),
  rule(/^server "([^"]*)": npmSpec muss ein nicht-leerer String sein$/, 'server "{1}": npmSpec must be a non-empty string'),
  rule(/^server "([^"]*)": headers nur bei transport http$/, 'server "{1}": headers only for http transport'),
  rule(/^server "([^"]*)": headers muss ein Objekt sein$/, 'server "{1}": headers must be an object'),
  rule(
    /^server "([^"]*)": headers braucht gueltige Namen und String-Werte$/,
    'server "{1}": headers require valid names and string values',
  ),
  rule(/^server "([^"]*)": sideEffect muss read oder write sein$/, 'server "{1}": sideEffect must be read or write'),
  rule(/^server "([^"]*)": healthTool muss ein Tool-Name sein$/, 'server "{1}": healthTool must be a tool name'),
  rule(/^httpConnections muss ein Array sein$/, 'httpConnections must be an array'),
  rule(/^httpConnection-Name ungueltig: (.*)$/, 'httpConnection name invalid: {1}'),
  rule(/^httpConnection "([^"]*)": baseUrl fehlt$/, 'httpConnection "{1}": baseUrl is missing'),
  rule(
    /^httpConnection "([^"]*)": baseUrl muss eine http\(s\)-URL ohne Zugangsdaten\/Query sein$/,
    'httpConnection "{1}": baseUrl must be an http(s) URL without credentials/query',
  ),
  rule(/^httpConnection "([^"]*)": headers muss ein Objekt sein$/, 'httpConnection "{1}": headers must be an object'),
  rule(
    /^httpConnection "([^"]*)": headers braucht gueltige Namen und String-Werte$/,
    'httpConnection "{1}": headers require valid names and string values',
  ),
  rule(/^httpConnection "([^"]*)": allowPrivate muss boolean sein$/, 'httpConnection "{1}": allowPrivate must be a boolean'),
  rule(/^httpConnection "([^"]*)": timeoutMs muss 100-60000 sein$/, 'httpConnection "{1}": timeoutMs must be 100-60000'),
  rule(
    /^httpConnection "([^"]*)": Verbindung eines url-Parameters darf kein allowPrivate setzen$/,
    'httpConnection "{1}": connection of a url parameter must not set allowPrivate',
  ),
  rule(/^functions muss ein Array sein$/, 'functions must be an array'),
  rule(/^functions muss ein nicht-leeres String-Array sein$/, 'functions must be a non-empty string array'),
  rule(/^function-Name ungueltig: (.*)$/, 'function name invalid: {1}'),
  rule(/^function "([^"]*)": template fehlt$/, 'function "{1}": template is missing'),
  rule(/^function "([^"]*)": sideEffect muss read oder write sein$/, 'function "{1}": sideEffect must be read or write'),
  rule(/^indexes muss ein Array sein$/, 'indexes must be an array'),
  rule(/^index-key ungueltig$/, 'index key invalid'),
  rule(/^index-config braucht ein "tool"$/, 'index config requires a "tool"'),
  rule(/^actions muss ein Array sein$/, 'actions must be an array'),
  rule(/^action-Name ungueltig: (.*)$/, 'action name invalid: {1}'),
  rule(
    /^action "([^"]*)": mode muss deterministic, llm oder hybrid sein$/,
    'action "{1}": mode must be deterministic, llm, or hybrid',
  ),
  rule(/^action "([^"]*)": trigger_phrases muss ein String-Array sein$/, 'action "{1}": trigger_phrases must be a string array'),
  rule(
    /^action "([^"]*)": trigger_phrases darf nach dem Trennen nicht leer sein$/,
    'action "{1}": trigger_phrases must not be empty after splitting',
  ),
  rule(
    /^action "([^"]*)": fuzzy_threshold muss zwischen 0 und 1 liegen$/,
    'action "{1}": fuzzy_threshold must be between 0 and 1',
  ),
  rule(/^action "([^"]*)": function_ref ungueltig$/, 'action "{1}": function_ref invalid'),
  rule(/^action "([^"]*)": side_effect muss read oder write sein$/, 'action "{1}": side_effect must be read or write'),
  rule(/^action "([^"]*)": confirm muss boolean sein$/, 'action "{1}": confirm must be a boolean'),
  rule(/^action "([^"]*)": mode_from_rules muss boolean sein$/, 'action "{1}": mode_from_rules must be a boolean'),
  rule(/^action "([^"]*)": mode_from_rules braucht function_ref$/, 'action "{1}": mode_from_rules requires function_ref'),
  rule(
    /^action "([^"]*)": mode_from_rules ist nur mit mode deterministic oder hybrid erlaubt$/,
    'action "{1}": mode_from_rules is only allowed with mode deterministic or hybrid',
  ),
  rule(
    /^action "([^"]*)": tool_params muss ein Objekt Tool->nicht-leeres String-Array sein$/,
    'action "{1}": tool_params must be an object mapping tool -> non-empty string array',
  ),
  rule(/^allowTools muss ein Array aus Tool-Namen sein$/, 'allowTools must be an array of tool names'),
  rule(
    /^dangerousItems muss ein Array aus nicht-leeren Hinweistexten \(max\. 300 Zeichen\) sein$/,
    'dangerousItems must be an array of non-empty notice texts (max. 300 characters)',
  ),
  rule(/^params muss ein Array sein$/, 'params must be an array'),
  rule(/^param-key ungueltig$/, 'param key invalid'),
  rule(/^param "([^"]*)": label fehlt$/, 'param "{1}": label is missing'),
  rule(
    /^param "([^"]*)": type muss text, password, number, command oder url sein$/,
    'param "{1}": type must be text, password, number, command, or url',
  ),
  rule(/^param "([^"]*)": command-Parameter darf kein default haben$/, 'param "{1}": command parameter must not have a default'),
  rule(/^param "([^"]*)": command-Parameter darf nicht secret sein$/, 'param "{1}": command parameter must not be secret'),
  rule(/^param "([^"]*)": url-Parameter braucht scope capability$/, 'param "{1}": url parameter requires scope capability'),
  rule(/^param "([^"]*)": url-Parameter darf nicht secret sein$/, 'param "{1}": url parameter must not be secret'),
  rule(
    /^param "([^"]*)": default darf hoechstens (\d+) Zeichen lang sein$/,
    'param "{1}": default must be at most {2} characters long',
  ),
  rule(/^param "([^"]*)": scope muss capability sein$/, 'param "{1}": scope must be capability'),
  rule(/^param "([^"]*)": help muss ein String sein$/, 'param "{1}": help must be a string'),
  rule(/^param "([^"]*)": multiline muss boolean sein$/, 'param "{1}": multiline must be a boolean'),
  rule(/^param "([^"]*)": multiline ist nur fuer type text erlaubt$/, 'param "{1}": multiline is only allowed for type text'),
  rule(/^param "([^"]*)": multiline darf nicht secret sein$/, 'param "{1}": multiline must not be secret'),
  rule(/^param "([^"]*)": showWhenMode muss hybrid sein$/, 'param "{1}": showWhenMode must be hybrid'),
  rule(
    /^param "([^"]*)": showWhenMode braucht scope capability$/,
    'param "{1}": showWhenMode requires scope capability',
  ),
  rule(/^param "([^"]*)": showWhenMode darf nicht secret sein$/, 'param "{1}": showWhenMode must not be secret'),
  rule(
    /^param "([^"]*)": command-Parameter darf nur einmal als shell\('([^']*)'\) in einem Funktions-Template verwendet werden$/,
    'param "{1}": command parameter must be used only once as shell(\'{2}\') in a function template',
  ),
  rule(
    /^param "([^"]*)": url-Parameter darf nur einmal als vollstaendige httpConnections\[\]\.baseUrl verwendet werden$/,
    'param "{1}": url parameter must be used only once as the complete httpConnections[].baseUrl',
  ),
  rule(
    /^param-key "cap" ist fuer den Platzhalter \$\{cap\} reserviert$/,
    'param-key "cap" is reserved for the ${cap} placeholder',
  ),
  rule(/^rules muss ein Objekt sein$/, 'rules must be an object'),
  rule(/^rules: unbekanntes Feld "([^"]*)"$/, 'rules: unknown field "{1}"'),
  rule(/^rules\.([A-Za-z0-9_]+) muss boolean sein$/, 'rules.{1} must be a boolean'),
  rule(
    /^rules\.modes muss ein nicht-leeres Array aus deterministic, llm oder hybrid sein$/,
    'rules.modes must be a non-empty array of deterministic, llm, or hybrid',
  ),
  rule(/^rules\.followUp muss inherit, yes, no oder llm sein$/, 'rules.followUp must be inherit, yes, no, or llm'),
  rule(
    /^rules\.modes enthaelt von der Vorlage nicht erlaubte Modi: (.*)$/,
    'rules.modes contains modes not allowed by the template: {1}',
  ),
  rule(
    /^rules\.([A-Za-z0-9_]+) darf nicht aktiviert werden \(Vorlage erlaubt es nicht\)$/,
    'rules.{1} must not be enabled (template does not allow it)',
  ),
  rule(/^rules\.followUpKeywords muss ein Array aus Strings sein$/, 'rules.followUpKeywords must be an array of strings'),
  rule(
    /^rules\.followUpKeywords: Eintrag laenger als (\d+) Zeichen$/,
    'rules.followUpKeywords: entry longer than {1} characters',
  ),
  rule(/^rules\.followUpKeywords: hoechstens (\d+) Eintraege$/, 'rules.followUpKeywords: at most {1} entries'),
  rule(/^ruleDefaults braucht rules$/, 'ruleDefaults requires rules'),
  rule(/^uses ist nur fuer Vorlagen erlaubt \(Treiber duerfen es nicht fuehren\)$/, 'uses is only allowed for templates (drivers must not define it)'),
  rule(/^uses muss ein Array sein$/, 'uses must be an array'),
  rule(/^uses-Eintrag muss ein Objekt sein$/, 'uses entry must be an object'),
  rule(/^uses: unbekanntes Feld "([^"]*)"$/, 'uses: unknown field "{1}"'),
  rule(/^uses\.driver fehlt oder ungueltig$/, 'uses.driver is missing or invalid'),
  rule(/^uses\.tools muss ein Array aus Tool-Namen sein$/, 'uses.tools must be an array of tool names'),
  rule(/^uses\.indexes muss ein Array aus Index-Keys sein$/, 'uses.indexes must be an array of index keys'),
  rule(/^examples muss ein Array sein$/, 'examples must be an array'),
  rule(
    /^examples ist nur fuer Vorlagen erlaubt \(Treiber duerfen es nicht fuehren\)$/,
    'examples is only allowed for templates (drivers must not define it)',
  ),
  rule(/^examples: hoechstens (\d+) Eintraege$/, 'examples: at most {1} entries'),
  rule(/^Funktion "([^"]*)" unbekannt$/, 'Function "{1}" is unknown'),
  rule(
    /^Funktion "([^"]*)" mit command-Parameter "([^"]*)" kann nicht abgewaehlt werden$/,
    'Function "{1}" with command parameter "{2}" cannot be deselected',
  ),
  rule(/^allowPrivate muss ein Array aus Parameter-Keys sein$/, 'allowPrivate must be an array of parameter keys'),
  rule(/^allowPrivate: "([^"]*)" ist kein url-Parameter$/, 'allowPrivate: "{1}" is not a url parameter'),
  rule(/^Parameter "([^"]*)" ist erforderlich$/, 'Parameter "{1}" is required'),
  rule(/^Parameter "([^"]*)": muss ein String sein$/, 'Parameter "{1}": must be a string'),
  rule(/^Parameter "([^"]*)": darf nicht leer sein$/, 'Parameter "{1}": must not be empty'),
  rule(
    /^Parameter "([^"]*)": darf hoechstens (\d+) Zeichen lang sein$/,
    'Parameter "{1}": must be at most {2} characters long',
  ),
  rule(
    /^Parameter "([^"]*)": darf keine Zeilenumbrueche enthalten \(einzeilig\)$/,
    'Parameter "{1}": must not contain line breaks (single line)',
  ),
  rule(
    /^Parameter "([^"]*)": darf keine Steuer-\/Leerzeichen enthalten$/,
    'Parameter "{1}": must not contain control/whitespace characters',
  ),
  rule(/^Parameter "([^"]*)": darf kein \$\{\.\.\.\} enthalten$/, 'Parameter "{1}": must not contain ${...}'),
  rule(
    /^Parameter "([^"]*)": darf keine Anfuehrungszeichen enthalten$/,
    'Parameter "{1}": must not contain quotation marks',
  ),
  rule(/^Parameter "([^"]*)": gueltige http\(s\)-URL erwartet$/, 'Parameter "{1}": valid http(s) URL expected'),
  rule(/^Parameter "([^"]*)": nur http\/https erlaubt$/, 'Parameter "{1}": only http/https allowed'),
  rule(/^Parameter "([^"]*)": keine Zugangsdaten in der URL$/, 'Parameter "{1}": no credentials in the URL'),
  rule(/^Parameter "([^"]*)": ohne Query\/Fragment$/, 'Parameter "{1}": no query/fragment'),
  rule(
    /^Parameter "([^"]*)": Loopback-\/Metadaten-Adressen sind nicht erlaubt$/,
    'Parameter "{1}": loopback/metadata addresses are not allowed',
  ),
  rule(/^Platzhalter ([a-z0-9_]+) hat keinen Wert$/, 'Placeholder {1} has no value'),
  rule(
    /^command-Parameter "([^"]*)" darf nur als shell\('([^']*)'\) verwendet werden$/,
    'command parameter "{1}" may only be used as shell(\'{2}\')',
  ),
);

// --- Index-Assistent ---
PATTERNS.push(
  rule(/^Draft ohne gueltiges Feld "tool"\.$/, 'Draft without a valid "tool" field.'),
  rule(/^Draft ohne gueltiges Feld "args" \(Objekt\)\.$/, 'Draft without a valid "args" field (object).'),
  rule(
    /^Tool ([^ ]+) auf keinem aktivierten MCP-Server gefunden\.$/,
    'Tool {1} not found on any enabled MCP server.',
  ),
  rule(
    /^Tool ([^ ]+) ist nicht erkennbar lesend - Probeausfuehrung abgelehnt\.$/,
    'Tool {1} is not recognizably read-only - trial execution rejected.',
  ),
  rule(/^Index-Tool meldet Fehler: (.+)$/, 'Index tool reports error: {1}'),
  rule(
    /^Nur (\d+) Eintraege geparst \(mind\. 5 erwartet\) - Extraktion passt nicht zum Datenvertrag id\|area\|state\|unit\|name\|key=value;\.\.\.$/,
    'Only {1} entries parsed (at least 5 expected) - extraction does not match the data contract id|area|state|unit|name|key=value;...',
  ),
  rule(/^Probeausfuehrung fehlgeschlagen: (.*)$/, 'Trial execution failed: {1}'),
  rule(/^Index-Tool ([^ ]+) nicht gefunden - MCP-Server aktiv\?$/, 'Index tool {1} not found - MCP server active?'),
  rule(/^Index-Tool ([^ ]+) fehlgeschlagen: (.*)$/, 'Index tool {1} failed: {2}'),
  rule(/^Index leer \(([^)]+)\): (.*)$/, 'Index empty ({1}): {2}'),
  rule(/^Entity ([^ ]+) nicht gefunden \(Index ([^)]+)\)$/, 'Entity {1} not found (index {2})'),
  rule(
    /^transform erwartet JSON, Tool-Result beginnt mit: (.*)$/,
    'transform expects JSON, tool result starts with: {1}',
  ),
);

// --- Wrapper um haeufige Validierungsdetails (core/packages.ts) ---
// Innere Meldungen kommen unveraendert aus Validator/Funktionen; Wrapper wie
// "Vorlage: ...", "ruleDefaults: ...", "Beispiel \"...\": ...", "param ...:
// default ..." und "Manifest nicht ladbar (...)" werden verankert abgebildet.
// Unbekannte oder mehrfach verschachtelte Wrapper bleiben bewusst generisch EN.
const RULE_DETAILS = [
  [/^rules muss ein Objekt sein$/, 'rules must be an object'],
  [/^rules: unbekanntes Feld "([^"]*)"$/, 'rules: unknown field "{1}"'],
  [/^rules\.([A-Za-z0-9_]+) muss boolean sein$/, 'rules.{1} must be a boolean'],
  [/^rules\.modes muss ein nicht-leeres Array aus deterministic, llm oder hybrid sein$/, 'rules.modes must be a non-empty array of deterministic, llm, or hybrid'],
  [/^rules\.followUp muss inherit, yes, no oder llm sein$/, 'rules.followUp must be inherit, yes, no, or llm'],
  [/^rules\.followUpKeywords muss ein Array aus Strings sein$/, 'rules.followUpKeywords must be an array of strings'],
  [/^rules\.followUpKeywords: Eintrag laenger als (\d+) Zeichen$/, 'rules.followUpKeywords: entry longer than {1} characters'],
  [/^rules\.followUpKeywords: hoechstens (\d+) Eintraege$/, 'rules.followUpKeywords: at most {1} entries'],
];
const RESTRICTED_RULE_DETAILS = [
  [/^rules\.([A-Za-z0-9_]+) darf nicht aktiviert werden \(Vorlage erlaubt es nicht\)$/, 'rules.{1} must not be enabled (template does not allow it)'],
  [/^rules\.modes enthaelt von der Vorlage nicht erlaubte Modi: (.*)$/, 'rules.modes contains modes not allowed by the template: {1}'],
];
for (const [inner, message] of RULE_DETAILS) {
  // normalizeRules (Vorlagen-Regeln) liefert die nicht eingeschraenkten Details.
  PATTERNS.push(rule(new RegExp(`^Vorlage: ${inner.source.slice(1)}`), `Template: ${message}`));
  PATTERNS.push(rule(new RegExp(`^ruleDefaults: ${inner.source.slice(1)}`), `ruleDefaults: ${message}`));
}
for (const [inner, message] of RESTRICTED_RULE_DETAILS) {
  PATTERNS.push(rule(new RegExp(`^ruleDefaults: ${inner.source.slice(1)}`), `ruleDefaults: ${message}`));
}

const PARAM_VALUE_DETAILS = [
  [/^muss ein String sein$/, 'must be a string'],
  [/^darf nicht leer sein$/, 'must not be empty'],
  [/^darf hoechstens (\d+) Zeichen lang sein$/, 'must be at most {1} characters long'],
  [/^darf keine Steuer-\/Leerzeichen enthalten$/, 'must not contain control/whitespace characters'],
  [/^darf kein \$\{\.\.\.\} enthalten$/, 'must not contain ${...}'],
  [/^darf keine Anfuehrungszeichen enthalten$/, 'must not contain quotation marks'],
  [/^gueltige http\(s\)-URL erwartet$/, 'valid http(s) URL expected'],
  [/^nur http\/https erlaubt$/, 'only http/https allowed'],
  [/^keine Zugangsdaten in der URL$/, 'no credentials in the URL'],
  [/^ohne Query\/Fragment$/, 'no query/fragment'],
  [/^Loopback-\/Metadaten-Adressen sind nicht erlaubt$/, 'loopback/metadata addresses are not allowed'],
];
// validateUrlValue-Fehler hinter "param \"x\": default ". Die Laengengrenze
// ist bereits ueber "param \"x\": default darf hoechstens ..." abgedeckt.
for (const [inner, message] of PARAM_VALUE_DETAILS) {
  if (inner.source.includes('hoechstens')) continue;
  PATTERNS.push(
    rule(
      new RegExp(`^param "([^"]*)": default ${inner.source.slice(1)}`),
      `param "{1}": default ${shiftTemplate(message, 1)}`,
    ),
  );
}

const EXAMPLE_DETAILS = [
  [/^label fehlt oder laenger als 60 Zeichen$/, 'label is missing or longer than 60 characters'],
  [/^description muss ein String mit max\. 200 Zeichen sein$/, 'description must be a string with max. 200 characters'],
  [/^title fehlt oder laenger als 60 Zeichen$/, 'title is missing or longer than 60 characters'],
  [/^\$\{\.\.\.\} ist in Beispielwerten nicht erlaubt$/, '${...} is not allowed in example values'],
  [/^params muss ein Objekt Key -> String sein$/, 'params must be an object mapping key -> string'],
  [/^Parameter "([^"]*)" ist nicht im Manifest definiert$/, 'Parameter "{1}" is not defined in the manifest'],
  [/^Parameter "([^"]*)" ist geheim und darf nicht im Beispiel stehen$/, 'Parameter "{1}" is secret and must not appear in the example'],
  [/^Parameter "([^"]*)" muss ein String sein$/, 'Parameter "{1}" must be a string'],
  [/^functions muss ein nicht-leeres String-Array sein$/, 'functions must be a non-empty string array'],
  [/^functions muss ein String-Array sein$/, 'functions must be a string array'],
  [/^Funktion "([^"]*)" ist doppelt$/, 'Function "{1}" is duplicated'],
  [/^Funktion "([^"]*)" unbekannt$/, 'Function "{1}" is unknown'],
];
for (const [inner, message] of EXAMPLE_DETAILS) {
  PATTERNS.push(
    rule(
      new RegExp(`^Beispiel "([^"]*)": ${inner.source.slice(1)}`),
      `Example "{1}": ${shiftTemplate(message, 1)}`,
    ),
  );
}
const EXAMPLE_COMMAND_DETAILS = [
  ...PARAM_VALUE_DETAILS,
  [/^darf keine Zeilenumbrueche enthalten \(einzeilig\)$/, 'must not contain line breaks (single line)'],
];
for (const [inner, message] of EXAMPLE_COMMAND_DETAILS) {
  PATTERNS.push(
    rule(
      new RegExp(`^Beispiel "([^"]*)": Parameter "([^"]*)": ${inner.source.slice(1)}`),
      `Example "{1}": Parameter "{2}": ${shiftTemplate(message, 2)}`,
    ),
  );
}
for (const [inner, message] of [...RULE_DETAILS, ...RESTRICTED_RULE_DETAILS]) {
  PATTERNS.push(
    rule(
      new RegExp(`^Beispiel "([^"]*)": ${inner.source.slice(1)}`),
      `Example "{1}": ${shiftTemplate(message, 1)}`,
    ),
  );
}

// Manifest-Validierungsfehler, die fetchManifest als "Manifest nicht ladbar (...)"
// verpackt (einzelner Fehler; mehrere '; '-Fehler oder doppelte Wrapper bleiben
// generische EN-Grenze).
PATTERNS.push(
  rule(
    /^Manifest nicht ladbar \(Registry-Eintrag ([^ ]+) ist als ([a-z]+) markiert, das Manifest ist ([a-z]+)\)$/,
    'Manifest could not be loaded (registry entry {1} is marked as {2}, the manifest is {3})',
  ),
  rule(/^Manifest nicht ladbar \(Manifest ist kein Objekt\)$/, 'Manifest could not be loaded (manifest is not an object)'),
  rule(/^Manifest nicht ladbar \(id fehlt oder ungueltig\)$/, 'Manifest could not be loaded (id is missing or invalid)'),
  rule(/^Manifest nicht ladbar \(version fehlt oder kein semver\)$/, 'Manifest could not be loaded (version is missing or not semver)'),
  rule(/^Manifest nicht ladbar \(name fehlt\)$/, 'Manifest could not be loaded (name is missing)'),
  rule(/^Manifest nicht ladbar \(summary fehlt\)$/, 'Manifest could not be loaded (summary is missing)'),
);

// --- Namens-/Aehnlichkeitspruefung (describeMatch in routes/capabilities.ts) ---
// Meldung: "<Kind> \"<Wert>\" aehnelt|kollidiert mit <Kind> \"<Wert>\"[(id)] [- Aehnlichkeit N]"
const KIND_EN = {
  Faehigkeit: 'Capability',
  Vorgang: 'Action',
  Funktion: 'Function',
  Ausloeser: 'Trigger',
};
for (const [fromDe, fromEn] of Object.entries(KIND_EN)) {
  for (const [toDe, toEn] of Object.entries(KIND_EN)) {
    PATTERNS.push(
      rule(
        new RegExp(`^${fromDe} "([^"]*)" aehnelt ${toDe} "([^"]*)"( \\(([^)]*)\\))? - Aehnlichkeit ([0-9.]+)$`),
        `${fromEn} "{1}" is similar to ${toEn} "{2}"{3} - similarity {5}`,
      ),
      rule(
        new RegExp(`^${fromDe} "([^"]*)" kollidiert mit ${toDe} "([^"]*)"( \\(([^)]*)\\))?$`),
        `${fromEn} "{1}" conflicts with ${toEn} "{2}"{3}`,
      ),
    );
  }
}

export const API_ERROR_PATTERNS = PATTERNS;
