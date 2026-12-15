// Node's built-in SQLite, used by tests and local scripts (not by the deployed Worker).
import { DatabaseSync } from "node:sqlite";
import type { DB } from "./db.ts";

export function openNodeDb(file = ":memory:"): DB {
  const db = new DatabaseSync(file);
  let depth = 0;
  const norm = (p: unknown[]) => p.map((v) => (v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v)) as (string | number | null)[];
  return {
    prepare: (sql) => {
      const st = db.prepare(sql);
      return { get: (...p) => st.get(...norm(p)), all: (...p) => st.all(...norm(p)), run: (...p) => st.run(...norm(p)) };
    },
    exec: (sql) => db.exec(sql),
    transaction: (fn) => () => {
      if (depth > 0) return fn();
      depth++;
      db.exec("BEGIN");
      try {
        const out = fn();
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      } finally {
        depth--;
      }
    },
  };
}
