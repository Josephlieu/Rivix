import type { NextConfig } from "next";

const nextConfig: any = {
  typescript: {
    ignoreBuildErrors: true,
  },
  // Task 30: the server makes the PDF of each approved tech file revision. The PDF library and the image library run as
  // plain Node packages, and the logo file travels with the routes that make the PDF.
  // 2026-12-01: pdfjs-dist reads the text layer of quote PDFs on the server (its worker file travels with the route).
  serverExternalPackages: ['@react-pdf/renderer', 'sharp', 'pdfjs-dist'],
  outputFileTracingIncludes: {
    '/api/replications/*': ['./public/logo.png'],
    '/api/replications/*/revisions/*/pdf': ['./public/logo.png'],
    // 2026-11-30: the supplier NDA signed-copy PDF and its pinned font (checked by SHA-256 before use).
    '/api/supplier/nda/pdf': ['./src/assets/fonts/NotoSansSC-Regular.otf', './src/assets/fonts/pinned.json', './src/assets/fonts/NotoSansSC-OFL.txt'],
    '/api/admin/nda-acceptances/*/pdf': ['./src/assets/fonts/NotoSansSC-Regular.otf', './src/assets/fonts/pinned.json', './src/assets/fonts/NotoSansSC-OFL.txt'],
    '/api/admin/pricing/documents/*/extract': ['./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'],
  },
};

export default nextConfig;
