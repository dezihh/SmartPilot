// Stabiler Vertrag fuer die Client-Fehlergrenze (web/js/api-errors.js).
// Reihenfolge der EN-Aufloesung:
//   1. `code` aus dem JSON-Body -> API_ERROR_CODE_MESSAGES (hat Vorrang).
//   2. Textmuster aus API_ERROR_PATTERNS (geordnet, je { pattern: RegExp,
//      message: string }; pattern wird verankert gegen den Rohtext getestet,
//      kein /g-Flag verwenden).
//   3. Generische EN-Statusmeldung nach Statusklasse.
// Neue Backend-Fehler ab 0.17.0 immer mit stabilem `code` liefern.
export const API_ERROR_CODE_MESSAGES = {
  invalid_language: "Invalid language. Use 'de' or 'en'.",
  dangerous_ack: 'Dangerous action: confirmation required (dangerous_ack).',
};

export const API_ERROR_PATTERNS = [];
