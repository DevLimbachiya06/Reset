import { parseMsDoc } from '@file-viewer/doc';
import mammoth from 'mammoth';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { createWorker } from 'tesseract.js';
import { extractMsDocText, textFromMammothHtml } from '../core/document-text.js';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

let ocrWorker;
let currentOcr;

function reportProgress(message) {
  self.postMessage({ type: 'progress', message });
}

async function getOcrWorker() {
  if (ocrWorker) return ocrWorker;

  const origin = self.location.origin;
  ocrWorker = await createWorker('eng', 1, {
    workerPath: new URL('/ocr/worker.min.js', origin).href,
    corePath: new URL('/ocr/', origin).href,
    langPath: new URL('/ocr/lang/', origin).href,
    cacheMethod: 'write',
    workerBlobURL: false,
    gzip: true,
    logger: ({ status, progress }) => {
      if (status === 'recognizing text' && Number.isFinite(progress) && currentOcr) {
        const percent = Math.round(progress * 100);
        reportProgress(`${currentOcr} · ${percent}%`);
      } else if (status) {
        reportProgress(status === 'loading language traineddata' ? 'Loading the offline English OCR model' : status);
      }
    },
  });

  return ocrWorker;
}

function groupPdfText(items) {
  const lines = [];
  for (const item of items) {
    if (typeof item.str !== 'string' || !item.str.trim()) continue;
    const x = item.transform?.[4] ?? 0;
    const y = item.transform?.[5] ?? 0;
    let line = lines.find((candidate) => Math.abs(candidate.y - y) < 3);
    if (!line) {
      line = { y, items: [] };
      lines.push(line);
    }
    line.items.push({ x, text: item.str });
  }

  return lines
    .sort((a, b) => b.y - a.y)
    .map((line) => line.items.sort((a, b) => a.x - b.x).map((item) => item.text).join(' ').trim())
    .filter(Boolean)
    .join('\n');
}

async function renderPdfPage(page) {
  if (typeof OffscreenCanvas === 'undefined') {
    throw new Error('This browser cannot render scanned PDF pages for offline OCR. Try an up-to-date browser.');
  }

  const initialViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(2, 2200 / Math.max(initialViewport.width, initialViewport.height));
  const viewport = page.getViewport({ scale });
  const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('The browser could not prepare a scanned PDF page for OCR.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: context, viewport }).promise;
  return canvas;
}

async function readPdf(file) {
  const pdf = await getDocument({
    data: await file.arrayBuffer(),
    isEvalSupported: false,
    useSystemFonts: true,
  }).promise;
  const pages = [];

  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      reportProgress(`Reading PDF page ${pageNumber} of ${pdf.numPages}`);
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const printedText = groupPdfText(content.items);
      let pageText = printedText;

      if (printedText.replace(/\s/g, '').length < 24) {
        currentOcr = `Recognizing scanned page ${pageNumber} of ${pdf.numPages}`;
        const worker = await getOcrWorker();
        const image = await renderPdfPage(page);
        const result = await worker.recognize(image);
        pageText = result.data.text;
        image.width = 0;
        image.height = 0;
        currentOcr = null;
      }

      pages.push(pageText);
      page.cleanup();
    }
  } finally {
    await pdf.destroy();
  }

  return { text: pages.join('\n'), warnings: [] };
}

async function recognizeImages(images) {
  if (!images.length) return { text: '', warnings: [] };

  const worker = await getOcrWorker();
  const recognized = [];
  const warnings = [];

  for (const [index, image] of images.entries()) {
    currentOcr = `Recognizing embedded image ${index + 1} of ${images.length}`;
    try {
      const bitmap = await createImageBitmap(new Blob([image.bytes], { type: image.mime }));
      const scale = Math.min(2, 2200 / Math.max(bitmap.width, bitmap.height));
      const canvas = new OffscreenCanvas(
        Math.ceil(bitmap.width * scale),
        Math.ceil(bitmap.height * scale),
      );
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('Could not prepare the embedded image for OCR.');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const result = await worker.recognize(canvas);
      recognized.push(result.data.text);
      canvas.width = 0;
      canvas.height = 0;
    } catch (error) {
      warnings.push(`An embedded image could not be read for OCR: ${error.message}`);
    } finally {
      currentOcr = null;
    }
  }

  return { text: recognized.join('\n'), warnings };
}

async function readDocx(file) {
  const arrayBuffer = await file.arrayBuffer();
  const images = [];
  const result = await mammoth.convertToHtml(
    { arrayBuffer },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        images.push({
          bytes: new Uint8Array(await image.readAsArrayBuffer()),
          mime: image.contentType,
        });
        return { src: '' };
      }),
    },
  );
  const ocr = await recognizeImages(images);
  return {
    text: [textFromMammothHtml(result.value), ocr.text].filter(Boolean).join('\n'),
    warnings: [
      ...result.messages.filter((message) => message.type === 'warning').map((message) => message.message),
      ...ocr.warnings,
    ],
  };
}

async function readDoc(file) {
  const parsed = parseMsDoc(new Uint8Array(await file.arrayBuffer()));
  if (parsed.meta.fib.fEncrypted) {
    throw new Error('This legacy Word file is encrypted. Export an unlocked copy and try again.');
  }

  const images = parsed.assets
    .filter((asset) => asset.type === 'image')
    .map((asset) => ({ bytes: asset.bytes, mime: asset.mime }));
  const ocr = await recognizeImages(images);
  const headerText = parsed.headerFooters?.stories
    .flat()
    .map((block) => (block.type === 'paragraph' ? block.text : ''))
    .filter(Boolean)
    .join('\n');

  return {
    text: [extractMsDocText(parsed.blocks), headerText, ocr.text].filter(Boolean).join('\n'),
    warnings: [...parsed.warnings.map((warning) => warning.message), ...ocr.warnings],
  };
}

self.addEventListener('message', async (event) => {
  const file = event.data?.file;
  try {
    if (!file) throw new Error('Choose a timetable file to import.');
    const extension = file.name.split('.').pop()?.toLowerCase();
    reportProgress('Reading this file on your device');

    let result;
    if (extension === 'pdf') result = await readPdf(file);
    else if (extension === 'docx') result = await readDocx(file);
    else if (extension === 'doc') result = await readDoc(file);
    else throw new Error('Choose a PDF, DOCX, or legacy DOC file.');

    self.postMessage({ type: 'complete', ...result });
  } catch (error) {
    self.postMessage({
      type: 'error',
      message: error?.name === 'PasswordException'
        ? 'This PDF is password-protected. Export an unlocked copy and try again.'
        : error?.message || 'The timetable could not be read on this device.',
    });
  } finally {
    if (ocrWorker) {
      await ocrWorker.terminate();
      ocrWorker = null;
    }
  }
});
