import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtPayload } from '../dto/auth-response.dto';
import { RedisService } from '../../redis/redis.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private configService: ConfigService,
    private prisma: PrismaService,
    private redis: RedisService,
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
    // Token cấp trước mốc thu hồi (xem AuthService.revokeUntrustedCredentials) không còn hiệu lực.
    // Giới hạn 300ms: Redis chậm/mất kết nối không được làm treo mọi request (fail-open).
    const revokedRaw = await Promise.race([
      this.redis.get(`auth:revoked:${payload.sub}`),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 300)),
    ]);
    const revokedAt = Number(revokedRaw);
    const iat = (payload as any).iat;
    if (revokedAt && typeof iat === 'number' && iat < revokedAt) {
      throw new UnauthorizedException('Phiên đăng nhập đã bị thu hồi');
    }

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
        allowAdultContent: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('User không tồn tại hoặc đã bị khóa');
    }

    return user;
  }
}

