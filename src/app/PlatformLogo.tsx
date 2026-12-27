// A real image keeps the wordmark visible even when CSS masks are unavailable.
export default function PlatformLogo({ tile = false, darkInk = false }: { tile?: boolean; darkInk?: boolean }) {
  return (
    <span className={"platform-logo-mark" + (darkInk ? " dark-ink" : "")}>
      {/* eslint-disable-next-line @next/next/no-img-element -- bundled MyAVSpace wordmark */}
      <img src={tile ? "/brand/logo-watermark-dark.png" : "/brand/logo-watermark-white.png"} alt="MyAVSpace" />
    </span>
  );
}
