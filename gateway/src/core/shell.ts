import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import type { TraceEvent } from '../types.js';

// Shell-Helper: admin-only editierbar (Templates), laeuft im Gateway-Container.
// Absicherungen: Timeout + Output-Cap, damit ein haengender Befehl die
// Alexa-Antwort nicht blockiert bzw. den Prompt sprengt. Der Befehl laeuft als
// eigene Prozessgruppe (detached), damit Timeout und Bufferlimit auch
// Kindprozesse beenden (POSIX/Linux; setsid-/daemonisierende Prozesse koennen
// sich der Gruppe entziehen).
const SHELL_TIMEOUT_MS = 5000;
const SHELL_OUTPUT_CAP = 4000;
const SHELL_MAX_BUFFER = 1024 * 1024;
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

export function runShell(
  cmd: string,
  trace: TraceEvent[],
  opts?: { timeoutMs?: number }
): Promise<string | null> {
  const timeoutMs = opts?.timeoutMs ?? SHELL_TIMEOUT_MS;
  return new Promise((resolve) => {
    const child = spawn('/bin/sh', ['-c', cmd], {
      detached: true,
      windowsHide: true,
      env: minimalShellEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    let killIssued = false;
    let bufferExceeded = false;
    let hardTimer: NodeJS.Timeout | undefined;

    const clearHardTimer = (): void => {
      if (hardTimer !== undefined) {
        clearTimeout(hardTimer);
        hardTimer = undefined;
      }
    };

    // Beendet die gesamte Prozessgruppe genau einmal; Fallback auf den
    // Shell-Prozess, falls die Gruppe nicht (mehr) existiert.
    const killGroup = (): void => {
      if (killIssued) return;
      killIssued = true;
      if (child.pid !== undefined) {
        try {
          process.kill(-child.pid, 'SIGKILL');
          return;
        } catch {
          // Gruppe nicht mehr vorhanden -> Einzelprozess-Fallback
        }
      }
      try {
        child.kill('SIGKILL');
      } catch {
        // Prozess bereits beendet
      }
    };

    const finishError = (message: string, code: string | number | null, killed: boolean): void => {
      if (settled) return;
      settled = true;
      clearHardTimer();
      child.stdout?.destroy();
      child.stderr?.destroy();
      trace.push({
        ts: Date.now(),
        step: 'template.shell.error',
        detail: {
          cmd,
          error: String(message).slice(0, 300),
          stderr: String(stderr).slice(0, 300),
          code: code ?? null,
          killed: killed === true,
        },
      });
      resolve(null);
    };

    const exceeded = (stream: 'stdout' | 'stderr'): void => {
      if (settled || bufferExceeded) return;
      bufferExceeded = true;
      killGroup();
      finishError(`${stream} maxBuffer length exceeded`, 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', false);
    };

    const decoderOut = new StringDecoder('utf8');
    const decoderErr = new StringDecoder('utf8');
    child.stdout?.on('data', (chunk: Buffer) => {
      if (settled) return;
      stdout += decoderOut.write(chunk);
      if (stdout.length > SHELL_MAX_BUFFER) exceeded('stdout');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      if (settled) return;
      stderr += decoderErr.write(chunk);
      if (stderr.length > SHELL_MAX_BUFFER) exceeded('stderr');
    });

    child.on('error', (err: NodeJS.ErrnoException) => {
      finishError(err.message, err.code ?? null, false);
    });

    child.on('close', (code) => {
      if (settled) return;
      stdout += decoderOut.end();
      stderr += decoderErr.end();
      if (code === 0) {
        settled = true;
        clearHardTimer();
        const out = `${stdout}`.trim().slice(0, SHELL_OUTPUT_CAP);
        trace.push({ ts: Date.now(), step: 'template.shell', detail: { cmd, chars: out.length } });
        resolve(out);
        return;
      }
      finishError(`Command failed: ${cmd}\n${stderr}`, code, false);
    });

    // Hard-Timer bleibt bis zum Promise-Settle aktiv: ein 'exit' der Shell
    // loescht ihn nicht, weil geerbte Pipes von Hintergrundjobs 'close'
    // hinauszogern koennen.
    hardTimer = setTimeout(() => {
      if (settled) return;
      killGroup();
      finishError(`Command failed: ${cmd}\n${stderr}`, null, true);
    }, timeoutMs);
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
