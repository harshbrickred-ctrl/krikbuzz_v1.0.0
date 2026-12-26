import { Injectable, UnauthorizedException } from '@nestjs/common';
import { Role } from '@prisma/client';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { ERROR_CODES } from '@krikbuzz/api-contracts';
import type { AuthenticatedUser, JwtPayload } from './auth.types';

@Injectable()
export class JwtTokenService {
  private getSecret(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 32) {
      throw new Error('JWT_SECRET must be set and at least 32 characters');
    }
    return secret;
  }

  sign(user: AuthenticatedUser): string {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    };

    const expiresIn = (process.env.JWT_EXPIRES_IN ?? '7d') as SignOptions['expiresIn'];

    return jwt.sign(payload, this.getSecret(), {
      algorithm: 'HS256',
      expiresIn,
    });
  }

  verify(token: string): AuthenticatedUser {
    try {
      const decoded = jwt.verify(token, this.getSecret(), {
        algorithms: ['HS256'],
      });

      if (typeof decoded !== 'object' || decoded === null) {
        throw new Error('Malformed JWT payload');
      }

      const record = decoded as Record<string, unknown>;
      const sub = record.sub;
      const email = record.email;
      const name = record.name;
      const role = record.role;

      if (
        typeof sub !== 'string' ||
        typeof email !== 'string' ||
        typeof name !== 'string' ||
        (role !== Role.FAN && role !== Role.ADMIN)
      ) {
        throw new Error('Invalid JWT claims');
      }

      return { id: sub, email, name, role };
    } catch {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Invalid or expired authentication token',
      });
    }
  }
}
