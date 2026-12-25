const WASM = 'https://cdn.jsdelivr.net/npm/@jsquash/webp@1.4.0/encode.js';
const BLUR_MAX = 2000; // photos.blur_data check constraint

function canvasFrom(source, maxWidth) {
  const w = source.videoWidth || source.naturalWidth || source.width;
  const h = source.videoHeight || source.naturalHeight || source.height;
  if (!w || !h) throw new Error('Image is not ready yet. Try again.');
  const scale = Math.min(1, maxWidth / w);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// Some browsers (notably iOS Safari) return PNG when asked for WebP, so fall back to WASM.
async function encodeWebP(canvas, quality) {
  const native = await new Promise((done) => canvas.toBlob(done, 'image/webp', quality));
  if (native?.type === 'image/webp') return native;
  const { default: encode } = await import(WASM);
  const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  return new Blob([await encode(pixels, { quality: Math.round(quality * 100) })], { type: 'image/webp' });
}

// Lower quality first, then size, until the target is met. Never exceeds `limit` bytes.
async function fit(source, { width, target, limit }) {
  let blob;
  for (let w = width; w >= width * 0.5; w *= 0.85) {
    const canvas = canvasFrom(source, Math.round(w));
    for (const q of [0.82, 0.72, 0.62, 0.52, 0.42]) {
      blob = await encodeWebP(canvas, q);
      if (blob.size <= target) return blob;
    }
    if (blob.size <= limit) return blob;
  }
  throw new Error('This photo is too detailed to compress. Choose another.');
}

async function blurData(source) {
  for (const width of [24, 16, 10]) {
    const blob = await encodeWebP(canvasFrom(source, width), 0.4);
    const url = await new Promise((done, fail) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result);
      reader.onerror = () => fail(reader.error);
      reader.readAsDataURL(blob);
    });
    if (url.length <= BLUR_MAX) return url;
  }
  throw new Error('Could not create the photo preview.');
}

async function decode(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); // <img> applies EXIF rotation
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error('This image format is not supported. Choose a JPEG or PNG.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function compressPhoto(file, position) {
  const img = await decode(file);
  const full = await fit(img, { width: 750, target: 70_000, limit: 100_000 });
  if (position !== 0) return { full };
  return {
    full,
    thumb: await fit(img, { width: 360, target: 22_000, limit: 40_000 }),
    blur_data: await blurData(img),
  };
}

export const compressSelfie = (video) => fit(video, { width: 640, target: 55_000, limit: 55_000 });

export async function uploadWebP(supabase, bucket, path, blob) {
  const { error } = await supabase.storage.from(bucket).upload(path, blob, {
    contentType: 'image/webp', cacheControl: '31536000', upsert: false,
  });
  if (error) throw error;
}

// Returns the columns for a public.photos row.
export async function uploadProfilePhoto(supabase, userId, file, position) {
  const { full, thumb, blur_data } = await compressPhoto(file, position);
  const put = async (blob) => {
    const path = `${userId}/${crypto.randomUUID()}.webp`;
    await uploadWebP(supabase, 'profile-photos', path, blob);
    return supabase.storage.from('profile-photos').getPublicUrl(path).data.publicUrl;
  };
  const row = { user_id: userId, position, url: await put(full), thumb_url: null, blur_data: null };
  if (thumb) Object.assign(row, { thumb_url: await put(thumb), blur_data });
  return row;
}
