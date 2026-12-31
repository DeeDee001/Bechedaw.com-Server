import { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { getCollection } from "../config/db";
import { env } from "../config/env";
import { AuthenticatedUser, UserDoc, UserRole } from "../types";
import { forbidden, unauthorized } from "../utils/errors";
import { buildUserIdQuery } from "../utils/objectId";

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

let jwksResolver: ReturnType<typeof createRemoteJWKSet> | null = null;
let cachedJwksUrl = "";

function getJwks() {
  const url = env.betterAuthJwksUrl;
  if (!jwksResolver || cachedJwksUrl !== url) {
    cachedJwksUrl = url;
    jwksResolver = createRemoteJWKSet(new URL(url));
  }
  return jwksResolver;
}

async function resolveAuthenticatedUser(token: string): Promise<AuthenticatedUser> {
  const { payload } = await jwtVerify(token, getJwks(), {
    issuer: env.betterAuthUrl,
  });

  const userId = typeof payload.sub === "string" ? payload.sub : "";
  const email = typeof payload.email === "string" ? payload.email : "";

  if (!userId && !email) {
    throw unauthorized("Invalid token payload");
  }

  const usersCol = await getCollection<UserDoc>("users");
  const user =
    (userId ? await usersCol.findOne(buildUserIdQuery(userId)) : null) ||
    (email ? await usersCol.findOne({ email: email.toLowerCase() }) : null);

  if (!user) {
    throw unauthorized("Account no longer exists");
  }

  if (user.isBanned) {
    throw forbidden("Your account has been suspended by an administrator");
  }

  return {
    id: String(user._id),
    email: user.email,
    name: user.name,
    role: user.role || "user",
    sellerStatus: user.sellerStatus,
    isBanned: Boolean(user.isBanned),
    profileImage: user.profileImage || user.image,
  };
}

export async function verifyAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return next(unauthorized("Missing or invalid Authorization header"));
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return next(unauthorized("Bearer token is empty"));
    }

    req.user = await resolveAuthenticatedUser(token);
    return next();
  } catch (err) {
    if (err instanceof Error && err.name === "AppError") {
      return next(err);
    }
    if ((err as { statusCode?: number })?.statusCode) {
      return next(err);
    }
    return next(unauthorized("Invalid or expired authentication token"));
  }
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next();
  }
  const token = authHeader.slice(7).trim();
  if (!token) return next();

  try {
    req.user = await resolveAuthenticatedUser(token);
  } catch {
    // Public route continues unauthenticated if optional token is invalid
  }
  return next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(unauthorized());
    }
    if (!roles.includes(req.user.role)) {
      return next(forbidden("Insufficient role permissions"));
    }
    return next();
  };
}

export function requireApprovedSeller(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) {
    return next(unauthorized());
  }
  if (req.user.role !== "seller") {
    return next(forbidden("Seller account required"));
  }
  if (req.user.sellerStatus !== "approved") {
    return next(
      forbidden(
        req.user.sellerStatus === "rejected"
          ? "Your seller application was rejected"
          : "Your seller account is awaiting admin approval"
      )
    );
  }
  return next();
}
