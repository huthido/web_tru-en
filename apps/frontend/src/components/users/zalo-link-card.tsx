'use client';

import { useEffect, useState } from 'react';

const MESSAGES: Record<string, { ok: boolean; text: string }> = {
  linked: { ok: true, text: 'Đã liên kết Zalo. Từ giờ đăng nhập bằng Zalo sẽ vào đúng tài khoản này.' },
  conflict: { ok: false, text: 'Tài khoản Zalo này đã gắn với một tài khoản YÊU khác nên không thể liên kết.' },
  error: { ok: false, text: 'Liên kết Zalo thất bại hoặc đã hết hạn, hãy thử lại.' },
};

export function ZaloLinkCard({ linked }: { linked: boolean }) {
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    const z = new URLSearchParams(window.location.search).get('zalo');
    if (z && MESSAGES[z]) setResult(z);
  }, []);

  const isLinked = linked || result === 'linked';
  const apiUrl =
    process.env.NODE_ENV === 'development'
      ? process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'
      : '';

  return (
    <div className="bg-surface-container rounded-2xl shadow-lg p-6 md:p-8">
      <h2 className="text-xl md:text-2xl font-bold text-on-surface mb-2">Liên kết Zalo</h2>
      <p className="text-sm text-on-surface-variant mb-4">
        Gắn tài khoản Zalo để đăng nhập bằng Google/email hoặc Zalo đều vào cùng một tài khoản.
      </p>
      {result && (
        <p className={`text-sm mb-4 ${MESSAGES[result].ok ? 'text-green-600' : 'text-red-600'}`}>
          {MESSAGES[result].text}
        </p>
      )}
      {isLinked ? (
        <span className="text-sm font-medium text-on-surface">✓ Đã liên kết Zalo</span>
      ) : (
        <button
          type="button"
          onClick={() => {
            window.location.href = `${apiUrl}/api/auth/zalo/link`;
          }}
          className="px-5 py-2.5 rounded-lg bg-[#0068FF] text-white font-medium hover:opacity-90"
        >
          Liên kết Zalo
        </button>
      )}
    </div>
  );
}
