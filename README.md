# Ching Jang Scanner

Privacy-first bilingual (Khmer & English) document scanner, perspective cropper, image editor, PDF tools, browser OCR, and local document library. Everything runs in the browser and documents are stored in IndexedDB on your device — there is no backend and no upload endpoint.

## Run locally

Prerequisites: Node.js 20+

```bash
npm install
npm run dev      # Vite dev server on http://localhost:3000
npm run build    # Production build in dist/
npm run lint     # TypeScript check
npm test         # Unit tests (tsx + node:test)
```

No API keys or environment variables are required.

## Privacy notes

- Documents, scans, signatures, backups, and edits never leave the device. The library lives in IndexedDB and is only exported when you download a backup.
- **OCR needs a network connection the first time.** OCR runs through Tesseract.js, whose engine and language models (`eng`, `khm`) are downloaded from jsDelivr on first use and then cached by the browser. Your document image is processed locally and is never uploaded.
- The PDF.js worker and all app assets are bundled locally; only Google Fonts are loaded from the web for typography.
- Camera access is requested only while the scanner camera tab is open.
