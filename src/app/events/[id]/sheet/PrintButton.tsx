"use client";
export default function PrintButton() {
  return <button className="btn pri" onClick={() => window.print()} data-testid="print-now">Print or save as PDF</button>;
}
