const API_URL = '/api/document';
const STORAGE_KEY = 'editor-texto:document';
const LEGACY_DB_NAME = 'TextEditorDB';
const AUTOSAVE_DELAY = 700;

const editor = document.getElementById('editor');
const newSlideBtn = document.getElementById('new-slide');
const clearBtn = document.getElementById('clear-btn');
const slideCounter = document.getElementById('slide-counter');
const slidesList = document.getElementById('slides-list');
const saveStatus = document.getElementById('save-status');
const exportBtn = document.getElementById('export-btn');
const importBtn = document.getElementById('import-btn');
const importInput = document.getElementById('import-input');

let slides = [''];
let currentIndex = 0;
let remoteUpdatedAt = null;
let saveTimer = null;
let saveInFlight = false;
let dirty = false;

/* ------------------------------------------------------------------ */
/* Serialización de diapositivas                                       */
/* ------------------------------------------------------------------ */

function parseSlides(masterHTML) {
    const container = document.createElement('div');
    container.innerHTML = masterHTML || '';
    const parsed = [];
    let group = document.createElement('div');

    for (const node of Array.from(container.childNodes)) {
        if (node.nodeName === 'HR') {
            parsed.push(group.innerHTML);
            group = document.createElement('div');
        } else {
            group.appendChild(node);
        }
    }

    parsed.push(group.innerHTML);
    return parsed;
}

function serializeSlides() {
    return slides.join('<hr>');
}

/* ------------------------------------------------------------------ */
/* Almacenamiento local (localStorage)                                 */
/* ------------------------------------------------------------------ */

function readLocal() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;

        const data = JSON.parse(raw);
        if (!data || typeof data.content !== 'string') return null;

        return data;
    } catch (error) {
        console.warn('No se pudo leer el almacenamiento local:', error);
        return null;
    }
}

function writeLocal(content, options = {}) {
    const data = {
        content,
        updatedAt: options.updatedAt ?? remoteUpdatedAt,
        pending: Boolean(options.pending),
        savedAt: new Date().toISOString(),
    };

    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (error) {
        console.warn('No se pudo guardar en el almacenamiento local:', error);
    }

    return data;
}

/* ------------------------------------------------------------------ */
/* Estado de guardado                                                  */
/* ------------------------------------------------------------------ */

function setStatus(text, state) {
    if (!saveStatus) return;
    saveStatus.textContent = text;
    saveStatus.dataset.state = state;
}

function persistChange() {
    writeLocal(serializeSlides(), { pending: true });
    setStatus('Guardando…', 'saving');

    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, AUTOSAVE_DELAY);
}

async function flushSave() {
    if (saveInFlight) return;

    saveInFlight = true;

    try {
        while (dirty) {
            dirty = false;
            const content = serializeSlides();

            const response = await fetch(API_URL, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ content }),
            });

            if (!response.ok) {
                let message = `Error ${response.status}`;
                try {
                    const data = await response.json();
                    if (data && data.error) message = data.error;
                } catch (error) {
                    // La respuesta no era JSON; se conserva el mensaje genérico.
                }
                throw new Error(message);
            }

            const data = await response.json();
            remoteUpdatedAt = data.updatedAt || remoteUpdatedAt;

            if (!dirty) {
                writeLocal(content, {
                    updatedAt: remoteUpdatedAt,
                    pending: false,
                });
                setStatus('Guardado', 'saved');
            }
        }
    } catch (error) {
        dirty = true;
        writeLocal(serializeSlides(), { pending: true });
        setStatus('Guardado local (sin conexión)', 'offline');
        console.warn('No se pudo guardar en el servidor:', error);
    } finally {
        saveInFlight = false;
    }
}

/* ------------------------------------------------------------------ */
/* Render del editor                                                   */
/* ------------------------------------------------------------------ */

function applyContent(content) {
    slides = parseSlides(content);
    if (slides.length === 0) slides = [''];
    currentIndex = 0;
    renderList();
    selectSlide(0);
}

function renderList() {
    slidesList.innerHTML = '';

    slides.forEach((html, i) => {
        const li = document.createElement('li');
        li.dataset.index = String(i);
        if (i === currentIndex) {
            li.classList.add('active');
        }

        const thumb = document.createElement('div');
        thumb.className = 'slide-thumb';
        thumb.innerHTML = html;

        const number = document.createElement('span');
        number.className = 'slide-number';
        number.textContent = String(i + 1);

        li.appendChild(thumb);
        li.appendChild(number);
        slidesList.appendChild(li);
    });
}

function updateThumb(i) {
    const li = slidesList.querySelector(`li[data-index="${i}"]`);
    if (li) {
        li.querySelector('.slide-thumb').innerHTML = slides[i];
    }
}

function updateCounter() {
    slideCounter.textContent = `Diapositiva ${currentIndex + 1} de ${slides.length}`;
}

function selectSlide(i) {
    if (i < 0 || i >= slides.length) return;

    currentIndex = i;
    editor.innerHTML = slides[i];

    for (const li of slidesList.children) {
        li.classList.toggle('active', Number(li.dataset.index) === i);
    }

    updateCounter();
}

/* ------------------------------------------------------------------ */
/* Acciones de diapositivas                                            */
/* ------------------------------------------------------------------ */

function addSlide() {
    slides.splice(currentIndex + 1, 0, '');
    renderList();
    selectSlide(currentIndex + 1);
    persistChange();
    editor.focus();
}

function deleteSlide() {
    if (!confirm('¿Borrar esta diapositiva?')) return;

    if (slides.length === 1) {
        slides = [''];
        currentIndex = 0;
    } else {
        slides.splice(currentIndex, 1);
        if (currentIndex >= slides.length) {
            currentIndex = slides.length - 1;
        }
    }

    renderList();
    selectSlide(currentIndex);
    persistChange();
    editor.focus();
}

/* ------------------------------------------------------------------ */
/* Exportar / importar                                                 */
/* ------------------------------------------------------------------ */

function exportDocument() {
    const payload = {
        app: 'editor-texto',
        version: 1,
        exportedAt: new Date().toISOString(),
        content: serializeSlides(),
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
    });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = `editor-texto-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    setStatus('Documento exportado', 'saved');
}

function extractContent(data) {
    if (typeof data === 'string') return data;

    if (data && typeof data.content === 'string') {
        return data.content;
    }

    if (
        data &&
        Array.isArray(data.slides) &&
        data.slides.every((slide) => typeof slide === 'string')
    ) {
        return data.slides.join('<hr>');
    }

    throw new Error('El archivo no tiene un formato válido.');
}

async function importDocument(file) {
    const text = await file.text();
    const data = JSON.parse(text);
    const content = extractContent(data);

    applyContent(content);
    writeLocal(serializeSlides(), { pending: true });
    setStatus('Importado, guardando…', 'saving');

    dirty = true;
    await flushSave();
}

/* ------------------------------------------------------------------ */
/* Carga inicial: servidor -> localStorage -> IndexedDB antiguo        */
/* ------------------------------------------------------------------ */

function readLegacyContent() {
    return new Promise((resolve) => {
        if (!('indexedDB' in window)) {
            resolve(null);
            return;
        }

        let finished = false;

        const finish = (value) => {
            if (finished) return;
            finished = true;
            clearTimeout(timeout);
            resolve(value);
        };

        const timeout = setTimeout(() => finish(null), 2000);

        let request;
        try {
            request = indexedDB.open(LEGACY_DB_NAME, 1);
        } catch (error) {
            finish(null);
            return;
        }

        request.onupgradeneeded = (event) => {
            // La base no existía: se cancela la creación para no dejar basura.
            try {
                event.target.transaction.abort();
            } catch (error) {
                // Ignorar: de todas formas no hay datos que migrar.
            }
            finish(null);
        };

        request.onerror = () => finish(null);

        request.onsuccess = () => {
            const db = request.result;

            if (!db.objectStoreNames.contains('documents')) {
                db.close();
                finish(null);
                return;
            }

            try {
                const transaction = db.transaction(['documents'], 'readonly');
                const getRequest = transaction.objectStore('documents').get(1);

                getRequest.onsuccess = () => {
                    const text = getRequest.result && getRequest.result.text;
                    db.close();
                    finish(typeof text === 'string' ? text : null);
                };

                getRequest.onerror = () => {
                    db.close();
                    finish(null);
                };
            } catch (error) {
                db.close();
                finish(null);
            }
        };
    });
}

async function initDocument() {
    const local = readLocal();

    if (local) {
        applyContent(local.content);
        setStatus(
            local.pending ? 'Guardado local (pendiente)' : 'Guardado local',
            local.pending ? 'offline' : 'saved'
        );
    }

    try {
        const response = await fetch(API_URL, {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
        });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const remote = await response.json();
        remoteUpdatedAt = remote.updatedAt || null;
        const remoteContent =
            typeof remote.content === 'string' ? remote.content : '';
        const remoteInitialized = Boolean(remote.initialized);

        const localNow = readLocal();

        // Si el usuario escribió mientras se consultaba el servidor, sus
        // cambios locales tienen prioridad.
        if (dirty || (localNow && localNow.pending)) {
            dirty = true;
            setStatus('Sincronizando cambios locales…', 'saving');
            await flushSave();
            return;
        }

        // Si el servidor ya tiene un documento (aunque esté vacío), es la
        // fuente de verdad.
        if (remoteInitialized || remoteContent.trim() !== '') {
            if (!localNow || localNow.content !== remoteContent) {
                applyContent(remoteContent);
            }

            writeLocal(remoteContent, {
                updatedAt: remoteUpdatedAt,
                pending: false,
            });
            setStatus('Guardado', 'saved');
            return;
        }

        // El servidor nunca se inicializó: subir lo que exista en el navegador.
        if (localNow && localNow.content.trim() !== '') {
            dirty = true;
            setStatus('Sincronizando cambios locales…', 'saving');
            await flushSave();
            return;
        }

        const legacyContent = await readLegacyContent();
        const localAfterLegacy = readLocal();

        if (dirty || (localAfterLegacy && localAfterLegacy.pending)) {
            dirty = true;
            setStatus('Sincronizando cambios locales…', 'saving');
            await flushSave();
            return;
        }

        if (legacyContent && legacyContent.trim() !== '') {
            applyContent(legacyContent);
            writeLocal(serializeSlides(), { pending: true });
            setStatus('Migrando datos locales…', 'saving');
            dirty = true;
            await flushSave();
            return;
        }

        applyContent('');
        setStatus('Guardado', 'saved');
    } catch (error) {
        console.warn('No se pudo conectar con el servidor:', error);

        const localNow = readLocal();

        if (localNow) {
            setStatus(
                localNow.pending
                    ? 'Guardado local (pendiente)'
                    : 'Guardado local (sin conexión)',
                'offline'
            );
        } else {
            setStatus('Sin conexión con el servidor', 'offline');
        }
    }
}

/* ------------------------------------------------------------------ */
/* Eventos                                                             */
/* ------------------------------------------------------------------ */

slidesList.addEventListener('click', (event) => {
    const li = event.target.closest('li[data-index]');
    if (!li) return;
    selectSlide(Number(li.dataset.index));
});

newSlideBtn.addEventListener('click', addSlide);
clearBtn.addEventListener('click', deleteSlide);
exportBtn.addEventListener('click', exportDocument);

importBtn.addEventListener('click', () => importInput.click());

importInput.addEventListener('change', async () => {
    const file = importInput.files && importInput.files[0];
    importInput.value = '';
    if (!file) return;

    if (!confirm('Esto reemplazará el documento actual. ¿Continuar?')) return;

    try {
        await importDocument(file);
    } catch (error) {
        alert(`No se pudo importar el archivo: ${error.message}`);
    }
});

editor.addEventListener('input', () => {
    slides[currentIndex] = editor.innerHTML;
    updateThumb(currentIndex);
    persistChange();
});

window.addEventListener('online', () => {
    if (dirty) flushSave();
});

/* ------------------------------------------------------------------ */
/* Arranque                                                            */
/* ------------------------------------------------------------------ */

renderList();
selectSlide(0);
initDocument();
