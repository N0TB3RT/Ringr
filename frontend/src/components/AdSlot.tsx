import React from 'react';

/**
 * Reserved space for a future ad unit (SP10).
 * Renders nothing until VITE_ADS_ENABLED=true is set at build time,
 * then shows a clearly-marked placeholder where an ad network
 * (e.g. AdSense) script/unit will be dropped in.
 */
export const AdSlot: React.FC<{ className?: string }> = ({ className = '' }) => {
  if (import.meta.env.VITE_ADS_ENABLED !== 'true') return null;

  return (
    <div
      className={`rounded-xl border border-dashed border-white/15 bg-white/[0.03] p-4 text-center ${className}`}
      aria-hidden
    >
      <p className="text-[10px] uppercase tracking-widest text-cream-400/40">Ad slot</p>
    </div>
  );
};
