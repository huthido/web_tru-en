import { HttpException, Injectable, ExecutionContext, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/**
 * Route công khai nhận request của người ĐÃ đăng nhập nhưng access token đã hết hạn / đã bị trình duyệt bỏ.
 * Trả 401 loại này để client (web/mobile) tự refresh rồi gọi lại — thay vì coi là khách và âm thầm đổi kết quả
 * (lộ lại nội dung của người đã chặn, mất quyền 18+). Phải được `canActivate` ném lại, không bị nuốt như lỗi token khác.
 */
export class RecoverableAuthException extends UnauthorizedException {
  constructor() {
    super('Phiên truy cập đã hết hạn, hãy làm mới token');
  }
}

/** Route xác thực (login, register, refresh, OAuth...) không bao giờ được chặn vì token cũ: chúng là đường để lấy token mới. */
const isAuthRoute = (req: any): boolean => /(^|\/)auth(\/|\?|$)/.test(String(req?.originalUrl ?? req?.url ?? ''));

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  private readonly logger = new Logger(JwtAuthGuard.name);

  constructor(private reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext): boolean | Promise<boolean> | Observable<boolean> {
    // Check if route is marked as public
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      // For public routes, still try to parse token but don't require it
      // This allows @CurrentUser() to work even on public routes
      // Wrap in try-catch to handle token errors gracefully
      try {
        const result = super.canActivate(context);
        if (result instanceof Promise) {
          return result.catch((e) => {
            // client cần refresh / hạ tầng lỗi (5xx) thì phải tới được client
            if (e instanceof RecoverableAuthException || e instanceof ServiceUnavailableException) throw e;
            return true; // Allow access even if token is invalid
          });
        }
        return result;
      } catch (e) {
        if (e instanceof RecoverableAuthException || e instanceof ServiceUnavailableException) throw e;
        return true; // Allow access even if token parsing fails
      }
    }

    return super.canActivate(context);
  }

  handleRequest(err: any, user: any, info: any, context: ExecutionContext) {
    // For public routes, don't throw error if token is missing or invalid
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      // Return user if token is valid, or undefined if not (don't throw error)
      if (err || !user) {
        const req = context.switchToHttp().getRequest();
        // Lỗi HẠ TẦNG khi xác thực (DB/PgBouncer đang khởi động lại...) ≠ "token không hợp lệ": coi là khách sẽ âm thầm
        // đổi kết quả (lộ lại nội dung đã chặn, mất quyền 18+) mà không ai biết. Trả 503 + log để client thử lại.
        // (HttpException = server chủ ý từ chối, vd tài khoản bị khoá → vẫn là khách.)
        if (err && !(err instanceof HttpException) && !isAuthRoute(req)) {
          this.logger.error('Xác thực lỗi hạ tầng trên route công khai', (err as Error)?.stack ?? String(err));
          throw new ServiceUnavailableException('Hệ thống đang bận, vui lòng thử lại sau.');
        }
        if (!isAuthRoute(req)) {
          // Client còn khả năng làm mới phiên: cookie refresh_token (web) hoặc app mobile gửi Bearer.
          const hadSession = !!req?.cookies?.['refresh_token'] || req?.headers?.['x-client-type'] === 'mobile';
          // (a) access token có nhưng hết hạn; (b) web: trình duyệt đã bỏ cookie access_token (hết 1 giờ) nhưng còn refresh_token.
          const expired = (info as any)?.name === 'TokenExpiredError';
          const missingButRefreshable = !!req?.cookies?.['refresh_token'] && !req?.cookies?.['access_token'] && !req?.headers?.authorization;
          if ((expired && hadSession) || missingButRefreshable) throw new RecoverableAuthException();
        }
        return undefined; // Khách / token rác: không lỗi
      }
      return user;
    }

    // For protected routes, use default behavior (throw error if no user)
    return super.handleRequest(err, user, info, context);
  }
}
