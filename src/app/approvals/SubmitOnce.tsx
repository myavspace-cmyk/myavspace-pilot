"use client";
import { useFormStatus } from "react-dom";

// Disables its form's button while the answer is being sent, so a double tap can't submit twice from this page.
// (The server is the real guard: a second answer to the same change is rejected.)
export default function SubmitOnce({ children, pending, className, testid }: { children: React.ReactNode; pending: string; className: string; testid: string }) {
  const { pending: busy } = useFormStatus();
  return <button className={className} disabled={busy} aria-disabled={busy} data-testid={testid}>{busy ? pending : children}</button>;
}
