function rowToProject(row) {
  return {
    id: row.id,
    name: row.name,
    author: row.author,
    topic: row.topic,
    date: row.date,
    slides: JSON.parse(row.slides),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/**
 * Adaptador SQLite para el agregado Project.
 *
 * La API guarda el proyecto completo (upsert), igual que el puerto
 * `IProjectRepository` del frontend. Así el backend no necesita conocer
 * detalles de cómo se edita cada diapositiva.
 */
export function createProjectStore(database) {
  const listStatement = database.prepare(
    'SELECT * FROM projects ORDER BY updated_at DESC',
  )
  const getStatement = database.prepare(
    'SELECT * FROM projects WHERE id = ?',
  )
  const saveStatement = database.prepare(`
    INSERT INTO projects (id, name, author, topic, date, slides, created_at, updated_at)
    VALUES (@id, @name, @author, @topic, @date, @slides, @createdAt, @updatedAt)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      author = excluded.author,
      topic = excluded.topic,
      date = excluded.date,
      slides = excluded.slides,
      updated_at = excluded.updated_at
  `)
  const deleteStatement = database.prepare(
    'DELETE FROM projects WHERE id = ?',
  )

  function get(id) {
    const row = getStatement.get(id)
    return row ? rowToProject(row) : null
  }

  return {
    list() {
      return listStatement.all().map(rowToProject)
    },

    get,

    save(project) {
      saveStatement.run({
        id: project.id,
        name: project.name,
        author: project.author,
        topic: project.topic,
        date: project.date,
        slides: JSON.stringify(project.slides),
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
      })
      return get(project.id)
    },

    remove(id) {
      return deleteStatement.run(id).changes > 0
    },
  }
}
