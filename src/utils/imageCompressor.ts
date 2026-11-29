/**
 * Fast, memory-safe client-side image compression for Mobile & Desktop sync.
 * Resizes images cleanly while preserving original aspect ratio and freeing canvas memory.
 */

export async function compressImageElement(
  imageElement: HTMLImageElement | HTMLVideoElement,
  maxDim: number = 820,
  quality: number = 0.66
): Promise<string> {
  const canvas = document.createElement("canvas");

  let width =
    imageElement instanceof HTMLVideoElement
      ? imageElement.videoWidth
      : imageElement.naturalWidth;
  let height =
    imageElement instanceof HTMLVideoElement
      ? imageElement.videoHeight
      : imageElement.naturalHeight;

  if (!width || !height) {
    width = maxDim;
    height = Math.round(maxDim * 0.75);
  }

  if (width > height) {
    if (width > maxDim) {
      height = Math.round((height * maxDim) / width);
      width = maxDim;
    }
  } else {
    if (height > maxDim) {
      width = Math.round((width * maxDim) / height);
      height = maxDim;
    }
  }

  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d", { alpha: false });
  if (ctx) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(imageElement, 0, 0, width, height);
  }

  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  // Release GPU/bitmap memory immediately
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}

export function compressImageFile(
  file: File,
  maxDim: number = 820,
  quality: number = 0.66
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.onload = (event) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Failed to decode image"));
      img.onload = async () => {
        try {
          const result = await compressImageElement(img, maxDim, quality);
          resolve(result);
        } catch (err) {
          reject(err);
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}
