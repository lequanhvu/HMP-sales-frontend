/**
 * file.api.js — API quản lý tải tệp tin & cấp Presigned PUT URL lên Cloudflare R2
 */

import { client } from './client.js';

export const fileApi = {
  /**
   * Xin danh sách Presigned PUT URL để trình duyệt tải ảnh trực tiếp lên Cloudflare R2.
   * POST /api/v1/files/presigned-urls
   * @param {Array<{ fileName: string, contentType: string, fileSize: number, folder: string }>} files
   * @returns {Promise<Array<{
   *   uploadUrl: string,
   *   fileUrl: string,
   *   objectKey: string,
   *   originalName: string,
   *   contentType: string,
   *   expiresInSeconds: number,
   *   requiredHeaders: Record<string, string>
   * }>>}
   */
  getPresignedUploadUrls(files) {
    return client.post('/files/presigned-urls', { files });
  },

  /**
   * Fallback tải 1 ảnh qua Backend (multipart/form-data).
   * POST /api/v1/files/upload
   * @param {File} file
   * @param {string} folder
   */
  uploadImageViaBackend(file, folder = 'general') {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('folder', folder);
    return client.post('/files/upload', fd);
  }
};
