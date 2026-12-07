const OWNER_ID_KEY = 'editor-texto:ownerId';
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

let slides = [];
let activeId = null;
let saveTimer = null;

/* ------------------------------------------------------------------ */
/* Identidad por persona (sin login)                                   */
/* ------------------------------------------------------------------ */

// Cada navegador genera su propio id y lo guarda en localStorage. No es una
// cuenta: solo separa el documento de cada persona sin pedir contraseña.
function getOwnerId() {
    try {
        let id = localStorage.getItem(OWNER_ID_KEY);
        if (!id) {
            id = crypto.randomUUID();
            localStorage.setItem(OWNER_ID_KEY, id);
        }
        return id;
    } catch (error) {
        console.warn('No se pudo guardar el id de propietario:', error);
        return crypto.randomUUID();
    }
}

const ownerId = getOwnerId();

/* ------------------------------------------------------------------ */
/* Cliente de la API (CRUD de diapositivas)                            */
/* ------------------------------------------------------------------ */

async function apiFetch(path, options = {}) {
    let response;

    try {
        response = await fetch(path, {
            ...options,
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-Owner-Id': ownerId,
                ...(options.headers ?? {}),
            },
        });
    } catch (error) {
        const offlineError = new Error('Sin conexión con el servidor');
        offlineError.offline = true;
        throw offlineError;
    }

    if (response.status === 204) return null;

    let data = null;
    try {
        data = await response.json();
    } catch (error) {
        // Sin cuerpo JSON (no debería pasar salvo error inesperado).
    }

    if (!response.ok) {
        const message = (data && data.error) || `Error ${response.status}`;
        const httpError = new Error(message);
        httpError.status = response.status;
        throw httpError;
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

function statusFromError(error, fallback) {
    setStatus(error.offline ? 'Sin conexión con el servidor' : `${fallback}: ${error.message}`, 'offline');
}

/* ------------------------------------------------------------------ */
/* Render del editor                                                   */
/* ------------------------------------------------------------------ */

function findSlide(id) {
    return slides.find((slide) => slide.id === id);
}

function renderList() {
    slidesList.innerHTML = '';

    slides.forEach((slide) => {
        const li = document.createElement('li');
        li.dataset.id = String(slide.id);
        if (slide.id === activeId) {
            li.classList.add('active');
        }

        const thumb = document.createElement('div');
        thumb.className = 'slide-thumb';
        thumb.innerHTML = slide.content;

        const number = document.createElement('span');
        number.className = 'slide-number';
        number.textContent = String(slides.indexOf(slide) + 1);

        li.appendChild(thumb);
        li.appendChild(number);
        slidesList.appendChild(li);
    });
}

function updateThumb(id) {
    const li = slidesList.querySelector(`li[data-id="${id}"]`);
    const slide = findSlide(id);
    if (li && slide) {
        li.querySelector('.slide-thumb').innerHTML = slide.content;
    }
}

function updateCounter() {
    const index = slides.findIndex((slide) => slide.id === activeId);
    slideCounter.textContent = `Diapositiva ${index + 1} de ${slides.length}`;
}

function selectSlide(id) {
    const slide = findSlide(id);
    if (!slide) return;

    activeId = id;
    editor.innerHTML = slide.content;

    for (const li of slidesList.children) {
        li.classList.toggle('active', Number(li.dataset.id) === id);
    }

    updateCounter();
}

/* ------------------------------------------------------------------ */
/* Acciones de diapositivas (CRUD contra el backend)                   */
/* ------------------------------------------------------------------ */

async function loadSlides() {
    setStatus('Cargando…', 'saving');

    try {
        const data = await apiFetch('/api/slides');
        slides = data.slides;
        renderList();
        selectSlide(slides[0].id);
        setStatus('Guardado', 'saved');
    } catch (error) {
        statusFromError(error, 'No se pudo cargar');
    }
}

async function flushUpdate(id) {
    const slide = findSlide(id);
    if (!slide) return;

    try {
        const updated = await apiFetch(`/api/slides/${id}`, {
            method: 'PUT',
            body: JSON.stringify({ content: slide.content }),
        });
        slide.updatedAt = updated.updatedAt;
        setStatus('Guardado', 'saved');
    } catch (error) {
        statusFromError(error, 'No se pudo guardar');
    }
}

async function addSlide() {
    const afterId = activeId;
    setStatus('Creando…', 'saving');

    try {
        const created = await apiFetch('/api/slides', {
            method: 'POST',
            body: JSON.stringify({ content: '', afterId }),
        });

        const insertAt = slides.findIndex((slide) => slide.id === afterId) + 1;
        slides.splice(insertAt, 0, created);
        renderList();
        selectSlide(created.id);
        setStatus('Guardado', 'saved');
        editor.focus();
    } catch (error) {
        statusFromError(error, 'No se pudo crear la diapositiva');
    }
}

async function deleteSlide() {
    if (!confirm('¿Borrar esta diapositiva?')) return;

    const id = activeId;
    setStatus('Borrando…', 'saving');

    try {
        await apiFetch(`/api/slides/${id}`, { method: 'DELETE' });

        const index = slides.findIndex((slide) => slide.id === id);
        slides.splice(index, 1);
        renderList();
        selectSlide(slides[Math.max(0, index - 1)].id);
        setStatus('Guardado', 'saved');
        editor.focus();
    } catch (error) {
        if (error.status === 409) {
            alert('No se puede borrar la única diapositiva que queda.');
            setStatus('Guardado', 'saved');
        } else {
            statusFromError(error, 'No se pudo borrar');
        }
    }
}

/* ------------------------------------------------------------------ */
/* Exportar / importar                                                 */
/* ------------------------------------------------------------------ */

function exportDocument() {
    const payload = {
        app: 'editor-texto',
        version: 2,
        exportedAt: new Date().toISOString(),
        slides: slides.map((slide) => slide.content),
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

function splitByHr(html) {
    const container = document.createElement('div');
    container.innerHTML = html || '';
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

function extractContents(data) {
    if (typeof data === 'string') return splitByHr(data);

    if (data && Array.isArray(data.slides) && data.slides.every((slide) => typeof slide === 'string')) {
        return data.slides.length > 0 ? data.slides : [''];
    }

    if (data && typeof data.content === 'string') {
        return splitByHr(data.content);
    }

    throw new Error('El archivo no tiene un formato válido.');
}

async function importDocument(file) {
    const text = await file.text();
    const data = JSON.parse(text);
    const contents = extractContents(data);

    setStatus('Importando…', 'saving');

    // Reemplaza todo: deja la primera diapositiva existente para
    // actualizarla, borra el resto, y crea una por cada contenido restante.
    while (slides.length > 1) {
        const last = slides[slides.length - 1];
        await apiFetch(`/api/slides/${last.id}`, { method: 'DELETE' });
        slides.pop();
    }

    const updatedFirst = await apiFetch(`/api/slides/${slides[0].id}`, {
        method: 'PUT',
        body: JSON.stringify({ content: contents[0] ?? '' }),
    });
    slides = [updatedFirst];

    let previousId = updatedFirst.id;
    for (const content of contents.slice(1)) {
        const created = await apiFetch('/api/slides', {
            method: 'POST',
            body: JSON.stringify({ content, afterId: previousId }),
        });
        slides.push(created);
        previousId = created.id;
    }

    renderList();
    selectSlide(slides[0].id);
    setStatus('Guardado', 'saved');
}

/* ------------------------------------------------------------------ */
/* Eventos                                                             */
/* ------------------------------------------------------------------ */

slidesList.addEventListener('click', (event) => {
    const li = event.target.closest('li[data-id]');
    if (!li) return;
    selectSlide(Number(li.dataset.id));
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
        setStatus('Error al importar', 'offline');
    }
});

editor.addEventListener('input', () => {
    const slide = findSlide(activeId);
    if (!slide) return;

    slide.content = editor.innerHTML;
    updateThumb(slide.id);
    setStatus('Guardando…', 'saving');

    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => flushUpdate(slide.id), AUTOSAVE_DELAY);
});

window.addEventListener('online', () => {
    setStatus('Conexión recuperada, sincronizando…', 'saving');
    loadSlides();
});

/* ------------------------------------------------------------------ */
/* Arranque                                                            */
/* ------------------------------------------------------------------ */

loadSlides();
