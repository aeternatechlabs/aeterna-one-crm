import React from 'react';
import { useGlobalSpinner } from '../../context/GlobalSpinnerContext';

export default function GlobalSpinner() {
  const { loading } = useGlobalSpinner();

  if (!loading) return null;

  return (
    <div
      role="status"
      aria-live="assertive"
      aria-busy="true"
      aria-label="Loading"
      className="fixed inset-0 z-[9999] flex items-center justify-center"
      style={{
        background: 'rgba(25, 6, 11, 0.35)',
        backdropFilter: 'blur(4px)',
        pointerEvents: 'auto',
      }}
    >
      <div className="flex flex-col items-center gap-3 rounded-2xl bg-white/95 px-6 py-5 shadow-xl border border-[#e8d7c4]">
        <div className="relative w-12 h-12">
          <div
            className="absolute inset-0 rounded-full border-4 border-transparent"
            style={{
              borderTopColor: 'var(--color-maroon-800, #680b22)',
              animation: 'global-spin 0.8s linear infinite',
            }}
          />
          <div
            className="absolute inset-1 rounded-full border-4 border-transparent"
            style={{
              borderTopColor: 'var(--color-gold-500, #d4a017)',
              animation: 'global-spin 1.2s linear infinite reverse',
              opacity: 0.85,
            }}
          />
        </div>
        <p className="text-[13px] font-semibold text-[#2d0d15] m-0">Processing...</p>
      </div>
      <style>{`
        @keyframes global-spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
