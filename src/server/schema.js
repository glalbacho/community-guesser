// Cache completed migrations for each database binding. A failed migration can be retried.
export function oncePerDatabase(migrate) {
  const ready = new WeakSet();
  return async db => {
    if (ready.has(db)) return;
    await migrate(db);
    ready.add(db);
  };
}

export async function addTextColumn(db, table, column) {
  const {results} = await db.prepare(`PRAGMA table_info(${table})`).all();
  if (results.some(field => field.name === column)) return;
  try {
    await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`).run();
  } catch (error) {
    // Another isolate can migrate the same database between the check and ALTER.
    if (!String(error.message).includes("duplicate column name: " + column)) throw error;
  }
}
