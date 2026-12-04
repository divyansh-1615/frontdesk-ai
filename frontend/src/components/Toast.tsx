import React from 'react';

export interface ToastItem {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

export const ToastContainer: React.FC<{ toasts: ToastItem[] }> = ({ toasts }) => {
  if (toasts.length === 0) return null;
  return (
    <div
      style={{
        position: 'fixed',
        top: 16,
        right: 16,
        zIndex: 100,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        maxWidth: 340,
      }}
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="card"
          style={{
            padding: '10px 14px',
            borderLeft: `4px solid ${
              t.type === 'error'
                ? 'var(--danger)'
                : t.type === 'success'
                ? 'var(--success)'
                : 'var(--primary)'
            }`,
            fontSize: 13.5,
            fontWeight: 500,
          }}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
};
