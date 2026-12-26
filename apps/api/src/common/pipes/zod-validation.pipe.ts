import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { ERROR_CODES } from '@krikbuzz/api-contracts';
import type { ZodType, ZodTypeDef } from 'zod';

@Injectable()
export class ZodValidationPipe<TOutput = unknown> implements PipeTransform<unknown, TOutput> {
  constructor(private readonly schema: ZodType<TOutput, ZodTypeDef, unknown>) {}

  transform(value: unknown): TOutput {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const firstIssue = result.error.issues[0];
      const field = firstIssue?.path.join('.');
      const detail = firstIssue?.message ?? 'Invalid request payload';
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: field ? `${field}: ${detail}` : detail,
      });
    }
    return result.data;
  }
}
