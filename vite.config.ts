import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'generate-seo-pages',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const indexPath = path.resolve(distDir, 'index.html');
          if (!fs.existsSync(indexPath)) {
            return;
          }
          const template = fs.readFileSync(indexPath, 'utf-8');
          const pages = [
            {
              slug: 'compress-pdf',
              title: 'Compress PDF Online — Reduce File Size | Paperfold',
              desc: 'Compress PDF files directly in your browser with Low, Medium, and High levels. See exact bytes saved and keep your original if it gets bigger.',
            },
            {
              slug: 'pdf-to-jpg',
              title: 'PDF to JPG Converter — Custom DPI & ZIP | Paperfold',
              desc: 'Convert PDF pages to high-quality JPG images right in your browser. Choose page ranges, DPI, and quality, preview output, and save as ZIP.',
            },
            {
              slug: 'pdf-to-png',
              title: 'PDF to PNG & WebP Converter — Lossless Export | Paperfold',
              desc: 'Convert PDF pages into crisp lossless PNG or smaller WebP images directly in your browser. Preview output and download individually or as ZIP.',
            },
            {
              slug: 'pdf-to-text',
              title: 'PDF to Text Extractor — Copy or Save TXT | Paperfold',
              desc: 'Extract text from PDF documents in your browser. Pick specific pages, copy text instantly, or download as a clean UTF-8 .txt file.',
            },
            {
              slug: 'pdf-to-word',
              title: 'PDF to Word (.docx) Converter — Free & Private | Paperfold',
              desc: 'Convert PDF documents to editable Microsoft Word (.docx) files right in your browser with full Unicode/Tamil support and scanned-page fallback.',
            },
            {
              slug: 'word-to-pdf',
              title: 'Word to PDF Converter (.docx, .rtf, .txt) | Paperfold',
              desc: 'Convert Microsoft Word (.docx), RTF, and TXT documents to crisp multi-page PDFs directly in your browser. Supports tables, headings, images, and Tamil.',
            },
            {
              slug: 'cut-lines',
              title: 'Cut Specific Lines from PDF — Crop Page Slice | Paperfold',
              desc: 'Pick exact line numbers on any PDF page and cut them into a clean cropped PDF (selectable text), PNG, JPG, or TXT file in your browser.',
            },
            {
              slug: 'images-to-pdf',
              title: 'JPG & PNG to PDF — Arrange & Export | Paperfold',
              desc: 'Turn multiple JPG and PNG images into a clean PDF in your browser. Drag to reorder, rotate, pick A4 or Letter size, orientation, and margins.',
            },
            {
              slug: 'merge-pdf',
              title: 'Merge PDF Files — Combine & Reorder | Paperfold',
              desc: 'Combine multiple PDF documents into one file in your browser. Drag and drop to set the exact order with zero uploads and instant download.',
            },
            {
              slug: 'split-pdf',
              title: 'Split PDF — Extract Ranges or Burst Pages | Paperfold',
              desc: 'Split PDF files by page range or extract every page separately as a ZIP archive directly inside your browser. Private and instant.',
            },
            {
              slug: 'rotate-pdf',
              title: 'Rotate PDF Pages — Fix Orientation | Paperfold',
              desc: 'Rotate individual PDF pages or the entire document 90 or 180 degrees in your browser. Preview thumbnails before downloading the saved PDF.',
            },
            {
              slug: 'delete-pages',
              title: 'Delete PDF Pages — Remove Unwanted Pages | Paperfold',
              desc: 'Quickly remove blank, duplicate, or unwanted pages from a PDF right in your browser. Select pages visually or by range and download immediately.',
            },
            {
              slug: 'reorder-pages',
              title: 'Reorder PDF Pages — Visual Organizer | Paperfold',
              desc: 'Rearrange PDF pages visually using thumbnails with drag-and-drop and touch controls. Reverse order or reset anytime with zero uploads.',
            },
            {
              slug: 'page-numbers',
              title: 'Add Page Numbers to PDF — Custom Position | Paperfold',
              desc: 'Insert crisp page numbers onto every page of your PDF directly in your browser. Choose position, starting number, format, and skip cover option.',
            },
            {
              slug: 'watermark-pdf',
              title: 'Add Watermark to PDF — Text, Opacity & Angle | Paperfold',
              desc: 'Stamp custom text watermarks across PDF pages in your browser. Adjust font size, opacity, rotation angle, and color with a live preview.',
            },
            {
              slug: 'photo-compress',
              title: 'Photo Compressor & KB Resizer (20–100 KB) | Paperfold',
              desc: 'Compress and resize photos under 20 KB, 50 KB, or 100 KB for job applications and exam portals directly in your browser. Zero uploads.',
            },
            {
              slug: 'passport-photo',
              title: 'Passport Size Photo & Signature Resizer | Paperfold',
              desc: 'Create India/US/TNPSC passport size photos, 4×6 printable sheets, and clean white-background exam signatures under 20 KB right in your browser.',
            },
            {
              slug: 'photo-editor',
              title: 'Photo Editor & White Background Remover | Paperfold',
              desc: 'Crop, rotate, convert JPG/PNG/WebP, and remove backgrounds to pure white or transparent PNG privately inside your browser.',
            },
            {
              slug: 'about',
              title: 'About Paperfold — Private Client-Side PDF Suite',
              desc: 'Learn how Paperfold processes PDF files locally inside your web browser using open web standards with zero server uploads or accounts.',
            },
            {
              slug: 'privacy',
              title: 'Privacy Policy — Paperfold Browser PDF Tools',
              desc: 'Your files never leave your device. Read how Paperfold keeps every PDF conversion, merge, and compression 100% private in your browser.',
            },
            {
              slug: 'contact',
              title: 'Contact Paperfold — Feedback & Support',
              desc: 'Questions, bug reports, or feature ideas for Paperfold? Get in touch with our team or review common troubleshooting tips for local PDF tools.',
            },
          ];

          const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
          for (const page of pages) {
            const safeTitle = escapeAttr(page.title);
            const safeDesc = escapeAttr(page.desc);
            const html = template
              .replace(/<title>[\s\S]*?<\/title>/, `<title>${page.title}</title>`)
              .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/, `<meta name="description" content="${safeDesc}" />`)
              .replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${safeTitle}" />`)
              .replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${safeDesc}" />`)
              .replace(/<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/, `<meta name="twitter:title" content="${safeTitle}" />`)
              .replace(/<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/, `<meta name="twitter:description" content="${safeDesc}" />`);
            const outDir = path.resolve(distDir, page.slug);
            fs.mkdirSync(outDir, {recursive: true});
            fs.writeFileSync(path.resolve(outDir, 'index.html'), html, 'utf-8');
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
