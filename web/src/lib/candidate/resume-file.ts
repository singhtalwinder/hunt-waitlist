/** Matches the resumes bucket file_size_limit. */
export const RESUME_MAX_BYTES = 5 * 1024 * 1024

/**
 * The uploaded PDF's original name rides along in its storage path, so there is nothing else to store and the
 * profile can show the real file name. Format: `<userId>/<timestamp>-<base64url of the name>.pdf`. Base64 keeps
 * any name (spaces, accents, other scripts) valid as a storage key. A hyphen is Storage-safe; `~` is not (Invalid
 * key). Older uploads have no name part, or used `~` before that was rejected.
 */

const bytesToBase64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

const base64UrlToBytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

/** True when the bytes start with the PDF magic number. Name/MIME on Android is often wrong. */
export function isPdfBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 200 && String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === '%PDF'
}

export function buildResumePath(userId: string, fileName: string): string {
  const base = fileName.replace(/\.pdf$/i, '').trim().slice(0, 100)
  const encoded = base ? `-${bytesToBase64Url(new TextEncoder().encode(base))}` : ''
  return `${userId}/${Date.now()}${encoded}.pdf`
}

/** The name the person uploaded, with .pdf. "Resume.pdf" when the path predates names. */
export function resumeFileName(path: string): string {
  const stem = path.slice(path.lastIndexOf('/') + 1).replace(/\.pdf$/i, '')
  const encoded = stem.match(/^\d+[!~-](.+)$/)?.[1]
  if (!encoded) return 'Resume.pdf'
  try {
    const name = new TextDecoder().decode(base64UrlToBytes(encoded)).trim()
    return name ? `${name}.pdf` : 'Resume.pdf'
  } catch {
    return 'Resume.pdf'
  }
}
