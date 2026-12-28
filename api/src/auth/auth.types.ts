import type { Request } from 'express';
import type { UserRole } from '../database/enums.js';

export const AUTH_COOKIE_NAME = 'access_token';

export interface AuthUser {
  id: string;
  name: string;
  phone: string;
  role: UserRole;
  branchId: string | null;
}

export interface JwtPayload {
  sub: string;
  role: UserRole;
  branchId: string | null;
}

export interface AuthenticatedRequest extends Request {
  user: AuthUser;
  cookies: Record<string, string | undefined>;
}
