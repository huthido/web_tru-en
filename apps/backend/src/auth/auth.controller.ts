import {
  Controller,
  Post,
  Get,
  Body,
  UseGuards,
  UseInterceptors,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
  BadRequestException,
  Logger,
  HttpException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { ZaloAuthService } from './zalo-auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { SetPasswordDto } from './dto/set-password.dto';
import { UpdateEmailDto } from './dto/update-email.dto';
import { CompleteEmailDto } from './dto/complete-email.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { AppleSignInDto } from './dto/apple-signin.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { LoginThrottleGuard } from './guards/login-throttle.guard';
import { Public } from './decorators/public.decorator';
import { CurrentUser } from './decorators/current-user.decorator';
import { CookieInterceptor } from './interceptors/cookie.interceptor';

// Response wrapping is handled by the global ResponseInterceptor (main.ts).
@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private authService: AuthService,
    private jwtService: JwtService,
    private configService: ConfigService,
    private zaloAuth: ZaloAuthService
  ) { }

  // 🍎 Helper: Create iOS-compatible cookie options
  private createCookieOptions(req: Request | Response['req']) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const frontendDomain = new URL(frontendUrl).hostname;
    const backendHost = (req as any).get?.('host') || (req as any).headers?.host || '';
    const backendDomain = backendHost.split(':')[0];
    const isCrossOrigin = frontendDomain !== backendDomain;
    const isHttps = frontendUrl.startsWith('https://') || (req as any).protocol === 'https';

    // 🍎 iOS Safari cookie options
    // NOTE: Domain attribute causes issues with different subdomains
    // Using SameSite=None with Secure for cross-origin
    const cookieOptions: any = {
      httpOnly: true,
      secure: isHttps,
      sameSite: (isCrossOrigin && isHttps ? 'none' : 'lax') as 'none' | 'lax',
      path: '/',
    };

    // 🔥 DEBUG: Log cookie settings
    this.logger.debug(`Cookie options: ${JSON.stringify({
      isCrossOrigin,
      isHttps,
      frontendDomain,
      backendDomain,
      ...cookieOptions
    })}`);

    return cookieOptions;
  }

  // Mobile OAuth helpers — see /auth/google/mobile and the OAuth callbacks.

  /** Build the deep link back into the native app for an OAuth result. */
  private mobileAppRedirect(params: Record<string, string>): string {
    const scheme = process.env.MOBILE_APP_SCHEME || 'webtruyen';
    const qs = new URLSearchParams(params).toString();
    return `${scheme}://auth${qs ? `?${qs}` : ''}`;
  }

  /**
   * Mark this OAuth round-trip as originating from the mobile app. The cookie
   * survives the Google/Facebook redirect (back to our domain) so the callback
   * knows to redirect to the app deep link instead of the web frontend.
   */
  private setOauthPlatformCookie(res: Response, platform: 'mobile') {
    res.cookie('oauth_platform', platform, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      path: '/',
      maxAge: 5 * 60 * 1000, // 5 minutes — enough for the OAuth round-trip
    });
  }

  @Public()
  @Post('register')
  @UseInterceptors(CookieInterceptor)
  @Throttle({ default: { limit: 3, ttl: 60000 } }) // 3 registrations per minute
  async register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(CookieInterceptor)
  @UseGuards(LoginThrottleGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } }) // 5 attempts per minute
  async login(@Body() loginDto: LoginDto, @Req() req: Request) {
    return this.authService.login(loginDto, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  /**
   * Sign in with Apple (Apple §4.8). Mobile sends identityToken from
   * expo-apple-authentication. Server verifies it against Apple's JWKS,
   * then upserts the User and returns tokens via CookieInterceptor
   * (cookies on web; body on X-Client-Type=mobile).
   */
  @Public()
  @Post('apple/verify')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(CookieInterceptor)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async appleVerify(@Body() dto: AppleSignInDto, @Req() req: Request) {
    return this.authService.verifyAppleSignIn(dto, { ip: req.ip, userAgent: req.headers['user-agent'] });
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async logout(@CurrentUser() user: any, @Res() res: Response) {
    await this.authService.logout(user.id);
    const isProduction = process.env.NODE_ENV === 'production';
    res.clearCookie('access_token', {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? 'none' : 'lax',
      path: '/',
    });
    res.clearCookie('refresh_token', {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? 'none' : 'lax',
      path: '/',
    });
    return res.json({
      success: true,
      message: 'Đăng xuất thành công',
      timestamp: new Date().toISOString(),
    });
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(CookieInterceptor)
  async refreshToken(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const refreshToken = req.cookies?.['refresh_token'] || req.body.refreshToken;
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token không được cung cấp');
    }
    try {
      return await this.authService.refreshToken(refreshToken);
    } catch (e) {
      // Server TỪ CHỐI phiên (401) → xoá cookie hỏng, nếu không các request công khai cứ mang cookie hết hạn
      // và bị 401 lặp mãi. Lỗi hạ tầng (503) KHÔNG xoá để người dùng thử lại được.
      if (e instanceof UnauthorizedException) {
        const isProduction = process.env.NODE_ENV === 'production';
        const opts = { httpOnly: true, secure: isProduction, sameSite: (isProduction ? 'none' : 'lax') as 'none' | 'lax', path: '/' };
        res.clearCookie('access_token', opts);
        res.clearCookie('refresh_token', opts);
      }
      throw e;
    }
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async getMe(@CurrentUser() user: any) {
    // hasPassword: false = tài khoản OAuth chưa tạo mật khẩu → UI hiện
    // "Tạo mật khẩu" thay vì "Đổi mật khẩu".
    const hasPassword = await this.authService.hasPassword(user.id);
    const zaloLinked = await this.authService.isZaloLinked(user.id);
    return {
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          emailVerified: user.emailVerified,
          username: user.username,
          profileSlug: user.profileSlug,
          displayName: user.displayName,
          avatar: user.avatar,
          bio: user.bio,
          role: user.role,
          hasPassword,
          zaloLinked,
        },
      },
      timestamp: new Date().toISOString(),
    };
  }

  @Post('change-password')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @CurrentUser() user: any,
    @Body() changePasswordDto: ChangePasswordDto
  ) {
    await this.authService.changePassword(user.id, changePasswordDto);
    return {
      message: 'Đổi mật khẩu thành công',
    };
  }

  // 🔑 Tạo mật khẩu lần đầu cho tài khoản OAuth (password == null)
  @Post('set-password')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async setPassword(@CurrentUser() user: any, @Body() setPasswordDto: SetPasswordDto) {
    await this.authService.setPassword(user.id, setPasswordDto);
    return {
      message: 'Tạo mật khẩu thành công. Từ giờ bạn có thể đăng nhập bằng email + mật khẩu.',
    };
  }

  // 🔑 Quên mật khẩu — gửi email chứa link đặt lại
  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 3, ttl: 60000 } }) // 3 req/phút — chống spam email
  async forgotPassword(@Body() forgotPasswordDto: ForgotPasswordDto) {
    return this.authService.forgotPassword(forgotPasswordDto.email);
  }

  // 🔑 Đặt lại mật khẩu bằng token từ email
  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async resetPassword(@Body() resetPasswordDto: ResetPasswordDto) {
    return this.authService.resetPassword(
      resetPasswordDto.token,
      resetPasswordDto.newPassword,
      resetPasswordDto.confirmNewPassword,
    );
  }

  @Post('update-email')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(CookieInterceptor)
  async updateEmail(
    @CurrentUser() user: any,
    @Body() updateEmailDto: UpdateEmailDto
  ) {
    return this.authService.changeEmail(
      user.id,
      updateEmailDto.email,
      updateEmailDto.currentPassword,
    );
  }

  // 🔥 NEW: Email Verification Endpoints
  @Public()
  @Get('verify-email')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(CookieInterceptor)
  async verifyEmail(@Req() req: Request) {
    const token = req.query.token as string;
    if (!token) {
      throw new BadRequestException('Token là bắt buộc');
    }
    // This will return tokens + user info, CookieInterceptor will set cookies
    return this.authService.verifyEmail(token);
  }

  /** Người đã đăng nhập gửi lại thư xác minh cho chính mình; báo lỗi gửi thư thật (khác endpoint công khai). */
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @Post('resend-verification/me')
  @HttpCode(HttpStatus.OK)
  async resendVerificationMe(@CurrentUser() user: any) {
    await this.authService.resendEmailVerification(user.id);
    return { success: true, message: 'Đã gửi thư xác minh, hãy kiểm tra hộp thư.' };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  async resendVerification(@Body() body: { email: string }) {
    const { email } = body;
    if (!email) {
      throw new BadRequestException('Email là bắt buộc');
    }
    // Always return generic success to prevent email enumeration.
    // The service sends the email only if the account exists and is unverified.
    await this.authService.resendVerificationSafe(email);
    return { success: true, message: 'Nếu email tồn tại và chưa xác thực, email xác thực đã được gửi.' };
  }

  @Public()
  @Post('complete-email')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async completeEmail(
    @Body() body: CompleteEmailDto,
    @Res() res: Response
  ) {
    try {
      const { code, email } = body;
      if (!code || !email) {
        throw new BadRequestException('Code and email are required');
      }

      // Complete email and get tokens
      const tokens = await this.authService.completeEmailWithCode(code, email);

      // 🍎 iOS Safari compatible cookie options
      const cookieOptions = this.createCookieOptions(res.req);

      res.cookie('access_token', tokens.accessToken, {
        ...cookieOptions,
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      });

      res.cookie('refresh_token', tokens.refreshToken, {
        ...cookieOptions,
        maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
      });

      return res.json({
        success: true,
        message: 'Email updated successfully',
      });
    } catch (error) {
      // Giữ nguyên lỗi đã có thông báo rõ (403 đã có email, 409 email đã dùng, ...)
      if (error instanceof HttpException) throw error;
      this.logger?.error?.(`complete-email lỗi: ${(error as any)?.message}`, (error as any)?.stack);
      throw new UnauthorizedException('Failed to complete email');
    }
  }

  // OAuth Routes

  /**
   * Mobile OAuth entry point. Sets a platform cookie that the callback
   * inspects so it can redirect to the app's deep link, then jumps into the
   * normal Google flow. Open this URL in WebBrowser.openAuthSessionAsync from
   * the mobile app.
   */
  @Public()
  @Get('google/mobile')
  async googleMobileInit(@Res() res: Response) {
    this.setOauthPlatformCookie(res, 'mobile');
    return res.redirect('/api/auth/google');
  }

  @Public()
  @Get('facebook/mobile')
  async facebookMobileInit(@Res() res: Response) {
    this.setOauthPlatformCookie(res, 'mobile');
    return res.redirect('/api/auth/facebook');
  }

  @Public()
  @Get('google')
  @UseGuards(AuthGuard('google'))
  async googleAuth() {
    // Guard redirects to Google
  }

  @Public()
  @Get('google/callback')
  @UseGuards(AuthGuard('google'))
  async googleAuthCallback(@Req() req: Request, @Res() res: Response) {
    const isMobile = req.cookies?.oauth_platform === 'mobile';
    if (isMobile) {
      res.clearCookie('oauth_platform', { path: '/' });
    }
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';

    try {
      const result = req.user as any;

      // 🔒 Security: local account conflict — do NOT auto-link
      if (result?.conflict) {
        const email = encodeURIComponent(result.email || '');
        if (isMobile) {
          return res.redirect(this.mobileAppRedirect({ error: result.conflict === 'local_account_exists' ? 'oauth_conflict' : String(result.conflict), email: result.email || '' }));
        }
        return res.redirect(`${frontendUrl}/dang-nhap?error=${result.conflict === 'local_account_exists' ? 'oauth_conflict' : encodeURIComponent(String(result.conflict))}&email=${email}`);
      }

      // Check if needs verification
      if (result.needsVerification) {
        if (isMobile) {
          return res.redirect(this.mobileAppRedirect({
            error: 'verification_required',
            email: result.email ?? '',
          }));
        }
        res.redirect(`${frontendUrl}/auth/registration-success?email=${encodeURIComponent(result.email)}&oauth=true`);
        return;
      }

      const user = result.user || result;
      if (!user || !user.id || !user.email || !user.username || !user.role) {
        throw new UnauthorizedException('Authentication failed');
      }

      // Create one-time code (iOS Safari compatible)
      const code = await this.authService.createOneTimeCode(user.id);

      if (isMobile) {
        return res.redirect(this.mobileAppRedirect({ code }));
      }
      // Redirect to frontend with code (NOT token)
      res.redirect(`${frontendUrl}/auth/callback?code=${code}`);
    } catch (error) {
      this.logger.error('Google OAuth callback error:', error);
      if (isMobile) {
        return res.redirect(this.mobileAppRedirect({ error: 'oauth_failed' }));
      }
      res.redirect(`${frontendUrl}/dang-nhap?error=oauth_failed`);
    }
  }

  @Public()
  @Post('exchange')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(CookieInterceptor)
  async exchange(@Body() body: { code: string }, @Req() req: Request) {
    const { code } = body;
    if (!code) {
      throw new BadRequestException('Code is required');
    }
    const tokens = await this.authService.exchangeCode(code, { ip: req.ip, userAgent: req.headers['user-agent'] });
    // CookieInterceptor handles the web/mobile split via X-Client-Type:
    // - Web: strips accessToken/refreshToken from body, sets HttpOnly cookies.
    // - Mobile: keeps tokens in body, sets no cookies.
    return { ...tokens, message: 'Authentication successful' };
  }

  // ── Zalo (Social API v4, OAuth2 + PKCE) ──
  @Public()
  @Get('zalo/mobile')
  async zaloMobileInit(@Res() res: Response) {
    this.setOauthPlatformCookie(res, 'mobile');
    return res.redirect('/api/auth/zalo');
  }

  /** Người đã đăng nhập bấm "Liên kết Zalo": ghi ý định (JWT ký, 10 phút) rồi vào luồng Zalo. */
  @Get('zalo/link')
  async zaloLinkInit(@CurrentUser() user: any, @Res() res: Response) {
    const token = this.jwtService.sign(
      { sub: user.id, purpose: 'zalo-link' },
      { expiresIn: '10m' },
    );
    res.cookie('zalo_link', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      path: '/',
      maxAge: 10 * 60 * 1000,
    });
    return res.redirect('/api/auth/zalo');
  }

  @Public()
  @Get('zalo')
  async zaloAuth_(@Req() req: Request, @Res() res: Response) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    if (!this.zaloAuth.isConfigured()) {
      return res.redirect(`${frontendUrl}/dang-nhap?error=oauth_failed`);
    }
    const { url, state, verifier } = this.zaloAuth.buildAuthorize();
    const opts = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: (process.env.NODE_ENV === 'production' ? 'none' : 'lax') as 'none' | 'lax',
      path: '/',
      maxAge: 10 * 60 * 1000,
    };
    res.cookie('zalo_state', state, opts);
    res.cookie('zalo_verifier', verifier, opts);
    return res.redirect(url);
  }

  @Public()
  @Get('zalo/callback')
  async zaloCallback(@Req() req: Request, @Res() res: Response) {
    const isMobile = req.cookies?.oauth_platform === 'mobile';
    if (isMobile) res.clearCookie('oauth_platform', { path: '/' });
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const fail = (error: string) =>
      isMobile
        ? res.redirect(this.mobileAppRedirect({ error }))
        : res.redirect(`${frontendUrl}/dang-nhap?error=${error}`);

    const { code, state } = req.query as Record<string, string | undefined>;
    const savedState = req.cookies?.zalo_state;
    const verifier = req.cookies?.zalo_verifier;
    const linkToken = req.cookies?.zalo_link;
    res.clearCookie('zalo_state', { path: '/' });
    res.clearCookie('zalo_verifier', { path: '/' });
    res.clearCookie('zalo_link', { path: '/' });

    if (!code || !state || !savedState || state !== savedState || !verifier) {
      return fail('oauth_failed');
    }

    try {
      const profile = await this.zaloAuth.fetchProfile(code, verifier);

      // Chế độ liên kết: gắn Zalo vào tài khoản đang đăng nhập
      if (linkToken) {
        let linkUserId: string | null = null;
        try {
          const payload: any = this.jwtService.verify(linkToken);
          if (payload?.purpose === 'zalo-link') linkUserId = payload.sub;
        } catch {
          /* token hết hạn/sai → bỏ qua, coi như lỗi bên dưới */
        }
        if (!linkUserId) return res.redirect(`${frontendUrl}/tai-khoan?zalo=error`);
        const r = await this.authService.linkZalo(linkUserId, profile.providerId);
        return res.redirect(`${frontendUrl}/tai-khoan?zalo=${r}`);
      }

      // Đăng nhập: ưu tiên tài khoản đã liên kết Zalo (vd tạo bằng Google)
      const linked = await this.authService.findByZaloId(profile.providerId);
      if (linked) {
        const oneTime = await this.authService.createOneTimeCode(linked.id);
        if (isMobile) return res.redirect(this.mobileAppRedirect({ code: oneTime }));
        return res.redirect(`${frontendUrl}/auth/callback?code=${oneTime}`);
      }

      // Zalo KHÔNG tạo tài khoản mới: phải đăng ký bằng Google/Facebook/email rồi liên kết Zalo ở /tai-khoan
      return fail('zalo_not_linked');
    } catch (error) {
      this.logger.error('Zalo OAuth callback error:', error);
      return fail('oauth_failed');
    }
  }

  @Public()
  @Get('facebook')
  @UseGuards(AuthGuard('facebook'))
  async facebookAuth() {
    // Guard redirects to Facebook
  }

  @Public()
  @Get('facebook/callback')
  @UseGuards(AuthGuard('facebook'))
  async facebookAuthCallback(@Req() req: Request, @Res() res: Response) {
    const isMobile = req.cookies?.oauth_platform === 'mobile';
    if (isMobile) {
      res.clearCookie('oauth_platform', { path: '/' });
    }
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';

    try {
      const result = req.user as any;

      // 🔒 Security: local account conflict — do NOT auto-link
      if (result?.conflict) {
        const email = encodeURIComponent(result.email || '');
        if (isMobile) {
          return res.redirect(this.mobileAppRedirect({ error: result.conflict === 'local_account_exists' ? 'oauth_conflict' : String(result.conflict), email: result.email || '' }));
        }
        return res.redirect(`${frontendUrl}/dang-nhap?error=${result.conflict === 'local_account_exists' ? 'oauth_conflict' : encodeURIComponent(String(result.conflict))}&email=${email}`);
      }

      if (result.needsVerification) {
        if (isMobile) {
          return res.redirect(this.mobileAppRedirect({
            error: 'verification_required',
            email: result.email ?? '',
          }));
        }
        res.redirect(`${frontendUrl}/auth/registration-success?email=${encodeURIComponent(result.email)}&oauth=true`);
        return;
      }

      const user = result.user || result;
      if (!user || !user.id || !user.email || !user.username || !user.role) {
        throw new UnauthorizedException('Authentication failed');
      }

      // Check if user needs to provide email (placeholder email detected)
      const needsEmail = user.email?.includes('@facebook.placeholder');

      // Create one-time code (iOS Safari compatible)
      const code = await this.authService.createOneTimeCode(user.id);

      if (isMobile) {
        // Mobile flow: surface the needsEmail edge case as an error — the app
        // has no complete-email screen yet. User can finish the flow on web.
        if (needsEmail) {
          return res.redirect(this.mobileAppRedirect({ error: 'email_required' }));
        }
        return res.redirect(this.mobileAppRedirect({ code }));
      }

      if (needsEmail) {
        res.redirect(`${frontendUrl}/auth/complete-email?code=${code}&needsEmail=true`);
      } else {
        res.redirect(`${frontendUrl}/auth/callback?code=${code}`);
      }
    } catch (error) {
      this.logger.error('Facebook OAuth callback error:', error);
      if (isMobile) {
        return res.redirect(this.mobileAppRedirect({ error: 'oauth_failed' }));
      }
      res.redirect(`${frontendUrl}/dang-nhap?error=oauth_failed`);
    }
  }
}

