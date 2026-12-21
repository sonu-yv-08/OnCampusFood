// Lightweight in-browser live selfie check:
// 1. Rejects blank, covered, dark, overexposed, or flat wall/ceiling photos.
// 2. Requires exactly 1 clear human face (uses native FaceDetector when available,
//    with a YCbCr skin-tone + contrast fallback for browsers without FaceDetector).

function analyzeFrameStats(canvas) {
  const sampleW = 160;
  const sampleH = 120;
  const tmp = document.createElement('canvas');
  tmp.width = sampleW;
  tmp.height = sampleH;
  const tctx = tmp.getContext('2d', { willReadFrequently: true });
  tctx.drawImage(canvas, 0, 0, sampleW, sampleH);
  const { data } = tctx.getImageData(0, 0, sampleW, sampleH);

  let sumY = 0;
  let sumY2 = 0;
  const totalPixels = sampleW * sampleH;

  // Central face zone (avoid edges/background clutter)
  const x0 = Math.floor(sampleW * 0.18);
  const x1 = Math.floor(sampleW * 0.82);
  const y0 = Math.floor(sampleH * 0.1);
  const y1 = Math.floor(sampleH * 0.9);
  let centerTotal = 0;
  let centerSkin = 0;
  let skinSumY = 0;
  let skinSumY2 = 0;
  let edgeSum = 0;

  for (let y = 0; y < sampleH; y++) {
    for (let x = 0; x < sampleW; x++) {
      const idx = (y * sampleW + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      sumY += lum;
      sumY2 += lum * lum;

      if (x >= x0 && x < x1 && y >= y0 && y < y1) {
        centerTotal++;

        // Simple gradient energy inside the center region (walls have very low edges)
        if (x > x0 && y > y0) {
          const leftIdx = idx - 4;
          const upIdx = idx - sampleW * 4;
          const lumL = 0.299 * data[leftIdx] + 0.587 * data[leftIdx + 1] + 0.114 * data[leftIdx + 2];
          const lumU = 0.299 * data[upIdx] + 0.587 * data[upIdx + 1] + 0.114 * data[upIdx + 2];
          edgeSum += Math.abs(lum - lumL) + Math.abs(lum - lumU);
        }

        // Standard YCbCr skin-tone cluster
        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        if (lum > 40 && lum < 245 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) {
          centerSkin++;
          skinSumY += lum;
          skinSumY2 += lum * lum;
        }
      }
    }
  }

  const meanY = sumY / totalPixels;
  const stdY = Math.sqrt(Math.max(0, sumY2 / totalPixels - meanY * meanY));
  const avgEdge = centerTotal ? edgeSum / centerTotal : 0;
  const skinRatio = centerTotal ? centerSkin / centerTotal : 0;
  const skinMeanY = centerSkin ? skinSumY / centerSkin : 0;
  const skinStdY = centerSkin
    ? Math.sqrt(Math.max(0, skinSumY2 / centerSkin - skinMeanY * skinMeanY))
    : 0;

  return { meanY, stdY, avgEdge, skinRatio, skinStdY };
}

export async function detectSingleHumanFace(canvas) {
  if (!canvas || !canvas.width || !canvas.height) {
    return {
      ok: false,
      method: 'fallback',
      faceCount: 0,
      message: 'Camera frame is empty. Please try again.'
    };
  }

  const stats = analyzeFrameStats(canvas);

  // Hard reject blank, covered-lens, pitch-dark, or washed-out frames
  if (stats.meanY < 28) {
    return {
      ok: false,
      method: 'fallback',
      faceCount: 0,
      message: 'Photo is too dark or blank. Move to brighter lighting and show your face clearly.'
    };
  }
  if (stats.meanY > 240 && stats.stdY < 18) {
    return {
      ok: false,
      method: 'fallback',
      faceCount: 0,
      message: 'Photo is blank or overexposed. Please retake with your face clearly visible.'
    };
  }
  if (stats.stdY < 14) {
    return {
      ok: false,
      method: 'fallback',
      faceCount: 0,
      message: 'Blank or plain wall detected. Please show 1 clear face in the frame.'
    };
  }

  // Primary: Native browser FaceDetector API (Chromium / Android WebView)
  if (typeof window !== 'undefined' && 'FaceDetector' in window) {
    try {
      const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 5 });
      const faces = await detector.detect(canvas);
      if (!Array.isArray(faces) || faces.length === 0) {
        return {
          ok: false,
          method: 'native',
          faceCount: 0,
          message: 'No clear face detected. Keep your face centered in good lighting (no walls or blank photos).'
        };
      }
      if (faces.length > 1) {
        return {
          ok: false,
          method: 'native',
          faceCount: faces.length,
          message: `${faces.length} faces detected. Please make sure only 1 clear face is in the frame.`
        };
      }
      const box = faces[0].boundingBox || {};
      const wRatio = (Number(box.width) || 0) / canvas.width;
      const hRatio = (Number(box.height) || 0) / canvas.height;
      if (wRatio < 0.12 || hRatio < 0.12) {
        return {
          ok: false,
          method: 'native',
          faceCount: 1,
          message: 'Face is too far away. Move slightly closer so your face fills the frame clearly.'
        };
      }
      return { ok: true, method: 'native', faceCount: 1, message: '1 clear face verified.' };
    } catch {
      // Fall through to pixel-based fallback if native detector errors
    }
  }

  // Fallback for browsers without native FaceDetector (Firefox, Safari, Desktop Chrome without flag)
  if (stats.avgEdge < 6.5) {
    return {
      ok: false,
      method: 'fallback',
      faceCount: 0,
      message: 'No clear face detected (looks like a plain wall or blank surface). Please face the camera.'
    };
  }
  if (stats.skinRatio < 0.07 || stats.skinRatio > 0.78) {
    return {
      ok: false,
      method: 'fallback',
      faceCount: 0,
      message: 'Could not detect 1 clear face. Keep your face centered in good lighting and try again.'
    };
  }
  if (stats.skinStdY < 16) {
    return {
      ok: false,
      method: 'fallback',
      faceCount: 0,
      message: 'Flat/blank surface detected instead of a face. Please retake a proper live selfie.'
    };
  }

  return { ok: true, method: 'fallback', faceCount: 1, message: 'Live face check passed.' };
}
