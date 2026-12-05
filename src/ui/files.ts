/** Saving and sending files from the phone: the backup, the LokOS sheet. */

/** Saves `text` as a download named `name`. */
export function downloadText(text: string, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export type Sent = 'shared' | 'downloaded' | 'cancelled'

/**
 * Opens the phone's share sheet (WhatsApp and the rest) with the file attached and `message` as
 * its text. Where a browser cannot share files, the file is downloaded instead.
 */
export async function shareFile(text: string, name: string, type: string, message: string): Promise<Sent> {
  const file = new File([text], name, { type })
  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: message })
      return 'shared'
    } catch {
      return 'cancelled'
    }
  }
  downloadText(text, name, type)
  return 'downloaded'
}

/** Shares plain text, or copies it where the browser cannot share. */
export async function shareText(text: string, title: string): Promise<'shared' | 'copied' | 'cancelled'> {
  try {
    if (navigator.share) {
      await navigator.share({ title, text })
      return 'shared'
    }
    await navigator.clipboard.writeText(text)
    return 'copied'
  } catch {
    return 'cancelled'
  }
}

/** Reads every chosen file as text, in the order chosen. */
export function readFiles(list: FileList | null | undefined): Promise<{ name: string; text: string }[]> {
  return Promise.all(Array.from(list ?? [], async (f) => ({ name: f.name, text: await f.text() })))
}
