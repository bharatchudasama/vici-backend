interface Props {
  value: number; // 0-100
  className?: string;
}

export default function ProgressBar({ value, className = '' }: Props) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className={`progress-bar ${className}`}>
      <div className="progress-bar-fill" style={{ width: `${clamped}%` }} />
    </div>
  );
}
