"use client";
import { useEffect } from "react";
// Opens the print dialog so the member can choose "Save as PDF".
export default function PrintNow() {
  useEffect(() => { const t = setTimeout(() => window.print(), 600); return () => clearTimeout(t); }, []);
  return <p className="pp-tip">Choose <b>Save as PDF</b> in the print dialog to download. <button type="button" onClick={() => window.print()}>Print again</button></p>;
}
