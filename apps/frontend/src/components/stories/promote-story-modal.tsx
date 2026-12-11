'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { useWalletBalance } from '@/lib/api/hooks/use-wallet';
import { storyPromotionsService } from '@/lib/api/story-promotions.service';
import { useToast } from '@/components/ui/toast';
import { Loading } from '@/components/ui/loading';
import { CoinIcon } from '@/components/ui/coin-icon';

interface PromoteStoryModalProps {
    isOpen: boolean;
    onClose: () => void;
    storyId: string;
    storyTitle: string;
}

const PRESET_DAYS = [1, 3, 7, 14, 30];

const fmtDate = (iso: string) =>
    new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * Hộp thoại "Quảng bá truyện": trả yêu để truyện hiện ở mục "Được quảng bá"
 * (trang chủ + bảng tin Nghệ thuật) trong N ngày. Tác giả tự đẩy hoặc độc giả
 * đẩy giúp đều được. Yêu thưởng không dùng được ở đây.
 */
export function PromoteStoryModal({ isOpen, onClose, storyId, storyTitle }: PromoteStoryModalProps) {
    const { isAuthenticated } = useAuth();
    const { showToast } = useToast();
    const queryClient = useQueryClient();
    const { data: wallet } = useWalletBalance(isAuthenticated && isOpen);
    const { data: info, isLoading } = useQuery({
        queryKey: ['story-promotion', storyId],
        queryFn: () => storyPromotionsService.getInfo(storyId),
        enabled: isOpen,
        staleTime: 30 * 1000,
    });

    const [days, setDays] = useState(3);
    const [submitting, setSubmitting] = useState(false);
    const [doneUntil, setDoneUntil] = useState<string | null>(null);

    if (!isOpen) return null;

    const maxDays = info?.maxDays ?? 0;
    const presets = PRESET_DAYS.filter((d) => d <= maxDays);
    const chosen = Math.min(days, Math.max(maxDays, 1));
    const cost = (info?.pricePerDay ?? 0) * chosen;
    // Trừ mềm như mua nội dung: yêu nạp trước, hết thì yêu doanh thu. KHÔNG tính yêu thưởng.
    const balance = (wallet?.purchasedBalance || 0) + (wallet?.earnedBalance || 0);
    const insufficient = isAuthenticated && cost > balance;
    // Hết chỗ chỉ chặn truyện CHƯA chạy; truyện đang chạy vẫn gia hạn được.
    const full = !!info && !info.promotedUntil && info.slotsLeft <= 0;
    const canBuy = !!info && info.enabled && info.eligible && maxDays > 0 && !full && isAuthenticated && !insufficient && !submitting;

    const close = () => {
        setDoneUntil(null);
        onClose();
    };

    const handleBuy = async () => {
        if (!canBuy) return;
        setSubmitting(true);
        try {
            const res = await storyPromotionsService.buy(storyId, chosen);
            setDoneUntil(res.promotion.endsAt);
            queryClient.invalidateQueries({ queryKey: ['wallet', 'balance'] });
            queryClient.invalidateQueries({ queryKey: ['story-promotion', storyId] });
            queryClient.invalidateQueries({ queryKey: ['story-promotions', 'featured'] });
        } catch (error: any) {
            const d = error?.response?.data;
            const msg = Array.isArray(d?.message) ? d.message.join('. ') : d?.message || d?.error || 'Không quảng bá được, thử lại sau';
            showToast(msg, 'error');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={close}>
            <div
                className="bg-surface-container rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-label="Quảng bá truyện"
            >
                <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-4 border-b border-outline-variant">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 shrink-0 rounded-full bg-primary/10 text-primary flex items-center justify-center">
                            <Megaphone size={22} />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-lg font-bold text-on-surface">Quảng bá truyện</h2>
                            <p className="text-sm text-on-surface-variant truncate">{storyTitle}</p>
                        </div>
                    </div>
                    <button
                        onClick={close}
                        className="w-8 h-8 shrink-0 flex items-center justify-center rounded-full hover:bg-surface-container-high text-on-surface-variant"
                        aria-label="Đóng"
                    >
                        <X size={18} />
                    </button>
                </div>

                <div className="px-6 py-5 space-y-5">
                    {doneUntil ? (
                        <div className="flex flex-col items-center text-center py-4">
                            <CheckCircle2 size={48} className="text-green-600 dark:text-green-400 mb-3" />
                            <p className="text-on-surface font-semibold mb-1">Đã quảng bá truyện</p>
                            <p className="text-sm text-on-surface-variant">
                                Truyện hiện ở mục &quot;Được quảng bá&quot; tới {fmtDate(doneUntil)}.
                            </p>
                            <button onClick={close} className="mt-5 px-5 py-2.5 rounded-lg bg-primary text-on-primary font-medium">
                                Xong
                            </button>
                        </div>
                    ) : isLoading || !info ? (
                        <div className="py-8 flex justify-center">
                            <Loading message="Đang tải..." />
                        </div>
                    ) : !info.enabled ? (
                        <p className="text-sm text-on-surface-variant">Tính năng quảng bá truyện hiện đang tắt.</p>
                    ) : !info.eligible ? (
                        <p className="text-sm text-on-surface-variant">
                            Truyện này chưa quảng bá được. Chỉ truyện đã công khai, có chương đã đăng và phù hợp mọi lứa tuổi mới được quảng bá.
                        </p>
                    ) : (
                        <>
                            <p className="text-sm text-on-surface-variant leading-relaxed">
                                Truyện sẽ hiện ở mục <strong className="text-on-surface">Được quảng bá</strong> trên trang chủ và trong bảng tin Nghệ thuật.
                                Tác giả tự quảng bá hoặc độc giả quảng bá giúp truyện mình thích đều được.
                            </p>

                            {info.promotedUntil && (
                                <p className="text-sm rounded-lg px-3 py-2 bg-primary/10 text-on-surface">
                                    Truyện đang được quảng bá tới {fmtDate(info.promotedUntil)}. Mua thêm sẽ nối tiếp sau thời điểm đó.
                                </p>
                            )}

                            {full ? (
                                <p className="text-sm rounded-lg px-3 py-2 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 flex gap-2">
                                    <AlertCircle size={18} className="shrink-0 mt-0.5" />
                                    Mục quảng bá đang đủ chỗ. Bạn quay lại sau khi có truyện hết đợt nhé.
                                </p>
                            ) : maxDays <= 0 ? (
                                <p className="text-sm text-on-surface-variant">Truyện này đã được xếp đủ lịch quảng bá cho thời gian tới.</p>
                            ) : (
                                <>
                                    <div>
                                        <p className="text-sm font-medium text-on-surface mb-2">Số ngày</p>
                                        <div className="flex flex-wrap gap-2">
                                            {presets.map((d) => (
                                                <button
                                                    key={d}
                                                    type="button"
                                                    onClick={() => setDays(d)}
                                                    className={`px-4 py-2 rounded-lg text-sm font-medium border transition-colors ${
                                                        chosen === d
                                                            ? 'bg-primary text-on-primary border-primary'
                                                            : 'bg-surface text-on-surface border-outline-variant hover:bg-surface-container-high'
                                                    }`}
                                                >
                                                    {d} ngày
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="rounded-xl bg-surface-container-high px-4 py-3 space-y-1.5 text-sm">
                                        <div className="flex justify-between text-on-surface-variant">
                                            <span>Giá</span>
                                            <span>{info.pricePerDay.toLocaleString('vi-VN')} yêu / ngày</span>
                                        </div>
                                        <div className="flex justify-between text-on-surface font-semibold">
                                            <span>Tổng</span>
                                            <span className="inline-flex items-center gap-1">
                                                <CoinIcon size={16} /> {cost.toLocaleString('vi-VN')} yêu
                                            </span>
                                        </div>
                                        {isAuthenticated && (
                                            <div className="flex justify-between text-on-surface-variant">
                                                <span>Ví của bạn (không tính yêu thưởng)</span>
                                                <span>{balance.toLocaleString('vi-VN')} yêu</span>
                                            </div>
                                        )}
                                    </div>

                                    {!isAuthenticated ? (
                                        <Link
                                            href="/dang-nhap"
                                            className="block w-full text-center px-5 py-3 rounded-lg bg-primary text-on-primary font-medium"
                                        >
                                            Đăng nhập để quảng bá
                                        </Link>
                                    ) : insufficient ? (
                                        <div className="space-y-3">
                                            <p className="text-sm text-red-600 dark:text-red-400 flex gap-2">
                                                <AlertCircle size={18} className="shrink-0 mt-0.5" />
                                                Ví chưa đủ yêu — thiếu {(cost - balance).toLocaleString('vi-VN')} yêu.
                                            </p>
                                            <Link
                                                href="/cua-hang"
                                                className="block w-full text-center px-5 py-3 rounded-lg bg-primary text-on-primary font-medium"
                                            >
                                                Nạp yêu
                                            </Link>
                                        </div>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={handleBuy}
                                            disabled={!canBuy}
                                            className="w-full px-5 py-3 rounded-lg bg-primary text-on-primary font-medium disabled:opacity-50"
                                        >
                                            {submitting ? 'Đang xử lý…' : `Quảng bá ${chosen} ngày · ${cost.toLocaleString('vi-VN')} yêu`}
                                        </button>
                                    )}
                                    <p className="text-xs text-on-surface-variant">
                                        Yêu đã trả không hoàn lại, kể cả khi truyện bị gỡ hoặc ẩn trong thời gian quảng bá.
                                    </p>
                                </>
                            )}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
