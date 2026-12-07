const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const { listSlides, createSlide, updateSlide, deleteSlide, SlideNotFoundError, LastSlideError } = require('./db');

const MAX_CONTENT_BYTES = Number(process.env.MAX_CONTENT_BYTES) || 2 * 1024 * 1024;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// El frontend genera este id en el navegador (crypto.randomUUID) y lo guarda
// en localStorage. No es autenticación: solo separa el documento de cada
// persona sin necesidad de cuentas ni contraseñas.
const OWNER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readOwnerId(req) {
    const value = req.get('X-Owner-Id');
    return typeof value === 'string' && OWNER_ID_PATTERN.test(value) ? value : null;
}

function createApp() {
    const app = express();

    app.disable('x-powered-by');
    app.use(compression());

    // Cabeceras de seguridad. La CSP también se define en Nginx para los
    // archivos estáticos que sirve directamente en producción.
    app.use(
        helmet({
            contentSecurityPolicy: {
                directives: {
                    defaultSrc: ["'self'"],
                    styleSrc: ["'self'", "'unsafe-inline'"],
                    scriptSrc: ["'self'"],
                    imgSrc: ["'self'", 'data:'],
                    fontSrc: ["'self'", 'data:'],
                    connectSrc: ["'self'"],
                    objectSrc: ["'none'"],
                    baseUri: ["'self'"],
                    formAction: ["'self'"],
                    frameAncestors: ["'self'"],
                    upgradeInsecureRequests: null,
                },
            },
        })
    );

    app.use(express.json({ limit: '3mb' }));

    app.get('/api/health', (req, res) => {
        res.json({ ok: true, uptime: process.uptime() });
    });

    function requireOwnerId(req, res) {
        const ownerId = readOwnerId(req);
        if (!ownerId) {
            res.status(400).json({ error: 'Falta o es inválido el encabezado X-Owner-Id.' });
            return null;
        }
        return ownerId;
    }

    function validateContent(content, res) {
        if (typeof content !== 'string') {
            res.status(400).json({ error: 'El campo "content" debe ser un string.' });
            return false;
        }
        if (Buffer.byteLength(content, 'utf8') > MAX_CONTENT_BYTES) {
            res.status(413).json({ error: 'La diapositiva supera el tamaño máximo permitido.' });
            return false;
        }
        return true;
    }

    // CRUD de diapositivas: cada una es su propio recurso, siempre dentro
    // del documento de quien manda el X-Owner-Id (ver readOwnerId arriba).

    app.get('/api/slides', (req, res) => {
        const ownerId = requireOwnerId(req, res);
        if (!ownerId) return;

        res.set('Cache-Control', 'no-store');
        res.json({ slides: listSlides(ownerId) });
    });

    app.post('/api/slides', (req, res) => {
        const ownerId = requireOwnerId(req, res);
        if (!ownerId) return;

        const { content = '', afterId = null } = req.body ?? {};
        if (!validateContent(content, res)) return;

        try {
            res.status(201).json(createSlide(ownerId, content, afterId));
        } catch (error) {
            if (error instanceof SlideNotFoundError) {
                return res.status(404).json({ error: 'La diapositiva de referencia no existe.' });
            }
            throw error;
        }
    });

    app.put('/api/slides/:id', (req, res) => {
        const ownerId = requireOwnerId(req, res);
        if (!ownerId) return;

        const id = Number(req.params.id);
        if (!Number.isInteger(id)) {
            return res.status(400).json({ error: 'Id de diapositiva inválido.' });
        }

        const { content } = req.body ?? {};
        if (!validateContent(content, res)) return;

        const slide = updateSlide(ownerId, id, content);
        if (!slide) {
            return res.status(404).json({ error: 'La diapositiva no existe.' });
        }
        res.json(slide);
    });

    app.delete('/api/slides/:id', (req, res) => {
        const ownerId = requireOwnerId(req, res);
        if (!ownerId) return;

        const id = Number(req.params.id);
        if (!Number.isInteger(id)) {
            return res.status(400).json({ error: 'Id de diapositiva inválido.' });
        }

        try {
            deleteSlide(ownerId, id);
            res.status(204).end();
        } catch (error) {
            if (error instanceof LastSlideError) {
                return res.status(409).json({ error: 'No se puede borrar la última diapositiva.' });
            }
            if (error instanceof SlideNotFoundError) {
                return res.status(404).json({ error: 'La diapositiva no existe.' });
            }
            throw error;
        }
    });

    app.use('/api', (req, res) => {
        res.status(404).json({ error: 'Ruta no encontrada.' });
    });

    // En desarrollo Express sirve el frontend. En producción Nginx sirve
    // directamente la carpeta public/ y solo redirige /api/ a este proceso.
    app.use(
        express.static(PUBLIC_DIR, {
            maxAge: '1h',
            setHeaders(res, filePath) {
                if (filePath.endsWith('index.html')) {
                    res.setHeader('Cache-Control', 'no-cache');
                }
            },
        })
    );

    app.use((req, res) => {
        res.status(404).json({ error: 'Ruta no encontrada.' });
    });

    // Manejo de errores de express.json (JSON inválido o cuerpo muy grande).
    app.use((err, req, res, next) => {
        if (err.type === 'entity.too.large') {
            return res.status(413).json({
                error: 'El documento supera el tamaño máximo permitido.',
            });
        }

        if (err instanceof SyntaxError && 'body' in err) {
            return res.status(400).json({ error: 'El JSON enviado no es válido.' });
        }

        console.error(err);
        res.status(500).json({ error: 'Error interno del servidor.' });
    });

    return app;
}

module.exports = { createApp };
