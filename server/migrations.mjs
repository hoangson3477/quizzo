import { readFileSync } from 'node:fs';
import path from 'node:path';

export function migrateLocal(db, root) {
  db.exec('CREATE TABLE IF NOT EXISTS local_schema_migrations (tag TEXT PRIMARY KEY NOT NULL, applied_at INTEGER NOT NULL)');
  const journal=JSON.parse(readFileSync(path.join(root,'drizzle/meta/_journal.json'),'utf8'));
  // Existing 2.x databases already own the immutable rooms baseline.
  if(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='rooms'").get()) {
    db.prepare('INSERT OR IGNORE INTO local_schema_migrations(tag,applied_at) VALUES (?,?)').run('0000_quizzo_rooms',Date.now());
  }
  for(const entry of journal.entries) {
    if(db.prepare('SELECT tag FROM local_schema_migrations WHERE tag=?').get(entry.tag))continue;
    const sql=readFileSync(path.join(root,'drizzle',entry.tag+'.sql'),'utf8');
    db.exec('BEGIN IMMEDIATE');
    try { db.exec(sql);db.prepare('INSERT INTO local_schema_migrations(tag,applied_at) VALUES (?,?)').run(entry.tag,Date.now());db.exec('COMMIT'); }
    catch(error){db.exec('ROLLBACK');throw error;}
  }
}
