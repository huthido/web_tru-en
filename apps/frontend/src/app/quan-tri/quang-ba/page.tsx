'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Loader2 } from 'lucide-react';
import { storyPromotionsService, type StoryPromotion } from '@/lib/api/story-promotions.service';
import { useToast } from '@/components/ui/toast';
import { Loading } from '@/components/ui/loading';
import { RefreshButton } from '@/components/admin/refresh-button';

const QUERY_KEY = ['admin', 'story-promotions'];

const errorMessage = (e: any, fallback: string) => {
    const d = e?.response?.data;
    if (Array.isArray(d?.error)) return d.error.join('. ');
    if (Array.isArray(d?.message)) return d.message.join('. ');
    return d?.message || d?.error || fallback;
};

const fmtDate = (s: string) =>
    new Date(s).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

type PromoState = 'running' | 'scheduled' | 'ended';
const promoState = (p: StoryPromotion): PromoState => {
    const now = Date.now();
    if (new Date(p.endsAt).getTime() <= now) return 'ended';
    if (new Date(p.startsAt).getTime() > now) return 'scheduled';
    return 'running';
};
const STATE_LABEL: Record<PromoState, string> = { running: 'Đang chạy', scheduled: 'Chờ tới lượt', ended: 'Đã hết' };
const STATE_CLS: Record<PromoState, string> = {
    running: 'bg-primary/10 text-primary border-primary/30',
    scheduled: 'bg-surface-container-high text-on-surface border-outline-variant',
    ended: 'bg-surface-container-high text-on-surface-variant border-outline-variant',
};

/**
 * Admin: xem các đợt quảng bá truyện, cấp đợt miễn phí, gỡ đợt vi phạm.
 * Bật/tắt tính năng và đặt giá ở Cài đặt → Thưởng & giữ chân.
 */
export default function AdminStoryPromotionsPage() {
    const queryClient = useQueryClient();
    const { showToast } = useToast();
    const { data: promotions, isLoading } = useQuery({
        queryKey: QUERY_KEY,
        queryFn: () => storyPromotionsService.adminList(),
    });

    const [story, setStory] = useState('');
    const [days, setDays] = useState('3');

    const grant = useMutation({
        mutationFn: () => storyPromotionsService.adminGrant(story.trim(), parseInt(days, 10)),
        onSuccess: () => {
            showToast('Đã cấp quảng bá miễn phí', 'success');
            setStory('');
            queryClient.invalidateQueries({ queryKey: QUERY_KEY });
        },
        onError: (e) => showToast(errorMessage(e, 'Không cấp được quảng bá'), 'error'),
    });

    const cancel = useMutation({
        mutationFn: (id: string) => storyPromotionsService.adminCancel(id),
        onSuccess: (res) => {
            showToast(
                res.coinsPaid > 0
                    ? `Đã gỡ. Đợt này người mua đã trả ${res.coinsPaid.toLocaleString('vi-VN')} yêu — nếu cần hoàn, điều chỉnh ví ở mục Ví.`
                    : 'Đã gỡ đợt quảng bá',
                'success',
            );
            queryClient.invalidateQueries({ queryKey: QUERY_KEY });
        },
        onError: (e) => showToast(errorMessage(e, 'Không gỡ được'), 'error'),
    });

    const onCancel = (p: StoryPromotion) => {
        const msg =
            p.coinsPaid > 0
                ? `Gỡ đợt quảng bá "${p.story?.title ?? ''}"? Yêu đã trả (${p.coinsPaid.toLocaleString('vi-VN')}) KHÔNG tự hoàn.`
                : `Gỡ đợt quảng bá "${p.story?.title ?? ''}"?`;
        if (!window.confirm(msg)) return;
        cancel.mutate(p.id);
    };

    const daysNum = parseInt(days, 10);
    const canGrant = story.trim().length > 0 && Number.isInteger(daysNum) && daysNum >= 1 && daysNum <= 30 && !grant.isPending;
    const inputCls =
        'w-full px-3 py-2 border border-outline-variant rounded-lg bg-surface text-on-surface focus:ring-2 focus:ring-primary focus:border-transparent';

    const list = promotions ?? [];
    const running = list.filter((p) => promoState(p) === 'running');
    const paidCoins = list.reduce((sum, p) => sum + p.coinsPaid, 0);

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-bold text-on-surface flex items-center gap-2">
                        <Megaphone className="w-7 h-7" /> Quảng bá truyện
                    </h1>
                    <p className="text-sm text-on-surface-variant mt-1">
                        Truyện đang chạy quảng bá hiện ở mục &quot;Được quảng bá&quot; trên trang chủ và bảng tin Nghệ thuật. Bật/tắt và đặt giá ở{' '}
                        <a href="/quan-tri/cai-dat#rewards" className="text-primary hover:underline">Cài đặt → Thưởng &amp; giữ chân</a>.
                    </p>
                </div>
                <RefreshButton queryKeys={[QUERY_KEY]} />
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <div className="bg-surface-container rounded-lg p-4 border border-outline-variant">
                    <p className="text-xs text-on-surface-variant">Đợt đang chạy</p>
                    <p className="text-2xl font-bold text-on-surface">{running.length}</p>
                </div>
                <div className="bg-surface-container rounded-lg p-4 border border-outline-variant">
                    <p className="text-xs text-on-surface-variant">Yêu đã thu ({list.length} đợt gần nhất)</p>
                    <p className="text-2xl font-bold text-on-surface">{paidCoins.toLocaleString('vi-VN')}</p>
                </div>
            </div>

            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    if (canGrant) grant.mutate();
                }}
                className="bg-surface-container rounded-lg border border-outline-variant p-6 space-y-4"
            >
                <h2 className="text-lg font-semibold text-on-surface">Cấp quảng bá miễn phí</h2>
                <div className="grid grid-cols-1 md:grid-cols-[1fr_140px_auto] gap-4 items-end">
                    <div>
                        <label htmlFor="promo-story" className="block text-xs text-on-surface-variant mb-1">
                            Slug hoặc ID truyện (phần sau /truyen/ trên đường dẫn)
                        </label>
                        <input
                            id="promo-story"
                            value={story}
                            onChange={(e) => setStory(e.target.value)}
                            placeholder="vd: hoa-no-mot-kiep-tram-luan"
                            maxLength={200}
                            className={inputCls}
                        />
                    </div>
                    <div>
                        <label htmlFor="promo-days" className="block text-xs text-on-surface-variant mb-1">Số ngày (1–30)</label>
                        <input
                            id="promo-days"
                            type="number"
                            min={1}
                            max={30}
                            step={1}
                            value={days}
                            onChange={(e) => setDays(e.target.value)}
                            className={inputCls}
                        />
                    </div>
                    <button
                        type="submit"
                        disabled={!canGrant}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-lg bg-primary text-on-primary font-medium disabled:opacity-50"
                    >
                        {grant.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Cấp
                    </button>
                </div>
                <p className="text-xs text-on-surface-variant">
                    Chỉ truyện đã công khai, có chương đã đăng và không 18+. Đợt cấp tay không tính vào giới hạn số truyện chạy cùng lúc.
                </p>
            </form>

            <div className="bg-surface-container rounded-lg border border-outline-variant p-6">
                <h2 className="text-lg font-semibold text-on-surface mb-4">Các đợt gần đây</h2>
                {isLoading ? (
                    <Loading message="Đang tải..." />
                ) : list.length === 0 ? (
                    <p className="text-on-surface-variant">Chưa có đợt quảng bá nào.</p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-surface-container-low">
                                <tr>
                                    <th className="px-3 py-2 text-left">Truyện</th>
                                    <th className="px-3 py-2 text-left">Người mua</th>
                                    <th className="px-3 py-2 text-right">Ngày</th>
                                    <th className="px-3 py-2 text-right">Yêu</th>
                                    <th className="px-3 py-2 text-left">Chạy</th>
                                    <th className="px-3 py-2 text-left">Trạng thái</th>
                                    <th className="px-3 py-2" />
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-outline-variant">
                                {list.map((p) => {
                                    const st = promoState(p);
                                    return (
                                        <tr key={p.id} className="hover:bg-surface-container-high">
                                            <td className="px-3 py-2 font-medium">
                                                {p.story ? (
                                                    <a href={`/truyen/${p.story.slug}`} target="_blank" rel="noopener noreferrer" className="hover:text-primary hover:underline">
                                                        {p.story.title}
                                                    </a>
                                                ) : '(đã xoá)'}
                                            </td>
                                            <td className="px-3 py-2">
                                                {p.source === 'FREE'
                                                    ? <span className="text-on-surface-variant">Tặng / admin cấp</span>
                                                    : p.buyer?.displayName || p.buyer?.username || '(đã xoá)'}
                                            </td>
                                            <td className="px-3 py-2 text-right">{p.days}</td>
                                            <td className="px-3 py-2 text-right">{p.coinsPaid.toLocaleString('vi-VN')}</td>
                                            <td className="px-3 py-2 whitespace-nowrap">{fmtDate(p.startsAt)} → {fmtDate(p.endsAt)}</td>
                                            <td className="px-3 py-2">
                                                <span className={`inline-block px-2 py-0.5 rounded border text-xs ${STATE_CLS[st]}`}>{STATE_LABEL[st]}</span>
                                            </td>
                                            <td className="px-3 py-2 text-right">
                                                {st !== 'ended' && (
                                                    <button
                                                        type="button"
                                                        onClick={() => onCancel(p)}
                                                        disabled={cancel.isPending}
                                                        className="text-error hover:underline disabled:opacity-50"
                                                    >
                                                        Gỡ
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}
