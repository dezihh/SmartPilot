// Paket-Filter: Ein Item ist gesperrt, wenn es mindestens ein Besitzer-Paket
// gibt und ALLE Besitzer-Pakete deaktiviert sind. Geteilte Items bleiben aktiv,
// solange ein aktives Paket sie ebenfalls nutzt; Items ohne Paket-Provenienz
// (manuell angelegt) sind immer aktiv.
import { getDb } from './schema.js';

export type PackageItemKind = 'server' | 'function' | 'action' | 'httpConnection' | 'index';

// SQL-Bedingung fuer SELECTs (kind ist ein fester interner Literalwert).
export function itemPackageActiveSql(kind: PackageItemKind, nameColumn: string): string {
  return `(NOT EXISTS (SELECT 1 FROM package_items pi WHERE pi.kind = '${kind}' AND pi.name = ${nameColumn})
    OR EXISTS (SELECT 1 FROM package_items pi JOIN packages p ON p.id = pi.package_id
      WHERE pi.kind = '${kind}' AND pi.name = ${nameColumn} AND p.enabled = 1))`;
}

export function isItemPackageActive(kind: PackageItemKind, name: string): boolean {
  const row = getDb()
    .prepare(
      `SELECT
         EXISTS (SELECT 1 FROM package_items pi WHERE pi.kind = ? AND pi.name = ?) AS owned,
         EXISTS (SELECT 1 FROM package_items pi JOIN packages p ON p.id = pi.package_id
           WHERE pi.kind = ? AND pi.name = ? AND p.enabled = 1) AS active`
    )
    .get(kind, name, kind, name) as { owned: number; active: number };
  return row.owned === 0 || row.active === 1;
}
