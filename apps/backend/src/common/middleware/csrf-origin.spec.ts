import { csrfOriginGuard } from './csrf-origin';

function run(req: any, allowed = ['https://yeuyeu.net/']) {
  const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  csrfOriginGuard(allowed)({ path: '/x', cookies: {}, headers: {}, ...req }, res, next);
  return next.mock.calls.length ? 'pass' : res.status.mock.calls[0][0];
}

const cookie = { access_token: 't' };

describe('csrfOriginGuard', () => {
  beforeAll(() => jest.spyOn(console, 'warn').mockImplementation(() => undefined));

  it('chặn request ghi có cookie từ trang lạ', () => {
    for (const origin of ['https://evil.example', 'https://yeuyeu.net.evil.example', 'null']) {
      expect(run({ method: 'POST', cookies: cookie, headers: { origin } })).toBe(403);
    }
    expect(run({ method: 'DELETE', cookies: { refresh_token: 't' }, headers: { referer: 'https://evil.example/a' } })).toBe(403);
    expect(run({ method: 'PATCH', cookies: cookie, headers: { 'sec-fetch-site': 'cross-site' } })).toBe(403);
  });

  it('không tính "*" là cho phép', () => {
    expect(run({ method: 'POST', cookies: cookie, headers: { origin: 'https://evil.example' } }, ['*'])).toBe(403);
  });

  it('cho qua web của mình, request đọc và request không cookie', () => {
    expect(run({ method: 'POST', cookies: cookie, headers: { origin: 'https://yeuyeu.net' } })).toBe('pass');
    expect(run({ method: 'POST', cookies: cookie, headers: { referer: 'https://yeuyeu.net/tai-khoan' } })).toBe('pass');
    expect(run({ method: 'GET', cookies: cookie, headers: { origin: 'https://evil.example' } })).toBe('pass');
    expect(run({ method: 'POST', headers: { origin: 'https://evil.example' } })).toBe('pass');
    expect(run({ method: 'POST', cookies: cookie })).toBe('pass'); // client không phải trình duyệt
  });
});
