// Browser Supabase client stand-in (never used during server rendering; present so client components import cleanly).
export const browserClient = () => ({ storage: { from: () => ({ upload: async () => ({ data: {}, error: null }) }) } });
