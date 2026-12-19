// Wraps a JPEG in a one-page PDF, no library: the image fills the page.
// jpegToPdf(bytes: Uint8Array, { width, height, pageWidth = 792 }) -> Uint8Array
// width/height are the JPEG's pixels; the page keeps its aspect (792pt = 11in wide).
// Pure function so node --test can check it.

export function jpegToPdf(jpeg, { width, height, pageWidth = 792 } = {}) {
  if (!(jpeg instanceof Uint8Array) || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error('not-jpeg')
  if (!(width > 0 && height > 0)) throw new Error('bad-size')
  const pw = pageWidth
  const ph = Math.round((pageWidth * height) / width * 100) / 100
  const enc = new TextEncoder()
  const chunks = []
  const offsets = []
  let length = 0
  const push = part => { const b = typeof part === 'string' ? enc.encode(part) : part; chunks.push(b); length += b.length }
  const obj = (n, body) => { offsets[n] = length; push(`${n} 0 obj\n`); for (const p of [].concat(body)) push(p); push('\nendobj\n') }

  const content = `q\n${pw} 0 0 ${ph} 0 0 cm\n/Im0 Do\nQ`
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`)
  obj(4, [`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream'])
  obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
  obj(6, '<< /Title (The Paddies) /Producer (The Rad Pad) >>')

  const xref = length
  let table = `xref\n0 7\n0000000000 65535 f \n`
  for (let n = 1; n <= 6; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`
  push(table + `trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`)

  const out = new Uint8Array(length)
  let at = 0
  for (const c of chunks) { out.set(c, at); at += c.length }
  return out
}

// "data:image/jpeg;base64,..." -> Uint8Array (browser or node)
export function dataUrlBytes(dataUrl) {
  const b64 = String(dataUrl).replace(/^data:image\/jpeg;base64,/, '')
  const bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary')
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}
