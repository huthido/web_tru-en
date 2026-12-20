import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from './jwt-auth.guard';

const ctx = (req: any): ExecutionContext =>
  ({
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({ getRequest: () => req }),
  }) as any;

describe('JwtAuthGuard.handleRequest trên route công khai', () => {
  const reflector = { getAllAndOverride: jest.fn().mockReturnValue(true) } as unknown as Reflector;
  const guard = new JwtAuthGuard(reflector);
  const expired = { name: 'TokenExpiredError' };

  it('token hết hạn + có cookie refresh → 401 để client refresh', () => {
    expect(() => guard.handleRequest(null, false, expired, ctx({ cookies: { refresh_token: 'x' }, headers: {} }))).toThrow(
      UnauthorizedException,
    );
  });

  it('token hết hạn + app mobile → 401', () => {
    expect(() => guard.handleRequest(null, false, expired, ctx({ cookies: {}, headers: { 'x-client-type': 'mobile' } }))).toThrow(
      UnauthorizedException,
    );
  });

  it('token hết hạn nhưng không thể refresh → coi là khách', () => {
    expect(guard.handleRequest(null, false, expired, ctx({ cookies: {}, headers: {} }))).toBeUndefined();
  });

  it('token rác (JsonWebTokenError) → khách, không làm hỏng trang công khai', () => {
    expect(
      guard.handleRequest(null, false, { name: 'JsonWebTokenError' }, ctx({ cookies: { refresh_token: 'x' }, headers: {} })),
    ).toBeUndefined();
  });

  it('không có token → khách; token hợp lệ → trả user', () => {
    expect(guard.handleRequest(null, false, { message: 'No auth token' }, ctx({ cookies: {}, headers: {} }))).toBeUndefined();
    const u = { id: 'u1' };
    expect(guard.handleRequest(null, u, null, ctx({ cookies: {}, headers: {} }))).toBe(u);
  });
});
