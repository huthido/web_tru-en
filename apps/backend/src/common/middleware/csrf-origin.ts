import { NextFunction, Request, Response } from 'express';

/**
 * Chống CSRF cho phiên đăng nhập bằng cookie (production đặt SameSite=None).
 *
 * Request GHI có mang cookie đăng nhập phải đến từ Origin trong danh sách cho
 * phép. Mobile (Bearer), webhook thanh toán và script không mang cookie nên
 * không bị ảnh hưởng. Khác với CORS: ký tự `*` KHÔNG được tính là cho phép.
 */

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function toOrigin(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export function csrfOriginGuard(allowedOrigins: string[]) {
  const allowed = new Set(
    allowedOrigins.map(toOrigin).filter((o): o is string => !!o && o !== 'null'),
  );

  return (req: Request, res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (!req.cookies?.access_token && !req.cookies?.refresh_token) return next();

    // Trình duyệt tự gắn Origin/Referer/Sec-Fetch-Site, trang lạ không sửa được.
    const source = req.headers.origin || req.headers.referer;
    const ok = source
      ? allowed.has(toOrigin(source) ?? '')
      : req.headers['sec-fetch-site'] !== 'cross-site';
    if (ok) return next();

    console.warn(`[CSRF] Chặn ${req.method} ${req.path} từ ${toOrigin(source || '') ?? source ?? 'cross-site'}`);
    res.status(403).json({
      success: false,
      error: 'Yêu cầu bị chặn: nguồn gửi không hợp lệ',
      timestamp: new Date().toISOString(),
    });
  };
}
