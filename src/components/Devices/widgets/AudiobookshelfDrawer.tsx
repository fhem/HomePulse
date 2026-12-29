import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Clock,
  Info,
  Library,
  List,
  ListOrdered,
  Play,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  AudiobookshelfApiError,
  fetchAbsActiveStates,
  fetchAbsCoverObjectUrl,
  fetchAbsItemDetails,
  fetchAbsItemsInProgress,
  fetchAbsLibraries,
  fetchAbsLibraryItems,
  findCurrentChapter,
  formatAbsRemaining,
  searchAbsLibrary,
  startAbsPlayback,
  type AbsInProgressItem,
  type AbsLibrary,
  type AbsLibraryItem,
  type AbsPodcastEpisode,
} from '../../../lib/fhem/audiobookshelf';
import { formatMediaDuration } from '../../../lib/fhem/multimedia';
import {
  useAudiobookshelfStore,
  type AbsActiveSession,
  type AbsChapter,
} from '../../../store/useAudiobookshelfStore';

type AbsDrawerTab = 'in_progress' | 'library' | 'chapters';

interface AudiobookshelfDrawerProps {
  castDeviceName: string;
  castDeviceAlias: string;
  username: string;
  activeSession: AbsActiveSession | undefined;
  livePositionSec: number;
  onJumpChapter: (chapter: AbsChapter) => void;
  onError: (message: string | null) => void;
}

function AbsCoverThumbnail({
  coverUrl,
  title,
}: {
  coverUrl: string;
  title: string;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void fetchAbsCoverObjectUrl(coverUrl, controller.signal).then((url) => {
      if (active && url) setSrc(url);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [coverUrl]);

  if (src) {
    return (
      <img
        src={src}
        alt=""
        title={title}
        className="abs-cover-img"
        loading="lazy"
      />
    );
  }
  return (
    <span className="abs-cover-fallback" aria-hidden="true">
      <BookOpen size={14} />
    </span>
  );
}

export function AudiobookshelfDrawer({
  castDeviceName,
  castDeviceAlias,
  username,
  activeSession,
  livePositionSec,
  onJumpChapter,
  onError,
}: AudiobookshelfDrawerProps) {
  const [tab, setTab] = useState<AbsDrawerTab>(
    activeSession ? 'chapters' : 'in_progress'
  );
  const [unmappedUser, setUnmappedUser] = useState<string | null>(null);
  const [loadingInProgress, setLoadingInProgress] = useState(false);
  const [inProgress, setInProgress] = useState<AbsInProgressItem[]>([]);

  const [libraries, setLibraries] = useState<AbsLibrary[]>([]);
  const [selectedLibraryId, setSelectedLibraryId] = useState<string>('');
  const [libraryItems, setLibraryItems] = useState<AbsLibraryItem[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedPodcast, setSelectedPodcast] = useState<AbsLibraryItem | null>(
    null
  );
  const [podcastEpisodes, setPodcastEpisodes] = useState<AbsPodcastEpisode[]>(
    []
  );
  const [loadingEpisodes, setLoadingEpisodes] = useState(false);
  const [dispatchingKey, setDispatchingKey] = useState<string | null>(null);
  const didHydrateFallbackRef = useRef(false);

  // If the active session ends while on the Chapters tab, switch back to Continue Listening
  useEffect(() => {
    if (!activeSession && tab === 'chapters') {
      setTab('in_progress');
    }
  }, [activeSession, tab]);

  // Debounce library search input (300ms)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const handleApiError = useCallback(
    (err: unknown, fallbackMsg: string) => {
      if ((err as Error)?.name === 'AbortError') return;
      if (
        err instanceof AudiobookshelfApiError &&
        err.code === 'ABS_TOKEN_NOT_CONFIGURED'
      ) {
        setUnmappedUser(err.username || username || 'current user');
        onError(null);
        return;
      }
      const msg = err instanceof Error ? err.message : fallbackMsg;
      onError(msg);
    },
    [username, onError]
  );

  const loadInProgress = useCallback(
    async (signal?: AbortSignal) => {
      setLoadingInProgress(true);
      try {
        const items = await fetchAbsItemsInProgress(signal);
        setUnmappedUser(null);
        setInProgress(items);
        onError(null);
      } catch (err) {
        handleApiError(err, 'Unable to load Audiobookshelf Continue Listening list.');
      } finally {
        setLoadingInProgress(false);
      }
    },
    [handleApiError, onError]
  );

  // Hydrate fallback helper state at most once on mount if no retained MQTT session
  // is present yet (never re-fetch after clearActiveSession when stopping playback).
  useEffect(() => {
    if (didHydrateFallbackRef.current) return;
    if (activeSession) {
      didHydrateFallbackRef.current = true;
      return;
    }
    didHydrateFallbackRef.current = true;
    const controller = new AbortController();
    void fetchAbsActiveStates(controller.signal)
      .then((sessions) => {
        if (Object.keys(sessions).length > 0) {
          useAudiobookshelfStore.getState().hydrateRemoteSessions(sessions);
        }
      })
      .catch(() => {
        // Ignore fallback hydration failure; MQTT retained state is primary
      });
    return () => controller.abort();
  }, [activeSession]);

  // Load Continue Listening when drawer mounts or when switching to Continue Listening
  useEffect(() => {
    if (tab !== 'in_progress') return;
    const controller = new AbortController();
    void loadInProgress(controller.signal);
    return () => controller.abort();
  }, [tab, username, loadInProgress]);

  // Load libraries when Library & Search tab is selected
  useEffect(() => {
    if (tab !== 'library' || libraries.length > 0 || unmappedUser) return;
    const controller = new AbortController();
    setLoadingLibrary(true);
    void fetchAbsLibraries(controller.signal)
      .then((libs) => {
        setUnmappedUser(null);
        setLibraries(libs);
        if (libs.length > 0) {
          setSelectedLibraryId((prev) => prev || libs[0].id);
        }
        onError(null);
      })
      .catch((err) => {
        handleApiError(err, 'Unable to load Audiobookshelf libraries.');
      })
      .finally(() => {
        setLoadingLibrary(false);
      });
    return () => controller.abort();
  }, [tab, libraries.length, unmappedUser, handleApiError, onError]);

  // Browse or search selected library items
  useEffect(() => {
    if (tab !== 'library' || !selectedLibraryId || unmappedUser) return;
    const controller = new AbortController();
    setLoadingLibrary(true);
    const req = debouncedQuery
      ? searchAbsLibrary(selectedLibraryId, debouncedQuery, controller.signal)
      : fetchAbsLibraryItems(selectedLibraryId, controller.signal);

    void req
      .then((items) => {
        setLibraryItems(items);
        onError(null);
      })
      .catch((err) => {
        handleApiError(err, 'Unable to fetch Audiobookshelf library items.');
      })
      .finally(() => {
        setLoadingLibrary(false);
      });

    return () => controller.abort();
  }, [tab, selectedLibraryId, debouncedQuery, unmappedUser, handleApiError, onError]);

  // Reset podcast drill-down when changing library or searching
  useEffect(() => {
    setSelectedPodcast(null);
    setPodcastEpisodes([]);
  }, [selectedLibraryId, debouncedQuery]);

  // Load podcast episodes when a podcast show is selected
  useEffect(() => {
    if (tab !== 'library' || !selectedPodcast || unmappedUser) return;
    const controller = new AbortController();
    setLoadingEpisodes(true);
    void fetchAbsItemDetails(selectedPodcast.itemId, controller.signal)
      .then((details) => {
        setPodcastEpisodes(details.episodes.filter((ep) => ep.hasAudioFile));
        onError(null);
      })
      .catch((err) => {
        handleApiError(err, 'Unable to load podcast episodes.');
      })
      .finally(() => {
        setLoadingEpisodes(false);
      });
    return () => controller.abort();
  }, [tab, selectedPodcast, unmappedUser, handleApiError, onError]);

  const handlePlayItem = async (
    itemId: string,
    startTime?: number,
    episodeId?: string
  ) => {
    if (!username.trim()) {
      onError('Sign in to HomePulse before starting Audiobookshelf playback.');
      return;
    }
    const busyKey = episodeId ? `${itemId}:${episodeId}` : itemId;
    setDispatchingKey(busyKey);
    onError(null);
    try {
      const resp = await startAbsPlayback({
        itemId,
        episodeId,
        castDevice: castDeviceName,
        username: username.trim(),
        startTime,
      });

      const now = Date.now();
      useAudiobookshelfStore.getState().setActiveSession(castDeviceName, {
        sessionId: resp.sessionId,
        itemId: resp.itemId,
        ...(resp.episodeId ? { episodeId: resp.episodeId } : {}),
        username: resp.username,
        title: resp.title,
        author: resp.author,
        duration: resp.duration,
        chapters: resp.chapters,
        lastSyncedTime: resp.currentTime,
        lastSyncedAt: now,
        coverUrl: resp.coverUrl,
        pendingResumeSeekTime:
          resp.currentTime > 5 ? Math.floor(resp.currentTime) : null,
      });

      if (resp.chapters.length > 0) {
        setTab('chapters');
      }
    } catch (err) {
      handleApiError(err, 'Unable to start Audiobookshelf playback on Cast device.');
    } finally {
      setDispatchingKey(null);
    }
  };

  const activeLibrary = libraries.find((l) => l.id === selectedLibraryId);

  const currentChapterInfo = activeSession
    ? findCurrentChapter(activeSession.chapters, livePositionSec)
    : null;

  return (
    <div
      className="media-drawer abs-drawer"
      aria-label={`Audiobookshelf browser for ${castDeviceAlias}`}
    >
      <div className="media-ml-header">
        <span className="media-ml-target">
          <BookOpen size={11} />
          Audiobookshelf · <strong>{username || 'Not signed in'}</strong>
        </span>
        {tab === 'in_progress' && !unmappedUser && (
          <button
            type="button"
            className="media-subtab-icon"
            onClick={() => void loadInProgress()}
            disabled={loadingInProgress}
            title="Refresh Continue Listening"
            aria-label="Refresh Audiobookshelf Continue Listening"
          >
            <RefreshCw size={11} />
          </button>
        )}
      </div>

      {/* Non-blocking Unmapped User Informational Notice */}
      {unmappedUser ? (
        <div className="abs-unmapped-notice" role="status">
          <Info size={14} />
          <div className="abs-unmapped-copy">
            <strong>Audiobookshelf account not linked for {unmappedUser}</strong>
            <span>
              Ask an administrator to map your HomePulse username via{' '}
              <code>HOMEPULSE_ABS_USER_TOKENS</code> or{' '}
              <code>HOMEPULSE_ABS_TOKEN_{unmappedUser.toUpperCase()}</code>.
            </span>
          </div>
        </div>
      ) : (
        <>
          {/* Drawer Sub-Tabs: Continue Listening | Library & Search | Chapters */}
          <div className="media-subtabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'in_progress'}
              className={`media-subtab ${tab === 'in_progress' ? 'is-active' : ''}`}
              onClick={() => setTab('in_progress')}
            >
              <Clock size={11} />
              Continue Listening
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'library'}
              className={`media-subtab ${tab === 'library' ? 'is-active' : ''}`}
              onClick={() => setTab('library')}
            >
              <Library size={11} />
              Library &amp; Search
            </button>
            {activeSession && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'chapters'}
                className={`media-subtab ${tab === 'chapters' ? 'is-active' : ''}`}
                onClick={() => setTab('chapters')}
              >
                <ListOrdered size={11} />
                Chapters ({activeSession.chapters.length})
              </button>
            )}
          </div>

          {/* Tab 1: Continue Listening */}
          {tab === 'in_progress' && (
            <div className="media-drawer-section" role="tabpanel">
              {loadingInProgress && inProgress.length === 0 ? (
                <div className="media-empty-note">
                  Loading Continue Listening…
                </div>
              ) : inProgress.length === 0 ? (
                <div className="media-empty-note">
                  No audiobooks currently in progress for {username}.
                </div>
              ) : (
                <div className="media-list-scroll">
                  {inProgress.map((item) => {
                    const rowKey = item.episodeId
                      ? `${item.itemId}:${item.episodeId}`
                      : item.itemId;
                    const displayTitle = item.episodeTitle || item.title;
                    const displaySubtitle = item.episodeTitle
                      ? [item.title, item.author].filter(Boolean).join(' · ')
                      : item.author;
                    const hasProgress = item.progress > 0 || item.currentTime > 0;
                    const pct = Math.round(item.progress * 100);
                    const isBusy = dispatchingKey === rowKey;
                    return (
                      <div key={rowKey} className="abs-item-card">
                        <AbsCoverThumbnail
                          coverUrl={item.coverUrl}
                          title={displayTitle}
                        />
                        <div className="media-list-info">
                          <span className="media-list-title">{displayTitle}</span>
                          {displaySubtitle && (
                            <span className="media-list-meta">{displaySubtitle}</span>
                          )}
                          <div className="abs-progress-row">
                            {hasProgress ? (
                              <>
                                <div className="abs-progress-track">
                                  <div
                                    className="abs-progress-fill"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <span className="abs-remaining-label tabular">
                                  {pct}% ·{' '}
                                  {formatAbsRemaining(item.duration, item.currentTime)}
                                </span>
                              </>
                            ) : (
                              <span className="abs-remaining-label tabular">
                                In progress
                                {item.duration > 0
                                  ? ` · ${formatMediaDuration(item.duration) ?? ''}`
                                  : ''}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="media-row-play-btn"
                          disabled={dispatchingKey !== null}
                          onClick={() =>
                            void handlePlayItem(
                              item.itemId,
                              item.currentTime > 0 ? item.currentTime : undefined,
                              item.episodeId
                            )
                          }
                          title={`Resume "${displayTitle}" on ${castDeviceAlias}`}
                          aria-label={`Resume ${displayTitle}`}
                        >
                          <Play size={11} />
                          {isBusy && <span className="sr-only">Loading</span>}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Tab 2: Library & Search */}
          {tab === 'library' && (
            <div className="media-drawer-section" role="tabpanel">
              {libraries.length > 0 && (
                <div className="media-input-row">
                  <span className="media-row-label">Library</span>
                  <select
                    className="media-input-select"
                    aria-label="Select Audiobookshelf library"
                    value={selectedLibraryId}
                    onChange={(e) => setSelectedLibraryId(e.target.value)}
                  >
                    {libraries.map((lib) => (
                      <option key={lib.id} value={lib.id}>
                        {lib.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="media-search-box">
                <Search size={11} />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search title, author, or series…"
                  aria-label="Search Audiobookshelf library"
                />
              </div>

              {selectedPodcast ? (
                <>
                  <div className="abs-podcast-header">
                    <button
                      type="button"
                      className="abs-back-btn"
                      onClick={() => setSelectedPodcast(null)}
                      aria-label="Back to podcast list"
                    >
                      <ArrowLeft size={12} />
                      Back
                    </button>
                    <span className="abs-podcast-title" title={selectedPodcast.title}>
                      {selectedPodcast.title}
                    </span>
                  </div>

                  {loadingEpisodes ? (
                    <div className="media-empty-note">Loading episodes…</div>
                  ) : podcastEpisodes.length === 0 ? (
                    <div className="media-empty-note">
                      No downloaded episodes available for this podcast.
                    </div>
                  ) : (
                    <div className="media-list-scroll">
                      {podcastEpisodes.map((ep) => {
                        const epKey = `${selectedPodcast.itemId}:${ep.id}`;
                        const epTag =
                          ep.season && ep.episode
                            ? `S${ep.season}E${ep.episode}`
                            : ep.episode
                              ? `Ep. ${ep.episode}`
                              : null;
                        const pubDate = ep.publishedAt
                          ? new Date(ep.publishedAt).toLocaleDateString()
                          : null;
                        return (
                          <div key={ep.id} className="abs-item-card">
                            <div className="media-list-info">
                              <span className="media-list-title">
                                {ep.title}
                                {epTag && (
                                  <span className="media-mini-badge">
                                    {epTag}
                                  </span>
                                )}
                              </span>
                              <span className="media-list-meta tabular">
                                {[
                                  pubDate,
                                  ep.duration > 0
                                    ? formatMediaDuration(ep.duration)
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="media-row-play-btn"
                              disabled={dispatchingKey !== null}
                              onClick={() =>
                                void handlePlayItem(
                                  selectedPodcast.itemId,
                                  undefined,
                                  ep.id
                                )
                              }
                              title={`Play "${ep.title}" on ${castDeviceAlias}`}
                              aria-label={`Play ${ep.title}`}
                            >
                              <Play size={11} />
                              {dispatchingKey === epKey && (
                                <span className="sr-only">Loading</span>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : loadingLibrary && libraryItems.length === 0 ? (
                <div className="media-empty-note">Loading library items…</div>
              ) : libraryItems.length === 0 ? (
                <div className="media-empty-note">
                  {debouncedQuery
                    ? `No items found for "${debouncedQuery}".`
                    : 'No items in this library.'}
                </div>
              ) : (
                <div className="media-list-scroll">
                  {libraryItems.map((item) => {
                    const isPodcast =
                      item.mediaType === 'podcast' ||
                      activeLibrary?.mediaType === 'podcast';
                    return (
                      <div key={item.itemId} className="abs-item-card">
                        <AbsCoverThumbnail
                          coverUrl={item.coverUrl}
                          title={item.title}
                        />
                        <div className="media-list-info">
                          <span className="media-list-title">
                            {item.title}
                            {item.series && (
                              <span className="media-mini-badge">
                                {item.series}
                              </span>
                            )}
                            {isPodcast &&
                              typeof item.episodeCount === 'number' && (
                                <span className="media-mini-badge">
                                  {item.episodeCount} ep.
                                </span>
                              )}
                          </span>
                          <span className="media-list-meta tabular">
                            {[
                              item.author,
                              !isPodcast && item.duration > 0
                                ? formatMediaDuration(item.duration)
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </div>
                        <div className="abs-item-actions">
                          {isPodcast && (
                            <button
                              type="button"
                              className="abs-episodes-btn"
                              onClick={() => setSelectedPodcast(item)}
                              title={`Browse episodes of "${item.title}"`}
                              aria-label={`Episodes of ${item.title}`}
                            >
                              <List size={11} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="media-row-play-btn"
                            disabled={dispatchingKey !== null}
                            onClick={() => void handlePlayItem(item.itemId)}
                            title={
                              isPodcast
                                ? `Play latest episode of "${item.title}" on ${castDeviceAlias}`
                                : `Play "${item.title}" on ${castDeviceAlias}`
                            }
                            aria-label={`Play ${item.title}`}
                          >
                            <Play size={11} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Tab 3: Active Session Chapters */}
          {tab === 'chapters' && activeSession && (
            <div className="media-drawer-section" role="tabpanel">
              {activeSession.chapters.length === 0 ? (
                <div className="media-empty-note">
                  No chapter markers available for this audiobook.
                </div>
              ) : (
                <div className="media-list-scroll">
                  {activeSession.chapters.map((ch, idx) => {
                    const isCurrent = currentChapterInfo?.index === idx;
                    return (
                      <button
                        key={`${ch.id}-${ch.start}`}
                        type="button"
                        className={`abs-chapter-row ${isCurrent ? 'is-current' : ''}`}
                        onClick={() => onJumpChapter(ch)}
                        title={`Jump to ${ch.title}`}
                      >
                        <span className="abs-chapter-title">{ch.title}</span>
                        <span className="abs-chapter-time tabular">
                          {formatMediaDuration(ch.start) ?? '0:00'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
