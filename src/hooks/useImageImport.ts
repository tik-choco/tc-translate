import { useRef, useState } from 'preact/hooks'
import { readImageText } from '../lib/api'
import { readImageFile } from '../lib/format'
import type { ImageInput, ProviderSettings } from '../types'

type UseImageImportParams = {
  settings: ProviderSettings
  sourceText: string
  setSourceText: (value: string) => void
}

export function useImageImport({ settings, sourceText, setSourceText }: UseImageImportParams) {
  const [imageInput, setImageInput] = useState<ImageInput | null>(null)
  const [isReadingImage, setIsReadingImage] = useState(false)
  const [imageImportError, setImageImportError] = useState('')
  // Identifies the import still allowed to write; cleared once it is dismissed.
  const pendingImportRef = useRef<object | null>(null)

  async function handleImageFile(file: File | null | undefined): Promise<void> {
    if (!file || isReadingImage) return

    setImageImportError('')
    const run = {}
    pendingImportRef.current = run

    try {
      const nextImage = await readImageFile(file)
      if (pendingImportRef.current !== run) return
      setImageInput(nextImage)
      setIsReadingImage(true)

      const prefix = sourceText.trim() ? `${sourceText.trim()}\n` : ''
      let streamed = ''
      const text = await readImageText({
        settings,
        image: nextImage,
        onDelta: (delta) => {
          if (pendingImportRef.current !== run) return
          streamed += delta
          setSourceText(prefix + streamed)
        },
      })
      if (pendingImportRef.current !== run) return
      setSourceText(prefix + text)
      setImageInput(null)
    } catch (imageError) {
      if (pendingImportRef.current !== run) return
      setImageImportError(imageError instanceof Error ? imageError.message : 'Could not read the image.')
    } finally {
      // A dismissed import must not end the loading state of a newer one.
      if (pendingImportRef.current === run) {
        pendingImportRef.current = null
        setIsReadingImage(false)
      }
    }
  }

  function cancelImageImport(): void {
    if (!pendingImportRef.current) return
    pendingImportRef.current = null
    setIsReadingImage(false)
    setImageInput(null)
  }

  function clearImageInput(): void {
    cancelImageImport()
    setImageInput(null)
  }

  return { imageInput, isReadingImage, imageImportError, handleImageFile, cancelImageImport, clearImageInput }
}
