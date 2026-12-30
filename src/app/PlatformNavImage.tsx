"use client";

import { useState } from "react";

// A saved logo can become unavailable after a newer version is uploaded.
// Keep a bundled, theme-appropriate wordmark visible if the request fails.
export default function PlatformNavImage({ src, dark }: { src: string; dark: boolean }) {
  const fallback = dark ? "/brand/logo-watermark-white.png" : "/brand/logo-watermark-dark.png";
  const [failed, setFailed] = useState(false);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- validated platform logo or bundled fallback
    <img src={failed ? fallback : src} alt="MyAVSpace" className="platform-custom-logo"
      onError={() => { if (!failed && src !== fallback) setFailed(true); }} />
  );
}
