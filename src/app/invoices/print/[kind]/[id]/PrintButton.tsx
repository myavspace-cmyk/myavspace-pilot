"use client";
// Opens the browser's print dialog, where "Save as PDF" downloads the invoice (the file is named after the invoice).
export default function PrintButton() {
  return <button type="button" className="btn pri" onClick={() => window.print()} data-testid="download-pdf">Download PDF</button>;
}
