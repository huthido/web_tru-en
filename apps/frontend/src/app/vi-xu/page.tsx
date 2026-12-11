'use client';

import Link from 'next/link';
import { Header } from '@/components/layouts/header';
import { Sidebar } from '@/components/layouts/sidebar';
import { ProtectedRoute } from '@/components/layouts/protected-route';
import { useWalletBalance, useTransactionHistory } from '@/lib/api/hooks/use-wallet';
import { TransactionRow } from '@/components/wallet/transaction-row';
import { ShoppingCart, ArrowUpCircle, History, Loader2, Wallet } from 'lucide-react';
import { CoinIcon } from '@/components/ui/coin-icon';

export default function WalletPage() {
    const { data: wallet, isLoading: balanceLoading } = useWalletBalance();
    const { data: history, isLoading: historyLoading } = useTransactionHistory({ limit: 10 });

    const purchased = wallet?.purchasedBalance ?? 0;
    const earned = wallet?.earnedBalance ?? 0;
    const bonus = wallet?.bonusBalance ?? 0;
    const total = purchased + earned;

    return (
        <ProtectedRoute>
            <div className="min-h-screen bg-surface transition-colors duration-300">
                <Sidebar />
                <div className="md:ml-60 pb-16 md:pb-0">
                    <Header />
                    <main className="pt-4 md:pt-8 pb-12 min-h-[calc(100vh-60px)] px-4 md:px-6 lg:px-8">
                        <div className="max-w-4xl mx-auto space-y-6">
                            {/* Header */}
                            <div className="bg-surface-container rounded-lg p-6 md:p-8 shadow-sm border border-outline-variant">
                                <h1 className="text-2xl md:text-3xl font-bold text-on-surface mb-1 flex items-center gap-2">
                                    <Wallet className="w-7 h-7 text-primary" /> Ví yêu
                                </h1>
                                <p className="text-on-surface-variant text-sm">
                                    Quản lý yêu, theo dõi nạp/rút và lịch sử giao dịch.
                                </p>
                            </div>

                            {/* Balance card */}
                            <div className="bg-surface-container rounded-lg p-6 shadow-sm border border-outline-variant">
                                {balanceLoading ? (
                                    <div className="flex items-center gap-2 text-on-surface-variant">
                                        <Loader2 className="w-4 h-4 animate-spin" /> Đang tải số dư...
                                    </div>
                                ) : (
                                    <>
                                        <div className="flex items-center gap-3 mb-4">
                                            <span className="w-12 h-12 rounded-full bg-primary-container flex items-center justify-center">
                                                <CoinIcon className="w-6 h-6" />
                                            </span>
                                            <div>
                                                <p className="text-xs text-on-surface-variant">Tổng số dư</p>
                                                <p className="text-3xl font-extrabold text-on-surface">
                                                    {total.toLocaleString('vi-VN')}{' '}
                                                    <span className="text-base font-semibold text-on-surface-variant">yêu</span>
                                                </p>
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-2 gap-3 text-sm">
                                            <div className="rounded-lg bg-surface-container-high p-3">
                                                <p className="text-xs text-on-surface-variant mb-1">Yêu đã nạp</p>
                                                <p className="font-semibold text-on-surface">
                                                    {purchased.toLocaleString('vi-VN')}
                                                </p>
                                                <p className="text-[11px] text-on-surface-variant/70 mt-0.5">
                                                    Dùng mua nội dung, không rút được
                                                </p>
                                            </div>
                                            <div className="rounded-lg bg-surface-container-high p-3">
                                                <p className="text-xs text-on-surface-variant mb-1">Yêu kiếm được</p>
                                                <p className="font-semibold text-on-surface">
                                                    {earned.toLocaleString('vi-VN')}
                                                </p>
                                                <p className="text-[11px] text-on-surface-variant/70 mt-0.5">
                                                    Rút về tiền VND được
                                                </p>
                                            </div>
                                        </div>
                                        <Link
                                            href="/nhiem-vu"
                                            className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-primary-container/60 p-3 text-sm hover:bg-primary-container transition-colors"
                                        >
                                            <span>
                                                <span className="block text-xs text-on-primary-container/80">Yêu thưởng</span>
                                                <span className="block font-semibold text-on-primary-container">{bonus.toLocaleString('vi-VN')}</span>
                                                <span className="block text-[11px] text-on-primary-container/70 mt-0.5">
                                                    Chỉ dùng mở khoá chương / truyện VIP — không chuyển, không rút
                                                </span>
                                            </span>
                                            <span className="text-xs font-semibold text-primary whitespace-nowrap">Kiếm thêm →</span>
                                        </Link>
                                        {wallet?.isLocked && (
                                            <p className="mt-3 text-sm text-rose-600 dark:text-rose-400 font-medium">
                                                ⚠️ Ví đang bị khoá — không thể chi tiêu, rút hoặc chuyển yêu.
                                            </p>
                                        )}
                                    </>
                                )}
                            </div>

                            {/* Quick actions */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <Link
                                    href="/cua-hang"
                                    className="flex items-center gap-3 p-4 bg-surface-container rounded-lg shadow-sm border border-outline-variant hover:bg-surface-container-high transition-colors"
                                >
                                    <span className="w-10 h-10 rounded-full bg-primary-container flex items-center justify-center">
                                        <ShoppingCart className="w-5 h-5 text-on-primary-container" />
                                    </span>
                                    <div>
                                        <p className="font-medium text-on-surface">Nạp yêu</p>
                                        <p className="text-xs text-on-surface-variant">Mua gói yêu qua VNPay</p>
                                    </div>
                                </Link>
                                <Link
                                    href="/tac-gia/rut-xu"
                                    className="flex items-center gap-3 p-4 bg-surface-container rounded-lg shadow-sm border border-outline-variant hover:bg-surface-container-high transition-colors"
                                >
                                    <span className="w-10 h-10 rounded-full bg-surface-container-high flex items-center justify-center">
                                        <ArrowUpCircle className="w-5 h-5 text-orange-600 dark:text-orange-400" />
                                    </span>
                                    <div>
                                        <p className="font-medium text-on-surface">Rút yêu</p>
                                        <p className="text-xs text-on-surface-variant">Chuyển sang tiền VND</p>
                                    </div>
                                </Link>
                                <Link
                                    href="/vi-xu/giao-dich"
                                    className="flex items-center gap-3 p-4 bg-surface-container rounded-lg shadow-sm border border-outline-variant hover:bg-surface-container-high transition-colors"
                                >
                                    <span className="w-10 h-10 rounded-full bg-surface-container-high flex items-center justify-center">
                                        <History className="w-5 h-5 text-sky-600 dark:text-sky-400" />
                                    </span>
                                    <div>
                                        <p className="font-medium text-on-surface">Lịch sử</p>
                                        <p className="text-xs text-on-surface-variant">Xem tất cả giao dịch</p>
                                    </div>
                                </Link>
                            </div>

                            {/* Recent transactions widget */}
                            <div className="bg-surface-container rounded-lg p-4 md:p-6 shadow-sm border border-outline-variant">
                                <div className="flex items-center justify-between mb-2">
                                    <h2 className="text-lg font-bold text-on-surface">Giao dịch gần đây</h2>
                                    <Link
                                        href="/vi-xu/giao-dich"
                                        className="text-sm text-primary hover:underline"
                                    >
                                        Xem tất cả →
                                    </Link>
                                </div>
                                {historyLoading ? (
                                    <div className="flex items-center gap-2 py-6 text-on-surface-variant">
                                        <Loader2 className="w-4 h-4 animate-spin" /> Đang tải...
                                    </div>
                                ) : !history || history.items.length === 0 ? (
                                    <p className="py-6 text-center text-sm text-on-surface-variant">
                                        Chưa có giao dịch nào.
                                    </p>
                                ) : (
                                    <div>
                                        {history.items.map((tx) => (
                                            <TransactionRow key={tx.id} tx={tx} />
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </main>
                </div>
            </div>
        </ProtectedRoute>
    );
}
