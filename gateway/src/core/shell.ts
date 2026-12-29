import { exec } from 'node:child_process';
import type { TraceEvent } from '../types.js';

// Shell-Helper: admin-only editierbar (Templates), laeuft im Gateway-Container.
// Absicherungen: Timeout + Output-Cap, damit ein haengender Befehl die
// Alexa-Antwort nicht blockiert bzw. den Prompt sprengt.
const SHELL_TIMEOUT_MS = 5000;
const SHELL_OUTPUT_CAP = 4000;
const SHELL_PATH_FALLBACK = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';

// Nutzer-Befehle aus type:"command"-Parametern werden base64-kodiert ins
// Template geschrieben (nur [A-Za-z0-9+/=]), damit weder Quotes, Backslashes
// noch Template-Syntax ({{ }}, {% %}, {# #}) in den Template-Quelltext
// gelangen oder von der Static-Extraktion als Code gelesen werden koennen.
// Vor der Ausfuehrung dekodiert der Template-Renderer den Wert wieder.
export const ENCODED_COMMAND_PREFIX = 'spcmd64:';

export function encodeShellCommand(value: string): string {
  return ENCODED_COMMAND_PREFIX + Buffer.from(value, 'utf8').toString('base64');
}

export function decodeShellCommand(raw: string): string {
  if (!raw.startsWith(ENCODED_COMMAND_PREFIX)) return raw;
  const body = raw.slice(ENCODED_COMMAND_PREFIX.length);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(body)) return raw;
  return Buffer.from(body, 'base64').toString('utf8');
}

// Minimale Umgebung fuer shell(): kein Erben von process.env (Secrets/Config
// des Gateways bleiben draussen). Nur PATH, HOME, Locale und TMPDIR.
function minimalShellEnv(): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH || SHELL_PATH_FALLBACK,
    HOME: '/tmp',
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    TMPDIR: '/tmp',
  };
}

export function runShell(cmd: string, trace: TraceEvent[]): Promise<string | null> {
  return new Promise((resolve) => {
    exec(
      cmd,
      { timeout: SHELL_TIMEOUT_MS, maxBuffer: 1024 * 1024, windowsHide: true, env: minimalShellEnv() },
      (err, stdout, stderr) => {
        if (err) {
          trace.push({
            ts: Date.now(),
            step: 'template.shell.error',
            detail: {
              cmd,
              error: String(err.message).slice(0, 300),
              stderr: String(stderr).slice(0, 300),
              code: err.code ?? null,
              killed: err.killed === true,
            },
          });
          return resolve(null);
        }
        const out = `${stdout}`.trim().slice(0, SHELL_OUTPUT_CAP);
        trace.push({ ts: Date.now(), step: 'template.shell', detail: { cmd, chars: out.length } });
        resolve(out);
      }
    );
  });
}

// Fehlertext fuer die Anzeige aus dem detail von template.shell.error.
// Pruefreihenfolge: maxBuffer-Code vor killed, weil Node bei beidem killed
// setzen kann; danach Exit-Code, dazu stderr (max. 300 Zeichen).
export function shellErrorText(detail: unknown): string {
  const d =
    detail && typeof detail === 'object' && !Array.isArray(detail)
      ? (detail as Record<string, unknown>)
      : {};
  let base: string;
  if (d.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') base = 'Ausgabe zu groß';
  else if (d.killed === true) base = 'Zeitüberschreitung (5 s)';
  else if (typeof d.code === 'number') base = `Exit-Code ${d.code}`;
  else base = typeof d.error === 'string' && d.error ? d.error.slice(0, 300) : 'Befehl fehlgeschlagen';
  const stderr = typeof d.stderr === 'string' ? d.stderr.trim().slice(0, 300) : '';
  return stderr ? `${base}: ${stderr}` : base;
}
