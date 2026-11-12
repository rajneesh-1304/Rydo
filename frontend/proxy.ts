import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const protectedRoutes = ["/dashboard", "/profile"];

export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isProtectedRoute = protectedRoutes.some((route) => path.startsWith(route));
  const isApiRoute = path.startsWith("/api");
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

  const accessToken = request.cookies.get("access-token")?.value;
  const refreshToken = request.cookies.get("refresh-token")?.value;
  const isAuthenticated = Boolean(accessToken || refreshToken);

  if (isProtectedRoute && !isAuthenticated) {
    if (isApiRoute) {
      return NextResponse.json(
        { success: false, message: "Session expired, please login again" },
        { status: 401 }
      );
    }
    const callback = encodeURIComponent(path);
    return NextResponse.redirect(
      new URL(`${basePath}/login?callbackUrl=${callback}`, request.nextUrl)
    );
  }

  if (isAuthenticated && (path === "/login")) {
    return NextResponse.redirect(
      new URL(`${basePath}/dashboard`, request.nextUrl)
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
