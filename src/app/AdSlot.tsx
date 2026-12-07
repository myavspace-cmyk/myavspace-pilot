import { createClient } from "@/lib/supabase/server";

// A sponsored message for free members. The database decides whether this viewer sees ads at all (free plan, not staff),
// picks a campaign for this placement, and records the impression. Clicks go through /api/ad-click to the stored address.
type Ad = { impression: string; advertiser: string; headline: string; body: string | null; cta: string; logo: string | null; image: string | null;
  mobile_image: string | null; video: string | null; placement: string };

export default async function AdSlot({ placement }: { placement: string }) {
  const sb = await createClient();
  const { data } = await sb.rpc("ad_serve", { p_placement: placement });
  const ad = data as Ad | null;
  if (!ad) return null;
  const href = `/api/ad-click?i=${ad.impression}`;
  const wide = ad.placement.endsWith("_dashboard");
  return (
    <aside className={`ad-slot${wide ? " wide" : ""}`} aria-label={`Sponsored by ${ad.advertiser}`} data-testid="ad-slot">
      <span className="ad-label">Sponsored · {ad.advertiser}</span>
      <div className="ad-body">
        {ad.video ? <video className="ad-media" src={ad.video} muted playsInline controls preload="metadata" />
          : (ad.image || ad.mobile_image) ? <a href={href} rel="sponsored noopener" target="_blank" className="ad-media-link"><picture>
              {ad.mobile_image && <source media="(max-width: 640px)" srcSet={ad.mobile_image} />}
              <img className="ad-media" src={ad.image ?? ad.mobile_image ?? ""} alt={ad.headline} loading="lazy" /></picture></a> : null}
        <div className="ad-text">
          <div className="ad-top">{ad.logo && <img src={ad.logo} alt="" className="ad-logo" />}<b>{ad.headline}</b></div>
          {ad.body && <p className="small" style={{ margin: "4px 0 0" }}>{ad.body}</p>}
          <a href={href} rel="sponsored noopener" target="_blank" className="qz-btn pri ad-cta">{ad.cta}</a>
        </div>
      </div>
    </aside>
  );
}
