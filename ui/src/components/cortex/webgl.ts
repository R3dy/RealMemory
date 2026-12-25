/** True when the browser can run the 3D cortex (WebGL 2). Kept apart from the
 * scene so the home page can check without loading three.js. */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}
