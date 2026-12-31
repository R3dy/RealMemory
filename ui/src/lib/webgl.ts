/** True when the browser can draw the 3D brain (WebGL 2). Kept apart from the
 * scene, so a page can check without loading three.js. */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}
