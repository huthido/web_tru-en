/**
 * Biểu tượng yêu YÊU: đồng vàng có trái tim ở giữa — dùng cho mọi chỗ hiển thị yêu,
 * giống CoinIcon của app. Màu cố ý giữ nguyên ở cả giao diện sáng lẫn tối.
 */
export function CoinIcon({ size = 16, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="11" fill="#FFC83D" stroke="#E69A00" strokeWidth="2" />
      <g transform="translate(12 12) scale(0.62) translate(-12 -12.2)">
        <path
          fill="#B45309"
          d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
        />
      </g>
    </svg>
  );
}
