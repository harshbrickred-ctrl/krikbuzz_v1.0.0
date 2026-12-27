import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import pino from 'pino';
import { ERROR_CODES, REDIS_KEYS } from '@krikbuzz/api-contracts';
import type { AuthResponseDto, AuthUserDto } from '@krikbuzz/shared-types';
import { PrismaService } from '../../database/prisma.service';
import { RedisService } from '../../database/redis.service';
import { toApiRole } from './auth.types';
import { JwtTokenService } from './jwt-token.service';
import { PasswordService } from './password.service';

export interface SignupInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface ForgotPasswordInput {
  email: string;
}

export interface ForgotPasswordResponse {
  message: string;
  expiresInSeconds: number;
  devResetCode?: string;
}

export interface ResetPasswordInput {
  email: string;
  code: string;
  newPassword: string;
}

export interface ResetPasswordResponse {
  message: string;
}

const PASSWORD_RESET_TTL_SECONDS = 900;

@Injectable()
export class AuthService {
  private readonly logger = pino({ name: 'auth-service' });

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: JwtTokenService,
    private readonly redis: RedisService,
  ) {}

  async signup(input: SignupInput): Promise<AuthResponseDto> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const passwordHash = await this.passwords.hash(input.password);

    try {
      const user = await this.prisma.user.create({
        data: {
          name: input.name.trim(),
          email: normalizedEmail,
          passwordHash,
          // Invariant #5: Public signup MUST unconditionally assign Role.FAN.
          role: Role.FAN,
        },
      });

      const token = this.tokens.sign({
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      });

      return {
        token,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: toApiRole(user.role),
        },
      };
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({
          code: ERROR_CODES.EMAIL_ALREADY_EXISTS,
          message: 'An account with this email already exists',
        });
      }
      throw error;
    }
  }

  async login(input: LoginInput): Promise<AuthResponseDto> {
    const normalizedEmail = input.email.trim().toLowerCase();

    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user) {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_CREDENTIALS,
        message: 'Invalid email or password',
      });
    }

    const valid = await this.passwords.verify(user.passwordHash, input.password);
    if (!valid) {
      throw new UnauthorizedException({
        code: ERROR_CODES.INVALID_CREDENTIALS,
        message: 'Invalid email or password',
      });
    }

    const token = this.tokens.sign({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: toApiRole(user.role),
      },
    };
  }

  async getCurrentUser(userId: string): Promise<{ user: AuthUserDto }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, role: true },
    });

    if (!user) {
      throw new UnauthorizedException({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Invalid or expired authentication token',
      });
    }

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: toApiRole(user.role),
      },
    };
  }

  async forgotPassword(input: ForgotPasswordInput): Promise<ForgotPasswordResponse> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, email: true },
    });

    let devResetCode: string | undefined;

    if (user) {
      const code = String(crypto.randomInt(100000, 1000000));
      const tokenHash = this.hashResetToken(normalizedEmail, code);
      const redisKey = REDIS_KEYS.PASSWORD_RESET(tokenHash);

      await this.redis
        .getClient()
        .set(redisKey, user.id, 'EX', PASSWORD_RESET_TTL_SECONDS);

      if (process.env.NODE_ENV !== 'production' || process.env.EXPOSE_DEV_RESET_CODE === 'true') {
        devResetCode = code;
        if (process.env.NODE_ENV !== 'production') {
          this.logger.info(
            { email: normalizedEmail, code, ttlSeconds: PASSWORD_RESET_TTL_SECONDS },
            'Generated development password reset code',
          );
        }
      }
    }

    return {
      message: 'If an account matches that email, a 6-digit reset code has been issued.',
      expiresInSeconds: PASSWORD_RESET_TTL_SECONDS,
      ...(devResetCode ? { devResetCode } : {}),
    };
  }

  async resetPassword(input: ResetPasswordInput): Promise<ResetPasswordResponse> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const normalizedCode = input.code.trim();
    const tokenHash = this.hashResetToken(normalizedEmail, normalizedCode);
    const redisKey = REDIS_KEYS.PASSWORD_RESET(tokenHash);

    const userId = await this.redis.getClient().get(redisKey);
    if (!userId) {
      throw new BadRequestException({
        code: ERROR_CODES.INVALID_RESET_TOKEN,
        message: 'The reset code is invalid or has expired.',
      });
    }

    const passwordHash = await this.passwords.hash(input.newPassword);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });
    await this.redis.getClient().del(redisKey);

    return {
      message: 'Your password has been updated. You can now sign in.',
    };
  }

  private hashResetToken(email: string, code: string): string {
    return crypto.createHash('sha256').update(`${email}:${code}`).digest('hex');
  }
}
