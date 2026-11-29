require('dotenv').config({ quiet: true });

const { createApp } = require('./src/app');
const { closeDatabase } = require('./src/db');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const app = createApp();
const server = app.listen(PORT, HOST, () => {
    console.log(`Editor de texto disponible en http://${HOST}:${PORT}`);
});

function shutdown(signal) {
    console.log(`\n${signal} recibido. Cerrando servidor...`);

    server.close(() => {
        closeDatabase();
        process.exit(0);
    });

    // Si alguna conexión tarda demasiado, forzar la salida.
    setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
