'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loading } from '@/components/ui/loading';
import { RefreshButton } from '@/components/admin/refresh-button';
import { FeedbackThread } from '@/components/feedback/feedback-thread';
import { useToastContext } from '@/components/providers/toast-provider';
import {
  AdminBugReport,
  BUG_SEVERITY_LABELS,
  BUG_STATUS_LABELS,
  BugReportStatus,
  BugSeverity,
  adminBugReportsService,
} from '@/lib/api/bug-reports.service';

const SEVERITY_BADGE: Record<BugSeverity, string> = {
  LOW: 'bg-surface-variant text-on-surface-variant',
  MEDIUM: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',
  HIGH: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  CRITICAL: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
};

const PLATFORM_LABELS: Record<string, string> = {
  WEB: 'Web',
  ANDROID: 'Android',
  IOS: 'iOS',
  OTHER: 'Khác',
};

/**
 * Hộp thư Góp ý & Báo lỗi — mọi góp ý, phản ánh, báo lỗi và báo cáo an toàn
 * trẻ em người dùng gửi từ web (/bao-loi) hoặc từ màn "Góp ý & Báo cáo" trong
 * app. Báo cáo an toàn trẻ em luôn ở mức Nghiêm trọng.
 */
export default function AdminFeedbackPage() {
  const [page, setPage] = useState(1);
  // Mặc định chỉ hiện việc chưa đụng tới.
  const [status, setStatus] = useState<BugReportStatus | ''>('OPEN');
  const [severity, setSeverity] = useState<BugSeverity | ''>('');
  const { showToast } = useToastContext();
  const qc = useQueryClient();

  const params = { page, limit: 20, status, severity };
  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['admin', 'bug-reports', params],
    queryFn: () => adminBugReportsService.list(params),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, status: next }: { id: string; status: BugReportStatus }) =>
      adminBugReportsService.update(id, { status: next }),
    onSuccess: () => {
      showToast('Đã cập nhật trạng thái', 'success');
      qc.invalidateQueries({ queryKey: ['admin', 'bug-reports'] });
    },
    onError: (e: any) => {
      const raw = e?.response?.data?.error ?? e?.response?.data?.message;
      showToast(typeof raw === 'string' ? raw : 'Không cập nhật được. Thử lại nhé.', 'error');
    },
  });

  // Phản hồi đang mở khung trả lời.
  const [replyOpen, setReplyOpen] = useState<string | null>(null);

  const sendReply = async (id: string, content: string) => {
    const res = await adminBugReportsService.reply(id, content);
    if (res?.notifyError === 'NO_REPORTER') {
      showToast('Đã lưu trả lời — người gửi là khách ẩn danh hoặc đã xoá tài khoản nên không có ai nhận thông báo', 'warning');
    } else if (res?.notifyError === 'SEND_FAILED') {
      // Đừng gửi lại — sẽ ra tin trùng; xem log backend.
      showToast('Đã lưu trả lời nhưng gửi thông báo bị lỗi — xem log backend, đừng gửi lại', 'warning');
    } else {
      showToast('Đã trả lời — người gửi đã nhận thông báo', 'success');
    }
    await qc.invalidateQueries({ queryKey: ['admin', 'bug-reports'] });
  };

  const reports: AdminBugReport[] = data?.data ?? [];
  const meta = data?.meta;

  return (
    <div className="p-6 space-y-6">
      <div className="flex justify-between items-center gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold">Góp ý & Báo lỗi</h1>
          <p className="text-sm text-on-surface-variant mt-1">
            Góp ý, phản ánh, báo lỗi và báo cáo an toàn trẻ em người dùng gửi từ web và ứng dụng.
            Lọc mức “Nghiêm trọng” để xem báo cáo an toàn trẻ em trước.
          </p>
        </div>
        <RefreshButton onRefresh={refetch} />
      </div>

      <div className="bg-surface-container p-4 rounded-lg shadow">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium mb-1">Trạng thái</label>
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as BugReportStatus | '');
                setPage(1);
              }}
              className="w-full px-3 py-2 border rounded-lg bg-surface text-on-surface"
            >
              <option value="">Tất cả</option>
              {Object.entries(BUG_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Mức độ</label>
            <select
              value={severity}
              onChange={(e) => {
                setSeverity(e.target.value as BugSeverity | '');
                setPage(1);
              }}
              className="w-full px-3 py-2 border rounded-lg bg-surface text-on-surface"
            >
              <option value="">Tất cả</option>
              {Object.entries(BUG_SEVERITY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {isLoading ? (
        <Loading />
      ) : reports.length === 0 ? (
        <div className="bg-surface-container rounded-lg py-20 flex flex-col items-center gap-2 text-on-surface-variant">
          <p className="font-medium">
            {status === 'OPEN' ? 'Không có phản hồi mới nào' : 'Không có phản hồi nào'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {reports.map((r) => (
            <div key={r.id} className="bg-surface-container rounded-lg shadow p-4 space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                <span className={`px-2 py-1 rounded-full font-medium ${SEVERITY_BADGE[r.severity]}`}>
                  {BUG_SEVERITY_LABELS[r.severity]}
                </span>
                <span>{new Date(r.createdAt).toLocaleString('vi-VN')}</span>
                <span>
                  {PLATFORM_LABELS[r.platform] ?? r.platform}
                  {r.appVersion ? ` ${r.appVersion}` : ''}
                </span>
                {r.reporter ? (
                  <Link
                    href={`/u/${r.reporter.username}`}
                    target="_blank"
                    className="text-primary hover:underline"
                  >
                    {r.reporter.displayName || r.reporter.username}
                  </Link>
                ) : (
                  <span>Khách (gửi ẩn danh) hoặc tài khoản đã xoá</span>
                )}
              </div>
              <p className="font-semibold break-words">{r.title}</p>
              {replyOpen !== r.id && (
                <p className="text-sm whitespace-pre-wrap break-words">{r.description}</p>
              )}
              {(r.pageUrl || r.deviceInfo) && (
                <p className="text-xs text-on-surface-variant break-words">
                  {[r.pageUrl, r.deviceInfo].filter(Boolean).join(' · ')}
                </p>
              )}
              {r.adminNote && (
                <p className="text-xs text-on-surface-variant break-words">
                  Ghi chú xử lý: {r.adminNote}
                </p>
              )}
              {replyOpen === r.id && (
                <div className="border-t border-outline-variant/40 pt-3">
                  <FeedbackThread
                    description={r.description}
                    messages={r.messages ?? []}
                    viewerIsAdmin
                    placeholder={
                      r.reporter
                        ? 'Trả lời người gửi — họ sẽ nhận thông báo…'
                        : 'Tài khoản người gửi đã xoá — trả lời chỉ được lưu lại'
                    }
                    sendLabel="Trả lời"
                    onSend={(content) => sendReply(r.id, content)}
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setReplyOpen(replyOpen === r.id ? null : r.id)}
                  className="px-3 py-1 rounded-lg border border-outline-variant text-sm hover:bg-surface-variant"
                >
                  {replyOpen === r.id
                    ? 'Thu gọn'
                    : (r.messages?.length ?? 0) > 0
                      ? `Trao đổi (${r.messages!.length})`
                      : 'Trả lời'}
                </button>
                {(() => {
                  const last = r.messages?.[r.messages.length - 1];
                  return last && !last.fromAdmin ? (
                    <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                      Người gửi vừa nhắn thêm
                    </span>
                  ) : null;
                })()}
                <label className="text-xs text-on-surface-variant" htmlFor={`status-${r.id}`}>
                  Trạng thái
                </label>
                <select
                  id={`status-${r.id}`}
                  value={r.status}
                  disabled={updateMutation.isPending}
                  onChange={(e) =>
                    updateMutation.mutate({ id: r.id, status: e.target.value as BugReportStatus })
                  }
                  className="px-2 py-1 border rounded-lg bg-surface text-on-surface text-sm"
                >
                  {Object.entries(BUG_STATUS_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ))}
        </div>
      )}

      {meta && meta.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <span className="text-sm text-on-surface-variant">
            Trang {meta.page}/{meta.totalPages} — {meta.total} phản hồi
            {isFetching && ' (đang tải...)'}
          </span>
          <div className="flex gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-outline-variant text-sm disabled:opacity-40 hover:bg-surface-variant"
            >
              Trước
            </button>
            <button
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1.5 rounded-lg border border-outline-variant text-sm disabled:opacity-40 hover:bg-surface-variant"
            >
              Sau
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
