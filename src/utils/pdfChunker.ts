import { PDFDocument } from 'pdf-lib';

export const PDF_CHUNK_SIZE = 8;

export async function loadPdfDocument(file: File): Promise<{
  pdfDoc: PDFDocument;
  totalPages: number;
}> {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  return {
    pdfDoc,
    totalPages: pdfDoc.getPageCount(),
  };
}

export async function extractChunkAsBase64(
  sourceDoc: PDFDocument,
  startPageOneBased: number,
  endPageOneBased: number
): Promise<string> {
  const chunkDoc = await PDFDocument.create();
  const indices: number[] = [];
  for (let p = startPageOneBased; p <= endPageOneBased; p++) {
    indices.push(p - 1);
  }
  const copiedPages = await chunkDoc.copyPages(sourceDoc, indices);
  for (const page of copiedPages) {
    chunkDoc.addPage(page);
  }
  return chunkDoc.saveAsBase64({ dataUri: false });
}
