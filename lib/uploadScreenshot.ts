export type ScreenshotScope = "journal" | "missed-trade";

/** Downscales to `maxDim` on the long edge and re-encodes as JPEG. Resolves with the input if it can't be drawn. */
function compressImage(dataUrl: string, maxDim = 1200): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.8));
      } else {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  return fetch(dataUrl).then((r) => r.blob());
}

export interface UploadedScreenshot {
  /** The canonical R2 object key — this is what gets saved to MongoDB. */
  key: string;
  /** A local, instant preview URL (createObjectURL) — display-only, never persisted. */
  previewUrl: string;
}

/**
 * Compresses a screenshot client-side, then uploads it directly to R2 via a
 * presigned URL — the bytes never pass through a Vercel function, so this is
 * what keeps trade saves small regardless of how many/how large the images
 * are. `compressImage` always re-encodes to JPEG, so the upload content type
 * is always "image/jpeg".
 */
export async function uploadScreenshotToR2(
  dataUrl: string,
  scope: ScreenshotScope,
  maxDim = 1700
): Promise<UploadedScreenshot> {
  const compressed = await compressImage(dataUrl, maxDim);
  const blob = await dataUrlToBlob(compressed);
  const previewUrl = URL.createObjectURL(blob);

  const presignRes = await fetch("/api/uploads/presign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentType: "image/jpeg", scope }),
  });
  if (!presignRes.ok) {
    URL.revokeObjectURL(previewUrl);
    throw new Error("Failed to get upload URL");
  }
  const { uploadUrl, key } = await presignRes.json();

  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: blob,
  });
  if (!putRes.ok) {
    URL.revokeObjectURL(previewUrl);
    throw new Error("Failed to upload screenshot");
  }

  return { key, previewUrl };
}
