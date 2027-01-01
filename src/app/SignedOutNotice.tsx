"use client";
import { useEffect } from "react";
import { announce } from "@/lib/auto-logout-browser";

// On the sign-in pages: tells this browser's other open tabs to check their session, so logging out in one tab takes
// them to sign-in too. Tabs ask the server before doing anything, so visiting this page while signed in changes nothing.
export default function SignedOutNotice() {
  useEffect(() => announce({ t: "signed-out", reason: "signed-out" }), []);
  return null;
}
