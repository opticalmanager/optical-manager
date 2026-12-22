/**
 * Authentication-related TypeScript types.
 */

import type { ModulePermissions } from "@/db/schema/profiles";

export type UserRole = "SUPER_ADMIN" | "OWNER" | "SHOP_MANAGER";

/**
 * Represents the authenticated user's session data.
 * This is the shape returned after fetching the profile from the DB.
 */
export interface SessionUser {
  id: string; // auth.users.id
  email: string;
  fullName: string;
  role: UserRole;
  customRoleName?: string | null;
  permissions?: ModulePermissions | null;
  organizationId: string | null; // null for SUPER_ADMIN or unassigned
  shopId: string | null; // active branch context (switched branch if permitted, otherwise homeShopId)
  homeShopId?: string | null; // permanently assigned profiles.shopId (used for strict offline isolation)
  avatarUrl: string | null;
  isActive: boolean;
  isImpersonating?: boolean;
  isViewingOtherBranch?: boolean; // true when SHOP_MANAGER is actively viewing a branch other than homeShopId
}


/**
 * Auth state used in the application context.
 */
export interface AuthState {
  user: SessionUser | null;
  isLoading: boolean;
  error: string | null;
}

/**
 * Signup form data shape.
 */
export interface SignupData {
  fullName: string;
  email: string;
  password: string;
  organizationName: string;
}

/**
 * Login form data shape.
 */
export interface LoginData {
  email: string;
  password: string;
}
