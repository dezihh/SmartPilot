// Reine Helfer fuer Seitenleisten-Gruppen und die Experten-Sicht (Text-/Code-
// Ebene). Keine DOM-Zugriffe: alles ist aus API-Antworten ableitbar und in
// Node testbar.
import { t } from './i18n.js';

export const SIDEBAR_GROUPS = [
  {
    id: 'user',
    get title() { return t('expert.sidebar.userArea'); },
    tabs: ['monitor', 'capabilities', 'settings', 'maintenance'],
  },
  {
    id: 'expert',
    get title() { return t('expert.sidebar.expertMenu'); },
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

export const EXPERT_KIND_LABELS = {
  get driver() { return t('expert.kind.driver'); },
  get template() { return t('expert.kind.template'); },
  get capability() { return t('expert.kind.capability'); },
};

export function expertKindLabel(kind) {
  return Object.hasOwn(EXPERT_KIND_LABELS, kind) ? EXPERT_KIND_LABELS[kind] : t('expert.kind.package');
}

export const EXPERT_ITEM_LABELS = {
  get function() { return t('expert.item.function'); },
  get action() { return t('expert.item.action'); },
  get httpConnection() { return t('expert.item.httpConnection'); },
  get index() { return t('expert.item.index'); },
  get server() { return t('expert.item.server'); },
  get allowTools() { return t('expert.item.allowTools'); },
};

export function expertItemLabel(kind) {
  return Object.hasOwn(EXPERT_ITEM_LABELS, kind)
    ? EXPERT_ITEM_LABELS[kind]
    : String(kind ?? t('expert.item.element'));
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
  if (info.kind) add(t('expert.context.kind'), expertKindLabel(info.kind));
  add(t('expert.context.id'), info.id);
  add(t('expert.context.title'), info.title);
  add(t('expert.context.version'), info.version);
  if (info.templateId) {
    add(t('expert.context.template'), info.templateId);
    add(t('expert.context.templateVersion'), info.templateVersion ?? '');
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
    blocks.push({ heading: t('expert.heading.nunjucksTemplate'), text: String(row?.template ?? def?.template ?? '') });
    const description = row?.description ?? def?.description;
    if (description) blocks.push({ heading: t('expert.heading.description'), text: String(description) });
    const inventory = row?.inventory_prompt ?? def?.inventory_prompt;
    if (inventory) blocks.push({ heading: t('expert.heading.inventoryLine'), text: String(inventory) });
    const sideEffect = row?.side_effect ?? def?.sideEffect;
    if (sideEffect) blocks.push({ heading: t('expert.heading.indexEffect'), text: String(sideEffect) });
    const parameters = row?.parameters ?? def?.parameters;
    if (parameters !== undefined && parameters !== null) blocks.push(jsonBlock(t('expert.heading.parametersJson'), parameters));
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
    const none = t('expert.none');
    const blocks = [
      { heading: t('expert.heading.mode'), text: String(row?.mode ?? def?.mode ?? '') },
      { heading: t('expert.heading.triggerPhrases'), text: triggers.length ? triggers.join('\n') : none },
      { heading: t('expert.heading.functionRef'), text: String(row?.function_ref ?? def?.function_ref ?? none) },
    ];
    const systemPrompt = row?.system_prompt ?? def?.system_prompt;
    if (systemPrompt) blocks.push({ heading: t('expert.heading.systemPrompt'), text: String(systemPrompt) });
    const template = row?.template ?? def?.template;
    if (template) blocks.push({ heading: t('expert.heading.inlineTemplate'), text: String(template) });
    const tools = Array.isArray(row?.toolList) ? row.toolList : Array.isArray(def?.tools) ? def.tools : [];
    if (tools.length) blocks.push({ heading: t('expert.heading.allowedTools'), text: tools.join('\n') });
    const toolParams = row?.toolParams ?? def?.tool_params;
    if (toolParams && typeof toolParams === 'object' && Object.keys(toolParams).length) {
      blocks.push(jsonBlock(t('expert.heading.toolParametersJson'), toolParams));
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
    const blocks = [{ heading: t('expert.heading.baseUrl'), text: String(row?.base_url ?? def?.baseUrl ?? '') }];
    const description = row?.description ?? def?.description;
    if (description) blocks.push({ heading: t('expert.heading.description'), text: String(description) });
    const allowPrivate = row ? row.allow_private === 1 || row.allow_private === true : def?.allowPrivate === true;
    blocks.push({ heading: t('expert.heading.lanAccess'), text: allowPrivate ? t('expert.bool.yes') : t('expert.bool.no') });
    const headers = def?.headers;
    if (headers && typeof headers === 'object' && Object.keys(headers).length) {
      blocks.push(jsonBlock(t('expert.heading.headersMasked'), headers));
    }
    const connectionId = row && row.id != null ? row.id : null;
    const connection = connectionId !== null
      ? {
          id: connectionId,
          name: String(row.name ?? name),
          base_url: String(row.base_url ?? def?.baseUrl ?? ''),
          allow_private: allowPrivate,
          timeout_ms: row.timeout_ms ?? null,
          description: String(row.description ?? def?.description ?? ''),
          headers: headers && typeof headers === 'object' && !Array.isArray(headers) ? headers : null,
          enabled: row.enabled !== 0 && row.enabled !== false,
        }
      : null;
    entries.push({ name, blocks, target: null, connectionId, connection });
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
    const standard = t('expert.index.standard');
    entries.push({
      name: key || standard,
      blocks: [
        { heading: t('expert.heading.key'), text: key || standard },
        jsonBlock(t('expert.heading.configJson'), config),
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
    const blocks = [{ heading: t('expert.heading.transport'), text: transport }];
    if (transport === 'stdio') {
      const command = String(row?.command ?? def?.command ?? '');
      const args = Array.isArray(def?.args) ? def.args.join(' ') : '';
      blocks.push({ heading: t('expert.heading.command'), text: args ? `${command} ${args}`.trim() : command });
    } else {
      blocks.push({ heading: t('expert.heading.url'), text: String(row?.url ?? def?.url ?? '') });
    }
    const inventory = row?.inventory_prompt ?? def?.inventory_prompt;
    if (inventory) blocks.push({ heading: t('expert.heading.inventoryPrompt'), text: String(inventory) });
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
      name: t('expert.allowlist.name'),
      blocks: [{ heading: t('expert.heading.allowedTools'), text: tools.map((tool) => substituteCap(tool, kind, id)).join('\n') }],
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
    { key: 'functions', title: t('expert.section.functions'), entries: functionEntries(manifest, live, kind, id) },
    { key: 'actions', title: t('expert.section.actions'), entries: actionEntries(manifest, live, kind, id) },
    { key: 'httpConnections', title: t('expert.section.httpConnections'), entries: httpConnectionEntries(manifest, live, kind, id) },
    { key: 'indexes', title: t('expert.section.indexes'), entries: indexEntries(manifest, live, kind, id) },
    { key: 'servers', title: t('expert.section.servers'), entries: serverEntries(manifest, live, kind, id) },
    { key: 'allowTools', title: t('expert.section.allowTools'), entries: allowToolsEntries(manifest, kind, id) },
  ].filter((section) => section.entries.length > 0);
  return {
    manifestJson: formatManifestJson(input.manifest),
    items: expertItemsList(input.items),
    sections,
  };
}
