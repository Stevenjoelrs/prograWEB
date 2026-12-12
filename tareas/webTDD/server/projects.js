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
 * El proyecto existe pero no pertenece al usuario autenticado (o no existe).
 * Se responde 404 y no 403 para no revelar que el id está ocupado por otro.
 */
export class ProjectNotFoundError extends Error {
  constructor(message = 'Proyecto no encontrado') {
    super(message)
    this.name = 'ProjectNotFoundError'
    this.status = 404
  }
}

/**
 * Adaptador SQLite del agregado Project, ahora con propiedad por usuario.
 *
 * La relación vive en `user_project` (muchos-a-muchos con rol `owner`), no en
 * una columna de `projects`. Por eso listar u obtener un proyecto siempre pasa
 * por un JOIN que filtra por `user_id`.
 *
 * `save` es un upsert transaccional:
 * - si el proyecto no existe, lo crea y le asigna el usuario como dueño;
 * - si existe, solo lo actualiza cuando el usuario ya es su dueño.
 */
export function createProjectStore(database) {
  const listStatement = database.prepare(`
    SELECT p.*
    FROM projects p
    JOIN user_project up ON up.project_id = p.id
    WHERE up.user_id = ? AND up.role = 'owner'
    ORDER BY p.updated_at DESC
  `)
  const getStatement = database.prepare(`
    SELECT p.*
    FROM projects p
    JOIN user_project up ON up.project_id = p.id
    WHERE up.user_id = ? AND p.id = ? AND up.role = 'owner'
  `)
  const existsStatement = database.prepare(
    'SELECT 1 AS found FROM projects WHERE id = ?',
  )
  const ownedStatement = database.prepare(`
    SELECT 1 AS found
    FROM user_project
    WHERE user_id = ? AND project_id = ? AND role = 'owner'
  `)
  const insertStatement = database.prepare(`
    INSERT INTO projects (id, name, author, topic, date, slides, created_at, updated_at)
    VALUES (@id, @name, @author, @topic, @date, @slides, @createdAt, @updatedAt)
  `)
  const updateStatement = database.prepare(`
    UPDATE projects SET
      name = @name,
      author = @author,
      topic = @topic,
      date = @date,
      slides = @slides,
      updated_at = @updatedAt
    WHERE id = @id
  `)
  const linkStatement = database.prepare(`
    INSERT INTO user_project (user_id, project_id, role)
    VALUES (?, ?, 'owner')
  `)
  const deleteOwnedStatement = database.prepare(`
    DELETE FROM projects
    WHERE id = ? AND id IN (
      SELECT project_id
      FROM user_project
      WHERE user_id = ? AND role = 'owner'
    )
  `)

  function get(userId, id) {
    const row = getStatement.get(userId, id)
    return row ? rowToProject(row) : null
  }

  const saveTransaction = database.transaction((userId, project) => {
    const values = {
      id: project.id,
      name: project.name,
      author: project.author,
      topic: project.topic,
      date: project.date,
      slides: JSON.stringify(project.slides),
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    }

    if (existsStatement.get(project.id)) {
      if (!ownedStatement.get(userId, project.id)) {
        throw new ProjectNotFoundError()
      }
      // `created_at` no se toca: la fecha de creación original se conserva.
      updateStatement.run(values)
      return
    }

    insertStatement.run(values)
    linkStatement.run(userId, project.id)
  })

  function save(userId, project) {
    saveTransaction(userId, project)
    return get(userId, project.id)
  }

  return {
    list(userId) {
      return listStatement.all(userId).map(rowToProject)
    },

    get,

    save,

    remove(userId, id) {
      // Si el proyecto no es del usuario, no se borra nada y la ruta sigue
      // respondiendo 204: así no se revela si el id existía o no.
      return deleteOwnedStatement.run(id, userId).changes > 0
    },
  }
}
