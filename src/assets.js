// The standalone HTML carries the same files as data URLs, including detail
// tiles. The development server and the normal web build stream local paths.
export function asset(path) {
  return window.atlasFiles?.[path] ?? path
}
