import { useState } from 'react';
import { REACTION_META, type ReactionEmoji } from '@hovod/db/constants';

interface ReactionBarProps {
  counts: Record<string, number>;
  userReactions: string[];
  onToggle: (emoji: ReactionEmoji) => void;
  pendingKey?: string | null;
  dark: boolean;
  accentColor: string;
}

export function ReactionBar({
  counts,
  userReactions,
  onToggle,
  pendingKey = null,
  dark,
  accentColor,
}: ReactionBarProps) {
  const [animating, setAnimating] = useState<string | null>(null);

  const handleClick = (key: ReactionEmoji) => {
    if (pendingKey) return;
    setAnimating(key);
    setTimeout(() => setAnimating(null), 400);
    onToggle(key);
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="dashboard-reaction-bar">
      {REACTION_META.map((emoji) => {
        const count = counts[emoji.key] ?? 0;
        const active = userReactions.includes(emoji.key);
        const isAnimating = animating === emoji.key;
        return (
          <button
            key={emoji.key}
            type="button"
            disabled={Boolean(pendingKey)}
            onClick={() => handleClick(emoji.key)}
            aria-label={emoji.label}
            aria-pressed={active}
            data-reaction={emoji.key}
            className={`
              h-8 px-2.5 rounded-lg border flex items-center justify-center gap-1.5 text-xs transition-all duration-150
              disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer
              ${active
                ? dark
                  ? 'border-zinc-500 text-zinc-100 bg-zinc-800/90'
                  : 'border-zinc-400 text-zinc-900 bg-zinc-100'
                : dark
                  ? 'border-zinc-800 text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200'
                  : 'border-zinc-200 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'}
            `}
            style={
              active
                ? {
                    borderColor: accentColor,
                    backgroundColor: accentColor + '18',
                  }
                : undefined
            }
          >
            <span className={`text-sm leading-none ${isAnimating ? 'scale-125 transition-transform' : ''}`}>
              {emoji.symbol}
            </span>
            {count > 0 && <span className="tabular-nums font-medium">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}
