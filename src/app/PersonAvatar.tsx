"use client";

import { useState } from "react";
import { mediaUrl } from "@/lib/pro";
import type { PersonPhoto } from "@/lib/person-photos";
import PersonSilhouette from "./PersonSilhouette";

export default function Avatar({ name, photo }: { name: string; photo?: PersonPhoto | null }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = mediaUrl(photo?.avatar_path);
  const hasPhoto = !!src && failedSrc !== src;
  return (
    <span className={`av${hasPhoto ? "" : " person-avatar-empty"}`} style={{ overflow: "hidden" }} title={name}>
      {hasPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element -- existing profile-media URLs
        <img src={src} alt="" onError={() => setFailedSrc(src)} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: photo?.avatar_pos ?? "50% 50%", borderRadius: "inherit" }} />
      ) : <PersonSilhouette />}
    </span>
  );
}
