/**
 * image-uploader.js — Nén ảnh phía trình duyệt & Upload trực tiếp song song lên Cloudflare R2
 */

import { fileApi } from '../api/file.api.js';

const DEFAULT_MAX_WIDTH = 1600;
const DEFAULT_MAX_HEIGHT = 1600;
const DEFAULT_QUALITY = 0.82;
const SKIP_COMPRESS_BYTES = 150 * 1024; // 150KB
const DEFAULT_CONCURRENCY = 4;

/**
 * Thay thế phần mở rộng tên file theo MIME type mới.
 * @param {string} fileName
 * @param {string} mimeType
 * @returns {string}
 */
function replaceExtension(fileName, mimeType) {
  const baseName = (fileName || 'image').replace(/\.[^/.]+$/, '');
  const extMap = {
    'image/webp': '.webp',
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/gif': '.gif'
  };
  return `${baseName}${extMap[mimeType] || '.jpg'}`;
}

/**
 * Chuyển Blob từ canvas với Promise.
 * @param {HTMLCanvasElement} canvas
 * @param {string} mimeType
 * @param {number} quality
 * @returns {Promise<Blob|null>}
 */
function canvasToBlob(canvas, mimeType, quality) {
  return new Promise(resolve => {
    canvas.toBlob(blob => resolve(blob), mimeType, quality);
  });
}

/**
 * Nén và resize ảnh phía trình duyệt bằng Canvas API.
 * Giữ nguyên file nếu là GIF, file đã nhỏ hơn 150KB, hoặc kết quả nén không nhỏ hơn file gốc.
 * @param {File} file
 * @param {{ maxWidth?: number, maxHeight?: number, quality?: number, mimeType?: string }} [options]
 * @returns {Promise<File>}
 */
export async function compressImage(file, options = {}) {
  if (!file || !file.type || !file.type.startsWith('image/')) {
    return file;
  }
  if (file.type === 'image/gif' || file.size <= SKIP_COMPRESS_BYTES) {
    return file;
  }

  const maxWidth = options.maxWidth || DEFAULT_MAX_WIDTH;
  const maxHeight = options.maxHeight || DEFAULT_MAX_HEIGHT;
  const quality = options.quality ?? DEFAULT_QUALITY;
  const targetMime = options.mimeType || 'image/webp';

  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file);
    let { width, height } = bitmap;

    if (width > maxWidth || height > maxHeight) {
      const ratio = Math.min(maxWidth / width, maxHeight / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.drawImage(bitmap, 0, 0, width, height);

    let blob = await canvasToBlob(canvas, targetMime, quality);
    let finalMime = targetMime;

    // Fallback sang JPEG nếu trình duyệt không hỗ trợ xuất WebP
    if (!blob || (targetMime === 'image/webp' && blob.type !== 'image/webp')) {
      finalMime = 'image/jpeg';
      blob = await canvasToBlob(canvas, finalMime, quality);
    }

    if (!blob || blob.size >= file.size) {
      return file;
    }

    const newName = replaceExtension(file.name, finalMime);
    return new File([blob], newName, { type: finalMime, lastModified: Date.now() });
  } catch {
    return file;
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }
}

/**
 * Đẩy 1 file trực tiếp lên Cloudflare R2 bằng HTTP PUT và theo dõi tiến độ.
 * @param {string} uploadUrl
 * @param {File} file
 * @param {Record<string, string>} requiredHeaders
 * @param {(loaded: number, total: number) => void} [onProgress]
 * @returns {Promise<void>}
 */
function putFileToPresignedUrl(uploadUrl, file, requiredHeaders = {}, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);

    Object.entries(requiredHeaders || {}).forEach(([key, value]) => {
      xhr.setRequestHeader(key, value);
    });

    if (typeof onProgress === 'function') {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(event.loaded, event.total);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`Tải ảnh lên lưu trữ đám mây thất bại (HTTP ${xhr.status}).`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Không thể kết nối tới máy chủ lưu trữ ảnh (kiểm tra mạng hoặc CORS R2).'));
    };

    xhr.ontimeout = () => {
      reject(new Error('Quá thời gian tải ảnh lên máy chủ lưu trữ.'));
    };

    xhr.timeout = 60000;
    xhr.send(file);
  });
}

/**
 * Nén và tải nhiều ảnh trực tiếp song song lên Cloudflare R2 qua Presigned PUT URL.
 * @param {File[]} files
 * @param {string} folder Thư mục đích: 'products' | 'colors' | 'debts' | 'brands' | 'general'
 * @param {{
 *   concurrency?: number,
 *   onProgress?: (info: { percent: number, completed: number, total: number }) => void,
 *   compressOptions?: { maxWidth?: number, maxHeight?: number, quality?: number }
 * }} [options]
 * @returns {Promise<Array<{ fileUrl: string, objectKey: string, originalName: string, contentType: string, size: number }>>}
 */
export async function uploadImagesDirectToR2(files, folder = 'general', options = {}) {
  const validFiles = Array.from(files || []).filter(Boolean);
  if (validFiles.length === 0) return [];

  const onProgress = options.onProgress;
  if (typeof onProgress === 'function') {
    onProgress({ percent: 5, completed: 0, total: validFiles.length });
  }

  // 1. Nén song song toàn bộ ảnh phía client
  const compressedFiles = await Promise.all(
    validFiles.map(file => compressImage(file, options.compressOptions))
  );

  // 2. Xin danh sách Presigned PUT URL từ Backend (< 50ms)
  const presignItems = compressedFiles.map(file => ({
    fileName: file.name,
    contentType: file.type || 'image/jpeg',
    fileSize: file.size,
    folder
  }));
  const presignedList = await fileApi.getPresignedUploadUrls(presignItems);

  if (!Array.isArray(presignedList) || presignedList.length !== compressedFiles.length) {
    throw new Error('Dữ liệu URL tải ảnh trả về không hợp lệ.');
  }

  // 3. Upload song song lên R2 với giới hạn concurrency
  const totalBytes = compressedFiles.reduce((sum, f) => sum + (f.size || 0), 0) || 1;
  const loadedPerFile = new Array(compressedFiles.length).fill(0);
  let completedCount = 0;

  const notifyProgress = () => {
    if (typeof onProgress !== 'function') return;
    const loadedBytes = loadedPerFile.reduce((sum, b) => sum + b, 0);
    const percent = Math.min(99, Math.max(10, Math.round((loadedBytes / totalBytes) * 100)));
    onProgress({ percent, completed: completedCount, total: compressedFiles.length });
  };

  const results = new Array(compressedFiles.length);
  const concurrency = Math.max(1, Math.min(options.concurrency || DEFAULT_CONCURRENCY, compressedFiles.length));
  let cursor = 0;

  async function worker() {
    while (cursor < compressedFiles.length) {
      const idx = cursor++;
      const file = compressedFiles[idx];
      const meta = presignedList[idx];

      await putFileToPresignedUrl(meta.uploadUrl, file, meta.requiredHeaders, (loaded) => {
        loadedPerFile[idx] = loaded;
        notifyProgress();
      });

      loadedPerFile[idx] = file.size;
      completedCount++;
      notifyProgress();

      results[idx] = {
        fileUrl: meta.fileUrl,
        objectKey: meta.objectKey,
        originalName: meta.originalName,
        contentType: meta.contentType,
        size: file.size
      };
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  if (typeof onProgress === 'function') {
    onProgress({ percent: 100, completed: validFiles.length, total: validFiles.length });
  }

  return results;
}

/**
 * Tiện ích tải 1 ảnh duy nhất lên R2 và trả về fileUrl.
 * @param {File} file
 * @param {string} folder
 * @param {{ onProgress?: (info: { percent: number }) => void, compressOptions?: object }} [options]
 * @returns {Promise<string>}
 */
export async function uploadSingleImageDirectToR2(file, folder = 'general', options = {}) {
  const results = await uploadImagesDirectToR2([file], folder, options);
  return results[0]?.fileUrl || '';
}
