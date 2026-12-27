import { getDb } from './schema.js';
import { itemPackageActiveSql } from './packageFilter.js';
import type { McpServerRow, SideEffect } from '../types.js';

export interface McpServerInput {
  name: string;
  url: string;
  auth_token: string | null;
  transport: 'http' | 'stdio';
  command: string | null;
  args: string | null;
  env: string | null;
  headers?: string | null;
  npm_spec?: string | null;
  inventory_prompt: string | null;
  side_effect?: SideEffect;
  enabled: number;
}

// Secrets (auth_token UND env) standardmaessig fuer die Admin-API maskieren;
// nur interne Nutzer (MCP-Aufbau, Backup mit explizitem Wunsch) fordern
// Klartext an .
export function maskMcpServerSecrets(row: McpServerRow): McpServerRow {
  return { ...row, auth_token: null, env: null, headers: null };
}

export function listMcpServers(enabledOnly: boolean, reveal = false): McpServerRow[] {
  const rows = enabledOnly
    ? (getDb()
        .prepare(
          `SELECT * FROM mcp_servers WHERE enabled = 1 AND ${itemPackageActiveSql('server', 'mcp_servers.name')} ORDER BY name`
        )
        .all() as McpServerRow[])
    : (getDb().prepare('SELECT * FROM mcp_servers ORDER BY name').all() as McpServerRow[]);
  return reveal ? rows : rows.map(maskMcpServerSecrets);
}

export function getMcpServer(id: number): McpServerRow | undefined {
  return getDb().prepare('SELECT * FROM mcp_servers WHERE id = ?').get(id) as McpServerRow | undefined;
}

export function createMcpServer(data: McpServerInput): McpServerRow {
  const info = getDb().prepare(
      `INSERT INTO mcp_servers (name, url, auth_token, transport, command, args, env, headers, npm_spec, inventory_prompt, side_effect, enabled)
       VALUES (@name, @url, @auth_token, @transport, @command, @args, @env, @headers, @npm_spec, @inventory_prompt, @side_effect, @enabled)`
    )
    .run({ ...data, headers: data.headers ?? null, npm_spec: data.npm_spec ?? null, side_effect: data.side_effect ?? 'write' });
  return getMcpServer(Number(info.lastInsertRowid)) as McpServerRow;
}

export function updateMcpServer(id: number, data: McpServerInput, clearSecrets: string[] = []): McpServerRow | undefined {
  // auth_token/env/headers = COALESCE: null (Feld im UI leer gelassen bzw.
  // maskiert) behaelt den bestehenden Wert statt ihn zu wischen (PUT ist sonst
  // ein Full-Replace). Zum bewussten Loeschen nennt der Aufrufer die Spalte in
  // clearSecrets; die Whitelist verhindert beliebiges SQL.
  const clear = new Set(clearSecrets.filter((c) => c === 'auth_token' || c === 'env' || c === 'headers'));
  const auth = clear.has('auth_token') ? 'NULL' : 'COALESCE(@auth_token, auth_token)';
  const env = clear.has('env') ? 'NULL' : 'COALESCE(@env, env)';
  const headers = clear.has('headers') ? 'NULL' : 'COALESCE(@headers, headers)';
  getDb().prepare(
    `UPDATE mcp_servers SET name = @name, url = @url,
     auth_token = ${auth}, transport = @transport,
     command = @command, args = @args, env = ${env}, headers = ${headers}, npm_spec = @npm_spec, inventory_prompt = @inventory_prompt, side_effect = @side_effect, enabled = @enabled WHERE id = @id`
  ).run({ ...data, headers: data.headers ?? null, npm_spec: data.npm_spec ?? null, side_effect: data.side_effect ?? 'write', id });
  return getMcpServer(id);
}

export function deleteMcpServer(id: number): void {
  getDb().prepare('DELETE FROM mcp_servers WHERE id = ?').run(id);
}
