// Resolve local resources for both normal Vite hosting and the standalone
// offline bundle. Vite's BASE_URL is essential on GitHub Pages, where the app
// is published below /chian3d/ instead of the domain root.
export function asset(path) {
  const bundled = window.atlasFiles?.[path]
  if (bundled) return bundled
  if (/^(?:data:|blob:|https?:)/.test(path)) return path
  const base = import.meta.env.BASE_URL || '/'
  return `${base.replace(/\/$/, '')}/${path.replace(/^\//, '')}`
}
