import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight, Sparkles } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { syncManager } from '@/lib/sync-manager';
import { getGuideState } from '@/lib/system-guide';
import { systemSound } from '@/lib/system-sound';
import { WHATS_NEW_ITEMS, markWhatsNewSeen, shouldShowWhatsNew } from '@/lib/whats-new';

/**
 * One-time "what's new" card for existing Hunters (whats-new.ts), on the dashboard. Decided only
 * after the save has been restored, so a Hunter who already saw it on another device is not shown
 * it again, and never while the orientation tour is open.
 */
export default function WhatsNewCard() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        await syncManager.ensureInitialLoad();
      } catch {
        // offline: decide from this device's copy
      }
      if (!cancelled && shouldShowWhatsNew() && !getGuideState().tourPending) setShow(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (!show || !user || location.pathname !== '/') return null;

  const close = (to?: string) => {
    systemSound.playClick();
    markWhatsNewSeen();
    setShow(false);
    if (to) navigate(to);
  };

  return (
    <div className="modal-safe-pad fixed inset-0 z-[56] bg-black/70 backdrop-blur-sm flex items-center justify-center font-mono animate-fade-in">
      <div
        className="w-full max-w-md bg-[#0a1b2e] border-2 border-[#00d4ff]/70 rounded-[4px] p-4 sm:p-5 text-white shadow-[0_0_30px_rgba(0,212,255,0.35)] anime-dropdown modal-card-max-h flex flex-col"
        role="dialog"
        aria-label="What's new"
      >
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#00d4ff] tracking-[0.15em] anime-glow-text mb-1">
          <Sparkles className="w-3.5 h-3.5" />
          [SYSTEM UPDATE: NEW TRAINING DOCTRINE]
        </div>
        <p className="text-[11px] text-white/60 mb-3">The System now trains you the way militaries train: fairer, safer, and planned.</p>
        <div className="space-y-2 overflow-y-auto min-h-0">
          {WHATS_NEW_ITEMS.map((item) => (
            <button
              key={item.title}
              onClick={() => close(item.to)}
              className="w-full text-left flex items-start gap-2 p-2 border border-white/15 bg-black/30 hover:border-cyan-300/60 rounded-[2px] transition-all"
            >
              <span className="flex-1 min-w-0">
                <span className="block text-[11px] font-bold text-white">{item.title}</span>
                <span className="block text-[10px] text-white/60 leading-relaxed">{item.body}</span>
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-cyan-300/70 shrink-0 mt-0.5" />
            </button>
          ))}
        </div>
        <button
          onClick={() => close()}
          className="mt-3 w-full py-2 bg-white text-black text-[11px] font-bold hover:bg-gray-200 rounded-[2px]"
        >
          UNDERSTOOD
        </button>
      </div>
    </div>
  );
}
