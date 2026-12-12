const jar = { get: () => undefined, getAll: () => [], has: () => false, set: () => {} };
export async function cookies() { return jar; }
export async function headers() { return new Map(); }
