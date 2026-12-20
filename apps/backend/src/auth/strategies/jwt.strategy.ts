import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtPayload } from '../dto/auth-response.dto';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private configService: ConfigService,
    private prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (request: any) => {
          // Extract từ HTTP-only cookie
          return request?.cookies?.['access_token'] || null;
        },
        ExtractJwt.fromAuthHeaderAsBearerToken(), // Fallback: Bearer token
      ]),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_SECRET'),
    });
  }

  async validate(payload: JwtPayload) {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        username: true,
        profileSlug: true,
        displayName: true,
        avatar: true,
        bio: true,
        role: true,
        isActive: true,
        emailVerified: true,
        allowAdultContent: true,
        tokensRevokedAt: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('User không tồn tại hoặc đã bị khóa');
    }

    // Access token cấp trước mốc thu hồi (xem AuthService.revokeUntrustedCredentials) bị từ chối.
    // So theo giây: token cấp cùng giây với mốc vẫn qua (token mới của chủ thật cấp ngay sau thu hồi).
    const { tokensRevokedAt, ...safeUser } = user;
    const iat = (payload as any).iat;
    if (tokensRevokedAt && typeof iat === 'number' && iat < Math.floor(tokensRevokedAt.getTime() / 1000)) {
      throw new UnauthorizedException('Phiên đăng nhập đã bị thu hồi');
    }

    return safeUser;
  }
}

