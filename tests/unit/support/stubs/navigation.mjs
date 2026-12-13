export function redirect(to) { throw new Error(`redirect(${to}) in a unit test`); }
export function notFound() { throw new Error("notFound() in a unit test"); }
export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, back() {} });
export const usePathname = () => "/";
export const useSearchParams = () => new URLSearchParams();
