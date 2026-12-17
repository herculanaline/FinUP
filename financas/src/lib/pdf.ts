// Leitura de extratos em PDF: extrai as linhas de texto e reconhece data, descrição e valor.
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

export class PdfPasswordError extends Error {}

/** Extrai o texto do PDF agrupado por linha visual. */
export async function pdfLines(file: File, password?: string): Promise<string[]> {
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
  return lines
}

