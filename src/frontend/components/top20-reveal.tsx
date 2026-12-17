/**
 * Hides the top five of the annual Top 20 until the user reveals each player.
 *
 * Reveals are stored in the news item payload, so they last as long as the save.
 *
 * @module
 */
import React from 'react';
import { cx } from '@liga/frontend/lib';

const HIDDEN_RANKS = 5;
const REDACTED_HREF = 'liga-hidden:';

type Top20Item = { headline: string; payload?: string | null; summary: string };

function getHiddenEntries(item?: Top20Item | null) {
  if (!item?.payload) return [];

  try {
    const payload = JSON.parse(item.payload) as {
      ranking?: Array<{ playerId?: number; rank?: number }>;
      revealedRanks?: number[];
    };
    if (!Array.isArray(payload.ranking)) return [];
    const revealed = new Set(Array.isArray(payload.revealedRanks) ? payload.revealedRanks : []);

    return payload.ranking.filter(
      (entry) => entry?.rank >= 1 && entry.rank <= HIDDEN_RANKS && !revealed.has(entry.rank),
    );
  } catch (_) {
    return [];
  }
}

export function getHiddenTop20PlayerIds(item?: Top20Item | null) {
  return new Set(getHiddenEntries(item).map((entry) => Number(entry.playerId)));
}

export function isTop20RankHidden(item: Top20Item, rank: number) {
  return getHiddenEntries(item).some((entry) => entry.rank === rank);
}

/** The stored summary usually names the winner, so hold it back until the end. */
export function getNewsSummary(item: Top20Item) {
  return getHiddenEntries(item).length
    ? 'Counting down to the best player of the year. Reveal the top five yourself.'
    : item.summary;
}

export function redactHiddenPlayers(markdown: string, hiddenIds: Set<number>) {
  if (!hiddenIds.size) return markdown;

  return markdown.replace(/\[(?:\\.|[^\]\\])+\]\(\/players\?playerId=(\d+)\)/g, (link, id) =>
    hiddenIds.has(Number(id)) ? `[?????](${REDACTED_HREF})` : link,
  );
}

export function isRedactedHref(href?: string | null) {
  return href === REDACTED_HREF;
}

export function RedactedPlayer() {
  return (
    <span
      className="bg-base-content/15 text-base-content/60 rounded px-1.5 text-xs font-black"
      title="Still hidden"
    >
      ?????
    </span>
  );
}

export function Top20Reveal(props: {
  children: React.ReactNode;
  hidden: boolean;
  onReveal: () => Promise<unknown>;
  rank: number;
}) {
  // Stays "revealing" after the save has been updated, so the animation can finish.
  const [phase, setPhase] = React.useState<'idle' | 'revealing' | 'done'>('idle');
  const covered = phase === 'revealing' || (phase === 'idle' && props.hidden);

  const reveal = () => {
    setPhase('revealing');
    props.onReveal().catch(() => setPhase('idle'));
  };

  return (
    <div className="relative">
      <div
        className={cx(
          covered && phase === 'idle' && 'invisible',
          phase === 'revealing' && 'top20-reveal-card',
        )}
      >
        {props.children}
      </div>
      {covered && (
        <div
          className={cx('top20-reveal-cover', phase === 'revealing' && 'is-revealing')}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) setPhase('done');
          }}
        >
          <span className="top20-reveal-rank" aria-hidden="true">
            #{props.rank}
          </span>
          <button
            type="button"
            className="btn btn-warning relative"
            aria-label={`Reveal player ranked ${props.rank}`}
            disabled={phase === 'revealing'}
            onClick={reveal}
          >
            Reveal player
          </button>
        </div>
      )}
    </div>
  );
}
