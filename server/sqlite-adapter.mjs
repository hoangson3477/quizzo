// D1-compatible statements with real local transactions, shared by library services and tests.
export function sqliteAdapter(db) {
  function prepare(sql, values = []) {
    const execute = () => {
      const stmt = db.prepare(sql);
      if (/^\s*(SELECT|WITH)\b/i.test(sql)) return { results: stmt.all(...values), meta: { changes: 0 } };
      return { results: [], meta: { changes: stmt.run(...values).changes } };
    };
    return {
      bind: (...args) => prepare(sql, args),
      first: async () => db.prepare(sql).get(...values) || null,
      all: async () => execute(), run: async () => execute(), execute
    };
  }
  return { prepare, async batch(statements) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = statements.map(s => s.execute()); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  } };
}
