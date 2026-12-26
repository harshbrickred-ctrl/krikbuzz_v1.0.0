import { Role } from '@prisma/client';
import type { UserRole } from '@krikbuzz/shared-types';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  role: Role;
}

export function toApiRole(role: Role): UserRole {
  return role === Role.ADMIN ? 'admin' : 'fan';
}
