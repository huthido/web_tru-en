'use client';

import { useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import type { BugReportMessage } from '@/lib/api/bug-reports.service';

interface Props {
  /** Nội dung gốc người gửi viết. */
  description?: string;
  messages: BugReportMessage[];
  /** Người đang xem là admin → tin của admin nằm bên phải. */
  viewerIsAdmin: boolean;
  onSend: (content: string) => Promise<void>;
  placeholder?: string;
  sendLabel?: string;
}

/**
 * Cuộc trao đổi của một góp ý / báo lỗi: tin gốc + các lượt trả lời qua lại,
 * kèm ô soạn trả lời. Dùng chung cho hộp thư admin và trang /bao-loi.
 */
export function FeedbackThread({
  description,
  messages,
  viewerIsAdmin,
  onSend,
  placeholder = 'Viết trả lời…',
  sendLabel = 'Gửi',
}: Props) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const send = async () => {
    const content = text.trim();
    if (!content || sending) return;
    setSending(true);
    setError('');
    try {
      await onSend(content);
      setText('');
    } catch (e: any) {
      if (e?.response?.status === 429) {
        setError('Bạn nhắn nhanh quá — vui lòng chờ khoảng 1 phút rồi gửi lại.');
        return;
      }
      const raw = e?.response?.data?.error ?? e?.response?.data?.message;
      setError(typeof raw === 'string' ? raw : 'Gửi không được, thử lại nhé.');
    } finally {
      setSending(false);
    }
  };

  const bubble = (mine: boolean) =>
    `max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap break-words ${
      mine ? 'ml-auto bg-primary text-on-primary' : 'mr-auto bg-surface-container-high text-on-surface'
    }`;

  return (
    <div className="space-y-2">
      {description && (
        <div className={bubble(!viewerIsAdmin)}>
          <p className="text-[11px] opacity-70 mb-0.5">{viewerIsAdmin ? 'Người gửi' : 'Bạn'}</p>
          {description}
        </div>
      )}
      {messages.map((m) => {
        const mine = m.fromAdmin === viewerIsAdmin;
        return (
          <div key={m.id} className={bubble(mine)}>
            <p className="text-[11px] opacity-70 mb-0.5">
              {m.fromAdmin ? (viewerIsAdmin ? 'Admin' : 'Đội ngũ YÊU') : viewerIsAdmin ? 'Người gửi' : 'Bạn'}
              {' · '}
              {new Date(m.createdAt).toLocaleString('vi-VN')}
            </p>
            {m.content}
          </div>
        );
      })}
      <div className="flex items-end gap-2 pt-1">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={5000}
          rows={2}
          placeholder={placeholder}
          className="flex-1 rounded-lg bg-surface border border-outline-variant/60 px-3 py-2 text-sm text-on-surface placeholder-on-surface-variant/60 outline-none focus:border-primary"
        />
        <button
          type="button"
          onClick={send}
          disabled={sending || !text.trim()}
          className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-on-primary text-sm font-semibold disabled:opacity-50"
        >
          {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
          {sendLabel}
        </button>
      </div>
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}
