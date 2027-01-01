import { requestCookies } from "./world.mjs";
export async function cookies() { return requestCookies.getStore(); }
export async function headers() { return new Map(); }
