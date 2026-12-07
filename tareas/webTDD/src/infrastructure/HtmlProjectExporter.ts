import type { Project } from '../models/Project'
import type { ContentSlide } from '../models/Slide'
import type { IProjectExporter } from '../models/ports/IExporter'

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => {
    switch (character) {
      case '&': return '&amp;'
      case '<': return '&lt;'
      case '>': return '&gt;'
      case '"': return '&quot;'
      default: return '&#39;'
    }
  })
}

function safeImageUrl(value?: string): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? value : null
  } catch {
    return null
  }
}

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'presentacion'
}

function renderBody(body?: string): string {
  const content = body?.trim()
  return content
    ? `<p class="slide-body">${escapeHtml(body ?? '')}</p>`
    : '<p class="empty">Sin contenido</p>'
}

function renderImage(slide: ContentSlide): string {
  const imageUrl = safeImageUrl(slide.imageUrl)
  if (!imageUrl) return '<p class="empty">Sin imagen</p>'
  const alt = slide.imageAlt?.trim() || slide.title
  return `<img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(alt)}">`
}

function renderLayout(slide: ContentSlide): string {
  switch (slide.layout) {
    case 'image-only':
      return `<div class="layout-image-only">${renderImage(slide)}</div>`
    case 'text-and-image':
      return `
        <div class="layout-text-and-image">
          <div class="columns">
            <div>${renderBody(slide.body)}</div>
            <div class="image-cell">${renderImage(slide)}</div>
          </div>
        </div>`
    default:
      return `<div class="layout-text-only">${renderBody(slide.body)}</div>`
  }
}

function renderSlide(project: Project, index: number): string {
  const slide = project.slides[index]
  if (slide.type === 'title') {
    return `
      <section class="slide title">
        <h1>${escapeHtml(slide.title)}</h1>
        ${slide.subtitle?.trim() ? `<p>${escapeHtml(slide.subtitle)}</p>` : ''}
      </section>`
  }

  return `
    <section class="slide content">
      <header class="slide-header">
        <span>${escapeHtml(project.author)}</span>
        <span>${escapeHtml(project.topic)}</span>
      </header>
      <div class="slide-main">
        <h2>${escapeHtml(slide.title)}</h2>
        ${renderLayout(slide)}
      </div>
      <footer class="slide-footer">
        <span>${index + 1}</span>
        <span>${escapeHtml(project.date)}</span>
      </footer>
    </section>`
}

const STYLES = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #e5e5e5; color: #111; }
  body {
    padding: 32px;
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
  }
  .slide {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: 1120px;
    aspect-ratio: 16 / 9;
    margin: 0 auto 32px;
    padding: 48px 56px;
    overflow: hidden;
    background: #fff;
    color: #111;
  }
  .slide.title { align-items: center; justify-content: center; text-align: center; }
  .slide.title h1 { margin: 0; font-size: 56px; line-height: 1.1; letter-spacing: -1.5px; }
  .slide.title p { margin: 16px 0 0; font-size: 24px; line-height: 1.4; color: #555; }
  .slide.content { gap: 24px; }
  .slide-header, .slide-footer { display: flex; justify-content: space-between; gap: 24px; }
  .slide-header { flex: none; font-size: 15px; font-weight: 500; }
  .slide-footer { flex: none; margin-top: auto; color: #555; font-size: 13px; }
  .slide-main { display: flex; flex: 1; min-height: 0; flex-direction: column; }
  .slide h2 { margin: 0; font-size: 34px; line-height: 1.15; letter-spacing: -0.8px; }
  .slide-body {
    margin: 20px 0 0;
    color: #333;
    font-size: 20px;
    line-height: 1.5;
    white-space: pre-wrap;
  }
  .layout-text-only, .layout-image-only, .layout-text-and-image {
    display: flex;
    flex: 1;
    min-height: 0;
    flex-direction: column;
  }
  .layout-image-only img { flex: 1; min-height: 0; margin-top: 20px; }
  .layout-text-and-image .columns {
    display: flex;
    flex: 1;
    min-height: 0;
    gap: 32px;
    margin-top: 20px;
  }
  .layout-text-and-image .columns > * { flex: 1; min-width: 0; }
  .image-cell { display: flex; align-items: center; justify-content: center; }
  img { display: block; max-width: 100%; max-height: 100%; object-fit: contain; }
  .empty { margin: 20px 0 0; color: #999; font-size: 15px; }
  @media print {
    @page { size: 13.333in 7.5in; margin: 0; }
    html, body { background: #fff; padding: 0; }
    .slide {
      width: 13.333in;
      height: 7.5in;
      max-width: none;
      margin: 0;
      break-after: page;
      page-break-after: always;
    }
    .slide:last-child { break-after: auto; page-break-after: auto; }
  }
`

export class HtmlProjectExporter implements IProjectExporter {
  toHtml(project: Project): string {
    return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(project.name)}</title>
  <style>${STYLES}</style>
</head>
<body>
${project.slides.map((_, index) => renderSlide(project, index)).join('\n')}
</body>
</html>`
  }

  exportHtml(project: Project): void {
    const blob = new Blob([this.toHtml(project)], { type: 'text/html;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${slugify(project.name)}.html`
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }

  exportPdf(project: Project): void {
    const printWindow = window.open('', '_blank')
    if (!printWindow) {
      throw new Error(
        'El navegador bloqueó la ventana de impresión. Permite las ventanas emergentes e inténtalo de nuevo.',
      )
    }

    printWindow.document.open()
    printWindow.document.write(this.toHtml(project))
    printWindow.document.close()
    printWindow.focus()
    printWindow.setTimeout(() => printWindow.print(), 300)
  }
}
