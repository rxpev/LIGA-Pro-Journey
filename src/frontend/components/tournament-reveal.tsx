import React from 'react';
import { format } from 'date-fns';
import Image from '@liga/frontend/components/image';
import { useAudio } from '@liga/frontend/hooks';
import cologneBackground from '@liga/frontend/assets/screens/tournaments/cologne.png';
import krakowBackground from '@liga/frontend/assets/screens/tournaments/krakow.png';
import eseaBackground from '@liga/frontend/assets/screens/tournaments/esea.png';
import blastBackground from '@liga/frontend/assets/screens/tournaments/blastfinals.png';
import cctBackground from '@liga/frontend/assets/screens/tournaments/cct.png';
import cctGlobalBackground from '@liga/frontend/assets/screens/tournaments/cct_global.png';
import eslChallengerBackground from '@liga/frontend/assets/screens/tournaments/eslchallenger.png';
import eslProLeagueBackground from '@liga/frontend/assets/screens/tournaments/eslproleague.png';
import majorBackground from '@liga/frontend/assets/screens/tournaments/major.png';
import majorChallengersBackground from '@liga/frontend/assets/screens/tournaments/major_challengers.png';
import rmrBackground from '@liga/frontend/assets/screens/tournaments/rmr.png';

export type TournamentRevealData = {
  outcome: 'qualified' | 'champions' | 'eliminated' | 'playoffs' | 'promoted';
  tournamentName: string;
  startDate: string;
  endDate?: string | null;
  teamName: string;
  teamBlazon?: string | null;
  background:
    | 'blast'
    | 'cct'
    | 'cct-global'
    | 'cologne'
    | 'esea'
    | 'esl-challenger'
    | 'esl-pro-league'
    | 'krakow'
    | 'major'
    | 'major-challengers'
    | 'rmr';
  thumbnail?: string | null;
  placement?: string | null;
  postgameMatchId: number;
  fireworks: boolean;
};

const backgrounds = {
  cologne: cologneBackground,
  krakow: krakowBackground,
  esea: eseaBackground,
  blast: blastBackground,
  cct: cctBackground,
  'cct-global': cctGlobalBackground,
  'esl-challenger': eslChallengerBackground,
  'esl-pro-league': eslProLeagueBackground,
  major: majorBackground,
  'major-challengers': majorChallengersBackground,
  rmr: rmrBackground,
};

const outcomeLabels: Record<TournamentRevealData['outcome'], string> = {
  qualified: 'Qualified to',
  champions: 'Champions of',
  eliminated: 'Eliminated from',
  playoffs: 'Qualified to playoffs',
  promoted: 'Promoted to',
};

function formatTournamentDate(startDate: string, endDate?: string | null) {
  const start = new Date(startDate);
  const end = endDate ? new Date(endDate) : null;

  if (!end || start.toDateString() === end.toDateString()) return format(start, 'MMM d, yyyy');
  if (start.getFullYear() !== end.getFullYear()) {
    return `${format(start, 'MMM d, yyyy')} – ${format(end, 'MMM d, yyyy')}`;
  }
  if (start.getMonth() !== end.getMonth()) {
    return `${format(start, 'MMM d')} – ${format(end, 'MMM d, yyyy')}`;
  }
  return `${format(start, 'MMM d')} – ${format(end, 'd, yyyy')}`;
}

export default function TournamentReveal(
  props: TournamentRevealData & { onComplete: () => void; className?: string },
) {
  const [exiting, setExiting] = React.useState(false);
  const finished = React.useRef(false);
  const revealSoundPlayed = React.useRef(false);
  const exitTimeout = React.useRef<number>();
  const playRevealSound = useAudio('reveal.wav');
  const showThumbnail =
    Boolean(props.thumbnail) && !/(?:\bESEA\b|\bCash Cup\b)/i.test(props.tournamentName);
  const displayedTournamentName =
    props.outcome === 'playoffs'
      ? props.tournamentName.replace(/\s+playoffs$/i, '')
      : props.tournamentName;

  React.useEffect(() => {
    if (revealSoundPlayed.current) return;
    revealSoundPlayed.current = true;
    playRevealSound();
  }, [playRevealSound]);

  const finish = React.useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    setExiting(true);
    exitTimeout.current = window.setTimeout(props.onComplete, 700);
  }, [props.onComplete]);

  React.useEffect(() => {
    const timeout = window.setTimeout(finish, 6500);
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'Escape') finish();
    };
    window.addEventListener('keydown', dismiss);

    return () => {
      window.clearTimeout(timeout);
      if (exitTimeout.current != null) window.clearTimeout(exitTimeout.current);
      window.removeEventListener('keydown', dismiss);
    };
  }, [finish]);

  return (
    <main
      className={`tournament-reveal relative h-screen w-screen cursor-default overflow-hidden bg-[#020611] text-white ${
        exiting ? 'tournament-reveal-exiting' : ''
      } ${props.className ?? ''}`}
      aria-live="polite"
      aria-label={`${outcomeLabels[props.outcome]} ${displayedTournamentName}`}
    >
      <img
        src={backgrounds[props.background]}
        alt=""
        className="tournament-reveal-background absolute inset-0 h-full w-full object-cover"
      />
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,4,15,0.18),rgba(0,5,18,0.08)_52%,rgba(0,4,15,0.72))]" />

      <section className="relative z-10 flex h-full flex-col items-center px-10 py-[8vh] text-center">
        <div className="tournament-reveal-heading flex w-full flex-col items-center justify-center">
          <p className="tournament-reveal-kicker text-[clamp(1rem,2vw,1.8rem)] font-black tracking-[0.42em] uppercase drop-shadow-lg">
            {outcomeLabels[props.outcome]}
          </p>
          <h1 className="tournament-reveal-title mt-[2vh] text-[clamp(3rem,7vw,7.5rem)] leading-[0.92] font-black tracking-[-0.025em] uppercase drop-shadow-[0_6px_24px_rgba(0,0,0,0.8)]">
            {displayedTournamentName}
          </h1>
        </div>

        {showThumbnail && (
          <div className="tournament-reveal-thumbnail mt-[2.5vh] flex h-[clamp(4rem,9vh,7rem)] w-full items-center justify-center">
            <Image
              src={props.thumbnail}
              className="max-h-full max-w-[min(24rem,42vw)] object-contain drop-shadow-[0_8px_24px_rgba(0,0,0,0.85)]"
            />
          </div>
        )}

        <div className="tournament-reveal-crest my-auto flex size-[clamp(9rem,20vw,16rem)] translate-y-[2.5vh] items-center justify-center">
          <div className="absolute size-[clamp(10rem,22vw,18rem)] rounded-full bg-blue-500/15 blur-3xl" />
          <Image
            src={props.teamBlazon || 'resources://blazonry/noteam.svg'}
            className="relative max-h-full max-w-full object-contain drop-shadow-[0_14px_32px_rgba(0,0,0,0.8)]"
          />
        </div>

        <p className="tournament-reveal-date px-[clamp(2rem,5vw,5rem)] py-2 text-[clamp(1.25rem,2.6vw,2.5rem)] leading-none font-black tracking-[0.06em] uppercase drop-shadow-lg">
          {props.outcome === 'champions'
            ? props.teamName
            : props.outcome === 'eliminated' && props.placement
              ? props.placement
              : formatTournamentDate(props.startDate, props.endDate)}
        </p>

        <button
          type="button"
          className="tournament-reveal-continue mt-7 flex items-center gap-3 text-[0.65rem] font-black tracking-[0.22em] text-white/60 uppercase transition-colors hover:text-white"
          onClick={finish}
        >
          <span className="joined-team-loader size-5 rounded-full border-2 border-white/25 border-t-white" />
          Continue
        </button>
      </section>
    </main>
  );
}
