import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

/**
 * Extracts text items and reconstructed horizontal lines (with X/Y coordinates)
 * from every page of a PDF buffer.
 * @param {Buffer|Uint8Array} pdfBuffer
 * @returns {Promise<{ numPages: number, pages: Array, fullText: string }>}
 */
export async function extractPdfDocument(pdfBuffer) {
  if (!pdfBuffer || pdfBuffer.length === 0) {
    throw new Error('El archivo PDF está vacío.');
  }

  const data = pdfBuffer instanceof Uint8Array
    ? new Uint8Array(pdfBuffer.buffer, pdfBuffer.byteOffset, pdfBuffer.byteLength)
    : new Uint8Array(pdfBuffer);

  const loadingTask = pdfjsLib.getDocument({
    data,
    verbosity: 0,
    useWorkerFetch: false,
    isEvalSupported: false
  });

  const doc = await loadingTask.promise;
  const pages = [];
  const allLinesText = [];

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const textContent = await page.getTextContent();

    const items = [];
    for (const rawItem of textContent.items) {
      if (!rawItem || typeof rawItem.str !== 'string') continue;
      const text = rawItem.str.replace(/\u00A0/g, ' ');
      if (!text.trim()) continue;

      const x = Math.round((rawItem.transform?.[4] || 0) * 10) / 10;
      const y = Math.round((rawItem.transform?.[5] || 0) * 10) / 10;
      items.push({
        text: text.trim(),
        rawText: text,
        x,
        y,
        width: rawItem.width || 0,
        height: rawItem.height || 0
      });
    }

    // Sort top-to-bottom (Y descending) then left-to-right (X ascending)
    items.sort((a, b) => (b.y - a.y) || (a.x - b.x));

    // Group items into horizontal lines within 2.2pt Y tolerance
    const lines = [];
    for (const item of items) {
      let targetLine = null;
      for (let i = lines.length - 1; i >= 0; i--) {
        if (Math.abs(lines[i].y - item.y) <= 2.2) {
          targetLine = lines[i];
          break;
        }
        if (lines[i].y - item.y > 4) break;
      }

      if (!targetLine) {
        targetLine = { y: item.y, items: [item] };
        lines.push(targetLine);
      } else {
        targetLine.items.push(item);
      }
    }

    for (const line of lines) {
      line.items.sort((a, b) => a.x - b.x);
      line.text = line.items.map((it) => it.text).join(' ').replace(/\s+/g, ' ').trim();
      allLinesText.push(line.text);
    }

    pages.push({
      pageNumber: pageNum,
      items,
      lines
    });
  }

  return {
    numPages: doc.numPages,
    pages,
    fullText: allLinesText.join('\n')
  };
}
