const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const { getDocument, saveDocument } = require('./db');

const MAX_CONTENT_BYTES = Number(process.env.MAX_CONTENT_BYTES) || 2 * 1024 * 1024;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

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

    app.get('/api/document', (req, res) => {
        res.set('Cache-Control', 'no-store');
        res.json(getDocument());
    });

    app.put('/api/document', (req, res) => {
        const { content } = req.body ?? {};

        if (typeof content !== 'string') {
            return res.status(400).json({
                error: 'El campo "content" debe ser un string.',
            });
        }

        if (Buffer.byteLength(content, 'utf8') > MAX_CONTENT_BYTES) {
            return res.status(413).json({
                error: 'El documento supera el tamaño máximo permitido.',
            });
        }

        res.json(saveDocument(content));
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
