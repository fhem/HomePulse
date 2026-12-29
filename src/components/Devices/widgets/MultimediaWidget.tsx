import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  BookOpen,
  Cast,
  ChevronLeft,
  ChevronRight,
  Disc,
  Folder,
  FolderOpen,
  Info,
  ListMusic,
  Lock,
  MessageSquare,
  Minus,
  Music,
  Pause,
  Play,
  Plus,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Send,
  Shuffle,
  SkipBack,
  SkipForward,
  Speaker,
  Square,
  Star,
  Tv,
  User,
  Volume1,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import {
  AudiobookshelfApiError,
  closeAbsSession,
  computeRelativeSeekTarget,
  extractGoogleCastPosition,
  findCurrentChapter,
  syncAbsSession,
} from '../../../lib/fhem/audiobookshelf';
import {
  buildMediaListBrowseDirCmd,
  buildMediaListPlayArtistCmd,
  buildMediaListPlayFolderCmd,
  buildMediaListPlayPlaylistCmd,
  buildMediaListPlayTrackCmd,
  fuzzyMatchScore,
  getMediaListMeta,
  isMediaListDevice,
  resolveMediaListForPlayer,
  type MediaListArtistPlayMode,
} from '../../../lib/fhem/mediaList';
import {
  formatMediaDuration,
  getMultimediaMeta,
  type MultimediaDeviceKind,
  type MultimediaPlaybackState,
  type MultimediaSelector,
  type SpotifySearchType,
} from '../../../lib/fhem/multimedia';
import {
  useAudiobookshelfStore,
  type AbsActiveSession,
  type AbsChapter,
} from '../../../store/useAudiobookshelfStore';
import { useAuthStore } from '../../../store/useAuthStore';
import { useDeviceStore } from '../../../store/useDeviceStore';
import { useSettingsStore } from '../../../store/useSettingsStore';
import type { FhemDevice } from '../../../types/fhem';
import { AudiobookshelfDrawer } from './AudiobookshelfDrawer';

interface MultimediaWidgetProps {
  device: FhemDevice;
  onCommand: (device: string, command: string, value: string) => void;
}

type MediaDrawerTab = 'spotify' | 'collection' | 'audiobookshelf' | null;
type SpotifySubTab = 'playlists' | 'search';
type CollectionSubTab = 'playlists' | 'artists' | 'folders';

function getToneClass(state: MultimediaPlaybackState): string {
  switch (state) {
    case 'playing':
    case 'buffering':
      return 'tone-playing';
    case 'paused':
      return 'tone-paused';
    case 'off':
      return 'tone-off';
    case 'offline':
      return 'tone-offline';
    default:
      return 'tone-idle';
  }
}

function DeviceKindIcon({ kind }: { kind: MultimediaDeviceKind }) {
  switch (kind) {
    case 'tv':
      return <Tv size={20} />;
    case 'avr':
      return <Radio size={20} />;
    case 'speaker':
      return <Speaker size={20} />;
    case 'cast':
      return <Cast size={20} />;
    default:
      return <Music size={20} />;
  }
}

export function MultimediaWidget({ device, onCommand }: MultimediaWidgetProps) {
  const meta = useMemo(() => getMultimediaMeta(device), [device]);

  // Audiobookshelf feature gate (enabled ONLY when HOMEPULSE_ABS_ENABLED=true on fhempy googlecast)
  const audiobookshelfEnabled = useSettingsStore((s) => s.audiobookshelfEnabled);
  const showAudiobookshelf = audiobookshelfEnabled && meta.isGoogleCast;
  const authUsername = useAuthStore((s) => s.session?.username ?? '');
  const activeAbsSession = useAudiobookshelfStore((s) =>
    showAudiobookshelf ? s.activeSessions[device.name] : undefined
  );
  const [absError, setAbsError] = useState<string | null>(null);
  const prevPlaybackStateRef = useRef<MultimediaPlaybackState>(meta.playbackState);
  const closingSessionIdRef = useRef<string | null>(null);
  const latestDeviceRef = useRef<FhemDevice>(device);
  latestDeviceRef.current = device;

  // Granular MediaList discovery: only subscribe to structural deviceIds + active MediaList slice
  const deviceIds = useDeviceStore((s) => s.deviceIds);
  const [selectedMediaListName, setSelectedMediaListName] = useState<string>('');

  const { mediaListOptions, activeMediaListName } = useMemo(() => {
    const all = useDeviceStore.getState().devices;
    const lists = deviceIds
      .map((id) => all[id])
      .filter((d): d is FhemDevice => Boolean(d && isMediaListDevice(d)));
    const resolved = resolveMediaListForPlayer(
      device,
      lists,
      selectedMediaListName || null
    );
    return {
      mediaListOptions: lists.map((m) => ({ name: m.name, alias: m.alias })),
      activeMediaListName: resolved?.name ?? null,
    };
  }, [deviceIds, device, selectedMediaListName]);

  const mediaListDevice = useDeviceStore((s) =>
    activeMediaListName ? s.devices[activeMediaListName] : undefined
  );
  const mediaListMeta = useMemo(
    () =>
      mediaListDevice ? getMediaListMeta(mediaListDevice, device) : null,
    [mediaListDevice, device]
  );

  // Volume state
  const initialVol = meta.volumePercent ?? 40;
  const [draftVolPct, setDraftVolPct] = useState<number>(initialVol);
  const volDraggingRef = useRef(false);
  const lastNonZeroVolRef = useRef<number>(initialVol > 0 ? initialVol : 40);

  // Cover art error fallback state
  const [coverFailed, setCoverFailed] = useState(false);

  // Manual selector inputs (keyed by selector command name)
  const [manualInputs, setManualInputs] = useState<Record<string, string>>({});

  // Speak TTS state
  const [showSpeak, setShowSpeak] = useState(false);
  const [speakText, setSpeakText] = useState('');

  // Drawer states (Spotify & MediaList Collection)
  const [activeDrawer, setActiveDrawer] = useState<MediaDrawerTab>(null);
  const [spotifyTab, setSpotifyTab] = useState<SpotifySubTab>('playlists');
  const [spotifyPlaylistFilter, setSpotifyPlaylistFilter] = useState('');
  const [spotifyManualPlaylist, setSpotifyManualPlaylist] = useState('');
  const [spotifySearchType, setSpotifySearchType] =
    useState<SpotifySearchType>('track');
  const [spotifySearchQuery, setSpotifySearchQuery] = useState('');
  const [spotifyManualDevice, setSpotifyManualDevice] = useState('');

  const [collectionTab, setCollectionTab] =
    useState<CollectionSubTab>('playlists');
  const [mlPlaylistFilter, setMlPlaylistFilter] = useState('');
  const [mlArtistQuery, setMlArtistQuery] = useState('');
  const [mlFolderFilter, setMlFolderFilter] = useState('');

  useEffect(() => {
    setCoverFailed(false);
  }, [meta.coverArtUrl]);

  useEffect(() => {
    if (!volDraggingRef.current && meta.volumePercent !== null) {
      setDraftVolPct(meta.volumePercent);
    }
    if (meta.volumePercent !== null && meta.volumePercent > 0) {
      lastNonZeroVolRef.current = meta.volumePercent;
    }
  }, [meta.volumePercent]);

  // Close Audiobookshelf drawer if feature flag disables it
  useEffect(() => {
    if (!showAudiobookshelf && activeDrawer === 'audiobookshelf') {
      setActiveDrawer(null);
    }
  }, [showAudiobookshelf, activeDrawer]);

  const absSeekCommand = meta.seekCommand ?? 'seek';
  const liveCastPositionSec = useMemo(
    () => (showAudiobookshelf ? extractGoogleCastPosition(device) : null),
    [showAudiobookshelf, device]
  );
  const effectiveAbsPositionSec =
    liveCastPositionSec ?? activeAbsSession?.lastSyncedTime ?? 0;
  const currentAbsChapterInfo = useMemo(
    () =>
      activeAbsSession
        ? findCurrentChapter(activeAbsSession.chapters, effectiveAbsPositionSec)
        : null,
    [activeAbsSession, effectiveAbsPositionSec]
  );
  const isAbsSessionOwner = Boolean(
    activeAbsSession &&
      authUsername &&
      activeAbsSession.username.toLowerCase() === authUsername.toLowerCase()
  );

  const performAbsSync = useCallback(
    async (session: AbsActiveSession, currentTimeSec: number) => {
      if (
        !authUsername ||
        session.username.toLowerCase() !== authUsername.toLowerCase()
      ) {
        return;
      }
      const now = Date.now();
      const timeListened = Math.max(
        0,
        Math.round((now - session.lastSyncedAt) / 1000)
      );
      useAudiobookshelfStore
        .getState()
        .updateSessionSync(device.name, currentTimeSec, now);
      try {
        await syncAbsSession(session.sessionId, {
          currentTime: currentTimeSec,
          timeListened,
          duration: session.duration,
          itemId: session.itemId,
          episodeId: session.episodeId,
        });
      } catch (err) {
        if (
          err instanceof AudiobookshelfApiError &&
          (err.status === 404 || err.code === 'ABS_SESSION_NOT_FOUND')
        ) {
          useAudiobookshelfStore.getState().clearActiveSession(device.name);
          return;
        }
        setAbsError(
          err instanceof Error
            ? `Audiobookshelf sync error: ${err.message}`
            : 'Unable to sync Audiobookshelf playback progress.'
        );
      }
    },
    [authUsername, device.name]
  );

  const performAbsClose = useCallback(
    async (session: AbsActiveSession, currentTimeSec: number) => {
      if (closingSessionIdRef.current === session.sessionId) return;
      closingSessionIdRef.current = session.sessionId;
      const now = Date.now();
      const timeListened = Math.max(
        0,
        Math.round((now - session.lastSyncedAt) / 1000)
      );
      useAudiobookshelfStore.getState().clearActiveSession(device.name);
      try {
        if (
          authUsername &&
          session.username.toLowerCase() === authUsername.toLowerCase()
        ) {
          await closeAbsSession(session.sessionId, {
            castDevice: device.name,
            itemId: session.itemId,
            episodeId: session.episodeId,
            currentTime: currentTimeSec,
            timeListened,
            duration: session.duration,
          });
        }
      } catch (err) {
        // Closing a session that Audiobookshelf already closed/expired (HTTP 404) is idempotent
        if (
          err instanceof AudiobookshelfApiError &&
          (err.status === 404 || err.code === 'ABS_SESSION_NOT_FOUND')
        ) {
          return;
        }
        setAbsError(
          err instanceof Error
            ? `Audiobookshelf session close error: ${err.message}`
            : 'Unable to close Audiobookshelf session.'
        );
      } finally {
        if (closingSessionIdRef.current === session.sessionId) {
          closingSessionIdRef.current = null;
        }
      }
    },
    [authUsername, device.name]
  );

  // 1. Auto-seek once upon first PLAYING transition when resuming an audiobook (currentTime > 5)
  useEffect(() => {
    if (!showAudiobookshelf || !activeAbsSession) return;
    const pendingSeek = activeAbsSession.pendingResumeSeekTime;
    if (
      meta.playbackState === 'playing' &&
      typeof pendingSeek === 'number' &&
      pendingSeek > 5
    ) {
      useAudiobookshelfStore.getState().clearPendingResumeSeek(device.name);
      onCommand(device.name, absSeekCommand, String(Math.floor(pendingSeek)));
    }
  }, [
    showAudiobookshelf,
    activeAbsSession?.sessionId,
    activeAbsSession?.pendingResumeSeekTime,
    meta.playbackState,
    device.name,
    absSeekCommand,
    onCommand,
  ]);

  // 2. Periodic 30s progress sync while Cast device is PLAYING
  useEffect(() => {
    if (
      !showAudiobookshelf ||
      !activeAbsSession ||
      !isAbsSessionOwner ||
      meta.playbackState !== 'playing'
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      const latestSession =
        useAudiobookshelfStore.getState().activeSessions[device.name];
      if (!latestSession) return;
      const livePos =
        extractGoogleCastPosition(latestDeviceRef.current) ??
        latestSession.lastSyncedTime;
      void performAbsSync(latestSession, livePos);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [
    showAudiobookshelf,
    activeAbsSession?.sessionId,
    isAbsSessionOwner,
    meta.playbackState,
    device.name,
    performAbsSync,
  ]);

  // 3. Immediate sync on transition to PAUSED/IDLE/STOPPED + close on STOPPED or end-of-book
  useEffect(() => {
    const prevState = prevPlaybackStateRef.current;
    prevPlaybackStateRef.current = meta.playbackState;

    if (!showAudiobookshelf || !activeAbsSession || !isAbsSessionOwner) return;

    const wasPlaying = prevState === 'playing' || prevState === 'buffering';
    const pos = liveCastPositionSec ?? activeAbsSession.lastSyncedTime;

    // End-of-book detection (currentTime >= duration - 5) — only while actively playing
    // so a stale position reading from a previously played longer track cannot close a new track
    if (
      (wasPlaying || meta.playbackState === 'playing') &&
      activeAbsSession.duration > 5 &&
      liveCastPositionSec !== null &&
      liveCastPositionSec > 0 &&
      liveCastPositionSec >= activeAbsSession.duration - 5
    ) {
      void performAbsClose(activeAbsSession, activeAbsSession.duration);
      return;
    }

    if (wasPlaying && meta.playbackState === 'stopped') {
      void performAbsClose(activeAbsSession, pos);
    } else if (
      wasPlaying &&
      (meta.playbackState === 'paused' || meta.playbackState === 'idle')
    ) {
      void performAbsSync(activeAbsSession, pos);
    }
  }, [
    showAudiobookshelf,
    activeAbsSession,
    isAbsSessionOwner,
    meta.playbackState,
    liveCastPositionSec,
    performAbsSync,
    performAbsClose,
  ]);

  const handleAbsRelativeSeek = (deltaSec: number) => {
    if (!activeAbsSession) return;
    const target = computeRelativeSeekTarget(
      effectiveAbsPositionSec,
      deltaSec,
      activeAbsSession.duration > 0 ? activeAbsSession.duration : meta.durationSec
    );
    onCommand(device.name, absSeekCommand, String(target));
    useAudiobookshelfStore
      .getState()
      .updateSessionSync(device.name, target, Date.now());
  };

  const handleAbsJumpChapter = (chapter: AbsChapter) => {
    if (!activeAbsSession) return;
    const target = Math.max(0, Math.floor(chapter.start));
    onCommand(device.name, absSeekCommand, String(target));
    void performAbsSync(activeAbsSession, target);
  };

  const handleAbsStepChapter = (direction: -1 | 1) => {
    if (!activeAbsSession || activeAbsSession.chapters.length === 0) return;
    const curIdx = currentAbsChapterInfo?.index ?? 0;
    const nextIdx = Math.min(
      activeAbsSession.chapters.length - 1,
      Math.max(0, curIdx + direction)
    );
    const targetChapter = activeAbsSession.chapters[nextIdx];
    if (targetChapter) {
      handleAbsJumpChapter(targetChapter);
    }
  };

  const handleStopClick = () => {
    if (meta.stopCommand) {
      onCommand(device.name, 'state', meta.stopCommand);
    }
    if (showAudiobookshelf && activeAbsSession) {
      void performAbsClose(activeAbsSession, effectiveAbsPositionSec);
    }
  };

  const volSpan = meta.volumeMax - meta.volumeMin || 100;
  const pctStep = Math.max(
    1,
    Math.min(10, Math.round((meta.volumeStep / volSpan) * 100) || 1)
  );

  const commitVolumePercent = (pct: number) => {
    if (!meta.volumeCommand) return;
    const clampedPct = Math.min(100, Math.max(0, Math.round(pct)));
    const rawTarget = meta.volumeMin + (clampedPct / 100) * volSpan;
    const stepped =
      meta.volumeMin +
      Math.round((rawTarget - meta.volumeMin) / meta.volumeStep) *
        meta.volumeStep;
    const clampedRaw = Math.min(
      meta.volumeMax,
      Math.max(meta.volumeMin, stepped)
    );
    const normalizedPct = Math.round(
      ((clampedRaw - meta.volumeMin) / volSpan) * 100
    );
    setDraftVolPct(normalizedPct);
    if (normalizedPct > 0) {
      lastNonZeroVolRef.current = normalizedPct;
    }
    onCommand(device.name, meta.volumeCommand, String(clampedRaw));
  };

  const handleVolumeStep = (deltaPct: number) => {
    if (deltaPct < 0 && meta.volDownCommand) {
      onCommand(device.name, 'state', meta.volDownCommand);
      return;
    }
    if (deltaPct > 0 && meta.volUpCommand) {
      onCommand(device.name, 'state', meta.volUpCommand);
      return;
    }
    if (meta.volumeCommand) {
      commitVolumePercent(draftVolPct + deltaPct);
    }
  };

  const handleMuteToggle = () => {
    if (meta.muteCommand) {
      if (meta.muteCommand.toLowerCase() === 'mutet') {
        onCommand(device.name, 'state', meta.muteCommand);
      } else {
        onCommand(
          device.name,
          meta.muteCommand,
          meta.isMuted ? meta.muteOffValue : meta.muteOnValue
        );
      }
      return;
    }
    if (meta.volumeCommand) {
      if (draftVolPct > 0 && !meta.isMuted) {
        lastNonZeroVolRef.current = draftVolPct;
        commitVolumePercent(0);
      } else {
        commitVolumePercent(lastNonZeroVolRef.current || 40);
      }
    }
  };

  const handlePowerToggle = () => {
    if (meta.isPowerOn && meta.powerOffCommand) {
      onCommand(device.name, 'state', meta.powerOffCommand);
    } else if (!meta.isPowerOn && meta.powerOnCommand) {
      onCommand(device.name, 'state', meta.powerOnCommand);
    }
  };

  const handleSpeakSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = speakText.trim();
    if (!clean || !meta.speakCommand) return;
    onCommand(device.name, meta.speakCommand, clean);
    setSpeakText('');
    setShowSpeak(false);
  };

  const handleManualSelectorSubmit = (
    e: FormEvent,
    selector: MultimediaSelector
  ) => {
    e.preventDefault();
    const val = (manualInputs[selector.command] ?? '').trim();
    if (!val) return;
    onCommand(device.name, selector.command, val);
    setManualInputs((prev) => ({ ...prev, [selector.command]: '' }));
  };

  // Spotify handlers
  const handleSpotifyPlayPlaylist = (nameOrUri: string, uri?: string) => {
    const sp = meta.spotify;
    if (!sp) return;
    if (sp.playlistCommand && !nameOrUri.startsWith('spotify:')) {
      onCommand(device.name, sp.playlistCommand, nameOrUri);
    } else if (sp.playUriCommand && uri) {
      onCommand(device.name, sp.playUriCommand, uri);
    } else if (sp.playlistCommand) {
      onCommand(device.name, sp.playlistCommand, nameOrUri);
    }
  };

  const handleSpotifySearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const sp = meta.spotify;
    const q = spotifySearchQuery.trim();
    if (!sp || !q) return;
    const typeCmd = sp.searchTypeCommands[spotifySearchType];
    if (sp.searchCommand) {
      onCommand(device.name, sp.searchCommand, `${spotifySearchType} ${q}`);
    } else if (typeCmd) {
      onCommand(device.name, typeCmd, q);
    } else {
      onCommand(device.name, 'search', `${spotifySearchType} ${q}`);
    }
  };

  const handleSpotifyTransfer = (target: string) => {
    const sp = meta.spotify;
    const clean = target.trim();
    if (!sp || !clean) return;
    onCommand(device.name, sp.transferCommand ?? 'transferPlayback', clean);
  };

  // MediaList (98_MediaList) filtered collections
  const filteredMlPlaylists = useMemo(() => {
    if (!mediaListMeta) return [];
    const q = mlPlaylistFilter.trim().toLowerCase();
    if (!q) return mediaListMeta.playlists;
    return mediaListMeta.playlists.filter((pl) =>
      pl.name.toLowerCase().includes(q)
    );
  }, [mediaListMeta, mlPlaylistFilter]);

  const filteredMlArtists = useMemo(() => {
    if (!mediaListMeta) return [];
    const q = mlArtistQuery.trim();
    if (!q) return mediaListMeta.artists;
    return mediaListMeta.artists
      .map((artist) => ({
        artist,
        score: fuzzyMatchScore(q, artist.name),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.artist);
  }, [mediaListMeta, mlArtistQuery]);

  const filteredMlFolders = useMemo(() => {
    if (!mediaListMeta) return [];
    const q = mlFolderFilter.trim().toLowerCase();
    if (!q) return mediaListMeta.folders;
    return mediaListMeta.folders.filter((f) =>
      f.name.toLowerCase().includes(q)
    );
  }, [mediaListMeta, mlFolderFilter]);

  const filteredMlTracks = useMemo(() => {
    if (!mediaListMeta) return [];
    const q = mlFolderFilter.trim().toLowerCase();
    if (!q) return mediaListMeta.tracks;
    return mediaListMeta.tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.artist || '').toLowerCase().includes(q) ||
        (t.album || '').toLowerCase().includes(q)
    );
  }, [mediaListMeta, mlFolderFilter]);

  const filteredSpotifyPlaylists = useMemo(() => {
    if (!meta.spotify) return [];
    const q = spotifyPlaylistFilter.trim().toLowerCase();
    if (!q) return meta.spotify.playlists;
    return meta.spotify.playlists.filter(
      (pl) =>
        pl.name.toLowerCase().includes(q) ||
        (pl.owner || '').toLowerCase().includes(q)
    );
  }, [meta.spotify, spotifyPlaylistFilter]);

  const dispatchMediaList = (spec: {
    device: string;
    command: string;
    value: string;
  }) => {
    onCommand(spec.device, spec.command, spec.value);
  };

  const handlePlayArtist = (artistName: string, mode: MediaListArtistPlayMode) => {
    if (!mediaListDevice) return;
    dispatchMediaList(
      buildMediaListPlayArtistCmd(mediaListDevice, artistName, mode, device.name)
    );
  };

  const handleOpenArtistFolder = (folderPath: string) => {
    if (!mediaListDevice) return;
    dispatchMediaList(buildMediaListBrowseDirCmd(mediaListDevice, folderPath));
    setCollectionTab('folders');
  };

  const toneClass = getToneClass(meta.playbackState);
  const primaryTitle =
    meta.playbackState === 'off'
      ? meta.modelName || device.alias
      : activeAbsSession?.title ||
        meta.title ||
        meta.station ||
        meta.appName ||
        meta.modelName ||
        device.alias;

  const secondaryLine =
    meta.playbackState === 'off'
      ? 'Standby'
      : activeAbsSession
        ? [
            activeAbsSession.author,
            currentAbsChapterInfo?.chapter.title,
          ]
            .filter(Boolean)
            .join(' · ') || 'Audiobookshelf'
        : meta.title
        ? [meta.artist, meta.album].filter(Boolean).join(' · ') ||
          meta.station ||
          meta.appName ||
          meta.modelName ||
          meta.stateLabel
        : meta.station
          ? meta.appName && meta.appName !== meta.station
            ? meta.appName
            : meta.statusText || meta.modelName || meta.stateLabel
          : meta.appName
            ? meta.statusText || meta.modelName || meta.stateLabel
            : meta.statusText ||
              (!meta.isOnline ? 'Disconnected' : 'Ready to play');

  const showStationBadge =
    meta.playbackState !== 'off' &&
    Boolean(meta.station) &&
    meta.station !== primaryTitle &&
    meta.station !== secondaryLine;

  const prevCmd = meta.prevCommand ?? meta.rewindCommand;
  const nextCmd = meta.nextCommand ?? meta.skipCommand;
  const hasTransport = Boolean(
    prevCmd || meta.playCommand || meta.pauseCommand || meta.stopCommand || nextCmd
  );
  const hasVolumeBar = Boolean(
    meta.volumeCommand ||
      meta.volUpCommand ||
      meta.volDownCommand ||
      meta.muteCommand
  );
  const showVolStepButtons = Boolean(
    meta.volDownCommand || meta.volUpCommand || meta.volumeCommand
  );
  const displayPosSec = activeAbsSession
    ? effectiveAbsPositionSec
    : meta.positionSec;
  const displayDurSec =
    activeAbsSession && activeAbsSession.duration > 0
      ? activeAbsSession.duration
      : meta.durationSec;
  const displayProgressPct =
    activeAbsSession && displayDurSec && displayDurSec > 0
      ? Math.min(
          100,
          Math.max(0, Math.round(((displayPosSec ?? 0) / displayDurSec) * 100))
        )
      : meta.progressPercent;
  const showProgress =
    meta.playbackState !== 'off' &&
    (displayProgressPct !== null ||
      (displayDurSec !== null && displayDurSec > 0));
  const posLabel = formatMediaDuration(displayPosSec);
  const durLabel = formatMediaDuration(displayDurSec);
  const effectivelyMuted =
    meta.isMuted || (meta.volumeCommand !== null && draftVolPct <= 0);
  const hasCoverArt = Boolean(meta.coverArtUrl && !coverFailed);

  const hasQuickActions = Boolean(
    showAudiobookshelf ||
      meta.spotify ||
      mediaListMeta ||
      meta.startSpotifyCommand ||
      meta.quitAppCommand ||
      meta.speakCommand
  );

  return (
    <div className="media-widget" data-media-state={meta.playbackState}>
      {/* Now Playing / Cover Art / Device Hero */}
      <div className="media-hero">
        <div
          className={`media-art-badge ${toneClass} ${
            hasCoverArt ? 'has-cover' : ''
          }`}
          aria-hidden="true"
        >
          {hasCoverArt ? (
            <>
              <img
                src={meta.coverArtUrl!}
                alt=""
                className="media-cover-img"
                loading="lazy"
                onError={() => setCoverFailed(true)}
              />
              {meta.isPlaying && (
                <span className="media-cover-eq">
                  <span className="media-eq">
                    <span />
                    <span />
                    <span />
                  </span>
                </span>
              )}
            </>
          ) : !meta.isOnline ? (
            <WifiOff size={20} />
          ) : meta.isPlaying ? (
            <span className="media-eq">
              <span />
              <span />
              <span />
            </span>
          ) : (
            <DeviceKindIcon kind={meta.deviceKind} />
          )}
        </div>

        <div className="media-info">
          <div className="media-title" title={primaryTitle}>
            {primaryTitle}
          </div>
          <div className="media-subtitle" title={secondaryLine}>
            {secondaryLine}
          </div>
          {showStationBadge && (
            <div className="media-station-badge" title={meta.station!}>
              <Radio size={10} />
              <span>{meta.station}</span>
            </div>
          )}
        </div>

        <div className="media-hero-end">
          <span className={`media-state-pill ${toneClass}`}>
            {meta.stateLabel}
          </span>
          {meta.isPowerOn !== null && (
            <button
              type="button"
              className={`media-power-btn ${meta.isPowerOn ? 'is-on' : ''}`}
              onClick={handlePowerToggle}
              title={
                meta.isPowerOn
                  ? `Turn off ${device.alias}`
                  : `Turn on ${device.alias}`
              }
              aria-label={`Toggle power for ${device.alias}`}
            >
              <Power size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Spotify Error Banner (always visible when an error is reported) */}
      {meta.spotify?.errorMessage && (
        <div className="media-alert-bar is-error" role="alert">
          <AlertTriangle size={13} />
          <span>Spotify: {meta.spotify.errorMessage}</span>
        </div>
      )}

      {/* Optional Playback Progress Bar */}
      {showProgress && (
        <div className="media-progress">
          <div className="media-progress-track">
            <div
              className={`media-progress-fill ${toneClass}`}
              style={{ width: `${displayProgressPct ?? 0}%` }}
            />
          </div>
          {(posLabel || durLabel) && (
            <div className="media-progress-times tabular">
              <span>{posLabel ?? '0:00'}</span>
              <span>{durLabel ?? ''}</span>
            </div>
          )}
        </div>
      )}

      {/* Playback Transport Bar */}
      {hasTransport && (
        <div
          className="media-transport"
          role="group"
          aria-label={`${device.alias} playback controls`}
        >
          {prevCmd && (
            <button
              type="button"
              className="media-transport-btn"
              onClick={() => onCommand(device.name, 'state', prevCmd)}
              title="Previous / Rewind"
              aria-label="Previous"
            >
              <SkipBack size={15} />
            </button>
          )}

          {meta.playCommand && (
            <button
              type="button"
              className={`media-transport-btn is-primary ${
                meta.isPlaying ? 'is-active' : ''
              }`}
              onClick={() => onCommand(device.name, 'state', meta.playCommand!)}
              title="Play"
              aria-label="Play"
              aria-pressed={meta.isPlaying}
            >
              <Play size={16} />
            </button>
          )}

          {meta.pauseCommand && (
            <button
              type="button"
              className={`media-transport-btn ${
                meta.playbackState === 'paused' ? 'is-active-paused' : ''
              }`}
              onClick={() =>
                onCommand(device.name, 'state', meta.pauseCommand!)
              }
              title="Pause"
              aria-label="Pause"
              aria-pressed={meta.playbackState === 'paused'}
            >
              <Pause size={15} />
            </button>
          )}

          {meta.stopCommand && (
            <button
              type="button"
              className="media-transport-btn"
              onClick={handleStopClick}
              title="Stop"
              aria-label="Stop"
            >
              <Square size={13} />
            </button>
          )}

          {nextCmd && (
            <button
              type="button"
              className="media-transport-btn"
              onClick={() => onCommand(device.name, 'state', nextCmd)}
              title="Next / Skip"
              aria-label="Next"
            >
              <SkipForward size={15} />
            </button>
          )}
        </div>
      )}

      {/* Active Audiobookshelf Session Seek (-15s / +30s) & Chapter Navigation Controls */}
      {showAudiobookshelf && activeAbsSession && (
        <div
          className="abs-session-controls"
          role="group"
          aria-label="Audiobookshelf playback controls"
        >
          <div className="abs-session-meta">
            <BookOpen size={11} />
            <span className="abs-session-chapter" title={currentAbsChapterInfo?.chapter.title || activeAbsSession.title}>
              {currentAbsChapterInfo
                ? currentAbsChapterInfo.chapter.title
                : activeAbsSession.title}
            </span>
            <span className="abs-session-user-pill">
              {activeAbsSession.username}
            </span>
          </div>
          <div className="abs-seek-bar">
            {activeAbsSession.chapters.length > 0 && (
              <button
                type="button"
                className="abs-seek-btn"
                disabled={(currentAbsChapterInfo?.index ?? 0) <= 0}
                onClick={() => handleAbsStepChapter(-1)}
                title="Previous chapter"
                aria-label="Previous chapter"
              >
                <ChevronLeft size={12} />
                <span>Prev Ch</span>
              </button>
            )}
            <button
              type="button"
              className="abs-seek-btn tabular"
              onClick={() => handleAbsRelativeSeek(-15)}
              title="Rewind 15 seconds"
              aria-label="Seek back 15 seconds"
            >
              <RotateCcw size={11} />
              <span>-15s</span>
            </button>
            <button
              type="button"
              className="abs-seek-btn tabular"
              onClick={() => handleAbsRelativeSeek(30)}
              title="Forward 30 seconds"
              aria-label="Seek forward 30 seconds"
            >
              <RotateCw size={11} />
              <span>+30s</span>
            </button>
            {activeAbsSession.chapters.length > 0 && (
              <button
                type="button"
                className="abs-seek-btn"
                disabled={
                  (currentAbsChapterInfo?.index ?? 0) >=
                  activeAbsSession.chapters.length - 1
                }
                onClick={() => handleAbsStepChapter(1)}
                title="Next chapter"
                aria-label="Next chapter"
              >
                <span>Next Ch</span>
                <ChevronRight size={12} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Volume Control Row (Mute, -/+, Slider) */}
      {hasVolumeBar && (
        <div className="media-volume">
          <button
            type="button"
            className={`media-vol-btn ${effectivelyMuted ? 'is-muted' : ''}`}
            onClick={handleMuteToggle}
            disabled={!meta.muteCommand && !meta.volumeCommand}
            title={effectivelyMuted ? 'Unmute' : 'Mute'}
            aria-label={effectivelyMuted ? 'Unmute' : 'Mute'}
          >
            {effectivelyMuted ? (
              <VolumeX size={15} />
            ) : draftVolPct < 50 ? (
              <Volume1 size={15} />
            ) : (
              <Volume2 size={15} />
            )}
          </button>

          {showVolStepButtons && (
            <button
              type="button"
              className="media-vol-step-btn"
              onClick={() => handleVolumeStep(-5)}
              title="Volume Down"
              aria-label="Volume down"
            >
              <Minus size={12} />
            </button>
          )}

          {meta.volumeCommand && (
            <input
              type="range"
              className="range-slider media-volume-slider"
              min={0}
              max={100}
              step={pctStep}
              value={draftVolPct}
              aria-label={`${device.alias} volume`}
              onPointerDown={() => {
                volDraggingRef.current = true;
              }}
              onChange={(e) => {
                setDraftVolPct(Number(e.target.value));
              }}
              onPointerUp={(e) => {
                volDraggingRef.current = false;
                commitVolumePercent(Number(e.currentTarget.value));
              }}
              onKeyUp={(e) => {
                commitVolumePercent(Number(e.currentTarget.value));
              }}
            />
          )}

          {showVolStepButtons && (
            <button
              type="button"
              className="media-vol-step-btn"
              onClick={() => handleVolumeStep(5)}
              title="Volume Up"
              aria-label="Volume up"
            >
              <Plus size={12} />
            </button>
          )}

          {(meta.volumeCommand || meta.volumePercent !== null) && (
            <span className="media-vol-val tabular">
              {meta.isMuted ? 'Mute' : `${draftVolPct}%`}
            </span>
          )}
        </div>
      )}

      {/* Selection Controls: Source/Input, Station, Favorites, Scenes, Apps (list or manual entry) */}
      {meta.selectors.map((selector) => {
        // Quick-pick chips for compact Favorite/Preset lists
        if (
          selector.kind === 'favorite' &&
          selector.options.length > 0 &&
          selector.options.length <= 8
        ) {
          return (
            <div key={selector.command} className="media-chip-row">
              <span className="media-row-label">
                <Star size={11} />
                {selector.label === 'Preset' ? 'Preset' : 'Fav'}
              </span>
              <div className="media-chips">
                {selector.options.map((opt) => {
                  const isCurrent =
                    selector.currentValue !== null &&
                    selector.currentValue.toLowerCase() ===
                      opt.value.toLowerCase();
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      className={`media-chip ${isCurrent ? 'is-active' : ''}`}
                      title={opt.tooltip ?? `Select ${opt.label}`}
                      onClick={() =>
                        onCommand(device.name, selector.command, opt.value)
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        }

        // Dropdown select when options are enumerated by FHEM
        if (selector.options.length > 0) {
          return (
            <div key={selector.command} className="media-input-row">
              <span className="media-row-label">{selector.label}</span>
              <select
                className="media-input-select"
                value={selector.currentValue ?? ''}
                aria-label={`${device.alias} ${selector.label.toLowerCase()}`}
                onChange={(e) => {
                  if (e.target.value) {
                    onCommand(device.name, selector.command, e.target.value);
                  }
                }}
              >
                {!selector.currentValue && (
                  <option value="">
                    Select {selector.label.toLowerCase()}…
                  </option>
                )}
                {selector.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          );
        }

        // Manual entry fallback when the FHEM command has no predefined list
        if (selector.allowManualEntry) {
          const draft = manualInputs[selector.command] ?? '';
          return (
            <form
              key={selector.command}
              className="media-input-row media-manual-form"
              onSubmit={(e) => handleManualSelectorSubmit(e, selector)}
            >
              <span className="media-row-label">{selector.label}</span>
              <input
                type="text"
                className="media-manual-input"
                value={draft}
                onChange={(e) =>
                  setManualInputs((prev) => ({
                    ...prev,
                    [selector.command]: e.target.value,
                  }))
                }
                placeholder={selector.placeholder}
                aria-label={`Enter ${selector.label.toLowerCase()} for ${device.alias}`}
              />
              <button
                type="submit"
                className="media-manual-send"
                disabled={!draft.trim()}
                title={`Set ${selector.command}`}
                aria-label={`Apply ${selector.label.toLowerCase()}`}
              >
                <Send size={11} />
              </button>
            </form>
          );
        }

        return null;
      })}

      {/* Feature Tabs & Quick Actions (Audiobookshelf / Spotify / Collection / Speak / Quit App) */}
      {hasQuickActions && (
        <div className="media-quick-row">
          {showAudiobookshelf && (
            <button
              type="button"
              className={`media-quick-btn ${
                activeDrawer === 'audiobookshelf' ? 'is-active' : ''
              }`}
              onClick={() =>
                setActiveDrawer((prev) =>
                  prev === 'audiobookshelf' ? null : 'audiobookshelf'
                )
              }
              aria-expanded={activeDrawer === 'audiobookshelf'}
              title={`Browse Audiobookshelf and play on ${device.alias}`}
            >
              <BookOpen size={12} />
              <span>Audiobookshelf</span>
            </button>
          )}

          {meta.spotify && (
            <button
              type="button"
              className={`media-quick-btn ${
                activeDrawer === 'spotify' ? 'is-active' : ''
              }`}
              onClick={() =>
                setActiveDrawer((prev) =>
                  prev === 'spotify' ? null : 'spotify'
                )
              }
              aria-expanded={activeDrawer === 'spotify'}
              title="Open Spotify playlists, search & device transfer"
            >
              <Music size={12} />
              <span>Spotify</span>
            </button>
          )}

          {mediaListMeta && (
            <button
              type="button"
              className={`media-quick-btn ${
                activeDrawer === 'collection' ? 'is-active' : ''
              }`}
              onClick={() =>
                setActiveDrawer((prev) =>
                  prev === 'collection' ? null : 'collection'
                )
              }
              aria-expanded={activeDrawer === 'collection'}
              title={`Browse FHEM MediaList (${mediaListMeta.deviceAlias}) and play on ${device.alias}`}
            >
              <FolderOpen size={12} />
              <span>Collection</span>
            </button>
          )}

          {meta.startSpotifyCommand && !meta.spotify && (
            <button
              type="button"
              className={`media-quick-btn ${
                meta.appName?.toLowerCase() === 'spotify' ? 'is-active' : ''
              }`}
              onClick={() =>
                onCommand(device.name, 'state', meta.startSpotifyCommand!)
              }
              title="Start Spotify"
            >
              <Music size={12} />
              <span>Spotify</span>
            </button>
          )}

          {meta.speakCommand && (
            <button
              type="button"
              className={`media-quick-btn ${showSpeak ? 'is-active' : ''}`}
              onClick={() => setShowSpeak((v) => !v)}
              title="Text-to-Speech announcement"
              aria-expanded={showSpeak}
            >
              <MessageSquare size={12} />
              <span>Speak</span>
            </button>
          )}

          {meta.quitAppCommand && (
            <button
              type="button"
              className="media-quick-btn"
              onClick={() =>
                onCommand(device.name, 'state', meta.quitAppCommand!)
              }
              title="Quit active cast app"
            >
              <X size={12} />
              <span>Quit App</span>
            </button>
          )}
        </div>
      )}

      {/* Expandable Inline TTS Speak Input */}
      {showSpeak && meta.speakCommand && (
        <form className="media-speak-form" onSubmit={handleSpeakSubmit}>
          <input
            type="text"
            className="media-speak-input"
            value={speakText}
            onChange={(e) => setSpeakText(e.target.value)}
            placeholder={`Speak on ${device.alias}…`}
            maxLength={240}
            aria-label={`Text to speak on ${device.alias}`}
          />
          <button
            type="submit"
            className="media-speak-send"
            disabled={!speakText.trim()}
            title="Send speech announcement"
            aria-label="Send speech"
          >
            <Send size={13} />
          </button>
        </form>
      )}

      {/* Expandable Audiobookshelf Source Browser Drawer (fhempy googlecast only) */}
      {showAudiobookshelf && activeDrawer === 'audiobookshelf' && (
        <AudiobookshelfDrawer
          castDeviceName={device.name}
          castDeviceAlias={device.alias}
          username={authUsername}
          activeSession={activeAbsSession}
          livePositionSec={effectiveAbsPositionSec}
          onJumpChapter={handleAbsJumpChapter}
          onError={setAbsError}
        />
      )}

      {/* Expandable Spotify Drawer (Playlists, Search, Playback Redirect) */}
      {activeDrawer === 'spotify' && meta.spotify && (
        <div className="media-drawer" aria-label="Spotify browser">
          {/* Redirect Playback to Another Device */}
          {meta.spotify.canTransfer && (
            <div className="media-drawer-transfer">
              <span className="media-drawer-label">
                <Speaker size={11} />
                Output
              </span>
              {meta.spotify.devices.length > 0 ? (
                <select
                  className="media-input-select"
                  aria-label="Redirect Spotify playback to device"
                  value={
                    meta.spotify.devices.find((d) => d.isActive)?.name ??
                    meta.spotify.activeDeviceName ??
                    ''
                  }
                  onChange={(e) => {
                    if (e.target.value) handleSpotifyTransfer(e.target.value);
                  }}
                >
                  {!meta.spotify.activeDeviceName && (
                    <option value="">Select playback device…</option>
                  )}
                  {meta.spotify.devices.map((dev) => (
                    <option key={dev.id} value={dev.name}>
                      {dev.name}
                      {dev.type ? ` (${dev.type})` : ''}
                      {dev.isActive ? ' ●' : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <form
                  className="media-inline-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!spotifyManualDevice.trim()) return;
                    handleSpotifyTransfer(spotifyManualDevice);
                    setSpotifyManualDevice('');
                  }}
                >
                  <input
                    type="text"
                    className="media-manual-input"
                    value={spotifyManualDevice}
                    onChange={(e) => setSpotifyManualDevice(e.target.value)}
                    placeholder="Target Spotify device name…"
                    aria-label="Target Spotify playback device"
                  />
                  <button
                    type="submit"
                    className="media-manual-send"
                    disabled={!spotifyManualDevice.trim()}
                    title="Transfer Spotify playback"
                  >
                    <Send size={11} />
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Spotify Sub-Tabs */}
          <div className="media-subtabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={spotifyTab === 'playlists'}
              className={`media-subtab ${
                spotifyTab === 'playlists' ? 'is-active' : ''
              }`}
              onClick={() => setSpotifyTab('playlists')}
            >
              <ListMusic size={11} />
              Playlists ({meta.spotify.playlists.length})
            </button>
            {meta.spotify.canSearch && (
              <button
                type="button"
                role="tab"
                aria-selected={spotifyTab === 'search'}
                className={`media-subtab ${
                  spotifyTab === 'search' ? 'is-active' : ''
                }`}
                onClick={() => setSpotifyTab('search')}
              >
                <Search size={11} />
                Search
              </button>
            )}
            {meta.spotify.refreshPlaylistsCommand && (
              <button
                type="button"
                className="media-subtab-icon"
                title="Refresh Spotify playlists"
                aria-label="Refresh Spotify playlists"
                onClick={() =>
                  onCommand(
                    device.name,
                    'state',
                    meta.spotify!.refreshPlaylistsCommand!
                  )
                }
              >
                <RefreshCw size={11} />
              </button>
            )}
          </div>

          {/* Spotify Personal Playlists */}
          {spotifyTab === 'playlists' && (
            <div className="media-drawer-section" role="tabpanel">
              {meta.spotify.playlists.length > 0 ? (
                <>
                  <div className="media-search-box">
                    <Search size={11} />
                    <input
                      type="search"
                      value={spotifyPlaylistFilter}
                      onChange={(e) => setSpotifyPlaylistFilter(e.target.value)}
                      placeholder="Filter personal playlists…"
                      aria-label="Filter Spotify playlists"
                    />
                  </div>
                  <div className="media-list-scroll">
                    {filteredSpotifyPlaylists.length === 0 ? (
                      <div className="media-empty-note">
                        No playlists match &ldquo;{spotifyPlaylistFilter}&rdquo;.
                      </div>
                    ) : (
                      filteredSpotifyPlaylists.map((pl) => (
                        <div key={pl.id} className="media-list-row">
                          <div className="media-list-info">
                            <span className="media-list-title">{pl.name}</span>
                            <span className="media-list-meta tabular">
                              {pl.trackCount !== null &&
                                `${pl.trackCount} tracks`}
                              {pl.trackCount !== null && pl.owner ? ' · ' : ''}
                              {pl.owner || ''}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="media-row-play-btn"
                            onClick={() =>
                              handleSpotifyPlayPlaylist(pl.name, pl.uri)
                            }
                            title={`Play playlist ${pl.name}`}
                            aria-label={`Play Spotify playlist ${pl.name}`}
                          >
                            <Play size={11} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <form
                  className="media-inline-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!spotifyManualPlaylist.trim()) return;
                    handleSpotifyPlayPlaylist(spotifyManualPlaylist.trim());
                    setSpotifyManualPlaylist('');
                  }}
                >
                  <input
                    type="text"
                    className="media-manual-input"
                    value={spotifyManualPlaylist}
                    onChange={(e) => setSpotifyManualPlaylist(e.target.value)}
                    placeholder="Enter Spotify playlist name or URI…"
                    aria-label="Spotify playlist name or URI"
                  />
                  <button
                    type="submit"
                    className="media-manual-send"
                    disabled={!spotifyManualPlaylist.trim()}
                    title="Play playlist"
                  >
                    <Play size={11} />
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Spotify Search (Tracks, Albums, Artists, Playlists) */}
          {spotifyTab === 'search' && meta.spotify.canSearch && (
            <div className="media-drawer-section" role="tabpanel">
              <div className="media-type-pills" role="group" aria-label="Spotify search category">
                {(['track', 'album', 'artist', 'playlist'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`media-type-pill ${
                      spotifySearchType === t ? 'is-active' : ''
                    }`}
                    onClick={() => setSpotifySearchType(t)}
                  >
                    {t === 'track'
                      ? 'Tracks'
                      : t === 'album'
                        ? 'Albums'
                        : t === 'artist'
                          ? 'Artists'
                          : 'Playlists'}
                  </button>
                ))}
              </div>

              <form
                className="media-inline-form"
                onSubmit={handleSpotifySearchSubmit}
              >
                <input
                  type="search"
                  className="media-manual-input"
                  value={spotifySearchQuery}
                  onChange={(e) => setSpotifySearchQuery(e.target.value)}
                  placeholder={`Search Spotify ${spotifySearchType}s…`}
                  aria-label="Spotify search query"
                />
                <button
                  type="submit"
                  className="media-manual-send"
                  disabled={!spotifySearchQuery.trim()}
                  title="Search Spotify"
                  aria-label="Run Spotify search"
                >
                  <Search size={11} />
                </button>
              </form>

              {meta.spotify.searchResults.length > 0 && (
                <div className="media-list-scroll">
                  {meta.spotify.searchResults.map((item) => (
                    <div key={item.id} className="media-list-row">
                      <div className="media-list-info">
                        <span className="media-list-title">
                          {item.title}
                          <span className="media-mini-badge">{item.type}</span>
                        </span>
                        {item.subtitle && (
                          <span className="media-list-meta">
                            {item.subtitle}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="media-row-play-btn"
                        onClick={() =>
                          onCommand(
                            device.name,
                            meta.spotify!.playUriCommand ?? 'playContextByURI',
                            item.uri
                          )
                        }
                        title={`Play ${item.title}`}
                        aria-label={`Play ${item.title}`}
                      >
                        <Play size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Expandable 98_MediaList (2026) Music Collection Drawer */}
      {activeDrawer === 'collection' && mediaListMeta && mediaListDevice && (
        <div
          className="media-drawer"
          aria-label={`Music collection via ${mediaListMeta.deviceAlias}`}
        >
          <div className="media-ml-header">
            <span className="media-ml-target">
              <Speaker size={11} />
              Plays on: <strong>{device.alias}</strong>
              {mediaListMeta.isDedicatedPlayer && (
                <span className="media-mini-badge is-good">Dedicated</span>
              )}
            </span>
            {mediaListOptions.length > 1 && (
              <select
                className="media-ml-select"
                aria-label="Select MediaList library"
                value={mediaListMeta.deviceName}
                onChange={(e) => setSelectedMediaListName(e.target.value)}
              >
                {mediaListOptions.map((opt) => (
                  <option key={opt.name} value={opt.name}>
                    {opt.alias}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Collection Sub-Tabs: Playlists | Artists | Folders */}
          <div className="media-subtabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={collectionTab === 'playlists'}
              className={`media-subtab ${
                collectionTab === 'playlists' ? 'is-active' : ''
              }`}
              onClick={() => setCollectionTab('playlists')}
            >
              <ListMusic size={11} />
              Playlists ({mediaListMeta.playlists.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={collectionTab === 'artists'}
              className={`media-subtab ${
                collectionTab === 'artists' ? 'is-active' : ''
              }`}
              onClick={() => setCollectionTab('artists')}
            >
              <User size={11} />
              Artists ({mediaListMeta.artists.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={collectionTab === 'folders'}
              className={`media-subtab ${
                collectionTab === 'folders' ? 'is-active' : ''
              }`}
              onClick={() => setCollectionTab('folders')}
            >
              <Folder size={11} />
              Folders
            </button>
          </div>

          {/* 1. Saved Playlists (with Track Count + Protected Indicator + 1-Click Play on Tile Device) */}
          {collectionTab === 'playlists' && (
            <div className="media-drawer-section" role="tabpanel">
              <div className="media-search-box">
                <Search size={11} />
                <input
                  type="search"
                  value={mlPlaylistFilter}
                  onChange={(e) => setMlPlaylistFilter(e.target.value)}
                  placeholder="Filter saved playlists…"
                  aria-label="Filter MediaList playlists"
                />
              </div>

              {filteredMlPlaylists.length === 0 ? (
                <div className="media-empty-note">
                  {mediaListMeta.playlists.length === 0
                    ? 'No saved playlists reported by MediaList.'
                    : `No playlists match "${mlPlaylistFilter}".`}
                </div>
              ) : (
                <div className="media-list-scroll">
                  {filteredMlPlaylists.map((pl) => (
                    <div key={pl.id} className="media-list-row">
                      <div className="media-list-info">
                        <span className="media-list-title">
                          {pl.name}
                          {pl.isProtected && (
                            <span
                              className="media-protected-badge"
                              title="Protected playlist"
                            >
                              <Lock size={9} />
                              Protected
                            </span>
                          )}
                        </span>
                        {pl.trackCount !== null && (
                          <span className="media-list-meta tabular">
                            {pl.trackCount}{' '}
                            {pl.trackCount === 1 ? 'track' : 'tracks'}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="media-row-play-btn"
                        onClick={() =>
                          dispatchMediaList(
                            buildMediaListPlayPlaylistCmd(
                              mediaListDevice,
                              pl.name,
                              device.name
                            )
                          )
                        }
                        title={`Play "${pl.name}" on ${device.alias}`}
                        aria-label={`Play playlist ${pl.name}`}
                      >
                        <Play size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 2. Artists (Fuzzy Search + Random / Latest / All Albums / Open Folder) */}
          {collectionTab === 'artists' && (
            <div className="media-drawer-section" role="tabpanel">
              <div className="media-search-box">
                <Search size={11} />
                <input
                  type="search"
                  value={mlArtistQuery}
                  onChange={(e) => setMlArtistQuery(e.target.value)}
                  placeholder="Search artist (fuzzy / imprecise spelling)…"
                  aria-label="Search MediaList artists"
                />
              </div>

              {filteredMlArtists.length > 0 ? (
                <div className="media-list-scroll">
                  {filteredMlArtists.map((artist) => (
                    <div key={artist.name} className="media-artist-row">
                      <div className="media-list-info">
                        <span className="media-list-title">{artist.name}</span>
                        <span className="media-list-meta tabular">
                          {artist.albumCount !== null &&
                            `${artist.albumCount} ${
                              artist.albumCount === 1 ? 'album' : 'albums'
                            }`}
                          {artist.albumCount !== null && artist.latestAlbum
                            ? ' · '
                            : ''}
                          {artist.latestAlbum
                            ? `Latest: ${artist.latestAlbum}`
                            : ''}
                        </span>
                      </div>
                      <div className="media-artist-actions">
                        <button
                          type="button"
                          className="media-mini-action"
                          onClick={() => handlePlayArtist(artist.name, 'random')}
                          title={`Play a random album by ${artist.name} on ${device.alias}`}
                        >
                          <Shuffle size={10} />
                          Random
                        </button>
                        <button
                          type="button"
                          className="media-mini-action"
                          onClick={() => handlePlayArtist(artist.name, 'latest')}
                          title={`Play latest album by ${artist.name} on ${device.alias}`}
                        >
                          <Disc size={10} />
                          Latest
                        </button>
                        <button
                          type="button"
                          className="media-mini-action"
                          onClick={() => handlePlayArtist(artist.name, 'all')}
                          title={`Play all albums by ${artist.name} on ${device.alias}`}
                        >
                          <Play size={10} />
                          All
                        </button>
                        {artist.folderPath && (
                          <button
                            type="button"
                            className="media-mini-action"
                            onClick={() =>
                              handleOpenArtistFolder(artist.folderPath!)
                            }
                            title={`Open folder for ${artist.name}`}
                          >
                            <FolderOpen size={10} />
                            Folder
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : mlArtistQuery.trim() ? (
                <div className="media-artist-row">
                  <div className="media-list-info">
                    <span className="media-list-title">
                      &ldquo;{mlArtistQuery.trim()}&rdquo;
                    </span>
                    <span className="media-list-meta">
                      Play directly via MediaList artist lookup on {device.alias}
                    </span>
                  </div>
                  <div className="media-artist-actions">
                    <button
                      type="button"
                      className="media-mini-action"
                      onClick={() =>
                        handlePlayArtist(mlArtistQuery.trim(), 'random')
                      }
                    >
                      <Shuffle size={10} />
                      Random
                    </button>
                    <button
                      type="button"
                      className="media-mini-action"
                      onClick={() =>
                        handlePlayArtist(mlArtistQuery.trim(), 'latest')
                      }
                    >
                      <Disc size={10} />
                      Latest
                    </button>
                    <button
                      type="button"
                      className="media-mini-action"
                      onClick={() =>
                        handlePlayArtist(mlArtistQuery.trim(), 'all')
                      }
                    >
                      <Play size={10} />
                      All
                    </button>
                  </div>
                </div>
              ) : (
                <div className="media-empty-note">
                  No artists listed yet. Type an artist name to search.
                </div>
              )}
            </div>
          )}

          {/* 3. Folder Browser (Subfolders, Tracks w/ Artist/Album/Duration, In-Folder Search, Play Folder, Dedicated-Player Guard) */}
          {collectionTab === 'folders' && (
            <div className="media-drawer-section" role="tabpanel">
              <div className="media-folder-bar">
                <div className="media-folder-path mono" title={mediaListMeta.currentDir}>
                  {mediaListMeta.parentDir && (
                    <button
                      type="button"
                      className="media-mini-action"
                      onClick={() =>
                        dispatchMediaList(
                          buildMediaListBrowseDirCmd(
                            mediaListDevice,
                            mediaListMeta.parentDir!
                          )
                        )
                      }
                      title={`Go up to ${mediaListMeta.parentDir}`}
                      aria-label="Parent folder"
                    >
                      <ArrowUp size={10} />
                      ..
                    </button>
                  )}
                  <span className="media-folder-crumb">
                    {mediaListMeta.currentDir}
                  </span>
                </div>
                <button
                  type="button"
                  className="media-mini-action is-primary"
                  onClick={() =>
                    dispatchMediaList(
                      buildMediaListPlayFolderCmd(
                        mediaListDevice,
                        mediaListMeta.currentDir,
                        device.name
                      )
                    )
                  }
                  title={`Play entire folder on ${device.alias}`}
                >
                  <Play size={10} />
                  Play Folder
                </button>
              </div>

              <div className="media-search-box">
                <Search size={11} />
                <input
                  type="search"
                  value={mlFolderFilter}
                  onChange={(e) => setMlFolderFilter(e.target.value)}
                  placeholder="Search inside current folder…"
                  aria-label="Search inside MediaList folder"
                />
              </div>

              {!mediaListMeta.canPlayIndividualTracks &&
                filteredMlTracks.length > 0 && (
                  <div className="media-track-guard-note">
                    <Info size={11} />
                    <span>
                      Individual tracks can only be played via{' '}
                      <strong>
                        {mediaListMeta.dedicatedPlayer ||
                          'the MediaList dedicated player'}
                      </strong>
                      . Use <strong>Play Folder</strong> to play on{' '}
                      {device.alias}.
                    </span>
                  </div>
                )}

              <div className="media-list-scroll">
                {filteredMlFolders.map((folder) => (
                  <button
                    key={folder.path}
                    type="button"
                    className="media-folder-row"
                    onClick={() =>
                      dispatchMediaList(
                        buildMediaListBrowseDirCmd(mediaListDevice, folder.path)
                      )
                    }
                  >
                    <Folder size={12} color="var(--accent-amber)" />
                    <span className="media-list-title">{folder.name}</span>
                    {folder.trackCount !== null && (
                      <span className="media-list-meta tabular">
                        {folder.trackCount} tracks
                      </span>
                    )}
                  </button>
                ))}

                {filteredMlTracks.map((track) => (
                  <div key={`${track.index}-${track.file}`} className="media-list-row">
                    <div className="media-list-info">
                      <span className="media-list-title">{track.title}</span>
                      <span className="media-list-meta">
                        {[track.artist, track.album].filter(Boolean).join(' · ') ||
                          'Track'}
                      </span>
                    </div>
                    <div className="media-track-end">
                      {track.durationLabel && (
                        <span className="media-track-dur tabular">
                          {track.durationLabel}
                        </span>
                      )}
                      <button
                        type="button"
                        className={`media-row-play-btn ${
                          !mediaListMeta.canPlayIndividualTracks
                            ? 'is-locked'
                            : ''
                        }`}
                        disabled={!mediaListMeta.canPlayIndividualTracks}
                        onClick={() => {
                          if (!mediaListMeta.canPlayIndividualTracks) return;
                          dispatchMediaList(
                            buildMediaListPlayTrackCmd(mediaListDevice, track)
                          );
                        }}
                        title={
                          mediaListMeta.canPlayIndividualTracks
                            ? `Play "${track.title}"`
                            : `Individual tracks can only be played via ${
                                mediaListMeta.dedicatedPlayer ||
                                'the dedicated MediaList player'
                              }`
                        }
                        aria-label={`Play track ${track.title}`}
                      >
                        {mediaListMeta.canPlayIndividualTracks ? (
                          <Play size={11} />
                        ) : (
                          <Lock size={10} />
                        )}
                      </button>
                    </div>
                  </div>
                ))}

                {filteredMlFolders.length === 0 &&
                  filteredMlTracks.length === 0 && (
                    <div className="media-empty-note">
                      {mlFolderFilter.trim()
                        ? `No items match "${mlFolderFilter}".`
                        : 'Current folder is empty.'}
                    </div>
                  )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Audiobookshelf Inline Error Banner (displayed below the player) */}
      {showAudiobookshelf && absError && (
        <div className="media-alert-bar is-error" role="alert">
          <AlertTriangle size={13} />
          <span>{absError}</span>
          <button
            type="button"
            className="abs-alert-dismiss"
            onClick={() => setAbsError(null)}
            aria-label="Dismiss Audiobookshelf error"
          >
            <X size={11} />
          </button>
        </div>
      )}

      {/* MediaList Notifications / Feedback (displayed below the player) */}
      {mediaListMeta?.feedback && (
        <div
          className={`media-alert-bar is-${mediaListMeta.feedback.severity}`}
          role={mediaListMeta.feedback.severity === 'error' ? 'alert' : 'status'}
        >
          {mediaListMeta.feedback.severity === 'info' ? (
            <Info size={13} />
          ) : (
            <AlertTriangle size={13} />
          )}
          <span>{mediaListMeta.feedback.text}</span>
        </div>
      )}
    </div>
  );
}
