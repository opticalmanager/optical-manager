"use server";

import { generateOfflineSignature } from "@/lib/offline-auth";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  createOwnerWithOrganization,
  profileExists,
  getCurrentUser,
} from "@/services/auth.service";
import { signupSchema, loginSchema, forgotPasswordSchema, resetPasswordSchema, type FormState } from "@/utils/validators";

/**
 * Server Action: Sign up a new user.
 *
 * 1. Validate form data
 * 2. Create Supabase auth user
 * 3. Create organization + profile + trial subscription
 * 4. Redirect to onboarding
 */
export async function signup(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  // 1. Validate
  const validatedFields = signupSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
    organizationName: formData.get("organizationName"),
  });

  if (!validatedFields.success) {
    return {
      success: false,
      errors: validatedFields.error.flatten().fieldErrors,
    };
  }

  const { fullName, email, password, organizationName } =
    validatedFields.data;

  // 2. Create Supabase auth user
  const supabase = await createClient();
  const { data: authData, error: authError } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: fullName,
      },
    },
  });

  if (authError || !authData.user) {
    return {
      success: false,
      message: authError?.message ?? "Failed to create account.",
    };
  }

  // 3. Create organization + profile + trial subscription
  try {
    await createOwnerWithOrganization({
      userId: authData.user.id,
      email,
      fullName,
      organizationName,
    });
  } catch (error) {
    return {
      success: false,
      message: "Failed to set up your organization. Please try again.",
    };
  }

  // 4. Redirect to onboarding
  redirect("/onboarding");
}

/**
 * Server Action: Log in an existing user.
 * Routes to the correct dashboard based on the user's role.
 */
export async function login(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  const validatedFields = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!validatedFields.success) {
    return {
      success: false,
      errors: validatedFields.error.flatten().fieldErrors,
    };
  }

  const { email, password } = validatedFields.data;

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    return {
      success: false,
      message: "Invalid email or password.",
    };
  }

  // Fetch the profile to determine the user's role
  let user = await getCurrentUser();
  if (!user) {
    // If user is authenticated in Supabase but their PostgreSQL profile is missing
    // (typically due to a database reset/wipe in development), auto-recreate their records
    const { data: { user: authUser } } = await supabase.auth.getUser();
    if (authUser) {
      const email = authUser.email || "";
      const fullName = authUser.user_metadata?.full_name || email.split("@")[0] || "User";
      try {
        const created = await createOwnerWithOrganization({
          userId: authUser.id,
          email,
          fullName,
          organizationName: `${fullName}'s Organization`,
        });

        user = {
          id: authUser.id,
          email,
          fullName,
          role: "OWNER",
          organizationId: created.organization.id,
          shopId: null,
          avatarUrl: authUser.user_metadata?.avatar_url || null,
          isActive: true,
        };
      } catch (err) {
        console.error("Failed to auto-recreate profile:", err);
      }
    }
  }

  if (!user) {
    return {
      success: false,
      message: "Account profile not found. Please contact support.",
    };
  }

  // Deactivated account check
  if (!user.isActive) {
    await supabase.auth.signOut();
    return {
      success: false,
      message: "Your account has been deactivated. Please contact platform support.",
    };
  }

  // Super Admin security guard on main site login
  if (user.role === "SUPER_ADMIN") {
    await supabase.auth.signOut();
    return {
      success: false,
      message: "Access Restricted: Super Admin credentials must sign in via admin.opticalmanager.in.",
    };
  }

  // Store session profile cookie for instantaneous offline auth and clear any stale switched branch context
  try {
    const { cookies } = await import("next/headers");
    const cookieStore = await cookies();
    cookieStore.delete("active_shop_context_id");
    const homeShopId = user.homeShopId || user.shopId || null;
    const profileData = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      organizationId: user.organizationId,
      shopId: homeShopId,
      homeShopId,
      isActive: user.isActive,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    };
    const profileStr = JSON.stringify(profileData);
    const profileSig = generateOfflineSignature(profileStr);

    cookieStore.set("opt_session_profile", profileStr, {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
      sameSite: "lax",
    });
    cookieStore.set("opt_session_sig", profileSig, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
      sameSite: "lax",
    });
  } catch {}

  // Role-based redirect
  if (user.role === "SHOP_MANAGER") {
    redirect("/shop/dashboard");
  }

  redirect("/owner");
}

/**
 * Server Action: Log out the current user and wipe all session cookies.
 */
export async function logout() {
  try {
    const supabase = await createClient();
    await supabase.auth.signOut();
  } catch (err) {
    console.warn("[logout] Supabase signOut warning:", err);
  }

  try {
    const { cookies } = await import("next/headers");
    const cookieStore = await cookies();
    
    // Explicitly delete custom session cookies with root path
    cookieStore.delete("opt_session_profile");
    cookieStore.delete("opt_session_sig");
    cookieStore.delete("active_shop_context_id");

    // Clear all Supabase auth cookies
    const allCookies = cookieStore.getAll();
    for (const c of allCookies) {
      if (
        c.name.startsWith("sb-") ||
        c.name.includes("auth-token") ||
        c.name.includes("session") ||
        c.name === "opt_session_profile" ||
        c.name === "active_shop_context_id"
      ) {
        try {
          cookieStore.set(c.name, "", {
            path: "/",
            expires: new Date(0),
            maxAge: 0,
          });
        } catch {}
        try {
          cookieStore.delete(c.name);
        } catch {}
      }
    }
  } catch (err) {
    console.error("[logout] Cookie clearing error:", err);
  }

  return { success: true };
}

/**
 * Server Action: Sign in with Google OAuth.
 */
export async function signInWithGoogle() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${process.env.NEXT_PUBLIC_APP_URL}/api/auth/callback`,
    },
  });

  if (error) {
    return { success: false, message: "Failed to initiate Google sign-in." };
  }

  if (data.url) {
    redirect(data.url);
  }
}

/**
 * Server Action: Switch active working branch for Owners and permission-granted Staff.
 * Strictly validates organization ownership and `switch_branches` permission,
 * and NEVER overwrites `homeShopId` in `opt_session_profile` so offline sync stays locked
 * to the staff member's assigned home store.
 */
export async function switchActiveBranchAction(targetShopId: string): Promise<{
  success: boolean;
  message?: string;
  shopId?: string;
  shopName?: string;
}> {
  try {
    const cleanTargetId = (targetShopId || "").trim();
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(cleanTargetId)) {
      return { success: false, message: "Invalid branch identifier." };
    }

    const user = await getCurrentUser();
    if (!user || !user.organizationId || !user.isActive) {
      return { success: false, message: "Unauthorized session." };
    }

    const { canUserSwitchBranches } = await import("@/utils/permissions");
    if (!canUserSwitchBranches(user)) {
      return { success: false, message: "You do not have permission to switch branches." };
    }

    const { db } = await import("@/lib/drizzle");
    const { shops } = await import("@/db/schema");
    const { and, eq } = await import("drizzle-orm");
    const { getInternalShopDisplayName } = await import("@/utils/shop-settings");

    const whereCond =
      user.role === "SUPER_ADMIN"
        ? eq(shops.id, cleanTargetId)
        : and(eq(shops.id, cleanTargetId), eq(shops.organizationId, user.organizationId));

    const [targetShop] = await db
      .select()
      .from(shops)
      .where(whereCond)
      .limit(1);

    if (!targetShop) {
      return { success: false, message: "Selected branch was not found in your organization." };
    }

    const { cookies } = await import("next/headers");
    const cookieStore = await cookies();
    const isReturningHome =
      user.role === "SHOP_MANAGER" &&
      Boolean(user.homeShopId) &&
      targetShop.id === user.homeShopId;

    if (isReturningHome) {
      cookieStore.delete("active_shop_context_id");
    } else {
      cookieStore.set("active_shop_context_id", targetShop.id, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
        sameSite: "lax",
      });
    }

    const { revalidatePath } = await import("next/cache");
    revalidatePath("/shop", "layout");

    return {
      success: true,
      shopId: targetShop.id,
      shopName: getInternalShopDisplayName(targetShop, targetShop.name),
    };
  } catch (err: any) {
    console.error("[switchActiveBranchAction] Error:", err);
    return { success: false, message: err?.message || "Failed to switch branch." };
  }
}

/**
 * Server Action: Start viewing/managing a shop branch context.
 */
export async function accessShopConsoleAction(shopId: string) {
  // Set the active shop context cookie
  const { cookies } = await import("next/headers");
  const cookieStore = await cookies();
  cookieStore.set("active_shop_context_id", shopId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24, // 1 day
  });

  // Also update opt_session_profile shopId
  const optRaw = cookieStore.get("opt_session_profile")?.value;
  if (optRaw) {
    try {
      const opt = JSON.parse(optRaw.startsWith("%") ? decodeURIComponent(optRaw) : optRaw);
      opt.shopId = shopId;
      opt.exp = Date.now() + 1000 * 60 * 60 * 24 * 7;
      const optStr = JSON.stringify(opt);
      const optSig = generateOfflineSignature(optStr);
      cookieStore.set("opt_session_profile", optStr, {
        httpOnly: false,
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
        sameSite: "lax",
      });
      cookieStore.set("opt_session_sig", optSig, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
        sameSite: "lax",
      });
    } catch {}
  }

  return { success: true };
}

/**
 * Server Action: Exit shop console context.
 */
export async function exitShopConsoleAction() {
  // Clear the active shop context cookie
  const { cookies } = await import("next/headers");
  const cookieStore = await cookies();
  cookieStore.delete("active_shop_context_id");

  // Revert shopId in opt_session_profile
  const optRaw = cookieStore.get("opt_session_profile")?.value;
  if (optRaw) {
    try {
      const opt = JSON.parse(optRaw.startsWith("%") ? decodeURIComponent(optRaw) : optRaw);
      if (opt.role === "OWNER") {
        opt.shopId = null;
        opt.exp = Date.now() + 1000 * 60 * 60 * 24 * 7;
        const optStr = JSON.stringify(opt);
        const optSig = generateOfflineSignature(optStr);
        cookieStore.set("opt_session_profile", optStr, {
          httpOnly: false,
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: 60 * 60 * 24 * 7,
          sameSite: "lax",
        });
        cookieStore.set("opt_session_sig", optSig, {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: 60 * 60 * 24 * 7,
          sameSite: "lax",
        });
      }
    } catch {}
  }

  // Redirect back to owner dashboard
  redirect("/owner");
}

/**
 * Server Action: Send password recovery email.
 */
export async function sendPasswordResetEmail(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  const validatedFields = forgotPasswordSchema.safeParse({
    email: formData.get("email"),
  });

  if (!validatedFields.success) {
    return {
      success: false,
      errors: validatedFields.error.flatten().fieldErrors,
    };
  }

  const { email } = validatedFields.data;
  
  try {
    const supabase = await createClient();
    const redirectToUrl = `${process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"}/api/auth/callback?next=/reset-password`;
    
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: redirectToUrl,
    });

    if (error) {
      return {
        success: false,
        message: error.message || "Failed to send reset email. Please try again.",
      };
    }

    return {
      success: true,
      message: "A password reset link has been sent to your email address.",
    };
  } catch (err: any) {
    console.error("[sendPasswordResetEmail] error:", err);
    return {
      success: false,
      message: err?.message || "A connection timeout occurred. Please check your Supabase SMTP configuration.",
    };
  }
}

/**
 * Server Action: Update authenticated user's password.
 */
export async function updatePasswordAction(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  const validatedFields = resetPasswordSchema.safeParse({
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!validatedFields.success) {
    return {
      success: false,
      errors: validatedFields.error.flatten().fieldErrors,
    };
  }

  const { password } = validatedFields.data;
  const tokenHash = formData.get("tokenHash") as string;
  const email = formData.get("email") as string;
  const otpCode = formData.get("otpCode") as string;

  try {
    const supabase = await createClient();

    // 1. If 6-digit OTP code + email is passed manually
    if (otpCode && email) {
      console.log("[updatePasswordAction] Verifying 6-digit OTP code for:", email);
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: otpCode.trim(),
        type: "recovery",
      });

      if (verifyError) {
        console.error("[updatePasswordAction] verifyOtp with OTP code failed:", verifyError);
        return {
          success: false,
          message: verifyError.message || "Invalid or expired 6-digit verification code.",
        };
      }
    }
    // 2. If a token_hash is passed directly via URL query parameter
    else if (tokenHash) {
      console.log("[updatePasswordAction] Verifying token_hash:", tokenHash);
      const { error: verifyError } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: "recovery",
      });

      if (verifyError) {
        console.error("[updatePasswordAction] verifyOtp failed:", verifyError);
        return {
          success: false,
          message: verifyError.message || "The password reset token is invalid, expired, or already used.",
        };
      }
    }

    const { error } = await supabase.auth.updateUser({
      password: password,
    });

    if (error) {
      return {
        success: false,
        message: error.message || "Failed to update your password. Please try again.",
      };
    }

    return {
      success: true,
      message: "Your password has been successfully updated.",
    };
  } catch (err: any) {
    console.error("[updatePasswordAction] error:", err);
    return {
      success: false,
      message: err?.message || "An unexpected database connection error occurred.",
    };
  }
}

