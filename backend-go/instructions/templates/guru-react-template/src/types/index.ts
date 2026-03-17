// Define your entity types here.
// These should match your Go backend GORM models.

// Example:
// export interface Product {
//   id: number;
//   name: string;
//   sku: string;
//   price: number;
//   stock: number;
//   category: string;
//   description: string;
//   image_url: string;
//   created_at: string;
//   updated_at: string;
// }
//
// export interface Customer {
//   id: number;
//   name: string;
//   email: string;
//   phone: string;
//   address: string;
//   company: string;
//   created_at: string;
//   updated_at: string;
// }

export interface PaginatedResponse<T> {
  success: boolean;
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
  };
}

export interface SingleResponse<T> {
  success: boolean;
  data: T;
}
