const DEFAULT_MAX_WIDTH = 960;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024; // 5 MB raw file limit

/**
 * Validasi dan kompresi berkas gambar (PNG/JPG/WEBP/GIF) menjadi data URL JPEG
 * langsung di browser agar cepat dimuat dan hemat kapasitas penyimpanan.
 */
export function compressImageFileToDataUrl(
  file: File,
  options?: { maxWidth?: number; maxBytes?: number; quality?: number }
): Promise<string> {
  const maxWidth = options?.maxWidth ?? DEFAULT_MAX_WIDTH;
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_BYTES;
  const quality = options?.quality ?? 0.78;

  if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
    return Promise.reject(new Error('Format harus berupa PNG, JPG, WEBP, atau GIF.'));
  }
  if (file.size > maxBytes) {
    return Promise.reject(new Error('Ukuran gambar maksimal 5 MB.'));
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) {
        reject(new Error('Data gambar kosong.'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('Berkas tidak dikenali sebagai gambar yang valid.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Browser tidak mendukung kompresi gambar.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}
