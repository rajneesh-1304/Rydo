import jwt from "jsonwebtoken";
import { NextResponse } from "next/server";

const JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "taxii_access_jwt_secret_key_2026";
const JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || "taxii_refresh_jwt_secret_key_2026";

export interface TokenPayload {
  uuid: string;
  email: string;
  role: "rider" | "driver" | "USER" | "DRIVER";
  name?: string;
}

const baseCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

export function signAccessToken(payload: TokenPayload): string {
  return jwt.sign(payload, JWT_ACCESS_SECRET, { expiresIn: "15m" });
}

export function signRefreshToken(payload: TokenPayload): string {
  return jwt.sign(payload, JWT_REFRESH_SECRET, { expiresIn: "7d" });
}

export function verifyAccessToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, JWT_ACCESS_SECRET) as TokenPayload;
  } catch {
    return null;
  }
}

export function verifyRefreshToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, JWT_REFRESH_SECRET) as TokenPayload;
  } catch {
    return null;
  }
}

export function setAccessCookie(response: NextResponse, accessToken: string) {
  response.cookies.set("access-token", accessToken, {
    ...baseCookieOptions,
    maxAge: 15 * 60,
  });
}

export function setAuthCookies(
  response: NextResponse,
  accessToken: string,
  refreshToken: string
) {
  setAccessCookie(response, accessToken);
  response.cookies.set("refresh-token", refreshToken, {
    ...baseCookieOptions,
    maxAge: 7 * 24 * 60 * 60,
  });
}

export function clearAuthCookies(response: NextResponse) {
  response.cookies.set("access-token", "", { ...baseCookieOptions, maxAge: 0 });
  response.cookies.set("refresh-token", "", { ...baseCookieOptions, maxAge: 0 });
}
