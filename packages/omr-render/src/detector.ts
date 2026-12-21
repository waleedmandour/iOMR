/**
 * ArUco detector export (vendored js-aruco2 ESM). Exposed as a separate
 * subpath so the PWA scan worker can import the detector without pulling
 * the pdf renderer into the bundle.
 */
export { AR } from "./vendor/aruco2/index.js";
