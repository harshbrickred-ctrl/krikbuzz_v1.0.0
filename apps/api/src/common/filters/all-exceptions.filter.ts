import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ERROR_CODES } from '@krikbuzz/api-contracts';
import type { ApiErrorEnvelope } from '@krikbuzz/shared-types';

const STATUS_TO_DEFAULT_CODE: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: ERROR_CODES.VALIDATION_ERROR,
  [HttpStatus.UNAUTHORIZED]: ERROR_CODES.UNAUTHORIZED,
  [HttpStatus.FORBIDDEN]: ERROR_CODES.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: ERROR_CODES.NOT_FOUND,
  [HttpStatus.CONFLICT]: ERROR_CODES.PREDICTION_ALREADY_EXISTS,
  [HttpStatus.UNPROCESSABLE_ENTITY]: ERROR_CODES.MODERATION_REJECTED,
  [HttpStatus.TOO_MANY_REQUESTS]: ERROR_CODES.RATE_LIMIT_EXCEEDED,
  [HttpStatus.SERVICE_UNAVAILABLE]: ERROR_CODES.SERVICE_UNAVAILABLE,
};

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: string = ERROR_CODES.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const res = exception.getResponse();
      code = STATUS_TO_DEFAULT_CODE[statusCode] ?? ERROR_CODES.INTERNAL_SERVER_ERROR;

      if (typeof res === 'string') {
        message = res;
      } else if (res && typeof res === 'object') {
        const record = res as Record<string, unknown>;
        if (typeof record.code === 'string') {
          code = record.code;
        }
        if (typeof record.message === 'string') {
          message = record.message;
        } else if (Array.isArray(record.message)) {
          message = record.message.map(String).join('; ');
        }
      }
    }

    const envelope: ApiErrorEnvelope = {
      statusCode,
      code,
      message,
      timestamp: new Date().toISOString(),
      path: request?.url ?? '/',
    };

    response.status(statusCode).json(envelope);
  }
}
