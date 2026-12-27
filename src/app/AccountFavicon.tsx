"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";

export default function AccountFavicon() {
  const pathname = usePathname();
  useEffect(() => {
    const refresh = () => {
      // A fresh URL makes browsers re-request the session-specific icon after sign-in,
      // sign-out, navigation or a logo change.
      const href = "/api/account-favicon?t=" + Date.now();
      const links = document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"]');
      if (links.length) links.forEach((link) => { link.href = href; link.removeAttribute("type"); });
      else {
        const link = document.createElement("link");
        link.rel = "icon";
        link.href = href;
        document.head.appendChild(link);
      }
    };
    refresh();
    window.addEventListener("mavs-favicon-refresh", refresh);
    return () => window.removeEventListener("mavs-favicon-refresh", refresh);
  }, [pathname]);
  return null;
}
