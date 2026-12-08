/**
 * manager-product.api.js — Dịch vụ API Quản lý Sản phẩm & Danh mục (Admin / Manager)
 */

import { client } from './client.js';

export const managerProductApi = {
  /**
   * Lấy chi tiết sản phẩm (bao gồm cả ACTIVE và INACTIVE)
   * GET /api/v1/manager/products/{productId}
   */
  getProductDetail(productId) {
    return client.get(`/manager/products/${productId}`);
  },

  /**
   * Lấy danh sách sản phẩm nổi bật
   * GET /api/v1/manager/featured-products
   */
  getFeaturedProducts() {
    return client.get('/manager/featured-products');
  },

  /**
   * Lấy danh sách sản phẩm trong danh mục (bao gồm cả ACTIVE và INACTIVE)
   * GET /api/v1/manager/categories/{categoryId}/products
   */
  getCategoryProducts(categoryId, params = {}) {
    return client.get(`/manager/categories/${categoryId}/products`, params);
  },

  /**
   * Tạo sản phẩm mới (multipart/form-data 1 bước lên R2 hoặc JSON)
   * POST /api/v1/manager/categories/{categoryId}/products
   */
  createProduct(categoryId, payload) {
    return client.post(`/manager/categories/${categoryId}/products`, payload);
  },

  /**
   * Cập nhật thông tin sản phẩm
   * PATCH /api/v1/manager/products/{productId}
   */
  updateProduct(productId, payload) {
    return client.patch(`/manager/products/${productId}`, payload);
  },

  /**
   * Khóa sản phẩm (chuyển sang INACTIVE)
   * POST /api/v1/manager/products/{productId}/lock
   */
  lockProduct(productId) {
    return client.post(`/manager/products/${productId}/lock`, {});
  },

  /**
   * Mở khóa sản phẩm (chuyển sang ACTIVE)
   * POST /api/v1/manager/products/{productId}/unlock
   */
  unlockProduct(productId) {
    return client.post(`/manager/products/${productId}/unlock`, {});
  },

  /**
   * Xóa mềm sản phẩm
   * DELETE /api/v1/manager/products/{productId}
   */
  deleteProduct(productId) {
    return client.delete(`/manager/products/${productId}`);
  },

  /**
   * Tạo danh mục gốc
   * POST /api/v1/manager/categories
   */
  createRootCategory(payload) {
    return client.post('/manager/categories', payload);
  },

  /**
   * Tạo danh mục con
   * POST /api/v1/manager/categories/{parentId}/children
   */
  createChildCategory(parentId, payload) {
    return client.post(`/manager/categories/${parentId}/children`, payload);
  },

  /**
   * Cập nhật danh mục
   * PATCH /api/v1/manager/categories/{categoryId}
   */
  updateCategory(categoryId, payload) {
    return client.patch(`/manager/categories/${categoryId}`, payload);
  },

  /**
   * Khóa danh mục
   * POST /api/v1/manager/categories/{categoryId}/lock?force=...
   */
  lockCategory(categoryId, force = false) {
    return client.post(`/manager/categories/${categoryId}/lock?force=${Boolean(force)}`, {});
  },

  /**
   * Mở khóa danh mục
   * POST /api/v1/manager/categories/{categoryId}/unlock
   */
  unlockCategory(categoryId) {
    return client.post(`/manager/categories/${categoryId}/unlock`, {});
  },

  /**
   * Xóa mềm danh mục
   * DELETE /api/v1/manager/categories/{categoryId}?force=...
   */
  deleteCategory(categoryId, force = false) {
    return client.delete(`/manager/categories/${categoryId}?force=${Boolean(force)}`);
  },

  /**
   * Lấy danh sách loại sản phẩm kỹ thuật (ProductType)
   * GET /api/v1/product-types
   */
  getProductTypes() {
    return client.get('/product-types');
  },

  /**
   * Tải lên 1 ảnh sản phẩm (multipart/form-data)
   * POST /api/v1/manager/products/{productId}/images
   */
  uploadProductImage(productId, formData) {
    return client.post(`/manager/products/${productId}/images`, formData);
  },

  /**
   * Tải lên hàng loạt ảnh phụ sản phẩm (multipart/form-data)
   * POST /api/v1/manager/products/{productId}/images/batch
   */
  uploadProductImagesBatch(productId, formData) {
    return client.post(`/manager/products/${productId}/images/batch`, formData);
  },

  /**
   * Xóa mềm 1 ảnh sản phẩm
   * DELETE /api/v1/manager/products/{productId}/images/{imageId}
   */
  deleteProductImage(productId, imageId) {
    return client.delete(`/manager/products/${productId}/images/${imageId}`);
  },

  /**
   * Thêm biến thể mới cho sản phẩm
   * POST /api/v1/manager/products/{productId}/variants
   */
  addVariant(productId, payload) {
    return client.post(`/manager/products/${productId}/variants`, payload);
  },

  /**
   * Cập nhật biến thể sản phẩm
   * PATCH /api/v1/manager/products/{productId}/variants/{variantId}
   */
  updateVariant(productId, variantId, payload) {
    return client.patch(`/manager/products/${productId}/variants/${variantId}`, payload);
  },

  /**
   * Khóa biến thể sản phẩm
   * POST /api/v1/manager/products/{productId}/variants/{variantId}/lock
   */
  lockVariant(productId, variantId) {
    return client.post(`/manager/products/${productId}/variants/${variantId}/lock`, {});
  },

  /**
   * Mở khóa biến thể sản phẩm
   * POST /api/v1/manager/products/{productId}/variants/{variantId}/unlock
   */
  unlockVariant(productId, variantId) {
    return client.post(`/manager/products/${productId}/variants/${variantId}/unlock`, {});
  },

  /**
   * Xóa mềm biến thể sản phẩm
   * DELETE /api/v1/manager/products/{productId}/variants/{variantId}
   */
  deleteVariant(productId, variantId) {
    return client.delete(`/manager/products/${productId}/variants/${variantId}`);
  },

  /**
   * Thêm sản phẩm vào danh sách nổi bật
   * POST /api/v1/manager/featured-products
   */
  addFeaturedProduct(payload) {
    return client.post('/manager/featured-products', payload);
  },

  /**
   * Cập nhật thông tin sản phẩm nổi bật
   * PUT /api/v1/manager/featured-products/{featuredId}
   */
  updateFeaturedProduct(featuredId, payload) {
    return client.put(`/manager/featured-products/${featuredId}`, payload);
  },

  /**
   * Xóa mềm sản phẩm khỏi danh sách nổi bật
   * DELETE /api/v1/manager/featured-products/{featuredId}
   */
  deleteFeaturedProduct(featuredId) {
    return client.delete(`/manager/featured-products/${featuredId}`);
  }
};
