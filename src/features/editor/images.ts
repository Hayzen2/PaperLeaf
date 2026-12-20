const MAX_DIMENSION = 1800
const MAX_INPUT_BYTES = 25 * 1024 * 1024

/**
 * Reads a local image into a data URL, downscaling very large images so a
 * document stays within browser storage limits. Nothing is uploaded.
 */
export async function readImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file.')
  if (file.size > MAX_INPUT_BYTES) throw new Error('Images larger than 25 MB are not supported.')
  if (file.type === 'image/svg+xml' || file.type === 'image/gif') return readAsDataUrl(file)
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) return readAsDataUrl(file)
  const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height))
  if (scale === 1 && file.size < 1.5 * 1024 * 1024) {
    bitmap.close()
    return readAsDataUrl(file)
  }
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg'
  return canvas.toDataURL(type, 0.86)
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('The file could not be read.'))
    reader.readAsDataURL(file)
  })
}
