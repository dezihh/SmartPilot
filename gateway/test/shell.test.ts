import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runShell } from '../src/core/shell.js';
import type { TraceEvent } from '../src/types.js';

test('runShell: erbt process.env nicht - nur Minimalumgebung', async () => {
  const marker = 'smartpilot-shell-env-marker';
  process.env.SMARTPILOT_SHELL_ENV_MARKER = marker;
  try {
    const out = await runShell('env', []);
    assert.ok(out, 'env-Ausgabe erwartet');
    assert.equal(out.includes(marker), false, 'Marker aus process.env darf nicht sichtbar sein');
    assert.equal(out.includes('SMARTPILOT_SHELL_ENV_MARKER'), false);
    assert.match(out, /^PATH=/m);
    assert.match(out, /^HOME=\/tmp$/m);
    assert.match(out, /^LANG=C\.UTF-8$/m);
    assert.match(out, /^LC_ALL=C\.UTF-8$/m);
  } finally {
    delete process.env.SMARTPILOT_SHELL_ENV_MARKER;
  }
});

test('runShell: PATH-Befehle funktionieren weiter', async () => {
  const out = await runShell('cat /proc/uptime', []);
  assert.ok(out && /\d/.test(out), 'cat aus PATH muss laufen');
});

test('runShell: Output-Cap bleibt 4000 Zeichen', async () => {
  const out = await runShell("head -c 9000 /dev/zero | tr '\\0' x", []);
  assert.ok(out !== null);
  assert.equal(out.length, 4000);
});

test('runShell: Timeout-Fehler wird im Trace vermerkt', { timeout: 15000 }, async () => {
  const trace: TraceEvent[] = [];
  const out = await runShell('sleep 8', trace);
  assert.equal(out, null);
  assert.ok(trace.some((t) => t.step === 'template.shell.error'));
});
