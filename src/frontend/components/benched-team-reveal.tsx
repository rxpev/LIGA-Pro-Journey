import React from 'react';
import Image from '@liga/frontend/components/image';
import { useAudio } from '@liga/frontend/hooks';
import benchedBackground from '@liga/frontend/assets/screens/benched.png';

export type BenchedTeamRevealData = {
  teamName: string;
  teamBlazon?: string | null;
};

export default function BenchedTeamReveal(
  props: BenchedTeamRevealData & { onComplete: () => void; className?: string },
) {
  const [exiting, setExiting] = React.useState(false);
  const finished = React.useRef(false);
  const revealSoundPlayed = React.useRef(false);
  const exitTimeout = React.useRef<number>();
  const playRevealSound = useAudio('reveal.wav');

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
      className={`joined-team-interstitial relative h-screen w-screen cursor-default overflow-hidden bg-[#09080c] text-white ${
        exiting ? 'joined-team-interstitial-exiting' : ''
      } ${props.className ?? ''}`}
      aria-live="assertive"
      aria-label={`You have been moved to the bench at ${props.teamName}`}
    >
      <img
        src={benchedBackground}
        alt=""
        className="joined-team-background absolute inset-0 h-full w-full object-cover"
      />
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(5,3,7,0.12),rgba(4,3,6,0.08)_50%,rgba(4,2,6,0.68))]" />

      <section className="relative z-10 flex h-full w-full flex-col items-center px-10 py-[7vh] text-center">
        <h1 className="joined-team-title text-[clamp(2.5rem,5.5vw,6.2rem)] leading-none font-black tracking-[-0.025em] uppercase drop-shadow-[0_5px_20px_rgba(0,0,0,0.8)]">
          You have been moved to the bench
        </h1>

        <div className="joined-team-crest my-auto flex size-[clamp(10rem,22vw,17rem)] items-center justify-center">
          <div className="absolute size-[clamp(11rem,24vw,19rem)] rounded-full bg-red-500/10 blur-3xl" />
          <Image
            src={props.teamBlazon || 'resources://blazonry/noteam.svg'}
            className="relative max-h-full max-w-full object-contain drop-shadow-[0_14px_32px_rgba(0,0,0,0.85)]"
          />
        </div>

        <p className="joined-team-term text-[clamp(1.35rem,2.7vw,2.7rem)] leading-none font-black tracking-[0.04em] uppercase drop-shadow-lg">
          {props.teamName}
        </p>
        <button
          type="button"
          className="joined-team-continue mt-8 flex items-center gap-3 text-[0.65rem] font-black tracking-[0.22em] text-white/55 uppercase transition-colors hover:text-white"
          onClick={finish}
        >
          <span className="joined-team-loader size-5 rounded-full border-2 border-white/25 border-t-white" />
          Continue
        </button>
      </section>
    </main>
  );
}
