'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ProtectedRoute } from '@/components/layouts/protected-route';
import { Header } from '@/components/layouts/header';
import { Sidebar } from '@/components/layouts/sidebar';
import { Bug, CheckCircle2, ChevronDown, Loader2, MessageCircle } from 'lucide-react';
import { FeedbackThread } from '@/components/feedback/feedback-thread';
import {
  bugReportsService,
  type BugReport,
  type BugSeverity,
} from '@/lib/api/bug-reports.service';

const SEVERITY_OPTIONS: { value: BugSeverity; label: string }[] = [
  { value: 'LOW', label: 'Nhẹ — không ảnh hưởng sử dụng' },
  { value: 'MEDIUM', label: 'Vừa — gây bất tiện' },
  { value: 'HIGH', label: 'Nặng — không dùng được tính năng' },
  { value: 'CRITICAL', label: 'Nghiêm trọng — mất dữ liệu / sập app' },
];

const STATUS_LABEL: Record<BugReport['status'], { text: string; cls: string }> = {
  OPEN: { text: 'Mới', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
  IN_PROGRESS: { text: 'Đang xử lý', cls: 'bg-blue-500/15 text-blue-600 dark:text-blue-400' },
  RESOLVED: { text: 'Đã sửa', cls: 'bg-green-500/15 text-green-600 dark:text-green-400' },
  CLOSED: { text: 'Đã đóng', cls: 'bg-surface-variant text-on-surface-variant' },
};

function BugReportContent() {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState<BugSeverity>('MEDIUM');
  const [pageUrl, setPageUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [myReports, setMyReports] = useState<BugReport[]>([]);
  // Góp ý đang mở xem cuộc trao đổi. Bấm thông báo "YÊU đã trả lời" → /bao-loi?id=…
  const [openId, setOpenId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const searchParams = useSearchParams();
  const linkedId = searchParams.get('id');
  // Mã tin trả lời trong thông báo — đổi theo từng thông báo, kể cả cùng một góp ý.
  const linkedMsg = searchParams.get('m');

  // Lỗi tải thì GIỮ danh sách cũ + báo lỗi kèm nút thử lại (đây là nơi duy nhất đọc trả lời).
  const loadMine = useCallback(() => {
    bugReportsService
      .listMine()
      .then((list) => {
        setMyReports(list);
        setLoadError(false);
      })
      .catch((e) => {
        console.error('Không tải được góp ý đã gửi', e);
        setLoadError(true);
      });
  }, []);

  // Chạy lại mỗi khi bấm thông báo dẫn tới ?id= khác — kể cả khi đang đứng ở /bao-loi
  // (cùng route nên trang không mount lại).
  const scrolledRef = useRef(false);
  useEffect(() => {
    loadMine();
    if (linkedId) {
      setOpenId(linkedId);
      scrolledRef.current = false;
    }
  }, [linkedId, linkedMsg, loadMine]);

  // Cuộn tới góp ý được mở từ thông báo — một lần, khi danh sách đã có.
  useEffect(() => {
    if (scrolledRef.current || !linkedId || openId !== linkedId || myReports.length === 0) return;
    scrolledRef.current = true;
    document.getElementById(`report-${openId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [linkedId, linkedMsg, openId, myReports.length]);

  const sendReply = async (id: string, content: string) => {
    const msg = await bugReportsService.reply(id, content);
    setMyReports((list) =>
      list.map((r) =>
        r.id === id ? { ...r, status: 'OPEN', messages: [...(r.messages ?? []), msg] } : r,
      ),
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (title.trim().length < 5) {
      setErrorMsg('Tiêu đề cần ít nhất 5 ký tự.');
      return;
    }
    if (description.trim().length < 10) {
      setErrorMsg('Mô tả cần ít nhất 10 ký tự — hãy ghi rõ các bước tái hiện lỗi.');
      return;
    }
    setSubmitting(true);
    try {
      await bugReportsService.create({
        title: title.trim(),
        description: description.trim(),
        severity,
        pageUrl: pageUrl.trim() || undefined,
        deviceInfo: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 500) : undefined,
      });
      setSubmitted(true);
      setTitle('');
      setDescription('');
      setSeverity('MEDIUM');
      setPageUrl('');
      loadMine();
    } catch {
      setErrorMsg('Gửi báo lỗi thất bại, vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls =
    'w-full rounded-lg bg-surface-container border border-outline-variant/60 px-3 py-2.5 text-sm text-on-surface placeholder-on-surface-variant/60 outline-none focus:border-primary transition-colors';

  return (
    <div className="min-h-screen bg-surface transition-colors duration-300">
      <Sidebar />
      <div className="md:ml-60 pb-16 md:pb-0">
        <Header />
        <main className="pt-4 md:pt-8 pb-12 min-h-[calc(100vh-60px)] px-4 md:px-6 lg:px-8">
          <div className="max-w-2xl mx-auto">
            {/* Page Header */}
            <div className="mb-6 md:mb-8">
              <div className="flex items-center gap-3 mb-2">
                <div className="w-10 h-10 md:w-12 md:h-12 rounded-full bg-red-500 dark:bg-red-600 flex items-center justify-center">
                  <Bug size={24} className="text-white" />
                </div>
                <h1 className="text-2xl md:text-3xl font-bold text-on-surface">Báo lỗi</h1>
              </div>
              <p className="text-sm md:text-base text-on-surface-variant ml-[52px] md:ml-[60px]">
                Gặp lỗi khi dùng YÊU? Mô tả càng chi tiết, đội ngũ sửa càng nhanh.
              </p>
            </div>

            {submitted && (
              <div className="mb-6 flex items-center gap-3 rounded-xl bg-green-500/10 border border-green-500/30 px-4 py-3">
                <CheckCircle2 size={20} className="text-green-600 dark:text-green-400 flex-shrink-0" />
                <p className="text-sm text-on-surface">
                  Đã gửi báo lỗi — cảm ơn bạn! Theo dõi trạng thái xử lý ở danh sách bên dưới.
                </p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4 bg-surface-container rounded-2xl border border-outline-variant/40 p-4 md:p-6">
              <div>
                <label htmlFor="bug-title" className="block text-sm font-semibold text-on-surface mb-1.5">
                  Tiêu đề <span className="text-red-500">*</span>
                </label>
                <input
                  id="bug-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={200}
                  placeholder="VD: Không lưu được tiến độ đọc khi chuyển chương"
                  className={inputCls}
                />
              </div>

              <div>
                <label htmlFor="bug-desc" className="block text-sm font-semibold text-on-surface mb-1.5">
                  Mô tả chi tiết <span className="text-red-500">*</span>
                </label>
                <textarea
                  id="bug-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={5000}
                  rows={6}
                  placeholder={'Các bước tái hiện lỗi:\n1. Mở trang...\n2. Nhấn vào...\n3. Lỗi xảy ra: ...'}
                  className={inputCls}
                />
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="bug-severity" className="block text-sm font-semibold text-on-surface mb-1.5">
                    Mức độ
                  </label>
                  <select
                    id="bug-severity"
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as BugSeverity)}
                    className={inputCls}
                  >
                    {SEVERITY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="bug-url" className="block text-sm font-semibold text-on-surface mb-1.5">
                    Trang gặp lỗi (tuỳ chọn)
                  </label>
                  <input
                    id="bug-url"
                    type="text"
                    value={pageUrl}
                    onChange={(e) => setPageUrl(e.target.value)}
                    maxLength={500}
                    placeholder="VD: /truyen/ten-truyen"
                    className={inputCls}
                  />
                </div>
              </div>

              {errorMsg && <p className="text-sm text-red-500">{errorMsg}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="w-full md:w-auto flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-primary text-on-primary text-sm font-semibold hover:opacity-90 active:scale-[0.98] transition-all disabled:opacity-50"
              >
                {submitting && <Loader2 size={16} className="animate-spin" />}
                {submitting ? 'Đang gửi...' : 'Gửi báo lỗi'}
              </button>
            </form>

            {loadError && (
              <div className="mt-8 flex items-center justify-between gap-3 rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3">
                <p className="text-sm text-on-surface">Không tải được góp ý & báo lỗi đã gửi.</p>
                <button
                  type="button"
                  onClick={loadMine}
                  className="flex-shrink-0 px-3 py-1.5 rounded-lg bg-primary text-on-primary text-sm font-semibold"
                >
                  Thử lại
                </button>
              </div>
            )}

            {/* Góp ý / báo lỗi đã gửi + trao đổi với đội ngũ */}
            {myReports.length > 0 && (
              <section className="mt-8">
                <h2 className="text-lg font-bold text-on-surface mb-3">Góp ý & báo lỗi đã gửi</h2>
                <ul className="space-y-2">
                  {myReports.map((r) => {
                    const badge = STATUS_LABEL[r.status] ?? STATUS_LABEL.OPEN;
                    const msgs = r.messages ?? [];
                    const adminReplies = msgs.filter((m) => m.fromAdmin).length;
                    const open = openId === r.id;
                    return (
                      <li
                        key={r.id}
                        id={`report-${r.id}`}
                        className="rounded-xl bg-surface-container border border-outline-variant/40 scroll-mt-20"
                      >
                        <button
                          type="button"
                          onClick={() => setOpenId(open ? null : r.id)}
                          className="w-full flex items-center gap-3 px-4 py-3 text-left"
                          aria-expanded={open}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-on-surface truncate">{r.title}</p>
                            <p className="text-xs text-on-surface-variant flex items-center gap-2">
                              {new Date(r.createdAt).toLocaleDateString('vi-VN')}
                              {adminReplies > 0 && (
                                <span className="inline-flex items-center gap-1 text-primary font-medium">
                                  <MessageCircle size={12} /> {adminReplies} trả lời
                                </span>
                              )}
                            </p>
                          </div>
                          <span className={`flex-shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold ${badge.cls}`}>
                            {badge.text}
                          </span>
                          <ChevronDown
                            size={16}
                            className={`flex-shrink-0 text-on-surface-variant transition-transform ${open ? 'rotate-180' : ''}`}
                          />
                        </button>
                        {open && (
                          <div className="px-4 pb-4">
                            <FeedbackThread
                              description={r.description}
                              messages={msgs}
                              viewerIsAdmin={false}
                              placeholder="Nhắn thêm cho đội ngũ YÊU…"
                              onSend={(content) => sendReply(r.id, content)}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

export default function BugReportPage() {
  return (
    <ProtectedRoute>
      {/* useSearchParams cần Suspense trong App Router */}
      <Suspense fallback={null}>
        <BugReportContent />
      </Suspense>
    </ProtectedRoute>
  );
}
