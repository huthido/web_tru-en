'use client';

import { useState, useRef, useCallback } from 'react';
import { X, Upload, ImagePlus } from 'lucide-react';
import { useUploadArtImage, useCreateArtPost } from '@/lib/api/hooks/use-art';
import { getArtStoryPath } from './story-link';
import { useToastContext } from '@/components/providers/toast-provider';

interface Props {
  onClose: () => void;
}

export function ArtUploadModal({ onClose }: Props) {
  const [preview, setPreview] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [caption, setCaption] = useState('');
  const [storyLink, setStoryLink] = useState('');
  const [isAdult, setIsAdult] = useState(false);
  const [imgDims, setImgDims] = useState<{ w: number; h: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dropRef = useRef<HTMLDivElement>(null);
  const { showToast } = useToastContext();

  const { mutateAsync: uploadImage, isPending: isUploading } = useUploadArtImage();
  const { mutateAsync: createPost, isPending: isCreating } = useCreateArtPost();

  const handleFile = useCallback((f: File) => {
    if (!f.type.startsWith('image/')) return;
    setFile(f);
    const url = URL.createObjectURL(f);
    setPreview(url);
    const img = new window.Image();
    img.onload = () => setImgDims({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = url;
  }, []);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f) handleFile(f);
  };

  const storyPath = storyLink.trim()
    ? getArtStoryPath(storyLink, window.location.origin)
    : null;
  const postCaption = [caption.trim(), storyPath].filter(Boolean).join('\n');
  const invalidLink = Boolean(storyLink.trim() && !storyPath);
  const tooLong = postCaption.length > 500;
  // Cần ít nhất chữ (hoặc link truyện) hay một ảnh.
  const isEmpty = !file && !postCaption;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isEmpty || invalidLink || tooLong) return;
    // Lỗi thì giữ hộp thoại mở để người dùng không mất chữ đã viết.
    let step = 'Không tải được ảnh lên. Thử lại nhé.';
    try {
      const url = file ? ((await uploadImage(file)) as { url: string }).url : undefined;
      step = 'Không đăng được bài. Thử lại nhé.';
      await createPost({
        imageUrl: url,
        caption: postCaption || undefined,
        width: imgDims?.w,
        height: imgDims?.h,
        maturity: isAdult ? 'MATURE' : 'ALL',
      });
      onClose();
    } catch (err: any) {
      console.error('Đăng bài Mày tao lỗi', err);
      // Chỉ hiện nguyên văn lỗi 4xx do server chủ động trả; 5xx/mất mạng dùng câu dự phòng.
      const status: number | undefined = err?.response?.status;
      const raw = err?.response?.data?.error ?? err?.response?.data?.message;
      let message = step;
      if (status === 413) message = 'Ảnh vượt quá 10MB, hãy chọn ảnh nhỏ hơn.';
      else if (status === 429) message = 'Bạn thao tác quá nhanh. Đợi một chút rồi thử lại.';
      else if (status && status < 500 && typeof raw === 'string') message = raw;
      showToast(message, 'error');
    }
  };

  const busy = isUploading || isCreating;
  // Đang gửi thì không cho đóng, để lỗi còn hiện và chữ đã viết không mất.
  const close = () => {
    if (!busy) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={close}>
      <div className="absolute inset-0 bg-black/60" />
      <div
        className="relative w-full max-w-md max-h-full bg-surface rounded-2xl shadow-2xl overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-outline-variant/20">
          <h2 className="font-semibold text-on-surface">Đăng bài</h2>
          <button onClick={close} disabled={busy} className="p-1 rounded-full hover:bg-surface-variant">
            <X className="w-5 h-5 text-on-surface-variant" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          <div>
            <textarea
              aria-label="Mô tả bài viết"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Bạn đang nghĩ gì?"
              rows={3}
              maxLength={500}
              className="w-full bg-surface-container rounded-xl px-4 py-3 text-sm text-on-surface outline-none focus:ring-1 focus:ring-primary resize-none"
            />
            <div className="text-right text-xs text-on-surface-variant">{postCaption.length}/500</div>
          </div>
          <label className="flex items-start gap-2 text-sm text-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={isAdult}
              onChange={(e) => setIsAdult(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--md-sys-color-primary,#000)]"
            />
            <span>
              Bài có nội dung 18+ <span className="text-on-surface-variant">(chỉ hiện với người đã bật xem nội dung người lớn)</span>
            </span>
          </label>
          <div>
            <label htmlFor="art-story-link" className="block mb-1 text-sm font-medium text-on-surface">
              Chèn link truyện <span className="font-normal text-on-surface-variant">(tuỳ chọn)</span>
            </label>
            <input
              id="art-story-link"
              type="text"
              inputMode="url"
              value={storyLink}
              onChange={(e) => setStoryLink(e.target.value)}
              placeholder="https://yeuyeu.net/truyen/ten-truyen"
              aria-invalid={invalidLink}
              aria-describedby={invalidLink || tooLong ? 'art-story-error' : undefined}
              className="w-full bg-surface-container rounded-xl px-4 py-2.5 text-sm text-on-surface outline-none focus:ring-1 focus:ring-primary"
            />
            {(invalidLink || tooLong) && (
              <p id="art-story-error" className="mt-1 text-xs text-error">
                {invalidLink ? 'Hãy dán đường dẫn tới trang truyện trên YÊU.' : 'Mô tả và link truyện vượt quá 500 ký tự. Hãy rút ngắn mô tả hoặc bỏ link.'}
              </p>
            )}
          </div>

          {/* Drop zone / Preview */}
          {preview ? (
            <div className="relative rounded-xl overflow-hidden bg-surface-container">
              <img src={preview} alt="preview" className="w-full max-h-72 object-contain" />
              <button
                type="button"
                onClick={() => { setPreview(null); setFile(null); setImgDims(null); }}
                className="absolute top-2 right-2 p-1 rounded-full bg-black/50 text-white hover:bg-black/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div
              ref={dropRef}
              onDrop={onDrop}
              onDragOver={(e) => e.preventDefault()}
              onClick={() => fileRef.current?.click()}
              className="border-2 border-dashed border-outline-variant rounded-xl p-8 flex flex-col items-center gap-3 cursor-pointer hover:border-primary hover:bg-surface-container transition-colors"
            >
              <ImagePlus className="w-10 h-10 text-on-surface-variant" />
              <p className="text-sm text-on-surface-variant text-center">
                Kéo thả ảnh vào đây hoặc <span className="text-primary font-medium">chọn file</span>
              </p>
              <p className="text-xs text-on-surface-variant/60">Ảnh không bắt buộc — PNG, JPG, WEBP, tối đa 10MB</p>
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
          />

          {/* Submit */}
          <button
            type="submit"
            disabled={isEmpty || busy || invalidLink || tooLong}
            className="w-full py-2.5 rounded-xl bg-on-surface text-surface font-semibold text-sm disabled:opacity-40 hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
          >
            {busy ? (
              <>
                <span className="w-4 h-4 border-2 border-surface/30 border-t-surface rounded-full animate-spin" />
                {isUploading ? 'Đang tải ảnh...' : 'Đang đăng...'}
              </>
            ) : (
              <>
                <Upload className="w-4 h-4" />
                Đăng bài
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
