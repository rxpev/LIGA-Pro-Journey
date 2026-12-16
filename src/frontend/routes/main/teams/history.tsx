/**
 * Team trophy case and competition history route.
 *
 * @module
 */
import React from 'react';
import { useOutletContext } from 'react-router-dom';
import { Chart, ChartConfiguration } from 'chart.js/auto';
import { format } from 'date-fns';
import { Constants, Eagers, Util } from '@liga/shared';
import { cx } from '@liga/frontend/lib';
import { AppStateContext } from '@liga/frontend/redux';
import { useTranslation } from '@liga/frontend/hooks';
import { Image } from '@liga/frontend/components';
import { getTeamsHonorLabel, getTeamsTierLabel } from './labels';
import { useViewState } from '@liga/frontend/hooks/view-history';

const HONOR_TIER_SLUGS = [
  ...Constants.Awards.filter((award) => award.type === Constants.AwardType.CHAMPION).map(
    (award) => award.target,
  ),
  Constants.TierSlug.MAJOR_CHAMPIONS_STAGE,
];

/**
 * Builds chart configuration for a set of league tiers.
 *
 * @param prestige The tiers to display.
 */
const buildChartConfig = (
  prestige: Constants.TierSlug[],
): Pick<ChartConfiguration<'line'>, 'type' | 'options'> => ({
  type: 'line',
  options: {
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: false,
      },
      tooltip: {
        enabled: false,
      },
    },
    responsive: true,
    scales: {
      x: {
        border: {
          dash: [5, 5],
          display: false,
        },
        offset: true,
      },
      y: {
        beginAtZero: true,
        border: {
          dash: [5, 5],
          display: false,
        },
        max: prestige.length - 1,
        min: 0,
        offset: true,
        ticks: {
          callback: (value: number) => {
            const tierName = getTeamsTierLabel(prestige[value]);
            return tierName?.replace(/division/i, '');
          },
        },
      },
    },
  },
});

/**
 * Finds the domestic league division the team
 * was competing in by the provided season.
 *
 * @param competitions  The competitions data.
 * @param season        The season.
 */
function findSeasonDivision(
  competitions: Awaited<ReturnType<typeof api.competitions.all<typeof Eagers.competition>>>,
  season: number,
): Constants.TierSlug | undefined {
  const competition = competitions.find(
    (competition) =>
      competition.season === season &&
      Constants.Prestige.includes(competition.tier.slug as Constants.TierSlug),
  );

  if (!competition) {
    return;
  }

  return competition.tier.slug as Constants.TierSlug;
}

/**
 * Builds the dataset for the line chart.
 *
 * @param seasons       The seasons.
 * @param competitions  The competitions.
 * @param team          The team.
 * @functon
 */
function buildChartDataset(
  seasons: undefined[],
  competitions: Awaited<ReturnType<typeof api.competitions.all<typeof Eagers.competition>>>,
  team: RouteContextTeams['team'],
  prestige: Constants.TierSlug[],
) {
  return seasons.map((_, idx) =>
    prestige.findIndex((tierSlug) => {
      const division = findSeasonDivision(competitions, idx + 1);
      const defaultTier = prestige.includes(Constants.Prestige[team.tier])
        ? Constants.Prestige[team.tier]
        : prestige[0];
      const selectedTier = division && prestige.includes(division) ? division : defaultTier;

      // if nothing was found, try to default
      // to the team's current division
      return tierSlug === selectedTier;
    }),
  );
}

/**
 * Exports this module.
 *
 * @exports
 */
export default function () {
  const t = useTranslation('windows');
  const { state } = React.useContext(AppStateContext);
  const { team } = useOutletContext<RouteContextTeams>();
  const [competitions, setCompetitions] =
    React.useState<Awaited<ReturnType<typeof api.competitions.all<typeof Eagers.competition>>>>();
  const [selectedSeasonId, setSelectedSeasonId] = useViewState<number>(
    'teamHistory.selectedSeasonId',
    -1,
  );
  const refCanvas = React.useRef<HTMLCanvasElement>();
  const rankingCanvas = React.useRef<HTMLCanvasElement>(null);
  const [rankingHistory, setRankingHistory] = React.useState<Array<{ date: Date; rank: number }>>(
    [],
  );
  const [worldRanking, setWorldRanking] = React.useState(0);

  React.useEffect(() => {
    api.team.worldRankingHistory(team.id).then(setRankingHistory);
    api.team.worldRanking(team.id).then(setWorldRanking);
  }, [team.id]);

  React.useEffect(() => {
    if (!rankingCanvas.current || !rankingHistory.length) return;
    const highestRank = Math.max(...rankingHistory.map((snapshot) => snapshot.rank), 1);
    const chart = new Chart(rankingCanvas.current, {
      type: 'line',
      data: {
        labels: rankingHistory.map((snapshot) => format(new Date(snapshot.date), 'MMM yy')),
        datasets: [
          {
            data: rankingHistory.map((snapshot) => snapshot.rank),
            borderColor: '#f59e0b',
            backgroundColor: 'rgba(245, 158, 11, 0.16)',
            borderWidth: 2,
            clip: 3,
            fill: true,
            pointRadius: 2,
            pointHoverRadius: 4,
            tension: 0.15,
          },
        ],
      },
      options: {
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { color: 'rgba(143, 184, 223, 0.12)' }, ticks: { color: '#6f8294' } },
          y: {
            reverse: true,
            min: 1,
            max: Math.max(10, Math.ceil(highestRank / 10) * 10),
            grid: { color: 'rgba(143, 184, 223, 0.12)' },
            ticks: { color: '#6f8294', precision: 0 },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [rankingHistory]);

  // grab team competition results
  React.useEffect(() => {
    api.competitions
      .all({
        ...Eagers.competition,
        where: {
          competitors: {
            some: {
              teamId: team.id,
            },
          },
          status: Constants.CompetitionStatus.COMPLETED,
        },
        orderBy: {
          season: 'desc',
        },
      })
      .then(setCompetitions);
  }, [team]);

  // grab team honors
  const honors = React.useMemo(() => {
    if (!competitions) {
      return {};
    }

    const found = competitions.filter(
      (competition) =>
        HONOR_TIER_SLUGS.includes(competition.tier.slug as Constants.TierSlug) &&
        competition.competitors.some(
          (competitor) => competitor.teamId === team.id && competitor.position === 1,
        ),
    );

    return found.reduce<
      Record<
        string,
        {
          count: number;
          federationSlug: string;
          leagueName?: string;
          location: string | null;
          organizer: string | null;
          seasons: number[];
          tierSlug: string;
        }
      >
    >((acc, competition) => {
      const isMajor = Util.isMajorStageTier(competition.tier.slug);
      const key = isMajor
        ? [
            competition.tier.slug,
            competition.federation.slug,
            competition.organizer,
            competition.location,
          ].join('__')
        : `${competition.tier.slug}__${competition.federation.slug}`;

      if (!acc[key]) {
        acc[key] = {
          count: 0,
          federationSlug: competition.federation.slug,
          leagueName: competition.tier.league?.name,
          location: competition.location,
          organizer: competition.organizer,
          seasons: [],
          tierSlug: competition.tier.slug,
        };
      }
      acc[key].count += 1;
      acc[key].seasons.push(competition.season);
      return acc;
    }, {});
  }, [competitions]);

  const buildCompetitionLabel = (
    competition: Awaited<
      ReturnType<typeof api.competitions.all<typeof Eagers.competition>>
    >[number],
  ) => {
    if (Util.isMajorStageTier(competition.tier.slug)) {
      return Util.getMajorMatchDisplayName(
        competition.tier.slug,
        competition.location,
        competition.organizer,
      );
    }

    const tierLabel = getTeamsTierLabel(competition.tier.slug, competition.tier.league?.name);

    if (competition.tier.league.slug === Constants.LeagueSlug.ESPORTS_PRO_LEAGUE) {
      return tierLabel;
    }

    if (competition.federation.slug === Constants.FederationSlug.ESPORTS_WORLD) {
      return tierLabel;
    }

    return `${competition.federation.name}: ${tierLabel}`;
  };

  const availablePrestige = React.useMemo(() => {
    const federationSlug = team.country.continent?.federation?.slug as
      | Constants.FederationSlug
      | undefined;
    const disabledTiers = federationSlug
      ? Constants.LeagueTierDisabledByFederation[federationSlug]
      : [];
    const filtered = Constants.Prestige.filter((tier) => !disabledTiers.includes(tier));
    return filtered.length ? filtered : Constants.Prestige;
  }, [team]);

  // build seasons dropdown data and select
  // the latest season by default
  const seasons = React.useMemo(() => [...Array(state?.profile?.season || 0)], [state.profile]);

  React.useEffect(() => {
    if (!seasons.length || selectedSeasonId > 0) {
      return;
    }

    setSelectedSeasonId(seasons.length);
  }, [seasons]);

  // build the line graph
  React.useEffect(() => {
    if (!refCanvas.current) {
      return;
    }

    const chart = new Chart(refCanvas.current, {
      ...buildChartConfig(availablePrestige),
      data: {
        labels: seasons.map((_, idx) => 'S' + (idx + 1)),
        datasets: [
          {
            borderWidth: 2,
            data: buildChartDataset(seasons, competitions, team, availablePrestige),
            tension: 0.0,
          },
        ],
      },
    });

    return () => chart.destroy();
  }, [availablePrestige, competitions, seasons, team]);

  if (!competitions) {
    return (
      <section className="center h-full">
        <span className="loading loading-bars" />
      </section>
    );
  }

  return (
    <section className="flex h-full min-h-0 flex-col overflow-y-hidden!">
      <article className="border-base-content/10 bg-base-200/45 shrink-0 border-b p-4">
        <header className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold">World ranking development</h2>
            <p className="text-muted text-xs">Month-end world ranking snapshots</p>
          </div>
          <div className="text-right">
            <p className="text-2xl font-black">#{worldRanking || '-'}</p>
            <p className="text-muted text-xs">Current ranking</p>
          </div>
        </header>
        {rankingHistory.length ? (
          <figure className="h-64">
            <canvas ref={rankingCanvas} />
          </figure>
        ) : (
          <p className="text-muted py-12 text-center text-sm">
            Ranking history will appear after the first month-end snapshot.
          </p>
        )}
      </article>
      <article className="flex h-2/5 min-h-0 flex-col overflow-hidden">
        <header className="heading prose max-w-none border-t-0!">
          <h2>{t('main.teams.honors')}</h2>
        </header>
        <aside className="grid h-0 flex-grow grid-cols-8 place-items-baseline content-start gap-4 overflow-y-auto p-4">
          {!Object.keys(honors).length && (
            <footer className="col-span-8 flex h-full w-full flex-col items-center justify-center text-center">
              <p>{t('main.teams.noHonorsTitle')}</p>
              {team.id === state.profile.teamId && <p>{t('main.teams.noHonorsSubtitle')}</p>}
              {team.id !== state.profile.teamId && (
                <p>
                  <strong>{team.name}</strong> {t('main.teams.noHonorsSubtitleAlt')}
                </p>
              )}
            </footer>
          )}
          {Object.values(honors).map((honor) => {
            const seasonLabel = t('shared.season');
            const seasonsList = [...honor.seasons]
              .sort((a, b) => a - b)
              .map((season) => `${seasonLabel} ${season}`)
              .join('\n');
            const isMajor = Util.isMajorStageTier(honor.tierSlug);
            return (
              <aside
                key={
                  honor.tierSlug +
                  honor.federationSlug +
                  honor.organizer +
                  honor.location +
                  '__award'
                }
                className="flex flex-col items-center text-center"
                title={seasonsList}
              >
                <Image
                  alt={honor.tierSlug}
                  className="w-2/3"
                  src={
                    Util.getCompetitionHonorThumbnail(honor) ||
                    Util.getCompetitionLogo(honor.tierSlug, honor.federationSlug, {
                      location: honor.location,
                      organizer: honor.organizer,
                    })
                  }
                />
                <p className="text-4xl font-bold">{honor.count}</p>
                <p className="text-sm">
                  {isMajor
                    ? Util.getMajorEventDisplayName(honor.location, honor.organizer)
                    : getTeamsHonorLabel(honor.tierSlug, honor.leagueName)}
                </p>
              </aside>
            );
          })}
        </aside>
      </article>
      <article className="divide-base-content/10 grid h-0 flex-grow grid-cols-2 divide-x">
        <aside className="flex flex-col">
          <header className="heading prose max-w-none border-t-0!">
            <h2>{t('main.teams.leagueHistory')}</h2>
          </header>
          {seasons.length > 1 && (
            <figure className="relative h-0 flex-grow">
              <canvas id="line" ref={refCanvas} />
            </figure>
          )}
          {seasons.length <= 1 && (
            <figure className="flex h-0 flex-grow flex-col items-center justify-center p-4 text-center">
              {team.id !== state.profile.teamId && <p>{t('main.teams.noDataHistory')}</p>}
              {team.id === state.profile.teamId && <p>{t('main.teams.noDataHistoryAlt')}</p>}
            </figure>
          )}
        </aside>
        <aside className="flex flex-col">
          <header className="heading prose max-w-none border-t-0!">
            <h2>{t('main.teams.competitions')}</h2>
          </header>
          <select
            className={cx(
              'select border-base-content/10 bg-base-200 w-full rounded-none border-0 border-b',
              'disabled:bg-base-200 disabled:text-opacity-100 focus:border-0 focus:border-b',
            )}
            onChange={(event) => setSelectedSeasonId(Number(event.target.value))}
            value={selectedSeasonId}
          >
            {seasons.map((_, idx) => (
              <option key={idx + 1 + '__season'} value={idx + 1}>
                {t('shared.season')} {idx + 1} -&nbsp;
                {getTeamsTierLabel(
                  findSeasonDivision(competitions, idx + 1) || Constants.Prestige[team.tier],
                )}
              </option>
            ))}
          </select>
          <footer className="h-0 flex-grow overflow-y-scroll">
            <table className="table-pin-rows table table-fixed">
              <thead>
                <tr>
                  <th>{t('shared.name')}</th>
                  <th title={t('main.teams.position')} className="w-1/12 text-center">
                    {t('main.teams.positionAlt')}
                  </th>
                  <th title={t('main.teams.win')} className="w-1/12 text-center">
                    {t('main.teams.winAlt')}
                  </th>
                  <th title={t('main.teams.loss')} className="w-1/12 text-center">
                    {t('main.teams.lossAlt')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {competitions
                  .filter((competition) => competition.season === selectedSeasonId)
                  .map((competition) => {
                    const competitor = competition.competitors.find(
                      (competitor) => competitor.teamId === team.id,
                    );
                    if (!competitor) {
                      return;
                    }
                    const competitionLabel = buildCompetitionLabel(competition);
                    const qualifiers =
                      Util.getMajorOpenQualifierAdvancementEnd(
                        competition.tier.slug as Constants.TierSlug,
                      ) || 1;
                    const positionLabel =
                      qualifiers > 1 && competitor.position <= qualifiers
                        ? `1st\u2013${Util.toOrdinalSuffix(qualifiers)}`
                        : Util.toOrdinalSuffix(competitor.position);
                    const isHonorWinner =
                      competitor.position === 1 &&
                      HONOR_TIER_SLUGS.includes(competition.tier.slug as Constants.TierSlug);
                    return (
                      <tr key={competition.id + '__competition__' + competitor.id + '__competitor'}>
                        <td className="truncate" title={competitionLabel}>
                          {competitionLabel}
                        </td>
                        <td
                          className={cx(
                            'text-center whitespace-nowrap',
                            isHonorWinner && 'text-warning font-bold',
                          )}
                        >
                          {positionLabel}
                        </td>
                        <td className="text-center">{competitor.win}</td>
                        <td className="text-center">{competitor.loss}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </footer>
        </aside>
      </article>
    </section>
  );
}
