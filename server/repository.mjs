export const ROOM_SCHEMA = `CREATE TABLE IF NOT EXISTS rooms (
  pin TEXT PRIMARY KEY NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  payload TEXT NOT NULL
)`;

export class SqliteRoomRepository {
  constructor(db) {
    this.db = db;
    db.exec(ROOM_SCHEMA);
    db.exec('CREATE INDEX IF NOT EXISTS rooms_expiry_idx ON rooms(expires_at)');
  }
  async get(pin) {
    const row = this.db.prepare('SELECT payload FROM rooms WHERE pin = ?').get(pin);
    return row ? JSON.parse(row.payload) : null;
  }
  async insert(room) {
    this.db.prepare('DELETE FROM rooms WHERE expires_at < ?').run(Date.now() - 86400000);
    return this.db.prepare('INSERT OR IGNORE INTO rooms (pin, version, expires_at, payload) VALUES (?, ?, ?, ?)')
      .run(room.pin, room.version, room.expiresAt, JSON.stringify(room)).changes === 1;
  }
  async replace(room, expectedVersion) {
    return this.db.prepare('UPDATE rooms SET payload = ?, version = ? WHERE pin = ? AND version = ?')
      .run(JSON.stringify(room), room.version, room.pin, expectedVersion).changes === 1;
  }
}

// D1 uses the same compare-and-swap writes as local SQLite; migrations own its schema.
export class D1RoomRepository {
  constructor(db) { this.db = db; }
  async get(pin) {
    const row = await this.db.prepare('SELECT payload FROM rooms WHERE pin = ?').bind(pin).first();
    return row ? JSON.parse(row.payload) : null;
  }
  async insert(room) {
    const result = await this.db.prepare('INSERT OR IGNORE INTO rooms (pin, version, expires_at, payload) VALUES (?, ?, ?, ?)')
      .bind(room.pin, room.version, room.expiresAt, JSON.stringify(room)).run();
    return result.meta.changes === 1;
  }
  async replace(room, expectedVersion) {
    const result = await this.db.prepare('UPDATE rooms SET payload = ?, version = ? WHERE pin = ? AND version = ?')
      .bind(JSON.stringify(room), room.version, room.pin, expectedVersion).run();
    return result.meta.changes === 1;
  }
}
