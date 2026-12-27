// Reine Helfer fuer Seitenleisten-Gruppen und die Experten-Sicht (Text-/Code-
// Ebene). Keine DOM-Zugriffe: alles ist aus API-Antworten ableitbar und in
// Node testbar.

export const SIDEBAR_GROUPS = [
  { id: 'user', title: 'Anwenderbereich', tabs: ['monitor', 'capabilities', 'settings', 'maintenance'] },
  {
    id: 'expert',
    title: 'Expertenmenü',
    tabs: ['settings-advanced', 'actions', 'functions', 'indexes', 'mcp', 'logs'],
  },
];

// Ordnet eine Tab-ID der Anwender- oder Experten-Gruppe zu (unbekannt -> null).
export function sidebarGroupOf(tab) {
  const t = String(tab ?? '');
  for (const group of SIDEBAR_GROUPS) {
    if (group.tabs.includes(t)) return group.id;
  }
  return null;
}

// Expertenmenue ist standardmaessig zu; ein Experten-Tab oeffnet die Gruppe.
export function expertGroupOpenState(tab, currentOpen = false) {
  return currentOpen === true || sidebarGroupOf(tab) === 'expert';
}

// Tabs mit Editor-Ziel fuer Deep-Links und Experten-Sprung.
export const EXPERT_TARGET_TABS = ['functions', 'actions', 'indexes', 'mcp'];

// Deep-Link-Hash (#tab=functions&ref=7; Index: ref=<key>, leer = Standard)
// in ein Zielobjekt parsen. Unbekannte Tabs -> null; fehlende/ungueltige
// numerische Refs -> ref null (nur Tab). Index-Ref bleibt String, '' ist gueltig.
export function parseExpertHash(hash) {
  const raw = String(hash ?? '').replace(/^#/, '');
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  const tab = params.get('tab') ?? '';
  if (!EXPERT_TARGET_TABS.includes(tab)) return null;
  if (!params.has('ref')) return { tab, ref: null };
  const rawRef = params.get('ref') ?? '';
  if (tab === 'indexes') return { tab, ref: rawRef };
  if (!/^\d+$/.test(rawRef)) return { tab, ref: null };
  const id = Number(rawRef);
  if (!Number.isSafeInteger(id) || id <= 0) return { tab, ref: null };
  return { tab, ref: id };
}

// Zielobjekt als Deep-Link-Hash serialisieren (unbekannter Tab -> '').
export function formatExpertHash(target) {
  const tab = String(target?.tab ?? '');
  if (!EXPERT_TARGET_TABS.includes(tab)) return '';
  const ref = target?.ref;
  if (ref === null || ref === undefined) return `#tab=${encodeURIComponent(tab)}`;
  return `#tab=${encodeURIComponent(tab)}&ref=${encodeURIComponent(String(ref))}`;
}

// Prueft anhand der Live-Daten, ob das Ziel (noch) existiert.
export function expertTargetExists(target, data = {}) {
  const tab = String(target?.tab ?? '');
  const ref = target?.ref;
  if (ref === null || ref === undefined) return false;
  if (tab === 'functions' || tab === 'actions' || tab === 'mcp') {
    const list = tab === 'mcp' ? data?.servers : data?.[tab];
    return (Array.isArray(list) ? list : []).some((row) => String(row?.id) === String(ref));
  }
  if (tab === 'indexes') {
    const key = String(ref);
    return (Array.isArray(data?.indexes) ? data.indexes : []).some((row) => String(row?.key ?? '') === key);
  }
  return false;
}

export const EXPERT_KIND_LABELS = { driver: 'Treiber', template: 'Vorlage', capability: 'Fähigkeit' };

export function expertKindLabel(kind) {
  return EXPERT_KIND_LABELS[kind] ?? 'Paket';
}

export const EXPERT_ITEM_LABELS = {
  function: 'Funktion',
  action: 'Vorgang',
  httpConnection: 'HTTP-Verbindung',
  index: 'Index-Quelle',
  server: 'MCP-Server',
  allowTools: 'Allowlist',
};

export function expertItemLabel(kind) {
  return EXPERT_ITEM_LABELS[kind] ?? String(kind ?? 'Element');
}

// Manifest-JSON pretty-printed (2 Leerzeichen), robust gegen Strings/Defekte.
export function formatManifestJson(manifest) {
  let value = manifest;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return value;
    }
  }
  if (value === null || value === undefined) return '{}';
  if (typeof value !== 'object') return String(value);
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return '{}';
  }
}

// Kontextzeilen (Art, ID, Titel, Version, ggf. Vorlage/Vorlagenversion).
export function expertContextLines(info = {}) {
  const lines = [];
  const add = (label, value) => {
    const text = String(value ?? '').trim();
    if (text) lines.push([label, text]);
  };
  if (info.kind) add('Art', expertKindLabel(info.kind));
  add('ID', info.id);
  add('Titel', info.title);
  add('Version', info.version);
  if (info.templateId) {
    add('Vorlage', info.templateId);
    add('Vorlagenversion', info.templateVersion ?? '');
  }
  return lines;
}

// Enthaltene Elemente als Klartext-Zeilen (Funktion x, Vorgang y ...).
export function expertItemsList(items) {
  return (Array.isArray(items) ? items : [])
    .map((item) => `${expertItemLabel(item?.kind)} ${String(item?.name ?? '')}`.trim());
}

const CAP_PLACEHOLDER = '${cap}';

function substituteCap(value, kind, id) {
  const raw = String(value ?? '');
  if (kind !== 'capability') return raw;
  const idText = String(id ?? '');
  const slug = idText.startsWith('cap_') ? idText.slice('cap_'.length) : idText;
  return raw.split(CAP_PLACEHOLDER).join(slug);
}

function jsonBlock(heading, value) {
  return { heading, text: JSON.stringify(value ?? {}, null, 2) };
}

function parseConfig(raw) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw ?? ''));
  } catch {
    return {};
  }
}

function byName(list, name) {
  return (Array.isArray(list) ? list : []).find((row) => String(row?.name ?? '') === name) ?? null;
}

function functionEntries(manifest, live, kind, id) {
  const entries = [];
  for (const def of Array.isArray(manifest.functions) ? manifest.functions : []) {
    const name = substituteCap(def?.name, kind, id);
    const row = byName(live.functions, name);
    const blocks = [];
    blocks.push({ heading: 'Nunjucks-Template', text: String(row?.template ?? def?.template ?? '') });
    const description = row?.description ?? def?.description;
    if (description) blocks.push({ heading: 'Beschreibung', text: String(description) });
    const inventory = row?.inventory_prompt ?? def?.inventory_prompt;
    if (inventory) blocks.push({ heading: 'Agent-Inventory-Zeile', text: String(inventory) });
    const sideEffect = row?.side_effect ?? def?.sideEffect;
    if (sideEffect) blocks.push({ heading: 'Wirkung auf Index', text: String(sideEffect) });
    const parameters = row?.parameters ?? def?.parameters;
    if (parameters !== undefined && parameters !== null) blocks.push(jsonBlock('Parameter (JSON)', parameters));
    entries.push({
      name,
      blocks,
      target: row && row.id != null ? { tab: 'functions', ref: row.id } : null,
    });
  }
  return entries;
}

function actionEntries(manifest, live, kind, id) {
  const entries = [];
  for (const def of Array.isArray(manifest.actions) ? manifest.actions : []) {
    const name = substituteCap(def?.name, kind, id);
    const row = byName(live.actions, name);
    const triggers = Array.isArray(row?.triggers) ? row.triggers : Array.isArray(def?.trigger_phrases) ? def.trigger_phrases : [];
    const blocks = [
      { heading: 'Modus', text: String(row?.mode ?? def?.mode ?? '') },
      { heading: 'Trigger-Phrasen', text: triggers.length ? triggers.join('\n') : '(keine)' },
      { heading: 'Funktion (function_ref)', text: String(row?.function_ref ?? def?.function_ref ?? '(keine)') },
    ];
    const systemPrompt = row?.system_prompt ?? def?.system_prompt;
    if (systemPrompt) blocks.push({ heading: 'System-Prompt', text: String(systemPrompt) });
    const template = row?.template ?? def?.template;
    if (template) blocks.push({ heading: 'Inline-Template', text: String(template) });
    const tools = Array.isArray(row?.toolList) ? row.toolList : Array.isArray(def?.tools) ? def.tools : [];
    if (tools.length) blocks.push({ heading: 'Erlaubte Tools', text: tools.join('\n') });
    const toolParams = row?.toolParams ?? def?.tool_params;
    if (toolParams && typeof toolParams === 'object' && Object.keys(toolParams).length) {
      blocks.push(jsonBlock('Tool-Parameter (JSON)', toolParams));
    }
    entries.push({
      name,
      blocks,
      target: row && row.id != null ? { tab: 'actions', ref: row.id } : null,
    });
  }
  return entries;
}

function httpConnectionEntries(manifest, live, kind, id) {
  const entries = [];
  for (const def of Array.isArray(manifest.httpConnections) ? manifest.httpConnections : []) {
    const name = substituteCap(def?.name, kind, id);
    const row = byName(live.httpConnections, name);
    const blocks = [{ heading: 'Basis-URL', text: String(row?.base_url ?? def?.baseUrl ?? '') }];
    const description = row?.description ?? def?.description;
    if (description) blocks.push({ heading: 'Beschreibung', text: String(description) });
    const allowPrivate = row ? row.allow_private === 1 || row.allow_private === true : def?.allowPrivate === true;
    blocks.push({ heading: 'LAN-Freigabe', text: allowPrivate ? 'ja' : 'nein' });
    const headers = def?.headers;
    if (headers && typeof headers === 'object' && Object.keys(headers).length) {
      blocks.push(jsonBlock('Header (maskiert)', headers));
    }
    entries.push({ name, blocks, target: null });
  }
  return entries;
}

function indexEntries(manifest, live, kind, id) {
  const entries = [];
  const rows = Array.isArray(live.indexes) ? live.indexes : [];
  for (const def of Array.isArray(manifest.indexes) ? manifest.indexes : []) {
    const key = substituteCap(def?.key ?? '', kind, id);
    const row = rows.find((item) => String(item?.key ?? '') === key) ?? null;
    const config = row ? parseConfig(row.config) : (def?.config ?? {});
    entries.push({
      name: key || '(Standard)',
      blocks: [
        { heading: 'Key', text: key || '(Standard)' },
        jsonBlock('Config (JSON)', config),
      ],
      target: row ? { tab: 'indexes', ref: key } : null,
    });
  }
  return entries;
}

function serverEntries(manifest, live, kind, id) {
  const entries = [];
  for (const def of Array.isArray(manifest.servers) ? manifest.servers : []) {
    const name = substituteCap(def?.name, kind, id);
    const row = byName(live.servers, name);
    const transport = String(row?.transport ?? def?.transport ?? '');
    const blocks = [{ heading: 'Transport', text: transport }];
    if (transport === 'stdio') {
      const command = String(row?.command ?? def?.command ?? '');
      const args = Array.isArray(def?.args) ? def.args.join(' ') : '';
      blocks.push({ heading: 'Befehl', text: args ? `${command} ${args}`.trim() : command });
    } else {
      blocks.push({ heading: 'URL', text: String(row?.url ?? def?.url ?? '') });
    }
    const inventory = row?.inventory_prompt ?? def?.inventory_prompt;
    if (inventory) blocks.push({ heading: 'Agent-Inventory-Prompt', text: String(inventory) });
    entries.push({
      name,
      blocks,
      target: row && row.id != null ? { tab: 'mcp', ref: row.id } : null,
    });
  }
  return entries;
}

function allowToolsEntries(manifest, kind, id) {
  const tools = Array.isArray(manifest.allowTools) ? manifest.allowTools : [];
  if (!tools.length) return [];
  return [
    {
      name: 'Agent-Tool-Allowlist',
      blocks: [{ heading: 'Erlaubte Tools', text: tools.map((t) => substituteCap(t, kind, id)).join('\n') }],
      target: null,
    },
  ];
}

// Bausteine des Objekts als Abschnitte mit Monospace-Bloecken und optionalem
// Editor-Ziel (bestehende Tabs/Editoren, kein eigener Schreibweg).
export function expertSections(input = {}) {
  const kind = input.kind ?? '';
  const id = String(input.id ?? '');
  const manifest = input.manifest && typeof input.manifest === 'object' ? input.manifest : {};
  const live = input.live && typeof input.live === 'object' ? input.live : {};
  const sections = [
    { key: 'functions', title: 'Funktionen (Nunjucks-Templates)', entries: functionEntries(manifest, live, kind, id) },
    { key: 'actions', title: 'Vorgänge (Trigger, Modus, function_ref)', entries: actionEntries(manifest, live, kind, id) },
    { key: 'httpConnections', title: 'HTTP-Verbindungen', entries: httpConnectionEntries(manifest, live, kind, id) },
    { key: 'indexes', title: 'Index-Quellen', entries: indexEntries(manifest, live, kind, id) },
    { key: 'servers', title: 'MCP-Server', entries: serverEntries(manifest, live, kind, id) },
    { key: 'allowTools', title: 'Tool-Liste (Agent-Allowlist)', entries: allowToolsEntries(manifest, kind, id) },
  ].filter((section) => section.entries.length > 0);
  return {
    manifestJson: formatManifestJson(input.manifest),
    items: expertItemsList(input.items),
    sections,
  };
}
