// AP9: Timeout/Bufferlimit beendet die gesamte Prozessgruppe der Shell,
// Hintergrundjobs mit geerbten Pipes haengen die Promise nicht auf.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runShell, shellErrorText } from '../src/core/shell.js';
import type { TraceEvent } from '../src/types.js';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function readPid(pidFile: string, deadlineMs = 1500): Promise<number> {
  const deadline = Date.now() + deadlineMs;
  while (Date.now() < deadline) {
    if (existsSync(pidFile)) {
      const match = /^(\d+)\s*$/m.exec(readFileSync(pidFile, 'utf8'));
      if (match) {
        const pid = Number(match[1]);
        if (pid > 1) return pid;
      }
    }
    await sleep(10);
  }
  assert.fail(`PID-Datei ${pidFile} wurde nicht geschrieben`);
}

function processGone(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ESRCH') return true;
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const closeParen = stat.lastIndexOf(')');
    return closeParen >= 0 && stat.slice(closeParen + 2, closeParen + 3) === 'Z';
  } catch {
    // /proc-Eintrag verschwunden
    return true;
  }
}

async function waitForProcessGone(pid: number, deadlineMs = 1800): Promise<void> {
  const deadline = Date.now() + deadlineMs;
  while (Date.now() < deadline) {
    if (processGone(pid)) return;
    await sleep(20);
  }
  assert.fail(`Kindprozess ${pid} lebt nach dem Timeout noch`);
}

test('runShell: Timeout beendet die gesamte Prozessgruppe', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'shell-pg-'));
  const pidFile = join(dir, 'child.pid');
  try {
    const trace: TraceEvent[] = [];
    const started = Date.now();
    const out = await runShell(`sleep 30 & echo $! > '${pidFile}'; wait`, trace, { timeoutMs: 250 });
    const elapsed = Date.now() - started;
    assert.equal(out, null);
    assert.ok(elapsed < 2000, `Timeout brauchte ${elapsed} ms`);
    const detail = trace.find((t) => t.step === 'template.shell.error')?.detail as Record<string, unknown>;
    assert.ok(detail, 'template.shell.error erwartet');
    assert.equal(detail.code, null);
    assert.equal(detail.killed, true);
    assert.equal(shellErrorText(detail), 'Zeitüberschreitung (5 s)');
    const pid = await readPid(pidFile);
    await waitForProcessGone(pid);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runShell: Hintergrundjob mit geerbter Pipe haengt die Promise nicht auf', async () => {
  const trace: TraceEvent[] = [];
  const started = Date.now();
  const out = await runShell('sleep 30 &', trace, { timeoutMs: 200 });
  const elapsed = Date.now() - started;
  assert.equal(out, null);
  assert.ok(elapsed < 2000, `Timeout brauchte ${elapsed} ms`);
  const detail = trace.find((t) => t.step === 'template.shell.error')?.detail as Record<string, unknown>;
  assert.ok(detail, 'template.shell.error erwartet');
  assert.equal(detail.code, null);
  assert.equal(detail.killed, true);
  assert.equal(shellErrorText(detail), 'Zeitüberschreitung (5 s)');
});

test('runShell: Normalfall liefert getrimmte Ausgabe mit Umlauten', async () => {
  const trace: TraceEvent[] = [];
  const out = await runShell("printf 'äöü\\nHello\\n'", trace);
  assert.equal(out, 'äöü\nHello');
  const entry = trace.find((t) => t.step === 'template.shell');
  assert.ok(entry);
  assert.equal((entry.detail as { chars?: number }).chars, out?.length);
});

test('runShell: Exit-Code und stderr bleiben im Trace', async () => {
  const trace: TraceEvent[] = [];
  const out = await runShell('echo kaputt >&2; exit 7', trace);
  assert.equal(out, null);
  const detail = trace.find((t) => t.step === 'template.shell.error')?.detail as Record<string, unknown>;
  assert.ok(detail, 'template.shell.error erwartet');
  assert.equal(detail.code, 7);
  assert.equal(detail.killed, false);
  assert.equal(detail.stderr, 'kaputt\n');
  assert.equal(detail.error, 'Command failed: echo kaputt >&2; exit 7\nkaputt\n');
  assert.equal(shellErrorText(detail), 'Exit-Code 7: kaputt');
});

test('runShell: 1-MB-Bufferlimit meldet Ausgabe zu gross und beendet die Gruppe', async () => {
  const trace: TraceEvent[] = [];
  const started = Date.now();
  const out = await runShell("head -c 2000000 /dev/zero | tr '\\0' x", trace, { timeoutMs: 4000 });
  const elapsed = Date.now() - started;
  assert.equal(out, null);
  assert.ok(elapsed < 2000, `Bufferlimit brauchte ${elapsed} ms`);
  const detail = trace.find((t) => t.step === 'template.shell.error')?.detail as Record<string, unknown>;
  assert.ok(detail, 'template.shell.error erwartet');
  assert.equal(detail.code, 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER');
  assert.equal(detail.killed, false);
  assert.equal(detail.error, 'stdout maxBuffer length exceeded');
  assert.equal(shellErrorText(detail), 'Ausgabe zu groß');
});
