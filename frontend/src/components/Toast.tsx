import React, { useEffect } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { ToastMessage } from '../types';

interface ToastProps {
  toast: ToastMessage;
  onDismiss: (id: string) => void;
}

export const Toast: React.FC<ToastProps> = ({ toast, onDismiss }) => {
  useEffect(() => {
    // Failsafe: even loading toasts eventually disappear
    const timeout = toast.type === 'loading' ? 60000 : 5000;
    const timer = setTimeout(() => {
      onDismiss(toast.id);
    }, timeout);
    return () => clearTimeout(timer);
  }, [toast.id, toast.type, onDismiss]);

  const getIcon = () => {
    switch (toast.type) {
      case 'success':
        return <CheckCircle2 className="w-5 h-5 text-emerald-400" />;
      case 'error':
        return <AlertCircle className="w-5 h-5 text-red-400" />;
      case 'loading':
        return <div className="w-5 h-5 border-2 border-violet-400 border-t-transparent rounded-full animate-spin" />;
      default:
        return <Info className="w-5 h-5 text-violet-400" />;
    }
  };

  const getBgStyle = () => {
    switch (toast.type) {
      case 'success':
        return 'bg-[#1a1626]/95 border-emerald-400/30';
      case 'error':
        return 'bg-[#1a1626]/95 border-red-500/30';
      default:
        return 'bg-[#1a1626]/95 border-violet-400/30';
    }
  };

  return (
    <div
      className={`fixed bottom-6 left-4 right-4 sm:left-auto sm:right-6 z-50 p-4 rounded-xl border shadow-2xl backdrop-blur-md flex items-start gap-3 max-w-sm sm:w-[24rem] animate-in slide-in-from-bottom-5 duration-300 ${getBgStyle()}`}
    >
      <div className="mt-0.5 shrink-0">{getIcon()}</div>
      <div className="flex-1 min-w-0">
        <h4 className="text-sm font-semibold text-cream-50">{toast.title}</h4>
        {toast.message && (
          <p className="text-xs text-cream-400/80 mt-0.5 break-words">{toast.message}</p>
        )}
      </div>
      <button
        onClick={() => onDismiss(toast.id)}
        className="text-cream-400 hover:text-cream-50 transition-colors btn-icon p-1"
        aria-label="Dismiss"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
