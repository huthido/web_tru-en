import { Injectable, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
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
          return result.catch(() => true); // Allow access even if token is invalid
        }
        return result;
      } catch {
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
        // Access token HẾT HẠN nhưng client còn khả năng làm mới (cookie refresh_token, hoặc app mobile):
        // trả 401 để client tự refresh rồi gọi lại. Nếu coi là khách, người dùng đã đăng nhập sẽ thấy lại
        // nội dung của người họ chặn, và quyền 18+ đã bật bị mất cho tới lần gọi có xác thực kế tiếp.
        // Token rác / không có khả năng refresh vẫn là khách (không làm hỏng trang công khai).
        if ((info as any)?.name === 'TokenExpiredError') {
          const req = context.switchToHttp().getRequest();
          const canRefresh = !!req?.cookies?.['refresh_token'] || req?.headers?.['x-client-type'] === 'mobile';
          if (canRefresh) throw new UnauthorizedException('Access token đã hết hạn');
        }
        return undefined;
      }
      return user;
    }

    // For protected routes, use default behavior (throw error if no user)
    return super.handleRequest(err, user, info, context);
  }
}

