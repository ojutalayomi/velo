export const useSearchParams = () => new URLSearchParams(location.search);
export const useRouter = () => ({ push: (h) => { history.pushState({}, "", h); window.__rerender?.(); }, replace: (h) => { history.replaceState({}, "", h); window.__rerender?.(); } });
export const usePathname = () => location.pathname;
