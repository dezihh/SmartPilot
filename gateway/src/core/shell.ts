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
            detail: { cmd, error: String(err.message).slice(0, 300), stderr: String(stderr).slice(0, 300) },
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
