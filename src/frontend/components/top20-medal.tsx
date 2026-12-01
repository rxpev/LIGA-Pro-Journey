import React from 'react';
import { cx } from '@liga/frontend/lib';

export function getTop20Year(
  item: Awaited<ReturnType<typeof api.news.all>>[number],
  payload: Record<string, unknown>,
) {
  const year = Number(payload.year);
  if (Number.isInteger(year) && year > 0) return year;

  const headlineYear = item.headline.match(/\b(20\d{2})\b/)?.[1];
  return headlineYear ? Number(headlineYear) : new Date(item.publishedAt).getFullYear();
}

export function Top20Medal({ rank, year }: { rank: number; year: number }) {
  const medal = rank >= 1 && rank <= 3 ? String(rank) : 'rest';
  const style = {
    '--top20-medal-image': `url("resources://competitions/top20/display/${medal}.png")`,
  } as React.CSSProperties;

  return (
    <span className="top20-medal size-11" style={style} aria-hidden="true">
      <span className="top20-medal-art" />
      <span className="top20-medal-year">{year}</span>
      <span className={cx('top20-medal-rank', rank >= 10 && 'top20-medal-rank-double-digit')}>
        {rank}
      </span>
    </span>
  );
}
