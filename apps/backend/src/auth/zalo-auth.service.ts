import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';

/**
 * Đăng nhập bằng Zalo (Social API v4, OAuth2 + PKCE).
 * Zalo KHÔNG trả email → dùng email giả `zalo_<id>@zalo.placeholder`
 * (giống Apple private relay); user cập nhật email thật sau ở trang tài khoản.
 */
@Injectable()
export class ZaloAuthService {
  private readonly logger = new Logger(ZaloAuthService.name);

  constructor(private config: ConfigService) {}

  private get appId() {
    return this.config.get<string>('ZALO_APP_ID') || '';
  }
  private get appSecret() {
    return this.config.get<string>('ZALO_APP_SECRET') || '';
  }
  private get callbackUrl() {
    const explicit = this.config.get<string>('ZALO_CALLBACK_URL');
    if (explicit) return explicit;
    // Cùng tên miền với web (Next proxy /api) để cookie state/PKCE quay về đúng nơi
    const frontend = this.config.get<string>('FRONTEND_URL');
    return frontend && !frontend.includes('localhost')
      ? `${frontend.replace(/\/+$/, '')}/api/auth/zalo/callback`
      : 'http://localhost:3009/api/auth/zalo/callback';
  }

  isConfigured() {
    return !!this.appId && !!this.appSecret;
  }

  /** Tạo state + PKCE và URL cấp quyền. */
  buildAuthorize() {
    const state = randomBytes(16).toString('hex');
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const qs = new URLSearchParams({
      app_id: this.appId,
      redirect_uri: this.callbackUrl,
      code_challenge: challenge,
      state,
    });
    return {
      state,
      verifier,
      url: `https://oauth.zaloapp.com/v4/permission?${qs.toString()}`,
    };
  }

  /** Đổi code lấy access token rồi lấy hồ sơ người dùng. */
  async fetchProfile(code: string, verifier: string) {
    const body = new URLSearchParams({
      code,
      app_id: this.appId,
      grant_type: 'authorization_code',
      code_verifier: verifier,
    });
    const tokenRes = await fetch('https://oauth.zaloapp.com/v4/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        secret_key: this.appSecret,
      },
      body,
    });
    const token: any = await tokenRes.json().catch(() => ({}));
    if (!token?.access_token) {
      this.logger.error(`Zalo token error: ${JSON.stringify({ ...token, access_token: undefined })}`);
      throw new UnauthorizedException('Không lấy được access token từ Zalo');
    }

    const meRes = await fetch(
      'https://graph.zalo.me/v2.0/me?fields=id,name,picture',
      { headers: { access_token: token.access_token } },
    );
    const me: any = await meRes.json().catch(() => ({}));
    if (!me?.id) {
      this.logger.error(`Zalo profile error: ${JSON.stringify(me)}`);
      throw new UnauthorizedException('Không lấy được hồ sơ từ Zalo');
    }

    return {
      provider: 'zalo',
      providerId: String(me.id),
      email: `zalo_${me.id}@zalo.placeholder`,
      displayName: me.name || `Zalo ${me.id}`,
      avatar: me.picture?.data?.url as string | undefined,
    };
  }
}
