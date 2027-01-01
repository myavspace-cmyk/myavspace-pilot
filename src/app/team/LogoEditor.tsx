"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type PointerEvent } from "react";
import { DEFAULT_LOGO_OPTIONS, FULL_CROP, editLogo, sourceImageSize, type LogoCrop, type LogoOptions, type LogoPixels } from "@/lib/logo-editor";

export type LogoEditorHandle = { prepare: () => boolean };
type Source = { pixels: LogoPixels; file: File };
const initial = (): LogoOptions => ({ ...DEFAULT_LOGO_OPTIONS, crop: { ...FULL_CROP } });
const hexAt = (p: LogoPixels, x: number, y: number) => {
  const i = (y * p.width + x) * 4;
  return "#" + Array.from(p.data.subarray(i, i + 3), v => v.toString(16).padStart(2, "0")).join("");
};
function paint(canvas: HTMLCanvasElement, p: LogoPixels) {
  canvas.width = p.width; canvas.height = p.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image editing is unavailable in this browser.");
  const image = ctx.createImageData(p.width, p.height);
  image.data.set(p.data); ctx.putImageData(image, 0, 0);
}
function Preview({ pixels, label, background }: { pixels: LogoPixels; label: string; background: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (canvas.current) paint(canvas.current, pixels); }, [pixels]);
  return <figure style={{ margin: 0 }}>
    <canvas ref={canvas} aria-label={label} role="img" style={{ display: "block", width: 112, height: 112, border: "1px solid #8886", borderRadius: 6, background }} />
    <figcaption className="small mut">{label}</figcaption>
  </figure>;
}
const checker = "repeating-conic-gradient(#ddd 0% 25%, #fff 0% 50%) 50% / 16px 16px";
const LogoEditor = forwardRef<LogoEditorHandle, { org: string; variant?: "light" | "dark"; hasLogo: boolean; logoVersion: number; brandColor: string; onBusy: (busy: boolean) => void }>(
  function LogoEditor({ org, variant = "light", hasLogo, logoVersion, brandColor, onBusy }, ref) {
    const [source, setSource] = useState<Source | null>(null);
    const [options, setOptions] = useState<LogoOptions>(initial);
    const [mode, setMode] = useState<"crop" | "sample">("crop");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [drag, setDrag] = useState<LogoCrop | null>(null);
    const generation = useRef(0), loading = useRef(false);
    const start = useRef<{ x: number; y: number } | null>(null);
    const sourceCanvas = useRef<HTMLCanvasElement>(null), upload = useRef<HTMLInputElement>(null), output = useRef<HTMLInputElement>(null);
    const result = useMemo(() => source ? editLogo(source.pixels, options) : null, [source, options]);
    useEffect(() => { if (source && sourceCanvas.current) paint(sourceCanvas.current, source.pixels); }, [source]);
    useEffect(() => () => { generation.current++; }, []);
    function change(patch: Partial<LogoOptions>) { setOptions(o => ({ ...o, ...patch })); }
    function suggested(p: LogoPixels): LogoOptions {
      const corners = [[0, 0], [p.width - 1, 0], [0, p.height - 1], [p.width - 1, p.height - 1]];
      const bg = hexAt(p, 0, 0), first = Array.from(p.data.subarray(0, 3));
      const solid = corners.every(([x, y]) => {
        const i = (y * p.width + x) * 4;
        return p.data[i + 3] === 255 && first.every((v, k) => Math.abs(v - p.data[i + k]) <= 8);
      });
      return { ...initial(), background: bg, removeBackground: solid };
    }
    async function load(getFile: () => Promise<File>) {
      const id = ++generation.current;
      loading.current = true; setBusy(true); onBusy(true); setError(""); setSource(null);
      try {
        const file = await getFile();
        if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 512 * 1024) {
          throw new Error("Choose a PNG, JPEG or WebP image up to 512 KB.");
        }
        const dimensions = sourceImageSize(new Uint8Array(await file.arrayBuffer()));
        if (!dimensions || dimensions.type !== file.type || dimensions.width < 1 || dimensions.height < 1 ||
            dimensions.width > 2048 || dimensions.height > 2048) {
          throw new Error("Choose a valid image no larger than 2048 × 2048 pixels.");
        }
        const bitmap = await createImageBitmap(file);
        try {
          if (!bitmap.width || !bitmap.height || bitmap.width > 2048 || bitmap.height > 2048) {
            throw new Error("Choose an image no larger than 2048 × 2048 pixels.");
          }
          const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) throw new Error("Image editing is unavailable in this browser.");
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
          if (generation.current !== id) return;
          setSource({ file, pixels: { width: pixels.width, height: pixels.height, data: pixels.data } });
          setOptions(suggested(pixels)); setMode("crop"); setDrag(null);
        } finally { bitmap.close(); }
      } catch (e) {
        if (generation.current === id) setError(e instanceof Error ? e.message : "Could not open this image.");
      } finally {
        if (generation.current === id) { loading.current = false; setBusy(false); onBusy(false); }
      }
    }
    function point(e: PointerEvent<HTMLCanvasElement>) {
      const r = e.currentTarget.getBoundingClientRect();
      return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
    }
    function rectangle(a: { x: number; y: number }, b: { x: number; y: number }): LogoCrop {
      return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
    }
    function down(e: PointerEvent<HTMLCanvasElement>) {
      if (!source) return;
      const p = point(e);
      if (mode === "sample") {
        change({ background: hexAt(source.pixels, Math.min(source.pixels.width - 1, Math.floor(p.x * source.pixels.width)),
          Math.min(source.pixels.height - 1, Math.floor(p.y * source.pixels.height))), removeBackground: true });
        return;
      }
      start.current = p; setDrag(rectangle(p, p)); e.currentTarget.setPointerCapture(e.pointerId);
    }
    function up(e: PointerEvent<HTMLCanvasElement>) {
      if (!start.current) return;
      const r = rectangle(start.current, point(e));
      if (r.width >= 0.02 && r.height >= 0.02) change({ crop: r });
      start.current = null; setDrag(null);
    }
    function download() {
      if (!source) return;
      const url = URL.createObjectURL(source.file), a = document.createElement("a");
      a.href = url; a.download = source.file.name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    useImperativeHandle(ref, () => ({
      prepare() {
        if (loading.current) return false;
        if (!output.current) return false;
        output.current.value = "";
        if (!result) return true;
        if (!result.data.some((v, i) => i % 4 === 3 && v > 8)) {
          setError("The edited logo is empty. Turn off background removal or adjust the crop and tolerance.");
          return false;
        }
        try {
          const canvas = document.createElement("canvas"); paint(canvas, result);
          const binary = atob(canvas.toDataURL("image/png").split(",")[1]);
          const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
          const transfer = new DataTransfer();
          transfer.items.add(new File([bytes], "company-logo.png", { type: "image/png" }));
          output.current.files = transfer.files;
          return true;
        } catch {
          setError("This browser could not prepare the logo. Try another browser.");
          return false;
        }
      },
    }), [result]);
    const crop = drag ?? options.crop;
    return <fieldset style={{ border: "1px solid var(--line)", borderRadius: 8, padding: 12, minWidth: 0 }}>
      <legend>{variant === "dark" ? "Dark background logo" : "Light background logo"}</legend>
      <input ref={output} type="file" name={variant === "dark" ? "dark_logo" : "logo"} hidden tabIndex={-1} />
      <label className="f">Upload a logo or image
        <input ref={upload} type="file" accept="image/png,image/jpeg,image/webp" data-testid={variant === "dark" ? "branding-logo-dark" : "branding-logo"}
          onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void load(async () => file); }} />
      </label>
      <p className="small mut">PNG, JPEG or WebP, up to 512 KB and 2048 × 2048 pixels. Crop and remove a solid background to isolate a logo.</p>
      {hasLogo && !source && <button type="button" className="btn ghost" disabled={busy} onClick={() => void load(async () => {
        const r = await fetch("/api/company-logo/" + org + "?v=" + logoVersion + (variant === "dark" ? "&theme=dark" : ""), { cache: "no-store", credentials: "same-origin" });
        if (!r.ok) throw new Error("Could not load the current logo.");
        return new File([await r.blob()], "current-logo.png", { type: "image/png" });
      })}>Edit current logo</button>}
      {busy && <p role="status">Opening image…</p>}
      {error && <p role="alert" className="flash err">{error}</p>}
      {source && result && <>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "10px 0" }}>
          <button type="button" className="btn ghost" onClick={() => setMode("crop")} aria-pressed={mode === "crop"}>Crop</button>
          <button type="button" className="btn ghost" onClick={() => setMode("sample")} aria-pressed={mode === "sample"}>Pick background</button>
          <button type="button" className="btn ghost" onClick={download}>Download original</button>
        </div>
        <p className="small mut">{mode === "crop" ? "Drag over the source image to select the logo area." : "Tap the background color in the source image to remove it."}</p>
        <div style={{ display: "inline-block", maxWidth: "100%", position: "relative", lineHeight: 0 }}>
          <canvas ref={sourceCanvas} aria-label="Source image. Drag to crop or tap to sample a background color." role="img"
            onPointerDown={down} onPointerMove={e => { if (start.current) setDrag(rectangle(start.current, point(e))); }}
            onPointerUp={up} onPointerCancel={() => { start.current = null; setDrag(null); }}
            style={{ display: "block", maxWidth: "100%", maxHeight: 240, width: "auto", height: "auto", touchAction: "none", cursor: "crosshair", background: checker }} />
          <span aria-hidden="true" style={{ pointerEvents: "none", position: "absolute", left: crop.x * 100 + "%", top: crop.y * 100 + "%",
            width: crop.width * 100 + "%", height: crop.height * 100 + "%", border: "2px dashed var(--pri)", boxSizing: "border-box" }} />
        </div>
        <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
          <label><input type="checkbox" style={{ width: "auto" }} checked={options.removeBackground} onChange={e => change({ removeBackground: e.target.checked })} /> Remove background</label>
          {options.removeBackground && <>
            <label className="f">Background color<input type="color" value={options.background} onChange={e => change({ background: e.target.value })} /></label>
            <label className="f">Removal tolerance ({options.tolerance})<input type="range" min="0" max="100" value={options.tolerance} onChange={e => change({ tolerance: Number(e.target.value) })} /></label>
          </>}
          <label><input type="checkbox" style={{ width: "auto" }} checked={options.trim} onChange={e => change({ trim: e.target.checked })} /> Trim transparent edges</label>
          <label className="f">Logo color
            <select value={options.tint === null ? "original" : "custom"} onChange={e => change({ tint: e.target.value === "original" ? null : brandColor })}>
              <option value="original">Original colors</option><option value="custom">Solid color</option>
            </select>
          </label>
          {options.tint !== null && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input aria-label="Custom logo color" type="color" value={options.tint} onChange={e => change({ tint: e.target.value })} />
            {[["White", "#ffffff"], ["Black", "#000000"], ["Brand color", brandColor]].map(([label, color]) =>
              <button key={label} type="button" className="btn ghost" onClick={() => change({ tint: color })}>{label}</button>)}
          </div>}
          <label className="f">Logo size ({options.size}%)<input type="range" min="50" max="100" value={options.size} onChange={e => change({ size: Number(e.target.value) })} /></label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn ghost" onClick={() => change({ crop: FULL_CROP, trim: true, size: 90 })}>Center &amp; fit</button>
            <button type="button" className="btn ghost" onClick={() => { setOptions(initial()); setError(""); }}>Reset edits</button>
            <button type="button" className="btn ghost" onClick={() => { setSource(null); setError(""); }}>Discard image</button>
          </div>
        </div>
        <p className="small mut">Centered logo previews</p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Preview pixels={result} label="Transparent" background={checker} />
          <Preview pixels={result} label="Light" background="#ffffff" />
          <Preview pixels={result} label="Dark" background="#15171c" />
        </div>
        <p className="small mut">Download the original before saving if you want to keep it. Saving replaces the current company logo.</p>
      </>}
    </fieldset>;
  }
);
export default LogoEditor;
