import { client } from "./world.mjs";
export const createServerClient = (_url, _key, { cookies }) => client(cookies);
