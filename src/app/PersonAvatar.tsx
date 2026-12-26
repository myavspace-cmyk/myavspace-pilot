"use client";

import { useState } from "react";
import { mediaUrl } from "@/lib/pro";
import type { PersonPhoto } from "@/lib/person-photos";

const COLORS = ["#e5322d", "#2f5bea", "#0f7d53", "#a44b06", "#7a3fd1", "#0e7490"];
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

export default function Avatar({ name, photo }: { name: string; photo?: PersonPhoto | null }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = mediaUrl(photo?.avatar_path);
  const color = COLORS[[...name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % COLORS.length];
  return (
    <span className="av" style={{ background: color, overflow: "hidden" }}>
      {src && failedSrc !== src ? (
        // eslint-disable-next-line @next/next/no-img-element -- existing profile-media URLs
        <img src={src} alt="" onError={() => setFailedSrc(src)} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: photo?.avatar_pos ?? "50% 50%", borderRadius: "inherit" }} />
      ) : <span aria-hidden="true">{initials(name) || "?"}</span>}
    </span>
  );
}
