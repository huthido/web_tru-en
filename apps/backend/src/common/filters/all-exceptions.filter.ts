import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Inject,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ApiResponse } from '../interfaces/api-response.interface';
import { AppLoggerService } from '../logger/logger.service';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  /** Che giá trị theo TÊN trường (mật khẩu, token, mã...) ở mọi đường, rồi cắt 500 ký tự. */
  private static redactBody(body: unknown): string {
    const SENSITIVE = /pass(word)?|secret|token|authorization|otp|code|signedpayload|private|apikey|api_key/i;
    const walk = (v: any, depth: number): any => {
      if (depth > 4 || v === null || typeof v !== 'object') return v;
      if (Array.isArray(v)) return v.slice(0, 20).map((x) => walk(x, depth + 1));
      const out: Record<string, any> = {};
      for (const [k, val] of Object.entries(v)) out[k] = SENSITIVE.test(k) ? '[ĐÃ CHE]' : walk(val, depth + 1);
      return out;
    };
    try {
      return JSON.stringify(walk(body, 0)).substring(0, 500);
    } catch {
      return '[không đọc được body]';
    }
  }

  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(
    @Inject(AppLoggerService) private readonly appLogger: AppLoggerService
  ) { }

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const message =
      exception instanceof HttpException
        ? (typeof exception.getResponse() === 'string'
          ? exception.getResponse()
          : (exception.getResponse() as any)?.message ||
          (exception.getResponse() as any)?.error ||
          'Internal server error')
        : exception instanceof Error
          ? exception.message
          : 'Internal server error';

    const apiResponse: ApiResponse = {
      success: false,
      error: message,
      timestamp: new Date().toISOString(),
    };

    // Log error with Winston
    const errorDetails = {
      method: request.method,
      url: request.url,
      statusCode: status,
      error: exception instanceof Error ? exception.message : String(exception),
      stack: exception instanceof Error ? exception.stack : undefined,
      userAgent: request.get('user-agent'),
      ip: request.ip || request.connection.remoteAddress,
      userId: (request as any).user?.id,
      // Không log body của đường nhạy cảm: webhook thanh toán (người gọi chưa xác thực tự quyết nội dung log)
      // và đăng nhập/đăng ký/đặt lại mật khẩu (body chứa mật khẩu, token).
      body:
        request.body && !/\/(payments|auth|wallet)\//i.test(request.url ?? '')
          ? AllExceptionsFilter.redactBody(request.body)
          : undefined,
    };

    if (status >= 500) {
      // Log server errors as error level
      this.appLogger.error(
        `${request.method} ${request.url} - ${status}: ${message}`,
        exception instanceof Error ? exception.stack : undefined,
        'ExceptionFilter'
      );
      this.appLogger.error(JSON.stringify(errorDetails), undefined, 'ExceptionFilter');
    } else if (status >= 400) {
      // Log client errors as warn level
      this.appLogger.warn(
        `${request.method} ${request.url} - ${status}: ${message}`,
        'ExceptionFilter'
      );
    }

    // Also log to console for development
    if (status >= 500) {
      this.logger.error(
        `${request.method} ${request.url}`,
        exception instanceof Error ? exception.stack : JSON.stringify(exception),
      );
    }

    response.status(status).json(apiResponse);
  }
}

