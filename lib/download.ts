/** Browser helpers for "download this picture". Nothing here talks to our servers. */
export const safeFileName = (s: string, ext: string) =>
  `${(s || 'akili').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'akili'}.${ext}`;

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Saves a picture from a link. If the browser blocks reading it, opens it in a new tab so it can still be saved by hand. Returns true when it saved directly. */
export async function saveFromUrl(url: string, name: string): Promise<boolean> {
  try {
    const r = await fetch(url); if (!r.ok) throw new Error(String(r.status));
    saveBlob(await r.blob(), name); return true;
  } catch { try { window.open(url, '_blank', 'noopener'); } catch { /* nothing more to try */ } return false; }
}

const ext = (type: string) => (/png/.test(type) ? 'png' : /jpe?g/.test(type) ? 'jpg' : /webp/.test(type) ? 'webp' : /gif/.test(type) ? 'gif' : 'png');
export const pictureName = (title: string, type = 'image/png') => safeFileName(title, ext(type));
