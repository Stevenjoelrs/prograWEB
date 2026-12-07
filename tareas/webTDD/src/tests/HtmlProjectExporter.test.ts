import { HtmlProjectExporter } from '../infrastructure/HtmlProjectExporter'
import { buildContentSlide, buildProject, buildTitleSlide } from './factories/projectFactory'

describe('HtmlProjectExporter', () => {
  const exporter = new HtmlProjectExporter()

  it('genera un documento HTML con portada y diapositivas', () => {
    const project = buildProject({
      name: 'Mi presentación',
      author: 'Ada Lovelace',
      topic: 'Computación',
      date: '2026-01-01',
      slides: [
        buildTitleSlide({ title: 'Portada', subtitle: 'Una idea' }),
        buildContentSlide({
          title: 'Desarrollo',
          body: 'Primera línea\nSegunda línea',
          layout: 'text-and-image',
          imageUrl: 'https://example.com/diagrama.png',
          imageAlt: 'Un diagrama',
        }),
      ],
    })

    const html = exporter.toHtml(project)

    expect(html).toContain('<!doctype html>')
    expect(html).toContain('<title>Mi presentación</title>')
    expect(html).toContain('<h1>Portada</h1>')
    expect(html).toContain('<p>Una idea</p>')
    expect(html).toContain('<h2>Desarrollo</h2>')
    expect(html).toContain('Primera línea')
    expect(html).toContain('https://example.com/diagrama.png')
    expect(html).toContain('alt="Un diagrama"')
    expect(html).toContain('Ada Lovelace')
    expect(html).toContain('Computación')
    expect(html).toContain('2026-01-01')
    expect(html).toContain('@media print')
  })

  it('escapa el contenido para evitar inyección de HTML', () => {
    const project = buildProject({
      name: '<script>alert(1)</script>',
      slides: [
        {
          id: 'slide-1',
          type: 'title',
          title: '<img src=x onerror=alert(1)>',
          subtitle: 'A & B',
        },
      ],
    })

    const html = exporter.toHtml(project)

    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).not.toContain('<img src=x onerror=alert(1)>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(html).toContain('A &amp; B')
  })

  it('descarta imágenes con protocolos no permitidos', () => {
    const project = buildProject({
      slides: [
        buildContentSlide({
          layout: 'image-only',
          imageUrl: 'javascript:alert(1)',
        }),
      ],
    })

    const html = exporter.toHtml(project)

    expect(html).not.toContain('javascript:')
    expect(html).toContain('Sin imagen')
  })

  it('descarga el HTML con un nombre de archivo seguro', () => {
    const project = buildProject({ name: 'Presentación de prueba' })
    const createObjectURL = jest.fn().mockReturnValue('blob:presentacion')
    const revokeObjectURL = jest.fn()
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: createObjectURL,
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: revokeObjectURL,
    })
    const createElement = jest.spyOn(document, 'createElement')
    const click = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})

    exporter.exportHtml(project)

    const anchor = createElement.mock.results
      .map(result => result.value)
      .find(value => value instanceof HTMLAnchorElement)
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob))
    expect(anchor?.download).toBe('presentacion-de-prueba.html')
    expect(anchor?.href).toBe('blob:presentacion')
    expect(click).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:presentacion')

    click.mockRestore()
    createElement.mockRestore()
    Reflect.deleteProperty(URL, 'createObjectURL')
    Reflect.deleteProperty(URL, 'revokeObjectURL')
  })

  it('abre la ventana de impresión con el HTML de la presentación', () => {
    const project = buildProject({
      name: 'Para imprimir',
      slides: [{ id: 'slide-1', type: 'title', title: 'Portada imprimible' }],
    })
    const print = jest.fn()
    const printWindow = {
      document: {
        open: jest.fn(),
        write: jest.fn(),
        close: jest.fn(),
      },
      focus: jest.fn(),
      print,
      setTimeout: (callback: () => void) => callback(),
    }
    const open = jest
      .spyOn(window, 'open')
      .mockReturnValue(printWindow as unknown as Window)

    exporter.exportPdf(project)

    expect(open).toHaveBeenCalledWith('', '_blank')
    expect(printWindow.document.write).toHaveBeenCalledWith(
      expect.stringContaining('Portada imprimible'),
    )
    expect(printWindow.document.close).toHaveBeenCalled()
    expect(print).toHaveBeenCalled()

    open.mockRestore()
  })

  it('avisa si el navegador bloquea la ventana de impresión', () => {
    const open = jest.spyOn(window, 'open').mockReturnValue(null)

    expect(() => exporter.exportPdf(buildProject())).toThrow(
      'El navegador bloqueó la ventana de impresión',
    )

    open.mockRestore()
  })
})
