import type { Metadata } from 'next';
import { Suspense } from 'react';
import { UnsubscribeClient } from './unsubscribe-client';

export const metadata: Metadata = {
  title: 'Huỷ nhận email cập nhật',
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <Suspense fallback={null}>
      <UnsubscribeClient />
    </Suspense>
  );
}
