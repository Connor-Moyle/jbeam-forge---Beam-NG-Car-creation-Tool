/**
 * A file of the game's, or the user folder's, read by the panel itself. Through Lua it goes over as
 * text inside a message: the pickup's 143 MB model took two minutes that way, and takes one second
 * this way. Null when the game doesn't serve it, for the caller to ask Lua.
 */
export function gameFile(path: string): Promise<Uint8Array | null> {
  if (!/^\/(vehicles|settings\/jbeamForge)\//.test(path) || path.includes('..') || typeof XMLHttpRequest === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open('GET', path.split('/').map(encodeURIComponent).join('/'));
    x.responseType = 'arraybuffer';
    // A set cut again is written to the same place.
    x.setRequestHeader('Cache-Control', 'no-cache');
    x.onload = () => resolve(x.status === 200 && x.response instanceof ArrayBuffer && x.response.byteLength ? new Uint8Array(x.response) : null);
    x.onerror = () => resolve(null);
    x.send();
  });
}
