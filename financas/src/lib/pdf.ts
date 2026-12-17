// Leitura de extratos em PDF: extrai as linhas de texto e reconhece data, descrição e valor.
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

export class PdfPasswordError extends Error {}

/** Extrai o texto do PDF agrupado por linha visual. */
export async function pdfLines(file: File, password?: string, onProgress?: (msg: string) => void): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  let doc
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), password }).promise
  } catch (e) {
    if ((e as { name?: string }).name === 'PasswordException') throw new PdfPasswordError(password ? 'Senha incorreta.' : 'Este PDF tem senha.')
    throw new Error('Não foi possível ler este PDF.')
  }
  const lines: string[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    const rows: { y: number; items: { x: number; s: string }[] }[] = []
    for (const it of content.items as { str: string; transform: number[] }[]) {
      if (!it.str?.trim()) continue
      const x = it.transform[4], y = it.transform[5]
      let row = rows.find((r) => Math.abs(r.y - y) < 3)
      if (!row) { row = { y, items: [] }; rows.push(row) }
      row.items.push({ x, s: it.str })
    }
    rows.sort((a, b) => b.y - a.y)
    for (const r of rows) lines.push(r.items.sort((a, b) => a.x - b.x).map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim())
  }
  // PDF sem texto (extrato salvo como imagem, comum na Caixa): reconhece o texto por OCR
  if (lines.join('').replace(/\s/g, '').length < 40) return ocrPages(doc, onProgress)
  return lines
}

async function ocrPages(doc: { numPages: number; getPage: (n: number) => Promise<any> }, onProgress?: (msg: string) => void) {
  const { createWorker } = await import('tesseract.js')
  onProgress?.('Este PDF é uma imagem. Reconhecendo o texto (pode levar alguns segundos)…')
  const worker = await createWorker('por')
  const lines: string[] = []
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      onProgress?.(`Reconhecendo o texto da página ${p} de ${doc.numPages}…`)
      const page = await doc.getPage(p)
      const viewport = page.getViewport({ scale: 300 / 72 })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise
      const { data } = await worker.recognize(canvas)
      lines.push(...data.text.split('\n').map((l: string) => l.replace(/\s+/g, ' ').trim()).filter(Boolean))
    }
  } finally {
    await worker.terminate()
  }
  return lines
}

