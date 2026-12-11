'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Lock, AlertCircle, Loader2, PlusCircle } from 'lucide-react';
import { saveTopupReturn } from '@/utils/topup-return';
import { useAuth } from '@/lib/api/hooks/use-auth';
import { useWalletBalance } from '@/lib/api/hooks/use-wallet';
import { useBuyChapter } from '@/lib/api/hooks/use-chapters';
import { useBuyStory } from '@/lib/api/hooks/use-stories';
import { CoinIcon } from '@/components/ui/coin-icon';

interface ChapterPaywallProps {
    storySlug: string;
    chapterSlug: string;
    chapterId: string;
    title: string;
    /** Story title — shown when the lock is at story level (VIP). */
    storyTitle?: string;
    price: number;
    /** 'CHAPTER' = buy this chapter (freemium). 'STORY' = buy whole VIP story. */
    lockType: 'CHAPTER' | 'STORY';
    /** Short teaser returned by the backend for a locked chapter. */
    preview?: string;
}

export function ChapterPaywall({
    storySlug,
    chapterSlug,
    chapterId,
    title,
    storyTitle,
    price,
    lockType,
    preview,
}: ChapterPaywallProps) {
    const { isAuthenticated } = useAuth();
    const { data: wallet } = useWalletBalance(isAuthenticated);
    const buyChapter = useBuyChapter(storySlug);
    const buyStory = useBuyStory(storySlug);
    const [error, setError] = useState<string | null>(null);

    const isStory = lockType === 'STORY';
    const pending = isStory ? buyStory.isPending : buyChapter.isPending;
    // SOFT debit: chapter/story purchase consumes purchased first, then earned
    // (see WalletService.debitForContent). The UI gate is the combined total.
    // Mua chương/truyện VIP dùng được cả yêu thưởng (backend trừ yêu thưởng trước).
    const bonus = wallet?.bonusBalance ?? 0;
    const balance = (wallet?.purchasedBalance ?? 0) + (wallet?.earnedBalance ?? 0) + bonus;
    const insufficient = isAuthenticated && balance < price;
    const chapterPath = `/truyen/${storySlug}/chuong/${chapterSlug}`;
    const loginHref = `/dang-nhap?redirect=${encodeURIComponent(chapterPath)}`;

    const unlockLabel = isStory ? 'Mở khóa cả truyện' : 'Mở khóa chương';
    const heading = isStory ? 'Truyện VIP — cần mở khóa' : 'Chương này cần mở khóa';
    const subject = isStory ? (storyTitle || 'truyện này') : title;

    const handleUnlock = async () => {
        setError(null);
        try {
            if (isStory) {
                await buyStory.mutateAsync();
            } else {
                await buyChapter.mutateAsync({ id: chapterId, chapterSlug });
            }
            // On success the relevant queries refetch and this component
            // unmounts, replaced by the full content.
        } catch (e: any) {
            setError(
                e?.response?.data?.message ||
                e?.message ||
                'Không thể mở khóa. Vui lòng thử lại.'
            );
        }
    };

    return (
        <div className="relative">
            {/* Teaser — faded out at the bottom */}
            {preview && (
                <div className="relative max-h-48 overflow-hidden">
                    <p className="text-on-surface-variant leading-relaxed whitespace-pre-wrap">
                        {preview}
                    </p>
                    <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-b from-transparent to-surface-container" />
                </div>
            )}

            {/* Paywall card */}
            <div className="mt-6 rounded-xl border border-amber-200 dark:border-amber-800/50 bg-amber-50 dark:bg-amber-900/20 p-6 md:p-8 text-center">
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-800/40">
                    <Lock className="h-7 w-7 text-amber-600 dark:text-amber-400" />
                </div>

                <h3 className="text-lg md:text-xl font-bold text-on-surface mb-2">
                    {heading}
                </h3>
                <p className="text-sm text-on-surface-variant mb-5">
                    Mở khóa <span className="font-semibold text-on-surface">“{subject}”</span>{' '}
                    {isStory
                        ? 'để đọc toàn bộ chương và ủng hộ tác giả.'
                        : 'để đọc toàn bộ nội dung và ủng hộ tác giả.'}
                </p>

                <div className="inline-flex items-center gap-2 rounded-full bg-surface-container-lowest px-4 py-2 mb-5 shadow-sm">
                    <CoinIcon className="h-5 w-5" />
                    <span className="font-bold text-on-surface">
                        {price.toLocaleString('vi-VN')} yêu
                    </span>
                </div>

                {!isAuthenticated ? (
                    <div>
                        <Link
                            href={loginHref}
                            className="inline-flex items-center justify-center px-6 py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg font-medium transition-colors"
                        >
                            Đăng nhập để mở khóa
                        </Link>
                        <p className="mt-3 text-xs text-on-surface-variant">
                            Bạn cần đăng nhập và có đủ yêu để mở khóa.
                        </p>
                    </div>
                ) : (
                    <div>
                        <p className="text-sm text-on-surface-variant mb-3">
                            Số dư của bạn:{' '}
                            <span className="font-semibold text-on-surface">
                                {balance.toLocaleString('vi-VN')} yêu
                            </span>
                            {bonus > 0 && (
                                <span className="block text-xs mt-0.5">
                                    (gồm {bonus.toLocaleString('vi-VN')} yêu thưởng — được trừ trước)
                                </span>
                            )}
                        </p>

                        {insufficient && (
                            <div className="flex items-center justify-center gap-2 text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded-lg px-4 py-3 border border-red-200 dark:border-red-800 mb-4">
                                <AlertCircle size={18} />
                                <span className="text-sm font-medium">
                                    Số dư không đủ. Bạn cần thêm{' '}
                                    {(price - balance).toLocaleString('vi-VN')} yêu.
                                </span>
                            </div>
                        )}

                        {error && (
                            <div className="flex items-center justify-center gap-2 text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded-lg px-4 py-3 border border-red-200 dark:border-red-800 mb-4">
                                <AlertCircle size={18} />
                                <span className="text-sm font-medium">{error}</span>
                            </div>
                        )}

                        {insufficient ? (
                            <div>
                                <Link
                                    href="/cua-hang"
                                    onClick={() => saveTopupReturn(chapterPath)}
                                    className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg font-medium transition-colors"
                                >
                                    <PlusCircle size={18} />
                                    Nạp yêu để mở khóa
                                </Link>
                                <p className="mt-3 text-xs text-on-surface-variant">
                                    Nạp xong bạn có thể quay lại đúng chương này để đọc tiếp.
                                </p>
                            </div>
                        ) : (
                        <button
                            onClick={handleUnlock}
                            disabled={pending}
                            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {pending ? (
                                <>
                                    <Loader2 size={18} className="animate-spin" />
                                    Đang mở khóa...
                                </>
                            ) : (
                                <>
                                    <Lock size={18} />
                                    {unlockLabel} {price.toLocaleString('vi-VN')} yêu
                                </>
                            )}
                        </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
