// Claim a batch from the email queue, telling the database what this worker can render (P1, PR #188 review).
// With the safeguards migration applied, designed newsletters are only handed to a worker that sends 'marketing_design_v1'.
// Before that migration (or after it is rolled back) email_claim has no p_caps argument: PostgREST answers PGRST202, and the
// worker falls back to the plain call, so deploying the worker and applying the migration can happen in either order.
export const WORKER_CAPS = ["marketing_design_v1"];

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;

export function claimer(rpc: Rpc, limit = 10) {
  let withCaps = true;
  return async () => {
    if (withCaps) {
      const res = await rpc("email_claim", { p_limit: limit, p_caps: WORKER_CAPS });
      if (!res.error || res.error.code !== "PGRST202") return res;
      withCaps = false;
    }
    return rpc("email_claim", { p_limit: limit });
  };
}
