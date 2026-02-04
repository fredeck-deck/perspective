import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { CookieOptions } from "@supabase/ssr";

type CookieToSet = {
  name: string;
  value: string;
  options?: CookieOptions;
};

export async function updateSession(request: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  
  // If Supabase is not configured, block access (require auth to be set up)
  if (!supabaseUrl || !supabaseAnonKey) {
    console.error("Supabase not configured - blocking access");
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabase = createServerClient(
    supabaseUrl,
    supabaseAnonKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: CookieToSet[]) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({
            request,
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Define public routes that don't require authentication
  const publicRoutes = ["/login", "/signup", "/auth/callback", "/auth/confirm", "/forgot-password"];
  const isPublicRoute = publicRoutes.some((route) =>
    request.nextUrl.pathname.startsWith(route)
  );

  // Allow static assets only
  const isStaticAsset =
    request.nextUrl.pathname.startsWith("/_next") ||
    request.nextUrl.pathname.startsWith("/favicon") ||
    request.nextUrl.pathname.endsWith(".ico") ||
    request.nextUrl.pathname.endsWith(".png") ||
    request.nextUrl.pathname.endsWith(".jpg") ||
    request.nextUrl.pathname.endsWith(".svg");

  // Check if it's an embed route (used by iframes within the app)
  // These should still require the parent page to be authenticated
  const isEmbedRoute = request.nextUrl.pathname.startsWith("/embed/");

  // API routes that need authentication
  const isApiRoute = request.nextUrl.pathname.startsWith("/api");
  
  // For API routes, check auth and return 401 if not authenticated
  if (isApiRoute && !user) {
    // Allow some public API routes if needed
    const publicApiRoutes = ["/api/auth"];
    const isPublicApiRoute = publicApiRoutes.some((route) =>
      request.nextUrl.pathname.startsWith(route)
    );
    
    if (!isPublicApiRoute) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }
  }

  // Redirect to login if not authenticated and not on a public route
  if (!user && !isPublicRoute && !isStaticAsset && !isEmbedRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // For embed routes, allow access if there's a valid session cookie
  // (the parent page handles authentication)
  if (isEmbedRoute && !user) {
    // Return a simple "not authorized" page for embeds
    return new NextResponse(
      '<html><body style="background:#000;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;font-family:sans-serif;">Please log in to view desktop</body></html>',
      {
        status: 401,
        headers: { "Content-Type": "text/html" },
      }
    );
  }

  return supabaseResponse;
}
