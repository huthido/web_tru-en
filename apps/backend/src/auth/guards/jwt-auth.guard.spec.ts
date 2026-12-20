import { Controller, Get, Post, INestApplication, Injectable, UnauthorizedException } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule, PassportStrategy } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import * as cookieParser from 'cookie-parser';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Public } from '../decorators/public.decorator';
import { CurrentUser } from '../decorators/current-user.decorator';
import { JwtAuthGuard } from './jwt-auth.guard';

const SECRET = 'test-secret';

// Cùng cách lấy token với JwtStrategy thật (cookie access_token, rồi Bearer), nhưng không cần DB.
@Injectable()
class TestJwtStrategy extends PassportStrategy(Strategy) {
  constructor() {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([(r: any) => r?.cookies?.['access_token'] || null, ExtractJwt.fromAuthHeaderAsBearerToken()]),
      ignoreExpiration: false,
      secretOrKey: SECRET,
    });
  }
  validate(payload: any) {
    if (payload.sub === 'boom') throw new Error('prisma: connection refused'); // lỗi hạ tầng
    if (payload.sub === 'banned') throw new UnauthorizedException('Tài khoản bị khoá'); // server chủ ý từ chối
    return { id: payload.sub };
  }
}

@Controller('pub')
class PubController {
  @Public()
  @Get()
  get(@CurrentUser() user?: any) {
    return { user: user?.id ?? null };
  }
}

@Controller('auth')
class AuthLikeController {
  @Public()
  @Post('refresh')
  refresh() {
    return { ok: true };
  }
  @Public()
  @Post('login')
  login() {
    return { ok: true };
  }
}

describe('JwtAuthGuard trên route công khai (passport thật)', () => {
  let app: INestApplication;
  let base: string;
  let jwt: JwtService;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      imports: [PassportModule, JwtModule.register({ secret: SECRET })],
      controllers: [PubController, AuthLikeController],
      providers: [TestJwtStrategy, { provide: APP_GUARD, useFactory: (r: Reflector) => new JwtAuthGuard(r), inject: [Reflector] }],
    }).compile();
    app = mod.createNestApplication();
    app.use(cookieParser());
    await app.listen(0);
    base = await app.getUrl();
    jwt = mod.get(JwtService);
  });
  afterAll(async () => app.close());

  const expired = () => jwt.sign({ sub: 'u1' }, { expiresIn: -10 });
  const valid = () => jwt.sign({ sub: 'u1' }, { expiresIn: '1h' });
  const call = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) => fetch(base + path, init);

  it('token hết hạn (Bearer) + app mobile → 401 để refresh', async () => {
    const r = await call('/pub', { headers: { Authorization: `Bearer ${expired()}`, 'X-Client-Type': 'mobile' } });
    expect(r.status).toBe(401);
  });

  it('web: cookie access_token hết hạn + có refresh_token → 401', async () => {
    const r = await call('/pub', { headers: { Cookie: `access_token=${expired()}; refresh_token=abc` } });
    expect(r.status).toBe(401);
  });

  it('web: trình duyệt đã bỏ access_token nhưng còn refresh_token → 401', async () => {
    const r = await call('/pub', { headers: { Cookie: 'refresh_token=abc' } });
    expect(r.status).toBe(401);
  });

  it('khách thật (không token, không cookie) → 200 như khách', async () => {
    const r = await call('/pub');
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ user: null });
  });

  it('token rác → vẫn là khách, trang công khai không hỏng', async () => {
    const r = await call('/pub', { headers: { Authorization: 'Bearer rac.rac.rac' } });
    expect(r.status).toBe(200);
  });

  it('token hết hạn nhưng không có khả năng refresh → khách', async () => {
    const r = await call('/pub', { headers: { Authorization: `Bearer ${expired()}` } });
    expect(r.status).toBe(200);
  });

  it('lỗi hạ tầng khi xác thực (DB sập) → 503, không âm thầm thành khách', async () => {
    const t = jwt.sign({ sub: 'boom' }, { expiresIn: '1h' });
    const r = await call('/pub', { headers: { Authorization: `Bearer ${t}` } });
    expect(r.status).toBe(503);
  });

  it('server chủ ý từ chối (tài khoản bị khoá) → vẫn là khách', async () => {
    const t = jwt.sign({ sub: 'banned' }, { expiresIn: '1h' });
    const r = await call('/pub', { headers: { Authorization: `Bearer ${t}` } });
    expect(r.status).toBe(200);
  });

  it('token hợp lệ → có user', async () => {
    const r = await call('/pub', { headers: { Authorization: `Bearer ${valid()}` } });
    expect(await r.json()).toEqual({ user: 'u1' });
  });

  it('/auth/refresh và /auth/login KHÔNG bị chặn dù mang cookie access_token hết hạn', async () => {
    const headers = { Cookie: `access_token=${expired()}; refresh_token=abc` };
    expect((await call('/auth/refresh', { method: 'POST', headers })).status).toBe(201);
    expect((await call('/auth/login', { method: 'POST', headers })).status).toBe(201);
  });
});
