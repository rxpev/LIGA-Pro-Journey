/** Conversation-style inbox. */
import React from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import { format } from 'date-fns';
import { Constants, Dedent } from '@liga/shared';
import { cx, getTeamHue } from '@liga/frontend/lib';
import { AppStateContext } from '@liga/frontend/redux';
import { emailsUpdate } from '@liga/frontend/redux/actions';
import { useFormatAppDate } from '@liga/frontend/hooks/use-FormatAppDate';
import { useAudioControls } from '@liga/frontend/hooks';
import { Link, useLocation } from 'react-router-dom';
import {
  FaArchive,
  FaArrowRight,
  FaBoxOpen,
  FaChevronRight,
  FaEnvelope,
  FaEnvelopeOpen,
  FaFileAlt,
  FaFilter,
  FaInfoCircle,
  FaPaperclip,
  FaSearch,
  FaUsers,
} from 'react-icons/fa';
import { useViewState } from '@liga/frontend/hooks/view-history';

type RosterStabilityStatus = Awaited<ReturnType<typeof api.emails.rosterStabilityStatus>>;

function RosterStabilityHoldButton(props: { disabled: boolean; onComplete: () => void }) {
  const [progress, setProgress] = React.useState(0);
  const frame = React.useRef<number | null>(null);
  const startedAt = React.useRef(0);
  const holding = React.useRef(false);
  const fillAudio = useAudioControls('button-riser-1s.wav');

  const cancel = React.useCallback(() => {
    holding.current = false;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setProgress(0);
    fillAudio.stop();
  }, [fillAudio.stop]);

  const start = React.useCallback(() => {
    if (props.disabled || holding.current) return;
    holding.current = true;
    startedAt.current = performance.now();
    fillAudio.play();
    const tick = (now: number) => {
      if (!holding.current) return;
      const next = Math.min(1, (now - startedAt.current) / 1000);
      setProgress(next);
      if (next >= 1) {
        holding.current = false;
        frame.current = null;
        fillAudio.stop();
        props.onComplete();
        return;
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }, [fillAudio.play, fillAudio.stop, props.disabled, props.onComplete]);

  React.useEffect(() => cancel, [cancel]);

  return (
    <button
      type="button"
      className="inbox-roster-request"
      disabled={props.disabled}
      data-interaction-sound="none"
      aria-label="Hold for one second to request benching"
      onClick={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        start();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
    >
      <span className="inbox-roster-request-fill" style={{ width: `${progress * 100}%` }} />
      <span className="inbox-roster-request-copy">
        <strong>Request Benching</strong>
      </span>
      <FaChevronRight aria-hidden="true" />
    </button>
  );
}

const emptyAvatar = 'resources://avatars/empty.png';

function getSenderAvatar(name: string, role?: string | null, teamBlazon?: string | null) {
  const teammateAvatar = role?.match(/\[avatar:([^\]]+)\]/)?.[1];
  if (teammateAvatar) return decodeURIComponent(teammateAvatar);
  if (role === 'Management Board') {
    return teamBlazon || 'resources://blazonry/noteam.svg';
  }
  return `resources://coaches/${name === 'T.c' ? 'tc' : name}.png`;
}

function getTeamLogoAvatarStyle(
  role?: string | null,
  teamName?: string | null,
): React.CSSProperties | undefined {
  if (role !== 'Management Board' || !teamName) return undefined;

  const hue = getTeamHue(teamName);
  const complementaryHue = (hue + 180) % 360;

  return {
    background: `linear-gradient(135deg, hsl(${hue} 55% 25%) 0%, hsl(${complementaryHue} 45% 12%) 100%)`,
    boxShadow: `inset 0 0 0 1px hsl(${hue} 65% 58% / 0.35)`,
    objectFit: 'contain',
    padding: '0.35rem',
  };
}

function getCoachTitle(role: string) {
  if (role === 'Manager') return 'Head Coach';
  if (role === 'Assistant Manager') return 'Assistant Coach';
  return role;
}

function getPersonaPlayerId(role?: string | null) {
  const playerId = Number(role?.match(/\[player:(\d+)\]/i)?.[1]);
  return Number.isInteger(playerId) && playerId > 0 ? playerId : null;
}

function getPlayerRoleLabel(role?: string | null) {
  if (!role) return 'Player';
  if (role.toUpperCase() === 'SNIPER') return 'AWPer';
  return role.charAt(0).toUpperCase() + role.slice(1).toLowerCase();
}

function useEmptyAvatar(event: React.SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.onerror = null;
  event.currentTarget.src = emptyAvatar;
}

const isTerminal = (value: string) => /^(accepted|rejected|expired)\b/i.test(value.trimStart());

function preview(value: string) {
  return value
    .replace(/<[^>]*>/g, '')
    .replace(/[*#_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function latestDialogueContent(dialogues: Array<{ id: number; content: string }>) {
  return dialogues.reduce(
    (latest, dialogue) => (dialogue.id > latest.id ? dialogue : latest),
    dialogues[0],
  )?.content;
}

function normalizeCoachEmphasis(content: string) {
  return content.replace(/\*\*Head Coach ([^*]+)\*\*/g, 'Head Coach **$1**');
}

export default function Inbox() {
  const location = useLocation();
  const fmtDate = useFormatAppDate();
  const { state, dispatch } = React.useContext(AppStateContext);
  const [selected, setSelected] = useViewState<number | null>('inbox.selected', null);
  const [search, setSearch] = useViewState('inbox.search', '');
  const [folder, setFolder] = useViewState<'all' | 'archived'>('inbox.folder', 'all');
  const [archivedIds, setArchivedIds] = React.useState<number[]>([]);
  const [archiveStorageKey, setArchiveStorageKey] = React.useState<string | null>(null);
  const [archiveHydrated, setArchiveHydrated] = React.useState(false);
  const [working, setWorking] = React.useState(false);
  const [trialReplyTyping, setTrialReplyTyping] = React.useState(false);
  const [rosterReplyTypingFromId, setRosterReplyTypingFromId] = React.useState<number | null>(null);
  const [newMessageOpen, setNewMessageOpen] = React.useState(false);
  const [rosterStatus, setRosterStatus] = React.useState<RosterStabilityStatus | null>(null);
  const [readTrialTransfers, setReadTrialTransfers] = React.useState<Set<number>>(new Set());
  const [guideStorageKey, setGuideStorageKey] = React.useState<string | null>(null);
  const [guideDismissed, setGuideDismissed] = React.useState(false);
  const [contactPlayer, setContactPlayer] = React.useState<{
    id: number;
    name: string;
    avatar: string | null;
    role: string | null;
    team: { id: number; name: string; blazon: string | null } | null;
  } | null>(null);
  const restoredRequestForEmail = React.useRef<number | null>(null);
  const trialReplyInFlight = React.useRef(false);
  const threadRef = React.useRef<HTMLDivElement | null>(null);

  const refreshRosterStatus = React.useCallback(() => {
    return api.emails.rosterStabilityStatus().then(setRosterStatus);
  }, []);

  React.useEffect(() => {
    void refreshRosterStatus();
  }, [refreshRosterStatus, state.profile?.player?.id, state.profile?.player?.starter]);

  React.useEffect(() => {
    let cancelled = false;
    api.database.current().then((saveId) => {
      if (cancelled) return;
      const key = `inbox-save-${saveId}:archived-chats`;
      setArchiveStorageKey(key);
      try {
        const stored = JSON.parse(localStorage.getItem(key) || '[]');
        setArchivedIds(Array.isArray(stored) ? stored.filter(Number.isInteger) : []);
      } catch {
        setArchivedIds([]);
      } finally {
        setArchiveHydrated(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  React.useEffect(() => {
    const updateTrialTyping = (event: Event) => {
      setTrialReplyTyping((event as CustomEvent<boolean>).detail);
    };
    window.addEventListener('liga:trial-coach-typing', updateTrialTyping);
    return () => window.removeEventListener('liga:trial-coach-typing', updateTrialTyping);
  }, []);

  React.useEffect(() => {
    if (!archiveHydrated || !archiveStorageKey) return;
    localStorage.setItem(archiveStorageKey, JSON.stringify(archivedIds));
  }, [archivedIds, archiveHydrated, archiveStorageKey]);

  const conversations = React.useMemo(() => {
    const emailsBySender = new Map<number, typeof state.emails>();

    state.emails.forEach((email) => {
      const senderEmails = emailsBySender.get(email.fromId) ?? [];
      senderEmails.push(email);
      emailsBySender.set(email.fromId, senderEmails);
    });

    return [...emailsBySender.values()]
      .map((emails) => {
        const sortedEmails = [...emails].sort(
          (a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime(),
        );
        const latestEmail = sortedEmails[sortedEmails.length - 1];
        const dialogues = sortedEmails
          .flatMap((email) => email.dialogues)
          .sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime());
        const latestActivityAt = dialogues.at(-1)?.sentAt ?? latestEmail.sentAt;
        return {
          ...latestEmail,
          dialogues,
          latestActivityAt,
          emails: sortedEmails,
          emailIds: sortedEmails.map((email) => email.id),
          read: sortedEmails.every((email) => email.read),
          archived: sortedEmails.every((email) => archivedIds.includes(email.id)),
        };
      })
      .sort(
        (a, b) => new Date(b.latestActivityAt).getTime() - new Date(a.latestActivityAt).getTime(),
      );
  }, [state.emails, archivedIds]);
  const hasRosterStabilityRequest = state.emails.some((email) =>
    email.subject.startsWith('Roster stability clause request - '),
  );
  const canCreateRosterStabilityRequest =
    Boolean(rosterStatus?.available) && !hasRosterStabilityRequest;

  const folderConversations = conversations.filter((conversation) =>
    folder === 'archived' ? conversation.archived : !conversation.archived,
  );
  const archivedConversationCount = conversations.filter(
    (conversation) => conversation.archived,
  ).length;
  const normalizedSearch = search.trim().toLowerCase();
  const visible = folderConversations.filter(
    (conversation) =>
      !normalizedSearch ||
      `${conversation.from.name} ${conversation.emails.map((email) => email.subject).join(' ')} ${conversation.dialogues.map((dialogue) => dialogue.content).join(' ')}`
        .toLowerCase()
        .includes(normalizedSearch),
  );

  React.useEffect(() => {
    // the archive is read asynchronously; until then the folders are incomplete
    if (!archiveHydrated) return;

    if (selected == null && visible.length) {
      setSelected(visible[0].fromId);
      return;
    }

    if (selected != null && !visible.some((conversation) => conversation.fromId === selected)) {
      setSelected(visible[0]?.fromId ?? null);
    }
  }, [archiveHydrated, visible, selected]);

  const active = visible.find((conversation) => conversation.fromId === selected) ?? null;
  const contactPlayerId = getPersonaPlayerId(active?.from.role);

  React.useEffect(() => {
    let cancelled = false;
    setContactPlayer(null);
    if (!contactPlayerId) return;

    api.players
      .all<{ include: { team: true } }>({
        where: { id: contactPlayerId },
        include: { team: true },
        take: 1,
      })
      .then(([player]) => {
        if (!cancelled) setContactPlayer(player ?? null);
      });

    return () => {
      cancelled = true;
    };
  }, [contactPlayerId]);

  // the history entry whose "select this conversation" request has been applied,
  // so that Back returns to whatever was selected afterwards
  const [handledKey, setHandledKey] = useViewState('inbox.handledKey', '');

  React.useEffect(() => {
    const read = (location.state as any)?.trialInformationRead;
    if (!read?.transferId) return;
    setReadTrialTransfers((current) => new Set(current).add(Number(read.transferId)));
    const email = state.emails.find((item) => item.id === Number(read.emailId));
    if (email && handledKey !== location.key) {
      setHandledKey(location.key);
      setSelected(email.fromId);
    }
  }, [location.state, state.emails]);

  React.useEffect(() => {
    const selectedFromId = Number((location.state as any)?.selectedFromId);
    if (Number.isInteger(selectedFromId) && selectedFromId > 0 && handledKey !== location.key) {
      setHandledKey(location.key);
      setFolder('all');
      setSelected(selectedFromId);
    }
  }, [location.state]);

  React.useEffect(() => {
    if (!(location.state as any)?.refreshEmails) return;
    api.emails.all().then((emails) => dispatch(emailsUpdate(emails)));
  }, [location.state, dispatch]);

  React.useEffect(() => {
    if (!active || active.read) return;
    api.emails
      .updateMany({ where: { id: { in: active.emailIds } }, data: { read: true } })
      .then((emails) => dispatch(emailsUpdate(emails)));
  }, [active?.fromId, active?.read]);

  const dialogues = active?.dialogues ?? [];
  const activeEmailDialogues = active?.emails[active.emails.length - 1]?.dialogues ?? [];
  const threadClosed = activeEmailDialogues.some((dialogue) => isTerminal(dialogue.content));
  const closedEmailIds = new Set(
    active?.emails
      .filter((email) => email.dialogues.some((dialogue) => isTerminal(dialogue.content)))
      .map((email) => email.id) ?? [],
  );
  const isFaceitOpeningChat = active?.subject.startsWith('FACEIT friend request from ') ?? false;
  const isTrialChat =
    active?.emails.some((email) => email.subject.startsWith('Trial Offer')) ?? false;
  const trialTransferId = Number(
    dialogues
      .map((dialogue) => dialogue.content.match(/data-transfer-id="(\d+)"/)?.[1])
      .find(Boolean) ?? 0,
  );
  const trialSeries = Number(
    dialogues.map((dialogue) => dialogue.content.match(/data-series="(\d+)"/)?.[1]).find(Boolean) ??
      0,
  );
  const trialTeamName =
    dialogues
      .map((dialogue) => dialogue.content.match(/data-team-name="([^"]+)"/)?.[1])
      .find(Boolean) ?? active?.from.team?.name;
  const trialTeamBlazon =
    dialogues
      .map((dialogue) => dialogue.content.match(/data-team-blazon="([^"]*)"/)?.[1])
      .find((value) => value != null) ?? active?.from.team?.blazon;
  const isTrialExpired =
    active?.emails.some((email) => email.subject.startsWith('Trial Offer Expired')) ?? false;
  const hasPlayerReply = active
    ? active.dialogues.some((dialogue) => dialogue.fromId !== active.fromId)
    : false;
  const acceptedFaceitInvite = active
    ? activeEmailDialogues.some(
        (dialogue) =>
          dialogue.fromId !== active.fromId && dialogue.content.trim() === "Sure! I'll add you.",
      )
    : false;
  const playerAvatar = state.profile?.player?.avatar || emptyAvatar;
  React.useLayoutEffect(() => {
    const thread = threadRef.current;
    if (thread) thread.scrollTop = thread.scrollHeight;
  }, [
    active?.fromId,
    dialogues.at(-1)?.id,
    trialReplyTyping,
    rosterReplyTypingFromId,
    threadClosed,
  ]);

  const persistIncomingFaceitRequest = React.useCallback(async (recommendation: any | null) => {
    const saveId = await api.database.current();
    const key = `faceit-save-${saveId}:opening-friend-request`;
    const resolvedKey = `faceit-save-${saveId}:opening-friend-request-resolved`;
    if (recommendation) {
      if (localStorage.getItem(resolvedKey) === String(recommendation.id)) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify(recommendation));
      }
    } else {
      localStorage.removeItem(key);
    }
  }, []);

  React.useEffect(() => {
    if (!active || !acceptedFaceitInvite || restoredRequestForEmail.current === active.id) return;
    restoredRequestForEmail.current = active.id;
    api.emails
      .replyFaceitOpening('accept')
      .then((result) => persistIncomingFaceitRequest(result.recommendation))
      .catch(() => {
        restoredRequestForEmail.current = null;
      });
  }, [active?.id, acceptedFaceitInvite, persistIncomingFaceitRequest]);

  React.useEffect(() => {
    let cancelled = false;
    setGuideStorageKey(null);
    setGuideDismissed(false);
    if (!active || !acceptedFaceitInvite) return;

    api.database.current().then((saveId) => {
      if (cancelled) return;
      const key = `faceit-save-${saveId}:opening-friend-guide-opened:${active.id}`;
      setGuideStorageKey(key);
      setGuideDismissed(localStorage.getItem(key) === 'true');
    });

    return () => {
      cancelled = true;
    };
  }, [active?.id, acceptedFaceitInvite]);

  const respondToFaceitInvite = (choice: 'accept' | 'decline') => {
    setWorking(true);
    api.emails
      .replyFaceitOpening(choice)
      .then(async (result) => {
        dispatch(emailsUpdate([result.email]));
        await persistIncomingFaceitRequest(result.recommendation);
      })
      .finally(() => setWorking(false));
  };

  const respondToTrial = (choice: 'accept' | 'reject') => {
    if (!active || !trialTransferId || trialReplyInFlight.current) return;
    trialReplyInFlight.current = true;
    setWorking(true);
    setTrialReplyTyping(true);
    api.emails
      .replyTrial(active.id, trialTransferId, choice)
      .then(async (email) => {
        if (choice === 'accept') {
          setTrialReplyTyping(false);
          window.dispatchEvent(
            new CustomEvent('liga:trial-reveal', {
              detail: {
                email,
                teamName: trialTeamName || 'your new team',
                teamBlazon: trialTeamBlazon || null,
                series: trialSeries,
              },
            }),
          );
          return;
        }
        const coachDialogueId = Math.max(...email.dialogues.map((dialogue) => dialogue.id));
        const playerResponseEmail = {
          ...email,
          dialogues: email.dialogues.filter((dialogue) => dialogue.id !== coachDialogueId),
        };
        dispatch(emailsUpdate([playerResponseEmail]));
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        dispatch(emailsUpdate([email]));
      })
      .finally(() => {
        trialReplyInFlight.current = false;
        setWorking(false);
        setTrialReplyTyping(false);
      });
  };

  const requestRosterStabilityBenching = React.useCallback(() => {
    if (working || !canCreateRosterStabilityRequest) return;
    setWorking(true);
    api.emails
      .startRosterStabilityRequest()
      .then(async (email) => {
        dispatch(emailsUpdate([email]));
        setNewMessageOpen(false);
        setFolder('all');
        setSelected(email.fromId);
        setRosterReplyTypingFromId(email.fromId);
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        const completedEmail = await api.emails.completeRosterStabilityRequest(email.id);
        dispatch(emailsUpdate([completedEmail]));
        setRosterStatus((current) => (current ? { ...current, available: false } : current));
      })
      .finally(() => {
        setRosterReplyTypingFromId(null);
        setWorking(false);
        void refreshRosterStatus();
      });
  }, [canCreateRosterStabilityRequest, dispatch, refreshRosterStatus, working]);

  const toggleArchive = (emailIds: number[]) => {
    setArchivedIds((current) => {
      const shouldUnarchive = emailIds.every((emailId) => current.includes(emailId));
      return shouldUnarchive
        ? current.filter((archivedId) => !emailIds.includes(archivedId))
        : [...new Set([...current, ...emailIds])];
    });
    setSelected(null);
  };

  return (
    <div id="inbox" className="inbox-dashboard">
      <main className="inbox-content">
        <aside className="inbox-conversations">
          <div className="inbox-conversations-toolbar">
            <header className="inbox-conversations-title">
              <h2>Chats</h2>
              <button
                type="button"
                className="inbox-new-message"
                onClick={() => {
                  void refreshRosterStatus();
                  setNewMessageOpen(true);
                }}
              >
                {canCreateRosterStabilityRequest && (
                  <span
                    className="inbox-new-message-info"
                    title="A new message action is available"
                    aria-label="A new message action is available"
                  >
                    <FaInfoCircle />
                  </span>
                )}
                New Message
              </button>
            </header>
            <div className="inbox-search-row">
              <label className="inbox-search">
                <FaSearch />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search conversations..."
                  aria-label="Search conversations"
                />
              </label>
              <button type="button" className="inbox-filter-button" aria-label="Filter chats">
                <FaFilter />
              </button>
            </div>
            <div className="inbox-chat-folders">
              <button
                type="button"
                className={cx('inbox-chats-nav', folder === 'all' && 'is-active')}
                aria-current={folder === 'all' ? 'page' : undefined}
                onClick={() => setFolder('all')}
              >
                <FaEnvelope />
                <span>All Messages</span>
                <strong>{conversations.length - archivedConversationCount}</strong>
              </button>
              <div className="inbox-chats-nav is-static">
                <FaUsers />
                <span>Team Invites</span>
                <strong>0</strong>
              </div>
              <button
                type="button"
                className={cx('inbox-chats-nav', folder === 'archived' && 'is-active')}
                aria-current={folder === 'archived' ? 'page' : undefined}
                onClick={() => setFolder('archived')}
              >
                <FaArchive />
                <span>Archived</span>
                {archivedConversationCount > 0 && <strong>{archivedConversationCount}</strong>}
              </button>
              <div className="inbox-folder-divider" aria-hidden="true" />
            </div>
          </div>
          <section className="inbox-list" aria-label="Conversations">
            {!visible.length && (
              <div className="inbox-empty">
                {search
                  ? 'No matching conversations.'
                  : folder === 'archived'
                    ? 'No archived chats.'
                    : 'Currently no messages.'}
              </div>
            )}
            {visible.map((email) => (
              <div
                key={email.fromId}
                role="button"
                tabIndex={0}
                className={cx(
                  'inbox-list-item',
                  selected === email.fromId && 'is-selected',
                  !email.read && 'is-unread',
                )}
                onClick={() => setSelected(email.fromId)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setSelected(email.fromId);
                  }
                }}
              >
                <span className="inbox-avatar-wrap">
                  <img
                    src={getSenderAvatar(email.from.name, email.from.role, email.from.team?.blazon)}
                    alt=""
                    className="inbox-avatar"
                    style={getTeamLogoAvatarStyle(email.from.role, email.from.team?.name)}
                    onError={useEmptyAvatar}
                  />
                  {!email.read && <span className="inbox-unread-dot" aria-label="Unread" />}
                </span>
                <span className="inbox-list-copy">
                  <span className="inbox-list-heading">
                    <strong>{email.from.name}</strong>
                    <time>{fmtDate(email.sentAt)}</time>
                  </span>
                  <span className="inbox-preview">
                    {preview(latestDialogueContent(email.dialogues) || '')}
                  </span>
                </span>
                {folder === 'archived' && (
                  <button
                    type="button"
                    className="inbox-list-archive-action"
                    title="Unarchive chat"
                    aria-label={`Unarchive chat with ${email.from.name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleArchive(email.emailIds);
                    }}
                  >
                    <FaBoxOpen />
                  </button>
                )}
              </div>
            ))}
          </section>
        </aside>

        <section className="inbox-detail">
          {!active && (
            <div className="inbox-empty inbox-detail-empty">
              <FaEnvelopeOpen />
              Currently no messages.
            </div>
          )}
          {active && (
            <div className="inbox-detail-layout">
              <div className="inbox-chat">
                <header className="inbox-chat-header">
                  <img
                    src={getSenderAvatar(
                      active.from.name,
                      active.from.role,
                      active.from.team?.blazon,
                    )}
                    alt=""
                    style={getTeamLogoAvatarStyle(active.from.role, active.from.team?.name)}
                    onError={useEmptyAvatar}
                  />
                  <div>
                    <h2>{active.from.name}</h2>
                  </div>
                  <button
                    type="button"
                    className="inbox-archive-button"
                    onClick={() => toggleArchive(active.emailIds)}
                    title={folder === 'archived' ? 'Unarchive chat' : 'Archive chat'}
                    aria-label={folder === 'archived' ? 'Unarchive chat' : 'Archive chat'}
                  >
                    {folder === 'archived' ? <FaBoxOpen /> : <FaArchive />}
                  </button>
                </header>

                <div ref={threadRef} className="inbox-thread">
                  {dialogues.map((dialogue, index) => {
                    const dialogueDate = new Date(dialogue.sentAt);
                    const previousDate = index > 0 ? new Date(dialogues[index - 1].sentAt) : null;
                    const showDateDivider =
                      index === 0 ||
                      !previousDate ||
                      format(dialogueDate, 'yyyy-MM-dd') !== format(previousDate, 'yyyy-MM-dd');

                    if (isTerminal(dialogue.content)) {
                      return null;
                    }

                    const fromPlayer = dialogue.fromId !== active.fromId;
                    return (
                      <React.Fragment key={dialogue.id}>
                        {showDateDivider && (
                          <div className="inbox-date-divider">
                            <span>{format(dialogueDate, 'MMMM d, yyyy')}</span>
                          </div>
                        )}
                        <div className={cx('inbox-chat-row', fromPlayer && 'is-player')}>
                          {!fromPlayer && (
                            <img
                              src={getSenderAvatar(
                                active.from.name,
                                active.from.role,
                                active.from.team?.blazon,
                              )}
                              alt=""
                              className="inbox-chat-avatar"
                              style={getTeamLogoAvatarStyle(
                                active.from.role,
                                active.from.team?.name,
                              )}
                              onError={useEmptyAvatar}
                            />
                          )}
                          <div className="inbox-chat-message-wrap">
                            <span className="inbox-chat-author">
                              {fromPlayer ? state.profile?.name : active.from.name}
                            </span>
                            <article className="inbox-message">
                              <ReactMarkdown
                                rehypePlugins={
                                  [rehypeRaw] as Parameters<
                                    typeof ReactMarkdown
                                  >[number]['remarkPlugins']
                                }
                                components={{
                                  button(props) {
                                    const { node, children, ...rest } = props;
                                    if (node.properties.dataIpcRoute === '/teammate-morale/reply')
                                      return null;
                                    const isTrialInformation =
                                      node.properties.dataTrialInformation === 'true';
                                    const isContractInformation =
                                      node.properties.dataContractInformation === 'true';
                                    const isInformationAttachment =
                                      isTrialInformation || isContractInformation;
                                    return (
                                      <button
                                        {...rest}
                                        disabled={
                                          !isInformationAttachment &&
                                          (closedEmailIds.has(dialogue.emailId) ||
                                            dialogue.completed ||
                                            working)
                                        }
                                        onClick={() => {
                                          if (isTrialInformation) {
                                            const rawBlazon = node.properties.dataTeamBlazon;
                                            api.window.send<ModalRequest>(
                                              Constants.WindowIdentifier.Modal,
                                              {
                                                target: '/trial-contract',
                                                payload: {
                                                  emailId: dialogue.emailId,
                                                  transferId: Number(
                                                    node.properties.dataTransferId,
                                                  ),
                                                  teamName: String(node.properties.dataTeamName),
                                                  teamBlazon:
                                                    rawBlazon && rawBlazon !== 'null'
                                                      ? String(rawBlazon)
                                                      : null,
                                                  series: Number(node.properties.dataSeries),
                                                  goalType: String(node.properties.dataGoalType),
                                                  goalValue: Number(node.properties.dataGoalValue),
                                                  replacedPlayer: String(
                                                    node.properties.dataReplacedPlayer,
                                                  ),
                                                  coachName: active.from.name,
                                                  coachSignatureFont: active.from.signatureFont,
                                                  readOnly:
                                                    dialogue.completed ||
                                                    closedEmailIds.has(dialogue.emailId) ||
                                                    readTrialTransfers.has(
                                                      Number(node.properties.dataTransferId),
                                                    ) ||
                                                    isTrialExpired,
                                                },
                                              },
                                              0,
                                            );
                                            return;
                                          }
                                          if (isContractInformation) {
                                            const rawBlazon = node.properties.dataTeamBlazon;
                                            api.window.send<ModalRequest>(
                                              Constants.WindowIdentifier.Modal,
                                              {
                                                target: '/contract-offer',
                                                payload: {
                                                  transferId: Number(
                                                    node.properties.dataTransferId,
                                                  ),
                                                  dialogueId: dialogue.id,
                                                  teamId: Number(node.properties.dataTeamId),
                                                  teamName: String(node.properties.dataTeamName),
                                                  teamBlazon:
                                                    rawBlazon && rawBlazon !== 'null'
                                                      ? String(rawBlazon)
                                                      : null,
                                                  coachName:
                                                    node.properties.dataCoachName &&
                                                    node.properties.dataCoachName !== 'undefined'
                                                      ? String(node.properties.dataCoachName)
                                                      : 'Head Coach',
                                                  coachSignatureFont: String(
                                                    node.properties.dataCoachSignatureFont,
                                                  ),
                                                  contractMonths: Number(
                                                    node.properties.dataContractMonths,
                                                  ),
                                                  playerRole: String(
                                                    node.properties.dataPlayerRole,
                                                  ),
                                                  trialResponseTier: Number(
                                                    node.properties.dataTrialResponseTier,
                                                  ),
                                                  offerSource:
                                                    node.properties.dataOfferSource === 'FACEIT' ||
                                                    node.properties.dataOfferSource === 'LEAGUE'
                                                      ? node.properties.dataOfferSource
                                                      : 'TRIAL',
                                                  isExtension:
                                                    node.properties.dataContractExtension ===
                                                    'true',
                                                  previousTierName: node.properties
                                                    .dataPreviousTierName
                                                    ? String(node.properties.dataPreviousTierName)
                                                    : null,
                                                  copyVariant: Number(
                                                    node.properties.dataCopyVariant ?? 0,
                                                  ),
                                                  postBenchClause:
                                                    node.properties.dataPostBenchClause === 'true',
                                                  postBenchMonths: Number(
                                                    node.properties.dataPostBenchMonths,
                                                  ),
                                                  rosterStabilityClause:
                                                    node.properties.dataRosterStabilityClause ===
                                                    'true',
                                                  rosterStabilityRequiredDepartures: Number(
                                                    node.properties
                                                      .dataRosterStabilityRequiredDepartures ?? 3,
                                                  ),
                                                  academyPromotionClause: node.properties
                                                    .dataAcademyPromotionClause
                                                    ? String(
                                                        node.properties.dataAcademyPromotionClause,
                                                      )
                                                    : null,
                                                  academyPromotionTarget: Number(
                                                    node.properties.dataAcademyPromotionTarget,
                                                  ),
                                                  academyParentName: node.properties
                                                    .dataAcademyParentName
                                                    ? String(node.properties.dataAcademyParentName)
                                                    : null,
                                                  expiresAt: String(node.properties.dataExpiresAt),
                                                  readOnly:
                                                    dialogue.completed ||
                                                    closedEmailIds.has(dialogue.emailId),
                                                },
                                              },
                                              0,
                                            );
                                            return;
                                          }
                                          setWorking(true);
                                          api.ipc
                                            .invoke(
                                              node.properties.dataIpcRoute as string,
                                              node.properties.dataPayload,
                                            )
                                            .then(() =>
                                              api.emails.updateDialogue({
                                                where: { id: dialogue.id },
                                                data: { completed: true },
                                              }),
                                            )
                                            .then((data) => dispatch(emailsUpdate([data])))
                                            .finally(() => setWorking(false));
                                        }}
                                      >
                                        {(isTrialInformation || isContractInformation) && (
                                          <span
                                            className="trial-attachment-symbol"
                                            aria-hidden="true"
                                          >
                                            <FaFileAlt />
                                            <FaPaperclip />
                                          </span>
                                        )}
                                        {children}
                                      </button>
                                    );
                                  },
                                }}
                              >
                                {normalizeCoachEmphasis(Dedent.dedent(dialogue.content))}
                              </ReactMarkdown>
                            </article>
                            <time>{fmtDate(dialogue.sentAt)}</time>
                          </div>
                          {fromPlayer && (
                            <img
                              src={playerAvatar}
                              alt=""
                              className="inbox-chat-avatar"
                              onError={useEmptyAvatar}
                            />
                          )}
                        </div>
                      </React.Fragment>
                    );
                  })}
                  {(trialReplyTyping || rosterReplyTypingFromId === active.fromId) && (
                    <div className="inbox-chat-row">
                      <img
                        src={
                          active?.from
                            ? getSenderAvatar(
                                active.from.name,
                                active.from.role,
                                active.from.team?.blazon,
                              )
                            : emptyAvatar
                        }
                        alt=""
                        className="inbox-chat-avatar"
                        style={getTeamLogoAvatarStyle(active?.from.role, active?.from.team?.name)}
                        onError={useEmptyAvatar}
                      />
                      <div className="inbox-chat-message-wrap">
                        <span className="inbox-chat-author">{active?.from.name}</span>
                        <div className="inbox-typing" aria-label="Coach is typing">
                          <i />
                          <i />
                          <i />
                        </div>
                      </div>
                    </div>
                  )}
                  {isFaceitOpeningChat && !hasPlayerReply && !threadClosed && (
                    <div className="inbox-reply-actions">
                      <button
                        className="btn btn-primary"
                        disabled={working}
                        onClick={() => respondToFaceitInvite('accept')}
                      >
                        Sure!
                      </button>
                      <button
                        className="btn btn-ghost"
                        disabled={working}
                        onClick={() => respondToFaceitInvite('decline')}
                      >
                        No thank you.
                      </button>
                    </div>
                  )}
                  {isTrialChat &&
                    trialTransferId > 0 &&
                    readTrialTransfers.has(trialTransferId) &&
                    !hasPlayerReply &&
                    !trialReplyTyping &&
                    !isTrialExpired &&
                    !threadClosed && (
                      <div className="inbox-reply-actions">
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={working}
                          onClick={() => respondToTrial('accept')}
                        >
                          Accept Trial
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          disabled={working}
                          onClick={() => respondToTrial('reject')}
                        >
                          Reject Trial
                        </button>
                      </div>
                    )}
                  {isFaceitOpeningChat &&
                    acceptedFaceitInvite &&
                    guideStorageKey &&
                    !guideDismissed && (
                      <Link
                        to="/faceit"
                        state={{
                          openIncomingFriendRequest: true,
                          skipFaceitLoadingAnimation: true,
                        }}
                        className="inbox-faceit-guide"
                        onClick={() => {
                          localStorage.setItem(guideStorageKey, 'true');
                          setGuideDismissed(true);
                        }}
                      >
                        <span className="inbox-faceit-guide-copy">
                          <strong>Friend request waiting</strong>
                          <small>Open FACEIT to respond</small>
                        </span>
                        <span className="inbox-faceit-guide-icon">
                          <FaArrowRight />
                        </span>
                      </Link>
                    )}
                </div>
              </div>
              {contactPlayer ? (
                <aside
                  className="inbox-coach-card"
                  aria-label={`${contactPlayer.name} player profile`}
                >
                  <div className="inbox-coach-portrait">
                    <img
                      src={contactPlayer.team?.blazon || 'resources://blazonry/noteam.svg'}
                      className="inbox-coach-portrait-team"
                      alt=""
                      aria-hidden="true"
                    />
                    <img
                      src={
                        contactPlayer.avatar ||
                        (isFaceitOpeningChat
                          ? getSenderAvatar(
                              active.from.name,
                              active.from.role,
                              active.from.team?.blazon,
                            )
                          : emptyAvatar)
                      }
                      className="inbox-coach-portrait-person"
                      alt={contactPlayer.name}
                      onError={useEmptyAvatar}
                    />
                  </div>
                  <div className="inbox-coach-copy">
                    <h3>{contactPlayer.name}</h3>
                    <div className="inbox-coach-meta">
                      <img
                        src={contactPlayer.team?.blazon || 'resources://blazonry/noteam.svg'}
                        alt=""
                      />
                      <span>{contactPlayer.team?.name || 'Free Agent'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{getPlayerRoleLabel(contactPlayer.role)}</span>
                    </div>
                    <button
                      type="button"
                      className="inbox-coach-team-link"
                      onClick={() =>
                        api.window.send<ModalRequest>(Constants.WindowIdentifier.Modal, {
                          target: '/transfer',
                          payload: contactPlayer.id,
                        })
                      }
                    >
                      <span>View Player</span>
                      <FaChevronRight aria-hidden="true" />
                    </button>
                  </div>
                </aside>
              ) : !contactPlayerId && !isFaceitOpeningChat && active.from.team ? (
                <aside
                  className="inbox-coach-card"
                  aria-label={`${active.from.name} coach profile`}
                >
                  <div className="inbox-coach-portrait">
                    <img
                      src={active.from.team.blazon || 'resources://blazonry/noteam.svg'}
                      className="inbox-coach-portrait-team"
                      alt=""
                      aria-hidden="true"
                    />
                    <img
                      src={getSenderAvatar(
                        active.from.name,
                        active.from.role,
                        active.from.team?.blazon,
                      )}
                      className="inbox-coach-portrait-person"
                      alt={active.from.name}
                      style={getTeamLogoAvatarStyle(active.from.role, active.from.team?.name)}
                      onError={useEmptyAvatar}
                    />
                  </div>
                  <div className="inbox-coach-copy">
                    <h3>{active.from.name}</h3>
                    <div className="inbox-coach-meta">
                      <img
                        src={active.from.team.blazon || 'resources://blazonry/noteam.svg'}
                        alt=""
                      />
                      <span>{active.from.team.name}</span>
                      <span aria-hidden="true">·</span>
                      <span>{getCoachTitle(active.from.role)}</span>
                    </div>
                    <Link
                      to={`/teams?teamId=${active.from.team.id}`}
                      className="inbox-coach-team-link"
                    >
                      <span>View Team</span>
                      <FaChevronRight aria-hidden="true" />
                    </Link>
                  </div>
                </aside>
              ) : null}
            </div>
          )}
        </section>
      </main>
      {newMessageOpen && (
        <div
          className="inbox-new-message-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !working) setNewMessageOpen(false);
          }}
        >
          <section
            className="inbox-new-message-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="inbox-new-message-title"
          >
            <header>
              <div>
                <small>NEW CONVERSATION</small>
                <h2 id="inbox-new-message-title">Select new message</h2>
              </div>
              <button
                type="button"
                aria-label="Close"
                disabled={working}
                onClick={() => setNewMessageOpen(false)}
              >
                ×
              </button>
            </header>
            {canCreateRosterStabilityRequest && rosterStatus?.coach ? (
              <div className="inbox-new-message-option">
                <div className="inbox-new-message-contact">
                  <div className="inbox-new-message-coach">
                    <span className="inbox-new-message-coach-portrait">
                      <img
                        src={rosterStatus.coach.teamBlazon || 'resources://blazonry/noteam.svg'}
                        alt=""
                      />
                      <img
                        src={getSenderAvatar(rosterStatus.coach.name, rosterStatus.coach.role)}
                        alt={rosterStatus.coach.name}
                        onError={useEmptyAvatar}
                      />
                    </span>
                    <span>
                      <strong>{rosterStatus.coach.name}</strong>
                      <small>
                        {rosterStatus.coach.teamName} · {getCoachTitle(rosterStatus.coach.role)}
                      </small>
                    </span>
                  </div>
                  <RosterStabilityHoldButton
                    disabled={working}
                    onComplete={requestRosterStabilityBenching}
                  />
                </div>
              </div>
            ) : (
              <div className="inbox-new-message-empty">
                There are currently no new message actions available.
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
