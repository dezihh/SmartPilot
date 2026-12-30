// Typen fuer die Faehigkeiten-Seite, damit die Node-Tests sie typpruefen
// koennen. Reine Deklaration: Browser laden sie nie.
export function loadCapabilities(force?: boolean): Promise<void>;
export function openCapabilityCreate(templateId?: string | null): unknown;
export function assistFieldLabel(key: string, serverLabel?: string): string;
