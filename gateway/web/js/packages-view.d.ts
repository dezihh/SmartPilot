// Typen fuer die reinen Paket-View-Helfer, damit die Node-Tests sie typpruefen koennen.
export function syncPackageTexts(): void;
export const STATE_LABELS: Record<string, string>;
export const LOGO_MAX_LENGTH: number;
export function tileStatusText(tile: Partial<PackageTile> | null | undefined): string;

export type PackageState = 'update' | 'blocked' | 'current' | 'local' | 'unknown' | 'available';
export type PackageKind = 'driver' | 'template';

export const PACKAGE_KIND_LABELS: Record<PackageKind, string>;
export function packageKindOf(raw: unknown): PackageKind;
export function packageKindLabel(kind: unknown): string;

export interface PackageTile {
  id: string;
  name: string;
  summary: string;
  version: string;
  registryVersion: string | null;
  kind: PackageKind;
  kindLabel: string;
  category: string | null;
  logo: string | null;
  initial: string;
  source: string | null;
  installed: boolean;
  installedAt: string | null;
  items: { kind: string; name: string; hash?: string }[];
  enabled: boolean;
  state: PackageState;
  stateLabel: string;
  updateAvailable: boolean;
  updateTo: string | null;
  updateLabel: string;
  blockedReason: string | null;
  reason: string | null;
  registryName: string | null;
  minGatewayVersion?: string | null;
  installedLanguage?: string | null;
  registryLanguage?: string | null;
  languageMismatch?: boolean;
}

export interface PackagesView {
  installed: PackageTile[];
  available: PackageTile[];
  registryError: string | null;
  gatewayVersion: string | null;
  updateCount: number;
  languageMismatchCount?: number;
}

export interface PreviewConflict {
  key: string;
  kind: string;
  name: string;
  decision: 'keep' | 'take';
}

export interface PreviewCounts {
  added: number;
  changed: number;
  removed: number;
  restored: number;
  keptLocal: number;
  keptShared: number;
  kept: number;
  conflicts: number;
  unchanged: number;
}

export interface UpdatePreview {
  lines: string[];
  counts: PreviewCounts;
  conflicts: PreviewConflict[];
  decisions: Record<string, 'keep' | 'take'>;
  restartRequired: boolean;
  npmServers: string[];
  restartHint: string;
  summary: string;
}

export function isLogoDataUri(value: unknown): value is string;
export function initialFor(name?: unknown, fallback?: string): string;
export function derivePackageState(
  installedPkg: Record<string, unknown> | null | undefined,
  registryEntry: Record<string, unknown> | null | undefined,
  opts?: { registryError?: string | null; gatewayVersion?: string; registryAvailable?: boolean; registry?: unknown },
): { state: PackageState; reason?: string | null; update?: { from: unknown; to: unknown } };
export function baseLanguageTag(value: unknown): string | null;
export function derivePackageTiles(input?: {
  installed?: Record<string, unknown>[];
  registry?: Record<string, unknown>[] | null;
  registryError?: string | null;
  gatewayVersion?: string;
  language?: string | null;
}): PackagesView;
export function filterPackageTiles(tiles?: PackageTile[] | null, opts?: { query?: string; onlyUpdates?: boolean; kind?: string }): PackageTile[];
export function paramForm(
  manifest: { params?: unknown[] },
  current?: Record<string, string>,
  opts?: { allowPrivate?: unknown; assistCommandNote?: boolean },
): string;
export function singleLineValue(raw: unknown): string;
export const MULTILINE_PARAM_MAX_LENGTH: number;
export function isMultilineParam(param: unknown): boolean;
export const HYBRID_SENDER_HINT: string;
export function isLongTextParam(param: unknown): boolean;
export function templateDescriptionHtml(cfg?: unknown): string;
export function templateHeadHtml(cfg?: unknown, opts?: { name?: unknown; version?: unknown }): string;
export const ASSIST_WISH_MAX_LENGTH: number;
export const ASSIST_PRIVACY_HINT: string;
export const ASSIST_DISABLED_HINT: string;
export const ASSIST_UNVERIFIED_LABEL: string;
export const ASSIST_WISH_EMPTY_ERROR: string;
export const ASSIST_WISH_TOO_LONG_ERROR: string;
export interface AssistField {
  key: string;
  label: string;
}
export type AssistFieldSource = {
  fields?: unknown;
  fieldKeys?: unknown;
  assistFields?: unknown;
  cfg?: unknown;
  templateId?: unknown;
};
export function assistSupported(cfg?: unknown): boolean;
export function assistBlocked(cfg?: unknown): boolean;
export function assistFields(cfg?: unknown, templateId?: unknown): AssistField[];
export function assistSectionHtml(cfg?: unknown, opts?: { hidden?: boolean; templateId?: unknown }): string;
export function capabilityTitlePlaceholder(templateId?: unknown): string;
export function assistWishPlaceholder(cfg?: unknown, templateId?: unknown): string;
export function assistSuggestFunctions(cfg?: unknown, templateId?: unknown): boolean;
export function assistSupportsTestTool(cfg?: unknown, templateId?: unknown): boolean;
export function assistSuggestedFunctions(suggestion?: unknown, opts?: AssistFieldSource & { suggestFunctions?: boolean; functions?: unknown }): string[];
export function assistOverwrittenFunctions(
  currentNames: unknown,
  suggestion?: unknown,
  opts?: AssistFieldSource & { suggestFunctions?: boolean; functions?: unknown },
): string[];
export function buildAssistRequest(opts?: AssistFieldSource & {
  cfg?: unknown;
  templateId?: unknown;
  wish?: unknown;
  current?: Record<string, unknown> | null;
  functions?: unknown;
  params?: unknown;
  context?: {
    params?: Record<string, unknown>;
    functions?: unknown;
    allowPrivate?: unknown;
    dangerousAck?: unknown;
  };
}): {
  templateId: string;
  wish: string;
  current?: Record<string, unknown>;
  context: {
    params: Record<string, string>;
    functions: string[];
    allowPrivate: string[];
    dangerousAck?: boolean;
  };
};
export function assistApplyValues(suggestion?: unknown, opts?: AssistFieldSource | AssistField[]): Record<string, string>;
export function assistOverwrittenFields(fields?: Record<string, unknown>, suggestion?: unknown, opts?: AssistFieldSource | AssistField[]): string[];
export function assistCardNotesHtml(opts?: AssistFieldSource & {
  overwritten?: unknown;
  overwrittenFunctions?: unknown;
}): string;
export function assistSuggestionHtml(
  response?: unknown,
  opts?: AssistFieldSource & {
    overwritten?: unknown;
    overwrittenFunctions?: unknown;
    templateId?: unknown;
    suggestFunctions?: boolean;
    functions?: unknown;
  },
): string;
export function isCapabilityOnlyParam(param: unknown): boolean;
export function templateParamList(params: unknown): unknown[];
export function commandRiskHtml(opts?: {
  commands?: { name?: unknown; command?: unknown }[] | unknown;
  reasons?: unknown;
  changes?: { name?: unknown; from?: unknown; to?: unknown }[] | unknown;
  urlChanges?: { name?: unknown; from?: unknown; to?: unknown }[] | unknown;
  ackId?: unknown;
}): string;
export function guideHtml(guide: unknown, opts?: { open?: boolean }): string;
export const TEMPLATE_DIALOG_HINT: string;
export const TEMPLATE_SHELL_HINT: string;
export function packageGuideHtml(kind: unknown, guide: unknown): string;
export const LEGACY_CAPABILITY_HINT: string;
export function capabilityQuestionsHtml(cfg?: {
  legacy?: unknown;
  params?: unknown[];
  values?: Record<string, string>;
  allowPrivate?: unknown;
} | null): string;
export function dependentLines(info?: {
  stops?: { kind?: string; name?: string }[];
  shared?: { kind?: string; name?: string; packages?: string[] }[];
  dependents?: { action?: string; via?: string; target?: string }[];
} | null): { stops: string[]; shared: string[]; dependents: string[] };
export function dangerAckRequired(danger?: { dangerous?: unknown; dangerousItems?: unknown } | null, kind?: unknown): boolean;
export function dangerAckSatisfied(required: unknown, checked: unknown): boolean;
export function newDangerItems(installedItems: unknown, nextItems: unknown): string[];
export function templateDangerHtml(preview?: { dangerous?: unknown; dangerousItems?: unknown; usesShell?: unknown } | null, isTemplate?: unknown): string;
export function configDangerHtml(cfg?: { dangerous?: unknown; dangerousItems?: unknown } | null): string;
export const CONFIG_DANGER_ACK_LABEL: string;
export function isDangerAckRejection(err?: unknown): boolean;
export function configSaveControl(ackRequired: unknown, ackChecked: unknown): { showAck: boolean; saveDisabled: boolean };
export function localDeviationCount(preview: unknown): number;
export function updateNotice(version: unknown, preview: unknown): string;
export function buildInstallBody(opts?: {
  params?: Record<string, string>;
  dangerousAck?: unknown;
  decisions?: Record<string, 'keep' | 'take'>;
  expectedVersion?: unknown;
  manifest?: unknown;
}): Record<string, unknown>;
export function defaultConflictDecisions(keys: unknown, decisions?: Record<string, string>): Record<string, 'keep' | 'take'>;
export function restartHint(required: unknown, npmServers?: unknown): string;
export function diffPreview(diff: unknown): UpdatePreview;
export function installPreview(input: unknown): UpdatePreview;
export function updatePreview(payload: unknown): UpdatePreview;
export function emptyDiffMessage(opts?: { mode?: string; installedVersion?: unknown; targetVersion?: unknown }): string;

export type RuleMode = 'deterministic' | 'llm' | 'hybrid';
export type RuleFollowUp = 'inherit' | 'yes' | 'no' | 'llm';

export interface PackageRules {
  write: boolean;
  confirm: boolean;
  ssml: boolean;
  askWhenUnsure: boolean;
  index: boolean;
  internet: boolean;
  shell: boolean;
  modes: RuleMode[];
  followUp: RuleFollowUp;
  followUpKeywords: string[];
}

export interface RuleSwitchControl {
  key: 'write' | 'confirm' | 'ssml' | 'askWhenUnsure' | 'index' | 'internet' | 'shell';
  label: string;
  help: string;
  risky: boolean;
  checked: boolean;
  locked: boolean;
  lockReason: string | null;
}

export interface RuleModeControl {
  mode: RuleMode;
  label: string;
  checked: boolean;
  locked: boolean;
  lockReason: string | null;
}

export interface RuleFollowUpControl {
  value: RuleFollowUp;
  templateValue: RuleFollowUp;
  options: { value: string; label: string }[];
}

export interface RuleControlsView {
  template: PackageRules;
  current: PackageRules;
  switches: RuleSwitchControl[];
  modes: RuleModeControl[];
  followUp: RuleFollowUpControl;
  selectedMode?: RuleMode | null;
}

export interface WorkModeSlot {
  mode: RuleMode;
  label: string;
  description: string;
  allowed: boolean;
  checked: boolean;
  locked: boolean;
  lockReason: string | null;
}

export interface WorkModeState {
  template: PackageRules;
  current: PackageRules;
  switches: RuleSwitchControl[];
  followUp: RuleFollowUpControl;
  modeControls: RuleModeControl[];
  slots: WorkModeSlot[];
  selectedMode: RuleMode | null;
  interactive: boolean;
  statusLine: string;
  hint: string;
  shellAllowed: boolean;
  shellWarning: boolean;
  templateId: string;
}

export const RULE_MODES: RuleMode[];
export const WORK_MODES: RuleMode[];
export const MODE_LABELS: Record<RuleMode, string>;
export const MODE_DESCRIPTIONS: Record<RuleMode, string>;
export const FOLLOWUP_MODES: RuleFollowUp[];
export const FOLLOWUP_LABELS: Record<RuleFollowUp, string>;
export const FOLLOWUP_OPTIONS: { value: string; label: string }[];
export const FOLLOWUP_HELP: string;
export const FOLLOWUP_KEYWORDS_HELP: string;
export const MODES_HELP: string;
export function manifestHasRuleActions(manifest?: unknown): boolean;
export function configHasRuleActions(cfg?: unknown): boolean;
export function fixedModeReason(templateId?: unknown): string;
export const DEFAULT_RULES: PackageRules;
export const RULE_DEFS: { key: string; label: string; help: string; risky?: boolean }[];
export function normalizeRuleInput(raw: unknown, base?: unknown): PackageRules;
export function ruleControls(templateRaw?: unknown, currentRaw?: unknown, defaultsRaw?: unknown): RuleControlsView;
export function workModeState(opts?: {
  templateRules?: unknown;
  currentRules?: unknown;
  ruleDefaults?: unknown;
  hasRuleActions?: boolean;
  templateId?: unknown;
  manifest?: unknown;
  legacy?: boolean;
  editing?: boolean;
}): WorkModeState;
export function clampRulesToTemplate(templateRaw: unknown, selectionRaw: unknown, defaultsRaw?: unknown): PackageRules;
export function rulesSelectionError(templateRaw: unknown, selectionRaw: unknown): string | null;
export function ruleSummary(rulesRaw?: unknown): string[];
export function actionSaveErrorText(error?: unknown): string;
export function parseFollowUpKeywords(raw: unknown): string[];
export function normalizeFollowUpKeywords(raw: unknown): string[];
export function followUpLabel(rulesRaw?: unknown): string;

export interface CapabilityTile {
  id: string;
  title: string;
  initial: string;
  templateId: string | null;
  templateTitle: string;
  enabled: boolean;
  statusText: string;
  attention: boolean;
  attentionLabel: string;
  deviation: string | null;
  hints: string[];
  rules: PackageRules | null;
  followUpLabel: string | null;
  version: string;
  installedAt: string | null;
  items: { kind: string; name: string; hash?: string }[];
}

export interface NameMatch {
  kind?: string;
  value?: string;
  existingKind?: string;
  existingValue?: string;
  existingId?: string;
  score?: number;
}

export function describeNameMatch(match?: NameMatch | null): string;
export function similarHints(similar: unknown): string[];
export function deriveCapabilityTiles(input?: { capabilities?: Record<string, unknown>[] } | Record<string, unknown>[]): CapabilityTile[];
export function filterCapabilities(tiles: CapabilityTile[] | null | undefined, opts?: { query?: string }): CapabilityTile[];

export interface CapabilityPreviewModel {
  ok: boolean;
  errors: string[];
  title: string | null;
  slug: string | null;
  functions: string[];
  actions: { name: string; mode: string; modeLabel: string; triggers: string[]; systemPrompt: string }[];
  httpConnections: string[];
  indexes: string[];
  rules: PackageRules | null;
  similar: string[];
  needsConfirm: boolean;
  dangerous: boolean;
  dangerousItems: string[];
  infoItems: string[];
  commands: { name: string; command: string }[];
  connections: { name: string; baseUrl: string; allowPrivate: boolean }[];
  urlChanges: { name: string; from: string; to: string }[];
}

export function capabilityPreviewModel(preview: unknown): CapabilityPreviewModel;
export function previewRunErrorText(code: unknown, message?: string): string;
export function previewRunResultHtml(result: unknown): string;
export function previewCreateLines(model: Partial<CapabilityPreviewModel> | null | undefined): string[];
export interface FormState {
  title: string;
  params: Record<string, string>;
  rules: PackageRules;
  functions: string[];
  allowPrivate: string[];
}
export function emptyFormState(opts?: {
  params?: unknown;
  functions?: unknown;
  templateRules?: unknown;
  ruleDefaults?: unknown;
  values?: unknown;
  cfgValues?: unknown;
  allowPrivate?: unknown;
}): FormState;
export function exampleFormState(opts?: {
  params?: unknown;
  functions?: unknown;
  templateRules?: unknown;
  ruleDefaults?: unknown;
  example?: unknown;
  current?: { params?: unknown; allowPrivate?: unknown };
  currentValues?: unknown;
  allowPrivate?: unknown;
}): FormState;
export function hasLosableValues(opts?: {
  params?: unknown;
  currentParams?: unknown;
  title?: unknown;
  functions?: unknown;
  currentFunctions?: unknown;
  templateRules?: unknown;
  ruleDefaults?: unknown;
  currentRules?: unknown;
  exampleId?: unknown;
  assistSuggestion?: unknown;
  previewVisible?: unknown;
}): boolean;
export function capabilityAckSignature(source?: unknown): string;
export function confirmSimilarSatisfied(required: unknown, checked: unknown): boolean;
export function buildCapabilityCreateBody(opts?: {
  templateId?: unknown;
  title?: unknown;
  params?: Record<string, unknown>;
  rules?: Partial<PackageRules>;
  functions?: unknown;
  allowPrivate?: unknown;
  confirmSimilar?: unknown;
  dangerousAck?: unknown;
}): Record<string, unknown>;
export function buildCapabilityPatchBody(opts?: {
  title?: unknown;
  params?: Record<string, unknown>;
  rules?: Partial<PackageRules>;
  functions?: unknown;
  allowPrivate?: unknown;
  confirmSimilar?: unknown;
  expectedManifestHash?: unknown;
  dangerousAck?: unknown;
}): Record<string, unknown>;

export interface CapabilityEffectGroups {
  warn: string[];
  stays: string[];
  hint: string[];
}

export function capabilityEffectLines(source: {
  capabilities?: unknown;
  effects?: { capabilities?: unknown } | null;
} | null | undefined): CapabilityEffectGroups;
