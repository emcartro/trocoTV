const STORAGE_KEYS = {
  SUB_SIZE: 'localWebtorSubSize',
  ADDONS: 'localWebtorAddons',
  HISTORY: 'localWebtorHistory',
  CONN_PROFILE: 'localWebtorConnProfile',
  STREAM_SORT: 'localWebtorStreamSort',
  PRIORITY_LANG: 'localWebtorPriorityLang',
  EXCLUDED_QUALS: 'localWebtorExcludedQuals',
  DEFAULT_QUALITY: 'trocoTvDefaultQuality',
  STREAM_VIEW: 'trocoTvStreamView',
  LANG_PREFS: 'trocoTvLangPrefs',
  SUBDL_KEY: 'trocoTvSubdlApiKey',
  FAVORITES: 'localWebtorFavorites',
  WATCHLIST: 'localWebtorWatchlist',
  WATCHED: 'localWebtorWatched',
  M3U_LISTS: 'trocoTvSavedM3uLists',
  FAV_CHANNELS: 'trocoTvFavoriteChannels'
};

const IS_NATIVE_OR_IOS = Boolean(
  window.__TAURI_INTERNALS__ ||
  window.__TROCOTV_ANDROID__ ||
  window.Capacitor ||
  /trocoTV-Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')
);

const state = {
  activeView: 'discover',
  previousView: 'discover',
  catalogLoaded: false,
  // Account & Cloud Sync
  user: null,
  authMode: 'login',
  syncTimer: null,
  // Detail view state
  currentMeta: null,
  selectedEpisodeId: null,
  lastLoadedStreams: [],
  lastStreamDisplayTitle: '',
  activeQualityTab: '1080p', // '1080p' | '4k' | 'hdr' | 'all'
  streamViewMode: 'table',   // 'table' | 'cards'
  // Category page state
  activeCategory: null,
  // Live TV state
  livetvSource: 'co',
  livetvChannels: [],
  livetvLoaded: false,
  // Featured Hero carousel
  heroItems: [],
  heroIndex: 0,
  heroTimer: null,
  // Library
  libraryTabs: document.querySelectorAll('.lib-tab[data-lib-tab]'),
  libraryFiltersToggleBtn: document.getElementById('libraryFiltersToggleBtn'),
  libraryFilterBar: document.getElementById('libraryFilterBar'),
  libSearchInput: document.getElementById('libSearchInput'),
  libTypeSelect: document.getElementById('libTypeSelect'),
  libYearInput: document.getElementById('libYearInput'),
  libSortSelect: document.getElementById('libSortSelect'),
  libResetFiltersBtn: document.getElementById('libResetFiltersBtn'),
  countFav: document.getElementById('countFav'),
  countWatchlist: document.getElementById('countWatchlist'),
  countWatched: document.getElementById('countWatched'),
  countDownloads: document.getElementById('countDownloads'),
  libPanels: {
    favorites: document.getElementById('libFavoritesPanel'),
    watchlist: document.getElementById('libWatchlistPanel'),
    watched: document.getElementById('libWatchedPanel'),
    downloads: document.getElementById('libDownloadsPanel')
  },
  libFavoritesGrid: document.getElementById('libFavoritesGrid'),
  libWatchlistGrid: document.getElementById('libWatchlistGrid'),
  libWatchedGrid: document.getElementById('libWatchedGrid'),
  savedDirPath: document.getElementById('savedDirPath'),
  refreshLibraryBtn: document.getElementById('refreshLibraryBtn'),
  activeSaveJobsList: document.getElementById('activeSaveJobsList'),
  localDownloadsList: document.getElementById('localDownloadsList'),
  // Addons
  addons: [],
  // Torrent / Player state
  playbackSource: 'torrent', // 'torrent' | 'local'
  localFilename: null,
  activeLibraryTab: 'favorites',
  libraryPollTimer: null,
  // DLNA TV Cast state
  castDevice: null,
  castStatusTimer: null,
  castPositionSec: 0,
  currentHash: null,
  currentTorrent: null,
  pendingFileIdx: null,
  pendingStartSec: 0,
  currentMediaContext: null, // { title, poster, imdbId, type }
  selectedFileIndex: null,
  pollTimer: null,
  fileFilter: '',
  // Playback / Transcode / Tracks state
  probe: null,
  isTranscoded: false,
  videoMode: 'copy',
  hlsInstance: null,
  hlsSessionId: null,
  audioTrackIndex: 0,
  seekOffset: 0,
  duration: 0,
  isSeekingSlider: false,
  controlsHideTimer: null,
  lastHistorySaveAt: 0,
  // Subtitles
  subtitlesEnabled: false,
  activeSubChoice: '',
  subtitleOffsetSec: 0,
  activeRawCues: [],
  localSubVttText: null,
  subAbortController: null,
  activeTextTrack: null
};

const els = {
  // Nav & views
  navBrandBtn: document.getElementById('navBrandBtn'),
  navItems: document.querySelectorAll('.nav-item[data-view]'),
  categoryNavItems: document.querySelectorAll('.nav-item[data-category-nav]'),
  navPlayerBtn: document.getElementById('navPlayerBtn'),
  views: {
    discover: document.getElementById('discoverView'),
    category: document.getElementById('categoryView'),
    livetv: document.getElementById('livetvView'),
    detail: document.getElementById('detailView'),
    library: document.getElementById('libraryView'),
    torrent: document.getElementById('torrentView'),
    addons: document.getElementById('addonsView'),
    settings: document.getElementById('settingsView'),
    player: document.getElementById('playerView')
  },
  // Topbar
  globalSearchForm: document.getElementById('globalSearchForm'),
  globalSearchInput: document.getElementById('globalSearchInput'),
  topFileInput: document.getElementById('topFileInput'),
  accountBtn: document.getElementById('accountBtn'),
  activeTorrentsBar: document.getElementById('activeTorrentsBar'),
  // Auth / Account Modal
  authModal: document.getElementById('authModal'),
  closeAuthModalBtn: document.getElementById('closeAuthModalBtn'),
  authModalTitle: document.getElementById('authModalTitle'),
  authModalSubtitle: document.getElementById('authModalSubtitle'),
  authGuestPane: document.getElementById('authGuestPane'),
  authUserPane: document.getElementById('authUserPane'),
  authForm: document.getElementById('authForm'),
  authNameInput: document.getElementById('authNameInput'),
  authEmailInput: document.getElementById('authEmailInput'),
  authPasswordInput: document.getElementById('authPasswordInput'),
  authErrorMsg: document.getElementById('authErrorMsg'),
  authSubmitBtn: document.getElementById('authSubmitBtn'),
  googleOAuthBtn: document.getElementById('googleOAuthBtn'),
  userAvatarBadge: document.getElementById('userAvatarBadge'),
  userNameDisplay: document.getElementById('userNameDisplay'),
  userRoleBadge: document.getElementById('userRoleBadge'),
  userEmailDisplay: document.getElementById('userEmailDisplay'),
  userDefaultQualitySelect: document.getElementById('userDefaultQualitySelect'),
  userConnProfileSelect: document.getElementById('userConnProfileSelect'),
  userPriorityLangSelect: document.getElementById('userPriorityLangSelect'),
  syncNowBtn: document.getElementById('syncNowBtn'),
  logoutBtn: document.getElementById('logoutBtn'),
  syncStatusText: document.getElementById('syncStatusText'),
  // Discover
  featuredHero: document.getElementById('featuredHero'),
  heroBg: document.getElementById('heroBg'),
  heroTitle: document.getElementById('heroTitle'),
  heroMeta: document.getElementById('heroMeta'),
  heroDesc: document.getElementById('heroDesc'),
  heroPlayBtn: document.getElementById('heroPlayBtn'),
  heroWatchlistBtn: document.getElementById('heroWatchlistBtn'),
  heroPrevBtn: document.getElementById('heroPrevBtn'),
  heroNextBtn: document.getElementById('heroNextBtn'),
  heroDots: document.getElementById('heroDots'),
  toggleFiltersBtn: document.getElementById('toggleFiltersBtn'),
  catalogFilterForm: document.getElementById('catalogFilterForm'),
  filterType: document.getElementById('filterType'),
  filterGenre: document.getElementById('filterGenre'),
  filterYear: document.getElementById('filterYear'),
  filterMinRating: document.getElementById('filterMinRating'),
  filterSort: document.getElementById('filterSort'),
  filterDirector: document.getElementById('filterDirector'),
  filterActor: document.getElementById('filterActor'),
  filterCountry: document.getElementById('filterCountry'),
  filterHideWatched: document.getElementById('filterHideWatched'),
  resetFiltersBtn: document.getElementById('resetFiltersBtn'),
  searchResultsSection: document.getElementById('searchResultsSection'),
  searchResultsTitle: document.getElementById('searchResultsTitle'),
  searchResultsGrid: document.getElementById('searchResultsGrid'),
  clearSearchBtn: document.getElementById('clearSearchBtn'),
  continueWatchingSection: document.getElementById('continueWatchingSection'),
  continueWatchingRow: document.getElementById('continueWatchingRow'),
  clearHistoryBtn: document.getElementById('clearHistoryBtn'),
  popularMoviesRow: document.getElementById('popularMoviesRow'),
  popularSeriesRow: document.getElementById('popularSeriesRow'),
  topMoviesRow: document.getElementById('topMoviesRow'),
  archiveMoviesRow: document.getElementById('archiveMoviesRow'),
  rtvcMoviesRow: document.getElementById('rtvcMoviesRow'),
  addonCatalogSections: document.getElementById('addonCatalogSections'),
  // Category page
  categoryBackBtn: document.getElementById('categoryBackBtn'),
  categoryTitle: document.getElementById('categoryTitle'),
  categoryBadge: document.getElementById('categoryBadge'),
  categoryCount: document.getElementById('categoryCount'),
  categoryFiltersToggleBtn: document.getElementById('categoryFiltersToggleBtn'),
  categoryFilterBar: document.getElementById('categoryFilterBar'),
  rtvcSectionSelect: document.getElementById('rtvcSectionSelect'),
  // Live TV
  livetvFavPill: document.getElementById('livetvFavPill'),
  livetvCount: document.getElementById('livetvCount'),
  livetvFiltersToggleBtn: document.getElementById('livetvFiltersToggleBtn'),
  livetvFilterBar: document.getElementById('livetvFilterBar'),
  livetvSearchInput: document.getElementById('livetvSearchInput'),
  livetvGroupSelect: document.getElementById('livetvGroupSelect'),
  savedM3uPlaylistsBar: document.getElementById('savedM3uPlaylistsBar'),
  customM3uForm: document.getElementById('customM3uForm'),
  customM3uNameInput: document.getElementById('customM3uNameInput'),
  customM3uInput: document.getElementById('customM3uInput'),
  customM3uFileInput: document.getElementById('customM3uFileInput'),
  livetvGrid: document.getElementById('livetvGrid'),
  categoryGenreSelect: document.getElementById('categoryGenreSelect'),
  categoryYearPreset: document.getElementById('categoryYearPreset'),
  categoryYearInput: document.getElementById('categoryYearInput'),
  categorySortSelect: document.getElementById('categorySortSelect'),
  categoryMinRatingSelect: document.getElementById('categoryMinRatingSelect'),
  categoryCountrySelect: document.getElementById('categoryCountrySelect'),
  categoryPersonInput: document.getElementById('categoryPersonInput'),
  categoryHideWatchedCb: document.getElementById('categoryHideWatchedCb'),
  categoryResetFiltersBtn: document.getElementById('categoryResetFiltersBtn'),
  categoryGrid: document.getElementById('categoryGrid'),
  categoryLoadMoreWrap: document.getElementById('categoryLoadMoreWrap'),
  categoryLoadMoreBtn: document.getElementById('categoryLoadMoreBtn'),
  // Detail
  detailBackdrop: document.getElementById('detailBackdrop'),
  detailBackBtn: document.getElementById('detailBackBtn'),
  detailPoster: document.getElementById('detailPoster'),
  detailTitle: document.getElementById('detailTitle'),
  detailSubmeta: document.getElementById('detailSubmeta'),
  detailFavBtn: document.getElementById('detailFavBtn'),
  detailWatchlistBtn: document.getElementById('detailWatchlistBtn'),
  detailWatchedBtn: document.getElementById('detailWatchedBtn'),
  detailGenres: document.getElementById('detailGenres'),
  detailDescription: document.getElementById('detailDescription'),
  detailCredits: document.getElementById('detailCredits'),
  episodesPanel: document.getElementById('episodesPanel'),
  seasonSelect: document.getElementById('seasonSelect'),
  episodesList: document.getElementById('episodesList'),
  streamsTargetLabel: document.getElementById('streamsTargetLabel'),
  connectionInfoBadge: document.getElementById('connectionInfoBadge'),
  qualityFilterSelect: document.getElementById('qualityFilterSelect'),
  connectionProfileSelect: document.getElementById('connectionProfileSelect'),
  streamSortSelect: document.getElementById('streamSortSelect'),
  priorityLangSelect: document.getElementById('priorityLangSelect'),
  streamViewToggle: document.getElementById('streamViewToggle'),
  defaultQualitySelect: document.getElementById('defaultQualitySelect'),
  streamsList: document.getElementById('streamsList'),
  detailMagnetForm: document.getElementById('detailMagnetForm'),
  detailMagnetInput: document.getElementById('detailMagnetInput'),
  // Torrent Direct
  heroForm: document.getElementById('heroForm'),
  heroSourceInput: document.getElementById('heroSourceInput'),
  heroFileInput: document.getElementById('heroFileInput'),
  dropZone: document.getElementById('dropZone'),
  // Library
  libraryTabs: document.querySelectorAll('.lib-tab[data-lib-tab]'),
  libraryFiltersToggleBtn: document.getElementById('libraryFiltersToggleBtn'),
  libraryFilterBar: document.getElementById('libraryFilterBar'),
  libSearchInput: document.getElementById('libSearchInput'),
  libTypeSelect: document.getElementById('libTypeSelect'),
  libYearInput: document.getElementById('libYearInput'),
  libSortSelect: document.getElementById('libSortSelect'),
  libResetFiltersBtn: document.getElementById('libResetFiltersBtn'),
  countFav: document.getElementById('countFav'),
  countWatchlist: document.getElementById('countWatchlist'),
  countWatched: document.getElementById('countWatched'),
  countDownloads: document.getElementById('countDownloads'),
  libPanels: {
    favorites: document.getElementById('libFavoritesPanel'),
    watchlist: document.getElementById('libWatchlistPanel'),
    watched: document.getElementById('libWatchedPanel'),
    downloads: document.getElementById('libDownloadsPanel')
  },
  libFavoritesGrid: document.getElementById('libFavoritesGrid'),
  libWatchlistGrid: document.getElementById('libWatchlistGrid'),
  libWatchedGrid: document.getElementById('libWatchedGrid'),
  savedDirPath: document.getElementById('savedDirPath'),
  refreshLibraryBtn: document.getElementById('refreshLibraryBtn'),
  activeSaveJobsList: document.getElementById('activeSaveJobsList'),
  localDownloadsList: document.getElementById('localDownloadsList'),
  // Addons
  installAddonForm: document.getElementById('installAddonForm'),
  addonUrlInput: document.getElementById('addonUrlInput'),
  reloadDefaultAddonsBtn: document.getElementById('reloadDefaultAddonsBtn'),
  exportAddonsBtn: document.getElementById('exportAddonsBtn'),
  importAddonsInput: document.getElementById('importAddonsInput'),
  installedAddonsList: document.getElementById('installedAddonsList'),
  // Settings (Language preferences)
  audioLangCheckboxes: document.getElementById('audioLangCheckboxes'),
  subLangCheckboxes: document.getElementById('subLangCheckboxes'),
  audioLangAllBtn: document.getElementById('audioLangAllBtn'),
  subLangAllBtn: document.getElementById('subLangAllBtn'),
  includeUnknownLangCb: document.getElementById('includeUnknownLangCb'),
  subdlApiKeyInput: document.getElementById('subdlApiKeyInput'),
  saveSubdlKeyBtn: document.getElementById('saveSubdlKeyBtn'),
  // Player
  metadataLoading: document.getElementById('metadataLoading'),
  loadingHashText: document.getElementById('loadingHashText'),
  loadingPeersText: document.getElementById('loadingPeersText'),
  cancelMetadataBtn: document.getElementById('cancelMetadataBtn'),
  mediaStage: document.getElementById('mediaStage'),
  videoPlayer: document.getElementById('videoPlayer'),
  bigPlayBtn: document.getElementById('bigPlayBtn'),
  probeOverlay: document.getElementById('probeOverlay'),
  probeOverlayText: document.getElementById('probeOverlayText'),
  cancelProbeBtn: document.getElementById('cancelProbeBtn'),
  videoTopOverlay: document.getElementById('videoTopOverlay'),
  videoBottomOverlay: document.getElementById('videoBottomOverlay'),
  playerBackBtn: document.getElementById('playerBackBtn'),
  overlayStopBtn: document.getElementById('overlayStopBtn'),
  overlayTitle: document.getElementById('overlayTitle'),
  overlaySubmeta: document.getElementById('overlaySubmeta'),
  overlaySpeedPill: document.getElementById('overlaySpeedPill'),
  overlayPeersPill: document.getElementById('overlayPeersPill'),
  streamModeBadge: document.getElementById('streamModeBadge'),
  seekCurrentTime: document.getElementById('seekCurrentTime'),
  seekRange: document.getElementById('seekRange'),
  seekTotalTime: document.getElementById('seekTotalTime'),
  prevEpisodeBtn: document.getElementById('prevEpisodeBtn'),
  playPauseBtn: document.getElementById('playPauseBtn'),
  nextEpisodeBtn: document.getElementById('nextEpisodeBtn'),
  skipBackBtn: document.getElementById('skipBackBtn'),
  skipForwardBtn: document.getElementById('skipForwardBtn'),
  muteBtn: document.getElementById('muteBtn'),
  volumeRange: document.getElementById('volumeRange'),
  audioTrackControls: document.getElementById('audioTrackControls'),
  audioTrackSelect: document.getElementById('audioTrackSelect'),
  subtitleControls: document.getElementById('subtitleControls'),
  subtitleSelect: document.getElementById('subtitleSelect'),
  playerSettingsBtn: document.getElementById('playerSettingsBtn'),
  playerSettingsPopover: document.getElementById('playerSettingsPopover'),
  activeSubTools: document.getElementById('activeSubTools'),
  subtitleSizeSelect: document.getElementById('subtitleSizeSelect'),
  subOffsetMinusBtn: document.getElementById('subOffsetMinusBtn'),
  subOffsetResetBtn: document.getElementById('subOffsetResetBtn'),
  subOffsetPlusBtn: document.getElementById('subOffsetPlusBtn'),
  subAutoSyncBtn: document.getElementById('subAutoSyncBtn'),
  openSubModal: document.getElementById('openSubModal'),
  closeOpenSubModalBtn: document.getElementById('closeOpenSubModalBtn'),
  openSubSearchForm: document.getElementById('openSubSearchForm'),
  openSubQueryInput: document.getElementById('openSubQueryInput'),
  openSubSeasonInput: document.getElementById('openSubSeasonInput'),
  openSubEpisodeInput: document.getElementById('openSubEpisodeInput'),
  openSubLangSelect: document.getElementById('openSubLangSelect'),
  openSubResultsList: document.getElementById('openSubResultsList'),
  localSubInput: document.getElementById('localSubInput'),
  speedSelect: document.getElementById('speedSelect'),
  fullscreenBtn: document.getElementById('fullscreenBtn'),
  audioWrapper: document.getElementById('audioWrapper'),
  audioTitle: document.getElementById('audioTitle'),
  audioPlayer: document.getElementById('audioPlayer'),
  imageWrapper: document.getElementById('imageWrapper'),
  imagePreview: document.getElementById('imagePreview'),
  textWrapper: document.getElementById('textWrapper'),
  textPreview: document.getElementById('textPreview'),
  unsupportedWrapper: document.getElementById('unsupportedWrapper'),
  unsupportedTitle: document.getElementById('unsupportedTitle'),
  unsupportedDownloadBtn: document.getElementById('unsupportedDownloadBtn'),
  overlayCastBtn: document.getElementById('overlayCastBtn'),
  castTvBtn: document.getElementById('castTvBtn'),
  castModal: document.getElementById('castModal'),
  closeCastModalBtn: document.getElementById('closeCastModalBtn'),
  castLanInfo: document.getElementById('castLanInfo'),
  castChromecastBtn: document.getElementById('castChromecastBtn'),
  castAirplayBtn: document.getElementById('castAirplayBtn'),
  castDirectUrlInput: document.getElementById('castDirectUrlInput'),
  copyCastLanUrlBtn: document.getElementById('copyCastLanUrlBtn'),
  castModeSelect: document.getElementById('castModeSelect'),
  rescanTvBtn: document.getElementById('rescanTvBtn'),
  castDevicesList: document.getElementById('castDevicesList'),
  tvRemotePanel: document.getElementById('tvRemotePanel'),
  tvRemoteName: document.getElementById('tvRemoteName'),
  tvRemoteTime: document.getElementById('tvRemoteTime'),
  tvBackBtn: document.getElementById('tvBackBtn'),
  tvPlayBtn: document.getElementById('tvPlayBtn'),
  tvPauseBtn: document.getElementById('tvPauseBtn'),
  tvFwdBtn: document.getElementById('tvFwdBtn'),
  tvStopBtn: document.getElementById('tvStopBtn'),
  saveLocalBtn: document.getElementById('saveLocalBtn'),
  playerWatchedBtn: document.getElementById('playerWatchedBtn'),
  copyStreamBtn: document.getElementById('copyStreamBtn'),
  vlcPlaylistBtn: document.getElementById('vlcPlaylistBtn'),
  downloadCurrentBtn: document.getElementById('downloadCurrentBtn'),
  // Telemetry & sidebar
  overallProgressBar: document.getElementById('overallProgressBar'),
  overallProgressText: document.getElementById('overallProgressText'),
  statDownSpeed: document.getElementById('statDownSpeed'),
  statUpSpeed: document.getElementById('statUpSpeed'),
  statPeers: document.getElementById('statPeers'),
  statDownloaded: document.getElementById('statDownloaded'),
  statEta: document.getElementById('statEta'),
  torrentName: document.getElementById('torrentName'),
  torrentHashDisplay: document.getElementById('torrentHashDisplay'),
  copyHashBtn: document.getElementById('copyHashBtn'),
  removeTorrentBtn: document.getElementById('removeTorrentBtn'),
  fileFilterInput: document.getElementById('fileFilterInput'),
  fileList: document.getElementById('fileList'),
  toast: document.getElementById('toast')
};

// --- Utilities ---
function renderTrocoLoader(label = 'Cargando', { large = false, spanGrid = false } = {}) {
  const style = spanGrid ? ' style="grid-column:1/-1"' : '';
  return `<div class="row-loading"${style}>
    <div class="troco-loader${large ? ' lg' : ''}">
      <div class="troco-loader-emblem">
        <span class="troco-signal-ring"></span>
        <span class="troco-signal-ring delay"></span>
        <img src="/assets/logo-icon.png" alt="trocoTV" class="troco-loader-img" />
      </div>
      <div class="troco-loader-text">${label}<span class="troco-dots"><span>.</span><span>.</span><span>.</span></span></div>
    </div>
  </div>`;
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function formatEta(ms) {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '—';
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (min < 60) return `${min}m ${remSec}s`;
  const hrs = Math.floor(min / 60);
  return `${hrs}h ${min % 60}m`;
}

function fileIcon(type) {
  switch (type) {
    case 'video': return '🎬';
    case 'audio': return '🎵';
    case 'subtitle': return '💬';
    case 'image': return '🖼️';
    case 'text': return '📝';
    default: return '📄';
  }
}

function looksLikeTorrentSource(str) {
  const s = String(str || '').trim();
  return (
    s.toLowerCase().startsWith('magnet:?') ||
    /^[a-fA-F0-9]{40}$/.test(s) ||
    /webtor\.io\/(?:[a-z]{2}\/)?[a-fA-F0-9]{40}/i.test(s) ||
    /^https?:\/\/.+\.torrent(\?.*)?$/i.test(s)
  );
}

function parseEpisodeInfo(filename) {
  const name = String(filename || '');
  let m = name.match(/[Ss](\d{1,2})[\s._-]*[Ee](\d{1,3})/);
  if (m) return { season: parseInt(m[1], 10), episode: parseInt(m[2], 10), label: `T${parseInt(m[1], 10)} E${String(parseInt(m[2], 10)).padStart(2, '0')}` };
  m = name.match(/\b(\d{1,2})x(\d{1,3})\b/i);
  if (m) return { season: parseInt(m[1], 10), episode: parseInt(m[2], 10), label: `T${parseInt(m[1], 10)} E${String(parseInt(m[2], 10)).padStart(2, '0')}` };
  m = name.match(/\b(?:Ep|Episode|Cap|Capitulo)[\s._-]*(\d{1,3})\b/i);
  if (m) return { season: 1, episode: parseInt(m[1], 10), label: `E${String(parseInt(m[1], 10)).padStart(2, '0')}` };
  return null;
}

function getOrderedVideoPlaylist(torrent) {
  if (!torrent || !Array.isArray(torrent.files)) return [];
  const videos = torrent.files
    .filter((f) => f.type === 'video' && !/\bsample\b/i.test(f.name))
    .map((f) => ({ ...f, _ep: parseEpisodeInfo(f.name) }));

  return videos.sort((a, b) => {
    if (a._ep && b._ep) {
      if (a._ep.season !== b._ep.season) return a._ep.season - b._ep.season;
      if (a._ep.episode !== b._ep.episode) return a._ep.episode - b._ep.episode;
    }
    if (a._ep && !b._ep) return -1;
    if (!a._ep && b._ep) return 1;
    return a.path.localeCompare(b.path, undefined, { numeric: true });
  });
}

function updateEpisodeNavButtons() {
  const playlist = getOrderedVideoPlaylist(state.currentTorrent);
  const pos = playlist.findIndex((f) => f.index === state.selectedFileIndex);
  const hasMultiple = playlist.length > 1 && pos !== -1;

  els.prevEpisodeBtn.classList.toggle('hidden', !hasMultiple || pos <= 0);
  els.nextEpisodeBtn.classList.toggle('hidden', !hasMultiple || pos >= playlist.length - 1);
}

function playRelativeEpisode(delta) {
  const playlist = getOrderedVideoPlaylist(state.currentTorrent);
  const pos = playlist.findIndex((f) => f.index === state.selectedFileIndex);
  const next = playlist[pos + delta];
  if (!next) return;
  state.pendingStartSec = 0;
  showToast(`${delta > 0 ? 'Siguiente' : 'Anterior'}: ${next._ep ? next._ep.label + ' · ' : ''}${next.name}`);
  selectFile(next.index);
}

let toastTimeout;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => els.toast.classList.add('hidden'), 3200);
}

// --- Navigation & Admin Visibility ---
function canAccessAdminConfig() {
  return IS_NATIVE_OR_IOS || state.user?.role === 'admin';
}

function applyAdminVisibility() {
  const allowed = canAccessAdminConfig();
  els.navItems.forEach((btn) => {
    const v = btn.dataset.view;
    if (v === 'addons' || v === 'settings') {
      btn.classList.toggle('hidden', !allowed);
    }
  });
  if (!allowed && (state.activeView === 'addons' || state.activeView === 'settings')) {
    switchView('discover');
  }
}

function switchView(viewName) {
  if (!els.views[viewName]) return;
  if ((viewName === 'addons' || viewName === 'settings') && !canAccessAdminConfig()) {
    showToast('Solo el administrador puede acceder a esta configuración en la web');
    return;
  }
  if (state.activeView !== viewName && state.activeView !== 'player') {
    state.previousView = state.activeView;
  }
  state.activeView = viewName;

  for (const [key, el] of Object.entries(els.views)) {
    el.classList.toggle('hidden', key !== viewName);
  }
  els.navItems.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  els.categoryNavItems.forEach((btn) => {
    const activeCatKey = viewName === 'category' ? state.activeCategory?.key : null;
    btn.classList.toggle('active', Boolean(activeCatKey && btn.dataset.categoryNav === activeCatKey));
  });

  if (viewName === 'discover' && !state.catalogLoaded) {
    loadDiscoverCatalog();
  }
  if (viewName === 'discover') {
    renderContinueWatching();
  }
  if (viewName === 'library') {
    renderLibraryView();
  } else {
    clearInterval(state.libraryPollTimer);
  }
  if (viewName === 'livetv' && !state.livetvLoaded) {
    loadLiveTvChannels(state.livetvSource);
  }
}

els.navItems.forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});
els.categoryNavItems.forEach((btn) => {
  btn.addEventListener('click', () => openCategoryView(btn.dataset.categoryNav));
});
els.navBrandBtn.addEventListener('click', () => switchView('discover'));

// Reusable helper to toggle filter bars (visible by default)
function bindFilterToggle(btnEl, barEl) {
  if (!btnEl || !barEl) return;
  const syncLabel = () => {
    const isHidden = barEl.classList.contains('hidden');
    btnEl.textContent = isHidden ? '🎛 Mostrar filtros' : '🎛 Ocultar filtros';
    btnEl.classList.toggle('btn-primary', !isHidden);
    btnEl.classList.toggle('btn-secondary', isHidden);
  };
  syncLabel();
  btnEl.addEventListener('click', () => {
    barEl.classList.toggle('hidden');
    syncLabel();
  });
}

// Dynamically keep current year (e.g. 2026) up-to-date in year filter presets & placeholders
(function populateDynamicYearFilters() {
  const nowYear = new Date().getFullYear();
  if (els.categoryYearPreset) {
    els.categoryYearPreset.innerHTML = `
      <option value="">Año: Todos</option>
      <option value="${nowYear}">${nowYear} (Actual)</option>
      <option value="${nowYear - 1}">${nowYear - 1}</option>
      <option value="${nowYear - 2}">${nowYear - 2}</option>
      <option value="2020-${nowYear}">2020 – ${nowYear}</option>
      <option value="2010-2019">2010s</option>
      <option value="2000-2009">2000s</option>
      <option value="1990-1999">90s</option>
      <option value="1900-1989">Clásicos (&lt;1990)</option>
    `;
  }
  if (els.filterYear) els.filterYear.placeholder = `Año (${nowYear} o 2018-${nowYear})`;
  if (els.categoryYearInput) els.categoryYearInput.placeholder = `Año exacto (ej. ${nowYear} o 2018-${nowYear})`;
  if (els.libYearInput) els.libYearInput.placeholder = `Año (ej. ${nowYear} o 2018-${nowYear})`;
})();

bindFilterToggle(els.toggleFiltersBtn, els.catalogFilterForm);
bindFilterToggle(els.categoryFiltersToggleBtn, els.categoryFilterBar);
bindFilterToggle(els.libraryFiltersToggleBtn, els.libraryFilterBar);
bindFilterToggle(els.livetvFiltersToggleBtn, els.livetvFilterBar);

// Quick genre pills (Apple TV / Netflix style)
document.querySelectorAll('#quickGenrePills .genre-pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    const g = pill.dataset.quickGenre || '';
    document.querySelectorAll('#quickGenrePills .genre-pill').forEach((p) => p.classList.toggle('active', p === pill));
    if (!g) {
      els.filterGenre.value = '';
      els.searchResultsSection.classList.add('hidden');
      return;
    }
    openCategoryView('popular-movies', g);
  });
});

// Carousel left/right scroll arrows
document.querySelectorAll('.carousel-arrow').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = document.getElementById(btn.dataset.scrollTarget);
    if (!target) return;
    const dir = Number(btn.dataset.dir) || 1;
    const step = Math.max(320, Math.round(target.clientWidth * 0.82));
    target.scrollBy({ left: dir * step, behavior: 'smooth' });
  });
});

// Featured Hero Banner (Apple TV+ / Netflix)
function renderHeroSlide(idx) {
  const items = state.heroItems;
  if (!items.length || !els.featuredHero) return;
  state.heroIndex = ((idx % items.length) + items.length) % items.length;
  const item = items[state.heroIndex];

  els.featuredHero.classList.remove('hidden');
  const bgUrl = item.background || item.poster || '';
  els.heroBg.style.backgroundImage = bgUrl ? `url('${bgUrl}')` : '';
  els.heroTitle.textContent = item.name || '';
  const bits = [];
  if (item.releaseInfo || item.year) bits.push(item.releaseInfo || item.year);
  if (item.imdbRating) bits.push(`★ ${item.imdbRating} IMDb`);
  if (Array.isArray(item.genres) && item.genres.length) bits.push(item.genres.slice(0, 3).join(' · '));
  els.heroMeta.textContent = bits.join('  •  ');
  els.heroDesc.textContent = item.description || 'Explora fuentes disponibles y reproduce en segundos en trocoTV.';

  const inWl = isInList(STORAGE_KEYS.WATCHLIST, item.type || 'movie', item.id);
  els.heroWatchlistBtn.textContent = inWl ? '✓ En mi lista' : '+ Mi lista';

  els.heroDots.innerHTML = '';
  items.forEach((_, i) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = `hero-dot ${i === state.heroIndex ? 'active' : ''}`;
    dot.setAttribute('aria-label', `Destacado ${i + 1}`);
    dot.addEventListener('click', () => renderHeroSlide(i));
    els.heroDots.appendChild(dot);
  });
}

function startHeroAutoplay() {
  clearInterval(state.heroTimer);
  if (state.heroItems.length <= 1) return;
  state.heroTimer = setInterval(() => {
    if (state.activeView === 'discover') {
      renderHeroSlide(state.heroIndex + 1);
    }
  }, 9000);
}

els.heroPlayBtn?.addEventListener('click', () => {
  const item = state.heroItems[state.heroIndex];
  if (item) openDetailView(item.type || 'movie', item.id);
});

els.heroWatchlistBtn?.addEventListener('click', () => {
  const item = state.heroItems[state.heroIndex];
  if (!item) return;
  const added = toggleInList(STORAGE_KEYS.WATCHLIST, {
    id: item.id,
    type: item.type || 'movie',
    name: item.name,
    poster: item.poster || '',
    year: item.releaseInfo || item.year || '',
    imdbRating: item.imdbRating || ''
  });
  els.heroWatchlistBtn.textContent = added ? '✓ En mi lista' : '+ Mi lista';
  showToast(added ? `Añadido a Mi Lista: ${item.name}` : `Quitado de Mi Lista: ${item.name}`);
});

els.heroPrevBtn?.addEventListener('click', () => renderHeroSlide(state.heroIndex - 1));
els.heroNextBtn?.addEventListener('click', () => renderHeroSlide(state.heroIndex + 1));
els.featuredHero?.addEventListener('mouseenter', () => clearInterval(state.heroTimer));
els.featuredHero?.addEventListener('mouseleave', () => startHeroAutoplay());

// --- Continue Watching (History) ---
function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.HISTORY) || '[]');
  } catch {
    return [];
  }
}

function saveHistoryItem(item) {
  const list = loadHistory().filter(
    (x) => !(x.infoHash === item.infoHash && x.fileIndex === item.fileIndex)
  );
  list.unshift({ ...item, updatedAt: Date.now() });
  try {
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(list.slice(0, 20)));
  } catch {
    // ignore quota errors
  }
  scheduleCloudSync();
}

function renderContinueWatching() {
  const list = loadHistory();
  if (list.length === 0) {
    els.continueWatchingSection.classList.add('hidden');
    return;
  }

  els.continueWatchingSection.classList.remove('hidden');
  els.continueWatchingRow.innerHTML = '';

  for (const item of list) {
    const pct = item.duration > 0 ? Math.min(100, Math.round((item.currentTime / item.duration) * 100)) : 0;
    const card = document.createElement('div');
    card.className = 'poster-card';
    card.innerHTML = `
      <div class="poster-img-wrap">
        ${item.poster ? `<img src="${item.poster}" alt="" loading="lazy" />` : `<div style="display:flex;align-items:center;justify-content:center;height:100%;font-size:2.4rem;">🎬</div>`}
        <span class="poster-rating">${formatTime(item.currentTime)}</span>
        <div class="poster-progress"><div class="poster-progress-fill" style="width:${pct}%"></div></div>
      </div>
      <div class="poster-title" title="${item.title}">${item.title}</div>
      <div class="poster-year">${item.fileSize ? `💾 ${formatBytes(item.fileSize)} • ` : ''}${pct}% visto</div>
    `;
    card.addEventListener('click', () => {
      state.pendingFileIdx = item.fileIndex ?? null;
      state.pendingStartSec = item.currentTime || 0;
      state.currentMediaContext = { title: item.title, poster: item.poster || '' };
      addSource(item.infoHash);
    });
    els.continueWatchingRow.appendChild(card);
  }
}

els.clearHistoryBtn.addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEYS.HISTORY);
  renderContinueWatching();
  showToast('Historial borrado');
});

// --- User Lists: Favorites, Watchlist ("Para ver"), Watched ("Vistas") ---
function readList(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || '[]');
  } catch {
    return [];
  }
}

function writeList(key, list) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch { /* ignore */ }
  scheduleCloudSync();
}

function makeMediaKey(item) {
  return `${item.type || 'movie'}:${item.id}`;
}

function isInList(key, type, id) {
  const target = `${type || 'movie'}:${id}`;
  return readList(key).some((x) => makeMediaKey(x) === target);
}

function toggleInList(key, item) {
  const list = readList(key);
  const target = makeMediaKey(item);
  const exists = list.some((x) => makeMediaKey(x) === target);
  const next = exists
    ? list.filter((x) => makeMediaKey(x) !== target)
    : [{ ...item, savedAt: Date.now() }, ...list];
  writeList(key, next);
  return !exists;
}

function updateDetailUserActionButtons() {
  const m = state.currentMeta;
  if (!m) return;
  const fav = isInList(STORAGE_KEYS.FAVORITES, m.type, m.id);
  const wl = isInList(STORAGE_KEYS.WATCHLIST, m.type, m.id);
  const watched = isInList(STORAGE_KEYS.WATCHED, m.type, m.id);

  els.detailFavBtn.textContent = fav ? '★ En favoritos' : '☆ Favorito';
  els.detailFavBtn.classList.toggle('btn-active-fav', fav);

  els.detailWatchlistBtn.textContent = wl ? '📌 En mi lista' : '📌 Para ver';
  els.detailWatchlistBtn.classList.toggle('btn-active-list', wl);

  els.detailWatchedBtn.textContent = watched ? '✓ Vista' : '✓ Marcar vista';
  els.detailWatchedBtn.classList.toggle('btn-active-watched', watched);
}

function getCurrentPlayerWatchTarget() {
  if (state.currentMediaContext?.imdbId) {
    return {
      id: state.selectedEpisodeId || state.currentMediaContext.imdbId,
      type: state.selectedEpisodeId ? 'episode' : (state.currentMediaContext.type || 'movie'),
      name: state.currentMediaContext.title || els.overlayTitle.textContent,
      poster: state.currentMediaContext.poster || ''
    };
  }
  if (state.playbackSource === 'local' && state.localFilename) {
    return {
      id: state.localFilename,
      type: 'local',
      name: state.localFilename,
      poster: ''
    };
  }
  if (state.currentHash && state.selectedFileIndex !== null) {
    const file = state.currentTorrent?.files?.[state.selectedFileIndex];
    return {
      id: `${state.currentHash}:${state.selectedFileIndex}`,
      type: 'torrent',
      name: file?.name || state.currentTorrent?.name || 'Video',
      poster: ''
    };
  }
  return null;
}

function updatePlayerWatchedButton() {
  const target = getCurrentPlayerWatchTarget();
  if (!target) return;
  const watched = isInList(STORAGE_KEYS.WATCHED, target.type, target.id);
  els.playerWatchedBtn.textContent = watched ? '✓ Vista' : '✓ Marcar vista';
  els.playerWatchedBtn.classList.toggle('btn-active-watched', watched);
}

// --- Library View & Local Downloads ---
function switchLibraryTab(tabName) {
  state.activeLibraryTab = tabName;
  els.libraryTabs.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.libTab === tabName);
  });
  for (const [key, panel] of Object.entries(els.libPanels)) {
    panel.classList.toggle('hidden', key !== tabName);
  }
  if (tabName === 'downloads') {
    loadLocalDownloads();
  }
}

els.libraryTabs.forEach((btn) => {
  btn.addEventListener('click', () => switchLibraryTab(btn.dataset.libTab));
});

function renderPosterCollection(gridEl, items, emptyText) {
  gridEl.innerHTML = '';
  if (!items || items.length === 0) {
    gridEl.innerHTML = `<div class="streams-empty" style="grid-column:1/-1">${emptyText}</div>`;
    return;
  }
  for (const item of items) {
    if (item.type === 'local') {
      const card = document.createElement('div');
      card.className = 'poster-card';
      card.innerHTML = `
        <div class="poster-img-wrap">
          <div style="display:flex;align-items:center;justify-content:center;height:100%;font-size:2.4rem;">💾</div>
          <div class="poster-status-badges"><span class="status-dot watched">✓</span></div>
        </div>
        <div class="poster-title" title="${item.name}">${item.name}</div>
        <div class="poster-year">Archivo local</div>
      `;
      card.addEventListener('click', () => openLocalFilePlayer(item.id));
      gridEl.appendChild(card);
    } else if (item.type === 'torrent') {
      const [hash, idx] = String(item.id).split(':');
      const card = document.createElement('div');
      card.className = 'poster-card';
      card.innerHTML = `
        <div class="poster-img-wrap">
          <div style="display:flex;align-items:center;justify-content:center;height:100%;font-size:2.4rem;">🎬</div>
          <div class="poster-status-badges"><span class="status-dot watched">✓</span></div>
        </div>
        <div class="poster-title" title="${item.name}">${item.name}</div>
        <div class="poster-year">Torrent</div>
      `;
      card.addEventListener('click', () => {
        state.pendingFileIdx = Number(idx) || 0;
        addSource(hash);
      });
      gridEl.appendChild(card);
    } else if (item.type === 'episode') {
      const seriesId = String(item.id).split(':')[0];
      gridEl.appendChild(createPosterCard({ ...item, type: 'series', id: seriesId }));
    } else {
      gridEl.appendChild(createPosterCard(item));
    }
  }
}

async function loadLocalDownloads() {
  try {
    const res = await fetch('/api/library');
    const data = await res.json();
    if (data.savedDir) els.savedDirPath.textContent = data.savedDir;

    const files = data.files || [];
    const jobs = data.activeJobs || [];
    els.countDownloads.textContent = String(files.length);

    // Active save jobs
    els.activeSaveJobsList.innerHTML = '';
    for (const j of jobs) {
      const pct = Math.round((j.progress || 0) * 100);
      const row = document.createElement('div');
      row.className = 'download-card';
      row.innerHTML = `
        <div class="download-card-info">
          <div class="download-card-title">⏳ Guardando: ${j.filename}</div>
          <div class="download-card-meta">${formatBytes(j.savedBytes)} / ${formatBytes(j.totalBytes)} (${pct}%)</div>
          <div class="progress-track" style="margin-top:6px"><div class="progress-fill" style="width:${pct}%"></div></div>
        </div>
      `;
      els.activeSaveJobsList.appendChild(row);
    }

    // Poll while jobs are running
    clearInterval(state.libraryPollTimer);
    if (jobs.length > 0 && state.activeView === 'library') {
      state.libraryPollTimer = setInterval(loadLocalDownloads, 1500);
    }

    // Saved files (apply quick search filter if active)
    const libSearch = normalizeClientText(els.libSearchInput?.value || '');
    const filteredFiles = libSearch
      ? files.filter((f) => normalizeClientText(f.name).includes(libSearch))
      : files;

    els.localDownloadsList.innerHTML = '';
    if (filteredFiles.length === 0 && jobs.length === 0) {
      els.localDownloadsList.innerHTML = libSearch
        ? `<div class="streams-empty">No hay archivos locales que coincidan con "${els.libSearchInput.value}".</div>`
        : `
        <div class="streams-empty">
          <div>Aún no has guardado ninguna película o episodio en local.</div>
          <div class="small">Mientras reproduces un torrent, haz clic en <strong>💾 Guardar en local</strong> para guardarlo en <code>torrent-player/downloads</code> y verlo sin conexión cuando quieras.</div>
        </div>
      `;
      return;
    }

    for (const f of filteredFiles) {
      const watched = isInList(STORAGE_KEYS.WATCHED, 'local', f.name);
      const card = document.createElement('div');
      card.className = 'download-card';
      card.innerHTML = `
        <div class="download-card-info">
          <div class="download-card-title">${fileIcon(f.type)} ${f.name} ${watched ? '<span class="fit-badge fit-ideal">✓ Vista</span>' : ''}</div>
          <div class="download-card-meta">💾 ${formatBytes(f.size)} • Guardado el ${new Date(f.modifiedAt).toLocaleString()}</div>
        </div>
        <div class="download-card-actions">
          <button type="button" class="btn btn-primary btn-sm play-local-btn">▶ Reproducir</button>
          <button type="button" class="btn btn-secondary btn-sm watch-local-btn">${watched ? '✓ Vista' : 'Marcar vista'}</button>
          <button type="button" class="btn btn-danger btn-sm del-local-btn">🗑</button>
        </div>
      `;

      card.querySelector('.play-local-btn').addEventListener('click', () => openLocalFilePlayer(f.name));
      card.querySelector('.watch-local-btn').addEventListener('click', () => {
        toggleInList(STORAGE_KEYS.WATCHED, { id: f.name, type: 'local', name: f.name, poster: '' });
        renderLibraryView();
      });
      card.querySelector('.del-local-btn').addEventListener('click', async () => {
        try {
          const r = await fetch(`/api/library/${encodeURIComponent(f.name)}`, { method: 'DELETE' });
          if (!r.ok) throw new Error('No se pudo eliminar');
          showToast(`Archivo eliminado: ${f.name}`);
          loadLocalDownloads();
        } catch (err) {
          showToast(`❌ ${err.message}`);
        }
      });

      els.localDownloadsList.appendChild(card);
    }
  } catch {
    els.localDownloadsList.innerHTML = '<div class="streams-empty">Error al leer la carpeta local de descargas.</div>';
  }
}

function filterAndSortLibraryItems(items) {
  const q = normalizeClientText(els.libSearchInput?.value || '');
  const type = els.libTypeSelect?.value || 'all';
  const yearFilter = (els.libYearInput?.value || '').trim();
  const sort = els.libSortSelect?.value || 'recent';

  const filtered = (items || []).filter((item) => {
    if (q && !normalizeClientText(item.name || '').includes(q)) return false;
    if (type !== 'all') {
      const t = item.type === 'episode' ? 'series' : (item.type || 'movie');
      if (t !== type) return false;
    }
    if (yearFilter && !matchesClientYear(item, yearFilter)) return false;
    return true;
  });

  if (sort === 'recent') return filtered;
  return sortMediaItems(filtered, sort);
}

async function renderLibraryView() {
  const favs = readList(STORAGE_KEYS.FAVORITES);
  const wl = readList(STORAGE_KEYS.WATCHLIST);
  const watched = readList(STORAGE_KEYS.WATCHED);

  els.countFav.textContent = String(favs.length);
  els.countWatchlist.textContent = String(wl.length);
  els.countWatched.textContent = String(watched.length);

  renderPosterCollection(
    els.libFavoritesGrid,
    filterAndSortLibraryItems(favs),
    favs.length ? 'Ningún favorito coincide con los filtros.' : 'No tienes favoritos aún. Abre cualquier película o serie y pulsa ☆ Favorito.'
  );
  renderPosterCollection(
    els.libWatchlistGrid,
    filterAndSortLibraryItems(wl),
    wl.length ? 'Ningún título de "Para ver" coincide con los filtros.' : 'Tu lista "Para ver" está vacía. Pulsa 📌 Para ver en cualquier título.'
  );
  renderPosterCollection(
    els.libWatchedGrid,
    filterAndSortLibraryItems(watched),
    watched.length ? 'Ningún título visto coincide con los filtros.' : 'Aún no has marcado películas o episodios como vistos.'
  );

  await loadLocalDownloads();
}

[els.libSearchInput, els.libTypeSelect, els.libYearInput, els.libSortSelect].forEach((el) => {
  el?.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', () => renderLibraryView());
});
els.libResetFiltersBtn?.addEventListener('click', () => {
  if (els.libSearchInput) els.libSearchInput.value = '';
  if (els.libTypeSelect) els.libTypeSelect.value = 'all';
  if (els.libYearInput) els.libYearInput.value = '';
  if (els.libSortSelect) els.libSortSelect.value = 'recent';
  renderLibraryView();
});

els.refreshLibraryBtn.addEventListener('click', loadLocalDownloads);

async function openLocalFilePlayer(filename) {
  clearInterval(state.pollTimer);
  stopMedia();

  state.playbackSource = 'local';
  state.localFilename = filename;
  state.currentHash = null;
  state.currentTorrent = null;
  state.selectedFileIndex = 0;
  state.currentMediaContext = { title: filename, poster: '' };

  els.navPlayerBtn.classList.remove('hidden');
  els.overlaySpeedPill.classList.remove('live-pill');
  els.overlayPeersPill.classList.remove('hidden');
  els.streamModeBadge.classList.remove('hidden');
  switchView('player');

  els.metadataLoading.classList.add('hidden');
  els.mediaStage.classList.remove('hidden');
  els.torrentName.textContent = '💾 Archivo guardado en local';
  els.torrentHashDisplay.textContent = filename;
  els.fileList.innerHTML = `<div class="file-item active"><span class="file-icon">🎬</span><div class="file-info"><div class="file-name">${filename}</div><div class="file-sub"><span>Modo offline (downloads/)</span></div></div></div>`;
  els.overallProgressBar.style.width = '100%';
  els.overallProgressText.textContent = '100%';
  els.statDownSpeed.textContent = 'Local';
  els.statUpSpeed.textContent = '—';
  els.statPeers.textContent = 'Offline';
  els.statEta.textContent = 'Guardado';
  els.overlaySpeedPill.textContent = '💾 Local';
  els.overlayPeersPill.textContent = 'Offline';
  els.saveLocalBtn.classList.add('hidden');

  const enc = encodeURIComponent(filename);
  const streamUrl = `/api/library/stream/${enc}`;
  els.overlayTitle.textContent = filename;
  els.overlaySubmeta.textContent = 'Reproducción local desde downloads/';
  els.downloadCurrentBtn.href = `${streamUrl}?download=1`;
  els.copyStreamBtn.dataset.url = `${window.location.origin}${streamUrl}`;
  els.vlcPlaylistBtn.href = streamUrl;

  els.videoPlayer.classList.remove('hidden');
  els.videoTopOverlay.classList.remove('hidden');
  els.videoBottomOverlay.classList.remove('hidden');
  els.probeOverlay.classList.remove('hidden');
  els.probeOverlayText.textContent = 'Analizando pistas locales...';
  updateEpisodeNavButtons();
  updatePlayerWatchedButton();

  try {
    const res = await fetch(`/api/library/probe/${enc}`);
    if (res.ok) {
      const probe = await res.json();
      state.probe = probe;
      state.duration = probe.duration || 0;
      state.isTranscoded = Boolean(probe.needsTranscode);
      state.audioTrackIndex = 0;
      populateAudioTracks(probe);
      populateSubtitles({ files: [] }, probe);
    } else {
      state.isTranscoded = /\.(mkv|avi|ts)$/i.test(filename);
    }
  } catch {
    state.isTranscoded = /\.(mkv|avi|ts)$/i.test(filename);
  } finally {
    els.probeOverlay.classList.add('hidden');
  }

  startVideoPlayback({ startSec: 0, audioTrack: 0, videoMode: 'copy' });
}

// --- Catalog (Cinemeta) & Multi-Filter ---
function createPosterCard(meta, opts = {}) {
  const card = document.createElement('div');
  card.className = 'poster-card';
  const year = meta.releaseInfo || meta.year || '';
  const countryShort = meta.country ? String(meta.country).split(',')[0].trim() : '';
  const subline = [year, countryShort].filter(Boolean).join(' • ');
  const rating = meta.imdbRating ? `★ ${meta.imdbRating}` : '';

  const isFav = isInList(STORAGE_KEYS.FAVORITES, meta.type, meta.id);
  const isWl = isInList(STORAGE_KEYS.WATCHLIST, meta.type, meta.id);
  const isWatched = isInList(STORAGE_KEYS.WATCHED, meta.type, meta.id);
  const statusHtml = [
    isWatched ? '<span class="status-dot watched" title="Vista">✓</span>' : '',
    isFav ? '<span class="status-dot" title="Favorito">⭐</span>' : '',
    isWl ? '<span class="status-dot" title="Para ver">📌</span>' : ''
  ].filter(Boolean).join('');

  card.innerHTML = `
    <div class="poster-img-wrap">
      ${meta.poster ? `<img src="${meta.poster}" alt="${meta.name}" loading="lazy" />` : `<div style="display:flex;align-items:center;justify-content:center;height:100%;font-size:2rem;">🎬</div>`}
      ${statusHtml ? `<div class="poster-status-badges">${statusHtml}</div>` : ''}
      ${rating ? `<span class="poster-rating">${rating}</span>` : ''}
    </div>
    <div class="poster-title" title="${meta.name}">${meta.name}</div>
    <div class="poster-year" title="${subline}">${subline}</div>
  `;
  card.addEventListener('click', () => openDetailView(meta.type || 'movie', meta.id, {
    addonBaseUrl: opts.addonBaseUrl || null,
    fallbackMeta: meta
  }));
  return card;
}

// --- Shared Client-Side Filter & Sort Helpers ---
function normalizeClientText(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function extractItemYears(item) {
  const raw = String(item?.year || item?.releaseInfo || '');
  const matches = raw.match(/\b(19\d{2}|20\d{2})\b/g);
  return matches ? matches.map(Number) : [];
}

function getItemPrimaryYear(item) {
  const years = extractItemYears(item);
  return years.length ? years[0] : 0;
}

function matchesClientYear(item, yearFilter) {
  const q = String(yearFilter || '').trim();
  if (!q) return true;
  const years = extractItemYears(item);
  if (!years.length) return false;
  if (q.includes('-')) {
    const [a, b] = q.split('-').map((x) => parseInt(x.trim(), 10));
    if (Number.isFinite(a) && Number.isFinite(b)) {
      return years.some((y) => y >= a && y <= b);
    }
  }
  const exact = parseInt(q, 10);
  if (Number.isFinite(exact)) return years.includes(exact);
  return String(item?.year || item?.releaseInfo || '').includes(q);
}

function getItemRating(item) {
  const r = parseFloat(item?.imdbRating);
  return Number.isFinite(r) ? r : 0;
}

function sortMediaItems(items, sortMode) {
  const copy = [...items];
  if (sortMode === 'rating') {
    copy.sort((a, b) => getItemRating(b) - getItemRating(a));
  } else if (sortMode === 'year-desc') {
    copy.sort((a, b) => getItemPrimaryYear(b) - getItemPrimaryYear(a));
  } else if (sortMode === 'year-asc') {
    copy.sort((a, b) => (getItemPrimaryYear(a) || 9999) - (getItemPrimaryYear(b) || 9999));
  } else if (sortMode === 'title') {
    copy.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'es'));
  }
  return copy;
}

async function runDiscoverFilter({ keepSearch = true } = {}) {
  const params = new URLSearchParams();
  const type = els.filterType.value || 'all';
  const genre = els.filterGenre.value.trim();
  const year = els.filterYear.value.trim();
  const minRating = parseFloat(els.filterMinRating?.value || '') || 0;
  const sortMode = els.filterSort?.value || 'popular';
  const hideWatched = Boolean(els.filterHideWatched?.checked);
  const director = els.filterDirector.value.trim();
  const actor = els.filterActor.value.trim();
  const country = els.filterCountry.value.trim();
  const search = keepSearch ? els.globalSearchInput.value.trim() : '';

  if (type !== 'all') params.set('type', type);
  if (genre) params.set('genre', genre);
  if (year) params.set('year', year);
  if (director) params.set('director', director);
  if (actor) params.set('actor', actor);
  if (country) params.set('country', country);
  if (search && !looksLikeTorrentSource(search)) params.set('search', search);

  const hasAnyFilter =
    type !== 'all' || genre || year || minRating > 0 || sortMode !== 'popular' ||
    hideWatched || director || actor || country || (search && !looksLikeTorrentSource(search));
  if (!hasAnyFilter) {
    els.searchResultsSection.classList.add('hidden');
    return;
  }

  switchView('discover');
  els.searchResultsSection.classList.remove('hidden');

  const summaryParts = [];
  if (search) summaryParts.push(`"${search}"`);
  if (type === 'movie') summaryParts.push('Películas');
  if (type === 'series') summaryParts.push('Series');
  if (genre) summaryParts.push(els.filterGenre.selectedOptions[0]?.textContent || genre);
  if (year) summaryParts.push(`Año ${year}`);
  if (minRating > 0) summaryParts.push(`IMDb ${minRating}+`);
  if (director) summaryParts.push(`Dir. ${director}`);
  if (actor) summaryParts.push(`Actor ${actor}`);
  if (country) summaryParts.push(`País ${country}`);
  if (hideWatched) summaryParts.push('Sin vistas');

  els.searchResultsTitle.textContent = `Resultados: ${summaryParts.join(' · ') || 'Catálogo'}`;
  els.searchResultsGrid.innerHTML = renderTrocoLoader('Cargando resultados', { spanGrid: true });

  try {
    const res = await fetch(`/api/discover?${params.toString()}`);
    const data = await res.json();
    let metas = data.metas || [];

    if (minRating > 0) {
      metas = metas.filter((m) => getItemRating(m) >= minRating);
    }
    if (hideWatched) {
      metas = metas.filter((m) => !isInList(STORAGE_KEYS.WATCHED, m.type || 'movie', m.id));
    }
    if (sortMode !== 'popular') {
      metas = sortMediaItems(metas, sortMode);
    }

    els.searchResultsGrid.innerHTML = '';

    if (metas.length === 0) {
      els.searchResultsGrid.innerHTML = '<div class="muted small">No se encontraron títulos con esos filtros. Prueba ampliando el año o bajando la puntuación mínima.</div>';
      return;
    }

    els.searchResultsTitle.textContent = `Resultados (${metas.length}): ${summaryParts.join(' · ') || 'Catálogo'}`;
    for (const item of metas) {
      els.searchResultsGrid.appendChild(createPosterCard(item));
    }
  } catch {
    els.searchResultsGrid.innerHTML = '<div class="muted small">Error al filtrar el catálogo.</div>';
  }
}

function applyQuickCatalogFilter(patch) {
  els.filterType.value = patch.type || 'all';
  els.filterGenre.value = patch.genre || '';
  els.filterYear.value = patch.year || '';
  els.filterDirector.value = patch.director || '';
  els.filterActor.value = patch.actor || '';
  els.filterCountry.value = patch.country || '';
  els.globalSearchInput.value = '';
  runDiscoverFilter({ keepSearch: false });
}

els.catalogFilterForm.addEventListener('submit', (e) => {
  e.preventDefault();
  runDiscoverFilter({ keepSearch: true });
});

els.resetFiltersBtn.addEventListener('click', () => {
  els.filterType.value = 'all';
  els.filterGenre.value = '';
  els.filterYear.value = '';
  if (els.filterMinRating) els.filterMinRating.value = '';
  if (els.filterSort) els.filterSort.value = 'popular';
  if (els.filterHideWatched) els.filterHideWatched.checked = false;
  els.filterDirector.value = '';
  els.filterActor.value = '';
  els.filterCountry.value = '';
  els.globalSearchInput.value = '';
  els.searchResultsSection.classList.add('hidden');
});

async function fetchCatalogRow(type, catalogId, targetEl, { feedHero = false } = {}) {
  try {
    const res = await fetch(`/api/catalog/${type}/${catalogId}`);
    if (!res.ok) throw new Error('Error de catálogo');
    const data = await res.json();
    const metas = (data.metas || []).slice(0, 24);
    targetEl.innerHTML = '';
    for (const m of metas) {
      targetEl.appendChild(createPosterCard({ ...m, type }));
    }
    if (feedHero && metas.length > 0) {
      const heroCandidates = metas
        .filter((m) => m.background || m.poster)
        .slice(0, 5)
        .map((m) => ({ ...m, type }));
      if (heroCandidates.length > 0) {
        state.heroItems = heroCandidates;
        renderHeroSlide(0);
        startHeroAutoplay();
      }
    }
  } catch {
    targetEl.innerHTML = '<div class="muted small" style="padding:16px">No se pudo cargar este catálogo.</div>';
  }
}

function createArchivePosterCard(m) {
  const card = document.createElement('div');
  card.className = 'poster-card';
  const year = m.releaseInfo || m.year || 'Dominio público';
  const countryShort = m.country ? String(m.country).split(',')[0].trim() : '';
  const subline = [year, countryShort].filter(Boolean).join(' • ');
  const rating = m.imdbRating ? `★ ${m.imdbRating}` : '▶ Gratis';

  const isFav = isInList(STORAGE_KEYS.FAVORITES, 'movie', m.id);
  const isWl = isInList(STORAGE_KEYS.WATCHLIST, 'movie', m.id);
  const isWatched = isInList(STORAGE_KEYS.WATCHED, 'movie', m.id);
  const statusHtml = [
    isWatched ? '<span class="status-dot watched" title="Vista">✓</span>' : '',
    isFav ? '<span class="status-dot" title="Favorito">⭐</span>' : '',
    isWl ? '<span class="status-dot" title="Para ver">📌</span>' : ''
  ].filter(Boolean).join('');

  card.innerHTML = `
    <div class="poster-img-wrap">
      <img src="${m.poster}" alt="${m.name}" loading="lazy" />
      ${statusHtml ? `<div class="poster-status-badges">${statusHtml}</div>` : ''}
      <span class="poster-rating">${rating}</span>
    </div>
    <div class="poster-title" title="${m.name}">${m.name}</div>
    <div class="poster-year" title="${subline}">${subline}</div>
  `;
  card.addEventListener('click', () => openDetailView('movie', m.id, { archiveMovie: m }));
  return card;
}

const CATALOG_SECTIONS = {
  'popular-movies': {
    title: 'Películas populares',
    badge: 'Cinemeta',
    source: 'cinemeta',
    type: 'movie',
    catalogId: 'top'
  },
  'popular-series': {
    title: 'Series populares',
    badge: 'Cinemeta',
    source: 'cinemeta',
    type: 'series',
    catalogId: 'top'
  },
  'top-movies': {
    title: 'Mejor valoradas',
    badge: 'IMDb Top',
    source: 'cinemeta',
    type: 'movie',
    catalogId: 'imdbRating'
  },
  'archive-movies': {
    title: 'Cine clásico (Dominio público)',
    badge: 'Internet Archive · 1 clic',
    source: 'archive',
    type: 'movie',
    catalogId: 'archive'
  },
  'rtvc-movies': {
    title: 'RTVCPlay — Cine y Series de Colombia',
    badge: 'rtvcplay.co · Gratis',
    source: 'rtvc',
    type: 'movie',
    catalogId: 'peliculas-ficcion'
  }
};

function createRtvcPosterCard(m) {
  const card = document.createElement('div');
  card.className = 'poster-card';
  const catLabel = m.category || 'Colombia';
  card.innerHTML = `
    <div class="poster-img-wrap">
      ${m.poster ? `<img src="${m.poster}" alt="${m.name}" loading="lazy" />` : `<div style="display:flex;align-items:center;justify-content:center;height:100%;font-size:2rem;">🇨🇴</div>`}
      <span class="poster-rating">🇨🇴 Gratis</span>
    </div>
    <div class="poster-title" title="${m.name}">${m.name}</div>
    <div class="poster-year" title="${catLabel}">${catLabel}</div>
  `;
  card.addEventListener('click', () => openRtvcDetail(m));
  return card;
}

async function openRtvcDetail(m) {
  switchView('detail');
  if (els.detailBackBtn) {
    els.detailBackBtn.textContent = state.previousView === 'category' && state.activeCategory
      ? `← Volver a ${state.activeCategory.title}`
      : '← Volver al catálogo';
  }
  state.currentMeta = { ...m, type: m.type || 'movie' };
  state.currentArchiveMovie = null;
  state.selectedEpisodeId = null;

  els.detailTitle.textContent = m.name || 'RTVCPlay';
  els.detailSubmeta.textContent = `${m.category || 'RTVCPlay'}  •  🇨🇴 Colombia  •  Gratis`;
  els.detailPoster.src = m.poster || '';
  els.detailBackdrop.style.backgroundImage = m.poster ? `url('${m.poster}')` : '';
  els.detailGenres.innerHTML = `<span class="credit-chip">${m.category || 'RTVCPlay'}</span><span class="credit-chip">Colombia</span>`;
  els.detailDescription.textContent = m.description || 'Producción colombiana gratuita en RTVCPlay.';
  els.detailCredits.innerHTML = '';
  els.episodesPanel.classList.add('hidden');
  els.streamsTargetLabel.textContent = `${m.name} (RTVCPlay)`;
  updateDetailUserActionButtons();

  els.streamsList.className = 'streams-table-wrap';
  els.streamsList.innerHTML = renderTrocoLoader('Conectando con RTVCPlay');

  try {
    const res = await fetch(`/api/rtvc/stream?slug=${encodeURIComponent(m.rtvcSlug)}`);
    const data = await res.json();
    if (data.background) {
      els.detailBackdrop.style.backgroundImage = `url('${data.background}')`;
    }
    if (data.description) {
      els.detailDescription.textContent = data.description;
    }

    els.streamsList.innerHTML = '';
    if (res.ok && data.streamUrl) {
      if (data.duration) {
        els.detailSubmeta.textContent = `${m.category || 'RTVCPlay'}  •  ${data.duration}  •  🇨🇴 Colombia  •  Gratis`;
      }
      const bar = document.createElement('div');
      bar.className = 'downloads-dir-bar';
      bar.style.margin = '12px';
      const durText = data.duration ? ` (${data.duration})` : '';
      const hasTrailer = Boolean(data.trailerUrl);
      bar.innerHTML = `
        <div>
          <strong>🇨🇴 Película / Contenido completo gratuito (RTVCPlay HLS)${durText}</strong>
          <div class="muted small">Reproducción directa desde servidores públicos de RTVC Colombia.</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-primary btn-sm" id="playRtvcDirectBtn">▶ Ver completo</button>
          ${hasTrailer ? `<button type="button" class="btn btn-secondary btn-sm" id="playRtvcTrailerBtn">🎞 Tráiler${data.trailerDuration ? ` (${data.trailerDuration})` : ''}</button>` : ''}
        </div>
      `;
      bar.querySelector('#playRtvcDirectBtn')?.addEventListener('click', () => {
        playDirectHlsOrVideo({
          title: m.name,
          subtitle: `${m.category || 'RTVCPlay'}${durText} • 🇨🇴 RTVCPlay`,
          poster: m.poster || '',
          streamUrl: data.streamUrl,
          sourceLabel: '🇨🇴 RTVCPlay',
          badge: 'HLS Completo'
        });
      });
      bar.querySelector('#playRtvcTrailerBtn')?.addEventListener('click', () => {
        playDirectHlsOrVideo({
          title: `Tráiler: ${m.name}`,
          subtitle: `Tráiler • 🇨🇴 RTVCPlay`,
          poster: m.poster || '',
          streamUrl: data.trailerUrl,
          sourceLabel: '🇨🇴 RTVCPlay',
          badge: 'Tráiler'
        });
      });
      els.streamsList.appendChild(bar);

      // If RTVCPlay series has episodes, render clickable episode list
      if (Array.isArray(data.episodes) && data.episodes.length > 0) {
        const epWrap = document.createElement('div');
        epWrap.style.cssText = 'padding:0 12px 12px;display:flex;flex-direction:column;gap:8px';
        for (const ep of data.episodes) {
          const epRow = document.createElement('div');
          epRow.className = 'download-card';
          epRow.innerHTML = `
            <div class="download-card-info">
              <div class="download-card-title">T${ep.season} E${ep.episode} · ${ep.title}</div>
              <div class="download-card-meta">${ep.duration || 'Episodio'} • RTVCPlay HLS</div>
            </div>
            <button type="button" class="btn btn-primary btn-sm">▶ Reproducir</button>
          `;
          epRow.querySelector('button').addEventListener('click', () => {
            playDirectHlsOrVideo({
              title: `${m.name} — T${ep.season} E${ep.episode} ${ep.title}`,
              subtitle: `🇨🇴 RTVCPlay • ${ep.duration || ''}`,
              poster: m.poster || '',
              streamUrl: ep.streamUrl,
              sourceLabel: '🇨🇴 RTVCPlay',
              badge: `T${ep.season}E${ep.episode}`
            });
          });
          epWrap.appendChild(epRow);
        }
        els.streamsList.appendChild(epWrap);
      }
    } else {
      els.streamsList.innerHTML = `
        <div class="streams-empty">
          <div>${data.error || 'Este título requiere reproducción directa en RTVCPlay.'}</div>
          <a href="https://rtvcplay.co${m.rtvcSlug}" target="_blank" rel="noopener" class="btn btn-primary btn-sm" style="margin-top:8px">Abrir en rtvcplay.co ↗</a>
        </div>
      `;
    }
  } catch {
    els.streamsList.innerHTML = '<div class="streams-empty">Error consultando RTVCPlay.</div>';
  }
}

function playDirectHlsOrVideo({ title, subtitle, poster, streamUrl, sourceLabel = '🌐 En vivo', badge = 'HLS', isLive = false }) {
  clearInterval(state.pollTimer);
  stopMedia();

  state.playbackSource = 'direct';
  state.currentHash = null;
  state.currentTorrent = null;
  state.localFilename = null;
  state.selectedFileIndex = 0;
  state.currentMediaContext = { title, poster: poster || '' };

  els.navPlayerBtn.classList.remove('hidden');
  els.overlaySpeedPill.classList.remove('live-pill');
  els.overlayPeersPill.classList.remove('hidden');
  els.streamModeBadge.classList.remove('hidden');
  switchView('player');
  els.metadataLoading.classList.add('hidden');
  els.mediaStage.classList.remove('hidden');
  els.saveLocalBtn.classList.add('hidden');
  els.torrentName.textContent = sourceLabel;
  els.torrentHashDisplay.textContent = isLive ? 'Transmisión en vivo (HLS)' : title;
  els.fileList.innerHTML = `<div class="file-item active"><span class="file-icon">${isLive ? '📡' : '🎬'}</span><div class="file-info"><div class="file-name">${title}</div><div class="file-sub"><span>${subtitle || badge}</span></div></div></div>`;
  els.overlayTitle.textContent = title;
  els.overlaySubmeta.textContent = subtitle || '';
  if (isLive) {
    els.overlaySpeedPill.textContent = '● EN VIVO';
    els.overlaySpeedPill.classList.add('live-pill');
    els.overlayPeersPill.classList.add('hidden');
    els.streamModeBadge.classList.add('hidden');
  } else {
    els.overlaySpeedPill.textContent = sourceLabel;
    els.overlaySpeedPill.classList.remove('live-pill');
    els.overlayPeersPill.classList.add('hidden');
    els.streamModeBadge.classList.remove('hidden');
    els.streamModeBadge.textContent = badge;
  }
  els.downloadCurrentBtn.href = streamUrl;
  els.copyStreamBtn.dataset.url = streamUrl;
  els.vlcPlaylistBtn.href = streamUrl;

  els.videoPlayer.classList.remove('hidden');
  els.videoTopOverlay.classList.remove('hidden');
  els.videoBottomOverlay.classList.remove('hidden');

  const isHls = streamUrl.includes('.m3u8') || streamUrl.includes('/api/livetv/proxy');
  if (isHls) {
    if (els.videoPlayer.canPlayType('application/vnd.apple.mpegurl')) {
      els.videoPlayer.src = streamUrl;
      els.videoPlayer.play().catch(() => {});
    } else if (window.Hls && window.Hls.isSupported()) {
      const hls = new window.Hls({
        enableWorker: true,
        lowLatencyMode: false,
        liveSyncDurationCount: isLive ? 6 : 3,
        liveMaxLatencyDurationCount: isLive ? 15 : 10,
        maxBufferLength: isLive ? 45 : 60,
        maxMaxBufferLength: isLive ? 90 : 120,
        backBufferLength: 30,
        maxBufferHole: 1.5,
        manifestLoadingTimeOut: 15000,
        levelLoadingTimeOut: 15000,
        fragLoadingTimeOut: 22000,
        manifestLoadingMaxRetry: 4,
        levelLoadingMaxRetry: 6,
        fragLoadingMaxRetry: 6,
        fragLoadingRetryDelay: 1200
      });
      state.hlsInstance = hls;
      let mediaRecoveries = 0;
      let networkRecoveries = 0;
      hls.loadSource(streamUrl);
      hls.attachMedia(els.videoPlayer);
      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        els.videoPlayer.play().catch(() => {});
      });
      hls.on(window.Hls.Events.ERROR, (_, data) => {
        if (!data?.fatal) return;
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && networkRecoveries < 4) {
          networkRecoveries++;
          hls.startLoad();
        } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 3) {
          mediaRecoveries++;
          hls.recoverMediaError();
        } else {
          showToast('⚠️ Se perdió la señal de este canal. Prueba otro canal o recarga.');
        }
      });
    } else {
      els.videoPlayer.src = streamUrl;
      els.videoPlayer.play().catch(() => {});
    }
  } else {
    els.videoPlayer.src = streamUrl;
    els.videoPlayer.play().catch(() => {});
  }
}

async function loadRtvcMoviesRow() {
  if (!els.rtvcMoviesRow) return;
  try {
    const res = await fetch('/api/rtvc/catalog?section=peliculas-ficcion');
    const data = await res.json();
    const metas = (data.metas || []).slice(0, 24);
    els.rtvcMoviesRow.innerHTML = '';
    if (metas.length === 0) {
      els.rtvcMoviesRow.innerHTML = '<div class="muted small" style="padding:16px">No se pudo cargar el catálogo de RTVCPlay.</div>';
      return;
    }
    for (const m of metas) {
      els.rtvcMoviesRow.appendChild(createRtvcPosterCard(m));
    }
  } catch {
    els.rtvcMoviesRow.innerHTML = '<div class="muted small" style="padding:16px">No se pudo cargar RTVCPlay.</div>';
  }
}

// --- Live TV Favorite Channels ---
function loadFavoriteChannels() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.FAV_CHANNELS) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveFavoriteChannels(list) {
  try {
    localStorage.setItem(STORAGE_KEYS.FAV_CHANNELS, JSON.stringify(list));
  } catch { /* ignore */ }
  updateLiveTvFavPill();
  scheduleCloudSync();
}

function isFavoriteChannel(url) {
  return loadFavoriteChannels().some((c) => c.url === url);
}

function toggleFavoriteChannel(ch) {
  const list = loadFavoriteChannels();
  const exists = list.some((c) => c.url === ch.url);
  const next = exists
    ? list.filter((c) => c.url !== ch.url)
    : [{ name: ch.name, logo: ch.logo || '', group: ch.group || 'Favoritos', url: ch.url, ua: ch.ua || '', ref: ch.ref || '' }, ...list];
  saveFavoriteChannels(next);
  return !exists;
}

function updateLiveTvFavPill() {
  if (!els.livetvFavPill) return;
  const count = loadFavoriteChannels().length;
  els.livetvFavPill.textContent = `⭐ Favoritos (${count})`;
}

// --- Live TV View ---
let liveTvReqSeq = 0;
async function loadLiveTvChannels(source = 'co', customUrl = '') {
  const reqId = ++liveTvReqSeq;
  state.livetvSource = source;
  state.livetvLoaded = true;
  if (els.livetvSearchInput) els.livetvSearchInput.value = '';

  document.querySelectorAll('#livetvSourcePills .genre-pill').forEach((p) => {
    p.classList.toggle('active', p.dataset.livetvSource === source);
  });

  if (source === 'favorites') {
    state.livetvChannels = loadFavoriteChannels();
    const groups = Array.from(new Set(state.livetvChannels.map((c) => c.group || 'General').filter(Boolean))).sort();
    els.livetvGroupSelect.innerHTML = '<option value="">Categoría: Todas</option>' +
      groups.map((g) => `<option value="${g.replace(/"/g, '&quot;')}">${g}</option>`).join('');
    renderLiveTvGrid();
    return;
  }

  els.livetvGrid.innerHTML = renderTrocoLoader('Verificando canales en línea', { spanGrid: true });

  try {
    const params = new URLSearchParams({ source });
    if (source === 'custom' && customUrl) params.set('url', customUrl);
    const res = await fetch(`/api/livetv/channels?${params.toString()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (reqId !== liveTvReqSeq) return; // ignore stale response when user switched country
    state.livetvChannels = data.channels || [];

    // Populate category dropdown dynamically
    const groups = Array.from(new Set(state.livetvChannels.map((c) => c.group || 'General').filter(Boolean))).sort();
    els.livetvGroupSelect.innerHTML = '<option value="">Categoría: Todas</option>' +
      groups.map((g) => `<option value="${g.replace(/"/g, '&quot;')}">${g}</option>`).join('');

    renderLiveTvGrid();
  } catch (err) {
    if (reqId !== liveTvReqSeq) return;
    els.livetvGrid.innerHTML = `<div class="streams-empty" style="grid-column:1/-1">Error al cargar los canales en vivo (${err.message || 'sin conexión'}). <button type="button" class="btn btn-primary btn-xs" style="margin-left:8px" onclick="loadLiveTvChannels('${source}')">Reintentar</button></div>`;
  }
}

function renderLiveTvGrid() {
  const q = normalizeClientText(els.livetvSearchInput?.value || '');
  const group = els.livetvGroupSelect?.value || '';
  const list = state.livetvChannels.filter((ch) => {
    if (q && !normalizeClientText(`${ch.name} ${ch.group}`).includes(q)) return false;
    if (group && (ch.group || '') !== group) return false;
    return true;
  });

  els.livetvCount.textContent = `${list.length} canales disponibles`;
  els.livetvGrid.innerHTML = '';

  if (list.length === 0) {
    els.livetvGrid.innerHTML = state.livetvSource === 'favorites'
      ? '<div class="streams-empty" style="grid-column:1/-1">Aún no tienes canales favoritos. Pulsa ☆ en cualquier canal para guardarlo aquí.</div>'
      : '<div class="streams-empty" style="grid-column:1/-1">No se encontraron canales con ese filtro.</div>';
    return;
  }

  for (const ch of list) {
    const isFav = isFavoriteChannel(ch.url);
    const card = document.createElement('div');
    card.className = 'tv-channel-card';
    card.innerHTML = `
      <div class="tv-channel-logo">
        ${ch.logo ? `<img src="${ch.logo}" alt="${ch.name}" loading="lazy" onerror="this.remove()" />` : '📡'}
      </div>
      <div class="tv-channel-info">
        <div class="tv-channel-name" title="${ch.name}">${ch.name}</div>
        <div class="tv-channel-meta">
          <span class="tv-channel-dot"></span>
          <span>${ch.group || 'TV Abierta'}</span>
        </div>
      </div>
      <button type="button" class="tv-fav-btn ${isFav ? 'active' : ''}" title="${isFav ? 'Quitar de canales favoritos' : 'Guardar en canales favoritos'}">${isFav ? '★' : '☆'}</button>
    `;
    card.querySelector('.tv-fav-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      const added = toggleFavoriteChannel(ch);
      showToast(added ? `⭐ Canal guardado en Favoritos: ${ch.name}` : `Quitado de Favoritos: ${ch.name}`);
      if (state.livetvSource === 'favorites') {
        state.livetvChannels = loadFavoriteChannels();
      }
      renderLiveTvGrid();
    });
    card.addEventListener('click', () => {
      let proxiedUrl = `/api/livetv/proxy?url=${encodeURIComponent(ch.url)}`;
      if (ch.ua) proxiedUrl += `&ua=${encodeURIComponent(ch.ua)}`;
      if (ch.ref) proxiedUrl += `&ref=${encodeURIComponent(ch.ref)}`;
      playDirectHlsOrVideo({
        title: ch.name,
        subtitle: ch.group || 'TV Abierta',
        poster: ch.logo || '',
        streamUrl: proxiedUrl,
        sourceLabel: '📡 TV en Vivo',
        badge: 'HLS',
        isLive: true
      });
    });
    els.livetvGrid.appendChild(card);
  }
}

function loadSavedM3uLists() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.M3U_LISTS) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveSavedM3uLists(lists) {
  try {
    localStorage.setItem(STORAGE_KEYS.M3U_LISTS, JSON.stringify(lists));
  } catch { /* ignore */ }
  scheduleCloudSync();
  renderSavedM3uLists();
}

function renderSavedM3uLists(activeKey = '') {
  if (!els.savedM3uPlaylistsBar) return;
  const lists = loadSavedM3uLists();
  if (lists.length === 0) {
    els.savedM3uPlaylistsBar.classList.add('hidden');
    return;
  }
  els.savedM3uPlaylistsBar.classList.remove('hidden');
  els.savedM3uPlaylistsBar.innerHTML = '';
  const scroll = document.createElement('div');
  scroll.className = 'genre-pills-scroll';

  const label = document.createElement('span');
  label.className = 'muted small';
  label.style.whiteSpace = 'nowrap';
  label.textContent = 'Mis listas M3U:';
  scroll.appendChild(label);

  for (const item of lists) {
    const itemKey = item.id || item.url || item.name;
    const isFile = Boolean(item.content);
    const wrap = document.createElement('div');
    wrap.className = `active-pill-group ${(state.livetvSource === 'custom' || state.livetvSource === 'file') && activeKey === itemKey ? 'active' : ''}`;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'active-pill-open';
    btn.textContent = `${isFile ? '📄' : '📋'} ${item.name}`;
    btn.title = isFile ? `Archivo local (${item.name})` : item.url;
    btn.addEventListener('click', () => {
      if (isFile) {
        loadLiveTvFromM3uContent(item.name, item.content, itemKey);
      } else {
        if (els.customM3uInput) els.customM3uInput.value = item.url;
        if (els.customM3uNameInput) els.customM3uNameInput.value = item.name;
        loadLiveTvChannels('custom', item.url);
        renderSavedM3uLists(itemKey);
      }
    });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'active-pill-stop';
    del.textContent = '✕';
    del.title = 'Eliminar lista guardada';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = loadSavedM3uLists().filter((x) => (x.id || x.url || x.name) !== itemKey);
      saveSavedM3uLists(next);
      showToast(`Lista eliminada: ${item.name}`);
    });

    wrap.appendChild(btn);
    wrap.appendChild(del);
    scroll.appendChild(wrap);
  }
  els.savedM3uPlaylistsBar.appendChild(scroll);
}

async function loadLiveTvFromM3uContent(name, content, activeKey = '') {
  const reqId = ++liveTvReqSeq;
  state.livetvSource = 'file';
  state.livetvLoaded = true;
  if (els.livetvSearchInput) els.livetvSearchInput.value = '';
  els.livetvGrid.innerHTML = renderTrocoLoader(`Cargando ${name}`, { spanGrid: true });

  document.querySelectorAll('#livetvSourcePills .genre-pill').forEach((p) => p.classList.remove('active'));
  renderSavedM3uLists(activeKey);

  try {
    const res = await fetch('/api/livetv/parse-m3u', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, content, verify: false })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (reqId !== liveTvReqSeq) return;
    state.livetvChannels = data.channels || [];

    const groups = Array.from(new Set(state.livetvChannels.map((c) => c.group || 'General').filter(Boolean))).sort();
    els.livetvGroupSelect.innerHTML = '<option value="">Categoría: Todas</option>' +
      groups.map((g) => `<option value="${g.replace(/"/g, '&quot;')}">${g}</option>`).join('');

    renderLiveTvGrid();
    showToast(`📄 ${name}: ${state.livetvChannels.length} canales cargados`);
  } catch (err) {
    if (reqId !== liveTvReqSeq) return;
    els.livetvGrid.innerHTML = `<div class="streams-empty" style="grid-column:1/-1">No se pudo leer el archivo M3U (${err.message}).</div>`;
  }
}

els.customM3uFileInput?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const content = await file.text();
    if (!content.includes('#EXTM3U') && !content.includes('#EXTINF')) {
      showToast('⚠️ El archivo no parece una lista .m3u / .m3u8 válida');
      return;
    }
    const baseName = els.customM3uNameInput?.value.trim() || file.name.replace(/\.(m3u8?|txt)$/i, '');
    const id = `file:${baseName}`;
    if (content.length <= 450_000) {
      const lists = loadSavedM3uLists().filter((x) => (x.id || x.url || x.name) !== id);
      lists.unshift({ id, name: baseName, content, savedAt: Date.now() });
      saveSavedM3uLists(lists.slice(0, 20));
    } else {
      showToast('Archivo muy grande: se cargará en esta sesión sin guardar en navegador');
    }
    await loadLiveTvFromM3uContent(baseName, content, id);
  } catch {
    showToast('❌ Error al leer el archivo local');
  }
});

document.querySelectorAll('#livetvSourcePills .genre-pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    loadLiveTvChannels(pill.dataset.livetvSource);
    renderSavedM3uLists('');
  });
});
els.livetvSearchInput?.addEventListener('input', renderLiveTvGrid);
els.livetvGroupSelect?.addEventListener('change', renderLiveTvGrid);
els.customM3uForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const url = els.customM3uInput.value.trim();
  if (!url) return;
  const rawName = els.customM3uNameInput?.value.trim() || '';
  const name = rawName || (() => {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'Lista M3U'; }
  })();
  const lists = loadSavedM3uLists().filter((x) => x.url !== url);
  lists.unshift({ name, url, savedAt: Date.now() });
  saveSavedM3uLists(lists.slice(0, 20));
  renderSavedM3uLists(url);
  showToast(`Lista guardada: ${name}`);
  loadLiveTvChannels('custom', url);
});
renderSavedM3uLists();
updateLiveTvFavPill();

function getFilteredCategoryItems(cat) {
  if (!cat) return [];
  const yearFilter = (cat.yearCustom || cat.yearPreset || '').trim();
  const minRating = parseFloat(cat.minRating) || 0;
  const country = normalizeClientText(cat.country || '');
  const person = normalizeClientText(cat.person || '');
  const hideWatched = Boolean(cat.hideWatched);

  const filtered = cat.items.filter((item) => {
    if (cat.source === 'archive' && cat.genre) {
      const genres = Array.isArray(item.genres) ? item.genres.map(normalizeClientText) : [];
      if (!genres.includes(normalizeClientText(cat.genre))) return false;
    }
    if (yearFilter && !matchesClientYear(item, yearFilter)) return false;
    if (minRating > 0 && getItemRating(item) < minRating) return false;
    if (country) {
      const c = normalizeClientText(item.country || '');
      if (!c.includes(country)) return false;
    }
    if (person) {
      const dirs = Array.isArray(item.director) ? item.director : (item.director ? [item.director] : []);
      const cast = Array.isArray(item.cast) ? item.cast : [];
      const hay = normalizeClientText([...dirs, ...cast, item.name || ''].join(' '));
      if (!hay.includes(person)) return false;
    }
    if (hideWatched && isInList(STORAGE_KEYS.WATCHED, item.type || cat.type || 'movie', item.id)) {
      return false;
    }
    return true;
  });

  return cat.sort && cat.sort !== 'popular' ? sortMediaItems(filtered, cat.sort) : filtered;
}

function hasLocalCategoryFilters(cat) {
  return Boolean(
    (cat.yearCustom || cat.yearPreset || '').trim() ||
    (parseFloat(cat.minRating) || 0) > 0 ||
    (cat.country || '').trim() ||
    (cat.person || '').trim() ||
    cat.hideWatched
  );
}

function renderCategoryGrid() {
  const cat = state.activeCategory;
  if (!cat) return;
  const visible = getFilteredCategoryItems(cat);

  els.categoryGrid.innerHTML = '';
  if (visible.length === 0) {
    els.categoryGrid.innerHTML = `<div class="streams-empty" style="grid-column:1/-1">No hay títulos que coincidan con estos filtros${cat.hasMore ? '. Puedes pulsar "Cargar más títulos" para buscar en más páginas.' : '.'}</div>`;
  } else {
    for (const item of visible) {
      if (cat.source === 'archive') {
        els.categoryGrid.appendChild(createArchivePosterCard(item));
      } else if (cat.source === 'rtvc') {
        els.categoryGrid.appendChild(createRtvcPosterCard(item));
      } else if (cat.source === 'addon') {
        els.categoryGrid.appendChild(createPosterCard(item, { addonBaseUrl: cat.addonBaseUrl }));
      } else {
        els.categoryGrid.appendChild(createPosterCard(item));
      }
    }
  }

  els.categoryCount.textContent = hasLocalCategoryFilters(cat)
    ? `${visible.length} de ${cat.items.length} títulos`
    : `${cat.items.length} títulos`;
  els.categoryLoadMoreWrap.classList.toggle('hidden', !cat.hasMore);
}

async function openAddonCategoryView({ addonBaseUrl, addonName, type, catalogId, title }) {
  state.activeCategory = {
    key: `addon:${addonBaseUrl}:${type}:${catalogId}`,
    title: title || catalogId,
    badge: addonName || 'Add-on Stremio',
    source: 'addon',
    addonBaseUrl,
    type,
    catalogId,
    genre: '',
    yearPreset: '',
    yearCustom: '',
    sort: 'popular',
    minRating: '',
    country: '',
    person: '',
    hideWatched: false,
    skip: 0,
    items: [],
    seenIds: new Set(),
    loading: false,
    hasMore: true
  };

  els.categoryTitle.textContent = state.activeCategory.title;
  els.categoryBadge.textContent = state.activeCategory.badge;
  els.categoryCount.textContent = '';
  els.rtvcSectionSelect?.classList.add('hidden');
  els.categoryGenreSelect.value = '';
  els.categoryGenreSelect.classList.remove('hidden');
  els.categoryMinRatingSelect.value = '';
  els.categoryMinRatingSelect.classList.remove('hidden');
  els.categoryCountrySelect.value = '';
  els.categoryCountrySelect.classList.remove('hidden');
  els.categoryPersonInput.value = '';
  els.categoryPersonInput.classList.remove('hidden');
  els.categoryYearPreset.value = '';
  els.categoryYearInput.value = '';
  els.categorySortSelect.value = 'popular';
  els.categoryHideWatchedCb.checked = false;
  els.categoryLoadMoreWrap.classList.add('hidden');

  switchView('category');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  await loadCategoryItems({ reset: true });
}

async function loadAddonCatalogSections() {
  if (!els.addonCatalogSections) return;
  const catalogEntries = [];
  for (const addon of state.addons || []) {
    const cats = Array.isArray(addon.manifest?.catalogs) ? addon.manifest.catalogs : [];
    for (const c of cats) {
      if (!c?.id || !c?.type) continue;
      const reqExtra = Array.isArray(c.extraRequired) ? c.extraRequired : [];
      const extraArr = Array.isArray(c.extra) ? c.extra : [];
      const requiresSearch = reqExtra.includes('search') || extraArr.some((e) => e?.name === 'search' && e?.isRequired);
      if (requiresSearch) continue;
      catalogEntries.push({
        addonBaseUrl: addon.baseUrl,
        addonName: addon.manifest?.name || 'Add-on',
        type: c.type,
        catalogId: c.id,
        title: c.name || `${c.id} (${c.type})`
      });
      if (catalogEntries.length >= 6) break;
    }
    if (catalogEntries.length >= 6) break;
  }

  els.addonCatalogSections.innerHTML = '';
  if (catalogEntries.length === 0) return;

  for (let i = 0; i < catalogEntries.length; i++) {
    const entry = catalogEntries[i];
    const rowId = `addonCatalogRow_${i}`;
    const sec = document.createElement('div');
    sec.className = 'catalog-section';
    sec.innerHTML = `
      <div class="section-header clickable" role="button" tabindex="0" title="Ver catálogo completo: ${entry.title}">
        <h2>${entry.title} <span class="section-chevron">›</span></h2>
        <div class="section-header-right">
          <span class="section-badge">🧩 ${entry.addonName}</span>
          <span class="section-see-all">Ver todo →</span>
        </div>
      </div>
      <div class="carousel-wrap">
        <button type="button" class="carousel-arrow left" aria-label="Desplazar izquierda">‹</button>
        <div id="${rowId}" class="poster-row">${renderTrocoLoader('Cargando')}</div>
        <button type="button" class="carousel-arrow right" aria-label="Desplazar derecha">›</button>
      </div>
    `;
    const hdr = sec.querySelector('.section-header');
    hdr.addEventListener('click', () => openAddonCategoryView(entry));
    const rowEl = sec.querySelector(`#${rowId}`);
    sec.querySelector('.carousel-arrow.left').addEventListener('click', () => {
      rowEl.scrollBy({ left: -Math.max(320, Math.round(rowEl.clientWidth * 0.82)), behavior: 'smooth' });
    });
    sec.querySelector('.carousel-arrow.right').addEventListener('click', () => {
      rowEl.scrollBy({ left: Math.max(320, Math.round(rowEl.clientWidth * 0.82)), behavior: 'smooth' });
    });
    els.addonCatalogSections.appendChild(sec);

    (async () => {
      try {
        const qs = new URLSearchParams({
          baseUrl: entry.addonBaseUrl,
          type: entry.type,
          id: entry.catalogId
        });
        const res = await fetch(`/api/addon/catalog?${qs.toString()}`);
        const data = await res.json();
        const metas = (data.metas || []).slice(0, 24);
        if (metas.length === 0) {
          sec.remove();
          return;
        }
        rowEl.innerHTML = '';
        for (const m of metas) {
          rowEl.appendChild(createPosterCard({ ...m, type: m.type || entry.type }, { addonBaseUrl: entry.addonBaseUrl }));
        }
      } catch {
        sec.remove();
      }
    })();
  }
}

async function openCategoryView(categoryKey, initialGenre = '') {
  const cfg = CATALOG_SECTIONS[categoryKey];
  if (!cfg) return;

  state.activeCategory = {
    key: categoryKey,
    ...cfg,
    genre: cfg.source === 'cinemeta' ? initialGenre : '',
    yearPreset: '',
    yearCustom: '',
    sort: 'popular',
    minRating: '',
    country: '',
    person: '',
    hideWatched: false,
    skip: 0,
    items: [],
    seenIds: new Set(),
    loading: false,
    hasMore: cfg.source === 'cinemeta'
  };

  els.categoryTitle.textContent = cfg.title;
  els.categoryBadge.textContent = cfg.badge;
  els.categoryCount.textContent = '';

  const isRtvc = cfg.source === 'rtvc';
  if (els.rtvcSectionSelect) {
    els.rtvcSectionSelect.classList.toggle('hidden', !isRtvc);
    els.rtvcSectionSelect.value = cfg.catalogId || 'peliculas-ficcion';
  }
  els.categoryGenreSelect.value = state.activeCategory.genre;
  els.categoryGenreSelect.classList.toggle('hidden', isRtvc);
  els.categoryMinRatingSelect.value = '';
  els.categoryMinRatingSelect.classList.toggle('hidden', isRtvc);
  els.categoryCountrySelect.value = '';
  els.categoryCountrySelect.classList.toggle('hidden', isRtvc);
  els.categoryPersonInput.value = '';
  els.categoryPersonInput.classList.toggle('hidden', isRtvc);
  els.categoryYearPreset.value = '';
  els.categoryYearInput.value = '';
  els.categorySortSelect.value = 'popular';
  els.categoryHideWatchedCb.checked = false;
  els.categoryLoadMoreWrap.classList.add('hidden');

  switchView('category');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  await loadCategoryItems({ reset: true });
}

async function loadCategoryItems({ reset = false } = {}) {
  const cat = state.activeCategory;
  if (!cat || cat.loading) return;
  cat.loading = true;

  if (reset) {
    cat.skip = 0;
    cat.items = [];
    cat.seenIds = new Set();
    cat.hasMore = cat.source === 'cinemeta';
    els.categoryGrid.innerHTML = renderTrocoLoader('Cargando categoría', { spanGrid: true });
    els.categoryLoadMoreWrap.classList.add('hidden');
  } else {
    els.categoryLoadMoreBtn.disabled = true;
    els.categoryLoadMoreBtn.textContent = 'Cargando más...';
  }

  try {
    let batch = [];
    if (cat.source === 'archive') {
      const res = await fetch('/api/archive/movies');
      const data = await res.json();
      batch = data.metas || [];
      cat.hasMore = false;
    } else if (cat.source === 'rtvc') {
      const res = await fetch(`/api/rtvc/catalog?section=${encodeURIComponent(cat.catalogId || 'peliculas-ficcion')}`);
      const data = await res.json();
      batch = data.metas || [];
      cat.hasMore = false;
    } else if (cat.source === 'addon') {
      const params = new URLSearchParams({
        baseUrl: cat.addonBaseUrl,
        type: cat.type,
        id: cat.catalogId
      });
      if (cat.genre) params.set('genre', cat.genre);
      if (cat.skip > 0) params.set('skip', String(cat.skip));
      const res = await fetch(`/api/addon/catalog?${params.toString()}`);
      if (!res.ok) throw new Error('Error cargando catálogo del add-on');
      const data = await res.json();
      batch = (data.metas || []).map((m) => ({ ...m, type: m.type || cat.type }));
      if (batch.length < 15) cat.hasMore = false;
      cat.skip += batch.length;
    } else {
      const exactYearStr = (cat.yearCustom || cat.yearPreset || '').trim();
      const useCinemetaYearCatalog = /^\d{4}$/.test(exactYearStr) && !cat.genre;
      const params = new URLSearchParams();
      let endpointCatalog = cat.catalogId;
      if (useCinemetaYearCatalog) {
        endpointCatalog = 'year';
        params.set('genre', exactYearStr);
      } else if (cat.genre) {
        params.set('genre', cat.genre);
      }
      if (cat.skip > 0) params.set('skip', String(cat.skip));
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await fetch(`/api/catalog/${cat.type}/${endpointCatalog}${qs}`);
      if (!res.ok) throw new Error('Error cargando categoría');
      const data = await res.json();
      batch = (data.metas || []).map((m) => ({ ...m, type: cat.type }));
      if (batch.length < 20) {
        cat.hasMore = false;
      }
      cat.skip += batch.length;
    }

    let added = 0;
    for (const item of batch) {
      const idKey = item.id || item.archiveId || item.name;
      if (cat.seenIds.has(idKey)) continue;
      cat.seenIds.add(idKey);
      cat.items.push(item);
      added++;
    }

    if (!reset && added === 0) {
      cat.hasMore = false;
    }

    renderCategoryGrid();
  } catch {
    if (reset) {
      els.categoryGrid.innerHTML = '<div class="streams-empty" style="grid-column:1/-1">Error al cargar esta categoría. Intenta de nuevo.</div>';
    } else {
      showToast('Error al cargar más títulos');
    }
  } finally {
    cat.loading = false;
    els.categoryLoadMoreBtn.disabled = false;
    els.categoryLoadMoreBtn.textContent = 'Cargar más títulos';
  }
}

document.querySelectorAll('.section-header[data-category-key]').forEach((hdr) => {
  const trigger = () => openCategoryView(hdr.dataset.categoryKey);
  hdr.addEventListener('click', trigger);
  hdr.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      trigger();
    }
  });
});

els.categoryBackBtn?.addEventListener('click', () => switchView('discover'));
els.rtvcSectionSelect?.addEventListener('change', () => {
  if (!state.activeCategory || state.activeCategory.source !== 'rtvc') return;
  state.activeCategory.catalogId = els.rtvcSectionSelect.value;
  loadCategoryItems({ reset: true });
});
els.categoryGenreSelect?.addEventListener('change', () => {
  if (!state.activeCategory) return;
  state.activeCategory.genre = els.categoryGenreSelect.value;
  if (state.activeCategory.source === 'archive') {
    renderCategoryGrid();
  } else {
    loadCategoryItems({ reset: true });
  }
});

async function applyCategoryLocalFilterChange() {
  const cat = state.activeCategory;
  if (!cat) return;
  const prevExactYear = /^\d{4}$/.test((cat.yearCustom || cat.yearPreset || '').trim())
    ? (cat.yearCustom || cat.yearPreset || '').trim()
    : '';

  cat.yearPreset = els.categoryYearPreset?.value || '';
  cat.yearCustom = els.categoryYearInput?.value || '';
  cat.sort = els.categorySortSelect?.value || 'popular';
  cat.minRating = els.categoryMinRatingSelect?.value || '';
  cat.country = els.categoryCountrySelect?.value || '';
  cat.person = els.categoryPersonInput?.value || '';
  cat.hideWatched = Boolean(els.categoryHideWatchedCb?.checked);

  const nextExactYear = /^\d{4}$/.test((cat.yearCustom || cat.yearPreset || '').trim())
    ? (cat.yearCustom || cat.yearPreset || '').trim()
    : '';

  // When switching to/from an exact 4-digit year (e.g. 2026) on Cinemeta, fetch the dedicated year catalog directly!
  if (cat.source === 'cinemeta' && !cat.genre && prevExactYear !== nextExactYear) {
    await loadCategoryItems({ reset: true });
    return;
  }

  renderCategoryGrid();

  // If local filters are active and fewer than 12 results matched, auto-fetch up to 2 extra pages
  if (hasLocalCategoryFilters(cat) && cat.hasMore && !cat.loading) {
    let fetches = 0;
    while (getFilteredCategoryItems(cat).length < 12 && cat.hasMore && fetches < 2) {
      fetches++;
      await loadCategoryItems({ reset: false });
    }
  }
}

els.categoryYearPreset?.addEventListener('change', () => {
  if (els.categoryYearPreset.value && els.categoryYearInput) {
    els.categoryYearInput.value = '';
  }
  applyCategoryLocalFilterChange();
});
els.categoryYearInput?.addEventListener('input', () => {
  if (els.categoryYearInput.value.trim() && els.categoryYearPreset) {
    els.categoryYearPreset.value = '';
  }
  applyCategoryLocalFilterChange();
});
els.categorySortSelect?.addEventListener('change', applyCategoryLocalFilterChange);
els.categoryMinRatingSelect?.addEventListener('change', applyCategoryLocalFilterChange);
els.categoryCountrySelect?.addEventListener('change', applyCategoryLocalFilterChange);
els.categoryPersonInput?.addEventListener('input', applyCategoryLocalFilterChange);
els.categoryHideWatchedCb?.addEventListener('change', applyCategoryLocalFilterChange);

els.categoryResetFiltersBtn?.addEventListener('click', () => {
  const cat = state.activeCategory;
  if (!cat) return;
  const needsReload = Boolean(cat.genre) || /^\d{4}$/.test((cat.yearCustom || cat.yearPreset || '').trim());
  cat.genre = '';
  cat.yearPreset = '';
  cat.yearCustom = '';
  cat.sort = 'popular';
  cat.minRating = '';
  cat.country = '';
  cat.person = '';
  cat.hideWatched = false;

  els.categoryGenreSelect.value = '';
  els.categoryYearPreset.value = '';
  els.categoryYearInput.value = '';
  els.categorySortSelect.value = 'popular';
  els.categoryMinRatingSelect.value = '';
  els.categoryCountrySelect.value = '';
  els.categoryPersonInput.value = '';
  els.categoryHideWatchedCb.checked = false;

  if (needsReload && cat.source === 'cinemeta') {
    loadCategoryItems({ reset: true });
  } else {
    renderCategoryGrid();
  }
});

els.categoryLoadMoreBtn?.addEventListener('click', () => loadCategoryItems({ reset: false }));

async function loadArchiveMoviesRow() {
  if (!els.archiveMoviesRow) return;
  try {
    const res = await fetch('/api/archive/movies');
    const data = await res.json();
    const metas = data.metas || [];
    els.archiveMoviesRow.innerHTML = '';
    if (metas.length === 0) {
      els.archiveMoviesRow.innerHTML = '<div class="muted small" style="padding:16px">No se pudo cargar Internet Archive.</div>';
      return;
    }
    for (const m of metas) {
      els.archiveMoviesRow.appendChild(createArchivePosterCard(m));
    }
  } catch {
    els.archiveMoviesRow.innerHTML = '<div class="muted small" style="padding:16px">No se pudo cargar Internet Archive.</div>';
  }
}

async function playArchiveMovie(meta) {
  try {
    showToast(`Cargando ${meta.name} desde Internet Archive...`);
    const res = await fetch(`/api/archive/stream/${encodeURIComponent(meta.archiveId)}`);
    const data = await res.json();
    if (!res.ok || !data.streamUrl) throw new Error(data.error || 'Video no disponible');

    clearInterval(state.pollTimer);
    stopMedia();
    state.playbackSource = 'direct';
    state.currentHash = null;
    state.currentTorrent = null;
    state.localFilename = null;
    state.selectedFileIndex = 0;
    state.currentMediaContext = { title: meta.name, poster: meta.poster || '' };

    els.navPlayerBtn.classList.remove('hidden');
    switchView('player');
    els.metadataLoading.classList.add('hidden');
    els.mediaStage.classList.remove('hidden');
    els.saveLocalBtn.classList.add('hidden');
    els.torrentName.textContent = '🏛 Internet Archive (Dominio público)';
    els.torrentHashDisplay.textContent = meta.archiveId;
    els.fileList.innerHTML = `<div class="file-item active"><span class="file-icon">🎬</span><div class="file-info"><div class="file-name">${data.filename || meta.name}</div><div class="file-sub"><span>Streaming directo HTTP</span></div></div></div>`;
    els.overlayTitle.textContent = meta.name;
    els.overlaySubmeta.textContent = `${meta.year || 'Dominio público'} • Internet Archive`;
    els.overlaySpeedPill.textContent = '🌐 HTTP Directo';
    els.overlayPeersPill.textContent = 'Archive.org';
    els.streamModeBadge.textContent = 'Directo MP4';
    els.downloadCurrentBtn.href = data.streamUrl;
    els.copyStreamBtn.dataset.url = data.streamUrl;
    els.vlcPlaylistBtn.href = data.streamUrl;

    els.videoPlayer.classList.remove('hidden');
    els.videoTopOverlay.classList.remove('hidden');
    els.videoBottomOverlay.classList.remove('hidden');
    els.videoPlayer.src = data.streamUrl;
    els.videoPlayer.play().catch(() => {});
  } catch (err) {
    showToast(`❌ ${err.message}`);
  }
}

async function loadDiscoverCatalog() {
  state.catalogLoaded = true;
  renderContinueWatching();
  await Promise.all([
    fetchCatalogRow('movie', 'top', els.popularMoviesRow, { feedHero: true }),
    fetchCatalogRow('series', 'top', els.popularSeriesRow),
    fetchCatalogRow('movie', 'imdbRating', els.topMoviesRow),
    loadArchiveMoviesRow(),
    loadRtvcMoviesRow()
  ]);
}

async function runGlobalSearch(query) {
  const q = query.trim();
  if (!q) {
    runDiscoverFilter({ keepSearch: false });
    return;
  }

  if (looksLikeTorrentSource(q)) {
    state.currentMediaContext = null;
    addSource(q);
    return;
  }

  runDiscoverFilter({ keepSearch: true });
}

els.globalSearchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  runGlobalSearch(els.globalSearchInput.value);
});

els.clearSearchBtn.addEventListener('click', () => {
  els.searchResultsSection.classList.add('hidden');
  els.globalSearchInput.value = '';
});

// --- Detail View (Movie / Series + Episodes + Add-on Streams) ---
async function openDetailView(type, id, { archiveMovie = null, addonBaseUrl = null, fallbackMeta = null } = {}) {
  switchView('detail');
  if (els.detailBackBtn) {
    if (state.previousView === 'category' && state.activeCategory) {
      els.detailBackBtn.textContent = `← Volver a ${state.activeCategory.title}`;
    } else if (state.previousView === 'library') {
      els.detailBackBtn.textContent = '← Volver a Mi Biblioteca';
    } else {
      els.detailBackBtn.textContent = '← Volver al catálogo';
    }
  }
  state.currentMeta = null;
  state.currentArchiveMovie = archiveMovie;
  state.selectedEpisodeId = null;

  els.detailTitle.textContent = archiveMovie?.name || fallbackMeta?.name || 'Cargando...';
  els.detailSubmeta.textContent = '';
  els.detailGenres.innerHTML = '';
  els.detailDescription.textContent = '';
  els.detailPoster.removeAttribute('src');
  els.detailBackdrop.style.backgroundImage = '';
  els.episodesPanel.classList.add('hidden');
  els.streamsList.innerHTML = renderTrocoLoader('Cargando fuentes');

  try {
    let meta = null;
    const isImdbId = String(id || '').startsWith('tt');
    if (!isImdbId && addonBaseUrl) {
      try {
        const qs = new URLSearchParams({ baseUrl: addonBaseUrl, type, id });
        const r = await fetch(`/api/addon/meta?${qs.toString()}`);
        if (r.ok) {
          const d = await r.json();
          meta = d.meta || null;
        }
      } catch { /* fallback */ }
    }
    if (!meta && (type === 'movie' || type === 'series')) {
      try {
        const res = await fetch(`/api/meta/${type}/${encodeURIComponent(id)}`);
        if (res.ok) {
          const data = await res.json();
          meta = data.meta || null;
        }
      } catch { /* fallback */ }
    }

    if (!meta && (archiveMovie || fallbackMeta)) {
      meta = archiveMovie || fallbackMeta;
    } else if (meta && archiveMovie) {
      meta = { ...archiveMovie, ...meta, archiveId: archiveMovie.archiveId };
    }
    if (!meta) throw new Error('No se encontraron metadatos');

    state.currentMeta = { ...meta, type };
    els.detailTitle.textContent = meta.name || id;
    updateDetailUserActionButtons();
    els.detailPoster.src = meta.poster || '';
    if (meta.background || meta.poster) {
      els.detailBackdrop.style.backgroundImage = `url('${meta.background || meta.poster}')`;
    }

    const bits = [];
    if (meta.releaseInfo || meta.year) bits.push(meta.releaseInfo || meta.year);
    if (meta.runtime) bits.push(meta.runtime);
    if (meta.imdbRating) bits.push(`★ ${meta.imdbRating} IMDb`);
    els.detailSubmeta.textContent = bits.join('  •  ');

    els.detailGenres.innerHTML = '';
    for (const g of meta.genres || []) {
      const span = document.createElement('button');
      span.type = 'button';
      span.className = 'credit-chip';
      span.textContent = g;
      span.title = `Filtrar por género: ${g}`;
      span.addEventListener('click', () => applyQuickCatalogFilter({ genre: g }));
      els.detailGenres.appendChild(span);
    }

    els.detailDescription.textContent = meta.description || 'Sin descripción disponible.';

    // Render clickable Director, Actors, Country chips
    els.detailCredits.innerHTML = '';
    const directors = Array.isArray(meta.director) ? meta.director : meta.director ? [meta.director] : [];
    const actors = Array.isArray(meta.cast) ? meta.cast.slice(0, 6) : [];
    const countries = meta.country ? String(meta.country).split(',').map((c) => c.trim()).filter(Boolean) : [];

    const addCreditRow = (label, items, field) => {
      if (!items.length) return;
      const row = document.createElement('div');
      row.className = 'credit-row';
      const lbl = document.createElement('span');
      lbl.className = 'credit-label';
      lbl.textContent = `${label}:`;
      row.appendChild(lbl);
      for (const val of items) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'credit-chip';
        chip.textContent = val;
        chip.addEventListener('click', () => applyQuickCatalogFilter({ [field]: val }));
        row.appendChild(chip);
      }
      els.detailCredits.appendChild(row);
    };

    addCreditRow('Director', directors, 'director');
    addCreditRow('Reparto', actors, 'actor');
    addCreditRow('País', countries, 'country');

    if (type === 'series' && Array.isArray(meta.videos) && meta.videos.length > 0) {
      setupSeriesEpisodes(meta);
    } else {
      els.episodesPanel.classList.add('hidden');
      els.streamsTargetLabel.textContent = meta.name;
      loadStreamsForTarget('movie', meta.id, meta.name);
    }
  } catch (err) {
    els.detailTitle.textContent = 'Error cargando título';
    els.detailDescription.textContent = err.message;
    els.streamsList.innerHTML = '';
  }
}

function setupSeriesEpisodes(meta) {
  els.episodesPanel.classList.remove('hidden');
  const seasonsMap = new Map();
  for (const ep of meta.videos) {
    const sNum = ep.season ?? 1;
    if (!seasonsMap.has(sNum)) seasonsMap.set(sNum, []);
    seasonsMap.get(sNum).push(ep);
  }

  const seasonNums = Array.from(seasonsMap.keys()).sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b));
  els.seasonSelect.innerHTML = '';
  for (const sNum of seasonNums) {
    const opt = document.createElement('option');
    opt.value = String(sNum);
    opt.textContent = sNum === 0 ? 'Especiales' : `Temporada ${sNum}`;
    els.seasonSelect.appendChild(opt);
  }

  const renderSeason = (sNum) => {
    const eps = (seasonsMap.get(sNum) || []).sort((a, b) => (a.episode || 0) - (b.episode || 0));
    els.episodesList.innerHTML = '';
    for (const ep of eps) {
      const card = document.createElement('div');
      card.className = `episode-card ${ep.id === state.selectedEpisodeId ? 'active' : ''}`;
      const epCode = `T${ep.season ?? 1} E${ep.episode ?? ep.number ?? '?'}`;
      const epWatched = isInList(STORAGE_KEYS.WATCHED, 'episode', ep.id);
      card.innerHTML = `
        ${ep.thumbnail ? `<img class="episode-thumb" src="${ep.thumbnail}" alt="" loading="lazy" />` : `<div class="episode-thumb"></div>`}
        <div class="episode-info">
          <div class="episode-title">${epCode} · ${ep.title || ep.name || 'Episodio'}</div>
          <div class="episode-overview">${ep.overview || ''}</div>
        </div>
        <button type="button" class="ep-watched-btn ${epWatched ? 'watched' : ''}" title="Marcar episodio como visto">${epWatched ? '✓ Visto' : '✓'}</button>
      `;
      card.querySelector('.ep-watched-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        const nowWatched = toggleInList(STORAGE_KEYS.WATCHED, {
          id: ep.id,
          type: 'episode',
          name: `${meta.name} — ${epCode}`,
          poster: meta.poster || '',
          year: meta.releaseInfo || meta.year || ''
        });
        showToast(nowWatched ? `Episodio marcado como visto: ${epCode}` : `Desmarcado: ${epCode}`);
        renderSeason(sNum);
      });
      card.addEventListener('click', () => {
        state.selectedEpisodeId = ep.id;
        renderSeason(sNum);
        const label = `${meta.name} — ${epCode} ${ep.title || ep.name || ''}`;
        els.streamsTargetLabel.textContent = label;
        loadStreamsForTarget('series', ep.id, label);
      });
      els.episodesList.appendChild(card);
    }

    // Auto-select first episode if none selected
    if (!state.selectedEpisodeId && eps[0]) {
      const first = eps[0];
      state.selectedEpisodeId = first.id;
      const epCode = `T${first.season ?? 1} E${first.episode ?? first.number ?? '?'}`;
      const label = `${meta.name} — ${epCode} ${first.title || first.name || ''}`;
      els.streamsTargetLabel.textContent = label;
      renderSeason(sNum);
      loadStreamsForTarget('series', first.id, label);
    }
  };

  els.seasonSelect.onchange = () => {
    state.selectedEpisodeId = null;
    renderSeason(Number(els.seasonSelect.value));
  };

  renderSeason(seasonNums[0]);
}

// --- Stream Size Parser & Connection-Aware Prioritization ---
const ONE_GB = 1024 * 1024 * 1024;

function parseStreamSizeBytes(stream) {
  if (stream?.behaviorHints?.videoSize && Number(stream.behaviorHints.videoSize) > 0) {
    return Number(stream.behaviorHints.videoSize);
  }
  const text = `${stream?.title || ''} ${stream?.description || ''} ${stream?.name || ''}`;
  const match = text.match(/(\d+(?:[.,]\d+)?)\s*(TB|TiB|GB|GiB|MB|MiB)\b/i);
  if (!match) return 0;

  const val = parseFloat(match[1].replace(',', '.'));
  const unit = match[2].toUpperCase();
  if (!Number.isFinite(val) || val <= 0) return 0;
  if (unit.startsWith('T')) return Math.round(val * 1024 * 1024 * 1024 * 1024);
  if (unit.startsWith('G')) return Math.round(val * 1024 * 1024 * 1024);
  if (unit.startsWith('M')) return Math.round(val * 1024 * 1024);
  return 0;
}

function getConnectionBudgetInfo() {
  const profile = els.connectionProfileSelect?.value || 'auto';
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const downlinkMbps = Number(conn?.downlink) || 0;

  let maxBytes = 2.5 * ONE_GB;
  let label = '📶 Conexión: Media (~1–2.5 GB)';

  if (profile === 'slow') {
    maxBytes = 1.6 * ONE_GB;
    label = '📶 Perfil: Lenta (ideal 1–1.6 GB)';
  } else if (profile === 'medium') {
    maxBytes = 2.5 * ONE_GB;
    label = '📶 Perfil: Media (ideal 1–2.5 GB)';
  } else if (profile === 'fast') {
    maxBytes = 5.0 * ONE_GB;
    label = '📶 Perfil: Rápida (ideal 1–5 GB)';
  } else if (profile === 'unlimited') {
    maxBytes = Infinity;
    label = '📶 Perfil: Sin límite';
  } else {
    // Auto based on browser Network Information API
    if (downlinkMbps > 0 && downlinkMbps < 5) {
      maxBytes = 1.6 * ONE_GB;
      label = `📶 Red: ~${downlinkMbps.toFixed(1)} Mbps (ideal 1–1.6 GB)`;
    } else if (downlinkMbps >= 5 && downlinkMbps < 15) {
      maxBytes = 2.5 * ONE_GB;
      label = `📶 Red: ~${downlinkMbps.toFixed(0)} Mbps (ideal 1–2.5 GB)`;
    } else if (downlinkMbps >= 15 && downlinkMbps < 40) {
      maxBytes = 4.5 * ONE_GB;
      label = `📶 Red: ~${downlinkMbps.toFixed(0)} Mbps (ideal 1–4.5 GB)`;
    } else if (downlinkMbps >= 40) {
      maxBytes = 8.0 * ONE_GB;
      label = `📶 Red: ~${downlinkMbps.toFixed(0)} Mbps (ideal 1–8 GB)`;
    } else {
      maxBytes = 2.5 * ONE_GB;
      label = '📶 Conexión: Auto (ideal 1–2.5 GB)';
    }
  }

  if (els.connectionInfoBadge) {
    els.connectionInfoBadge.textContent = label;
  }
  return { maxBytes, label };
}

function parseStreamQuality(stream) {
  const text = `${stream?.name || ''} ${stream?.title || ''} ${stream?.description || ''} ${stream?.behaviorHints?.filename || ''}`;
  const isCam = /\b(cam|hdcam|hdts|telesync|telecine|dvdscr|r5|workprint)\b/i.test(text);
  const raw4k = /\b(2160p|4k|uhd)\b/i.test(text);
  const raw1080 = /\b(1080p?|fhd|full[\s._-]?hd)\b/i.test(text);
  const raw720 = /\b720p?\b/i.test(text);
  const rawSd = /\b(480p|360p|dvdrip|xvid)\b/i.test(text);
  const is3d = /\b(3d|sbs|hsbs|hou)\b/i.test(text);
  const isHdr = /\b(hdr|hdr10|hdr10\+|dolby[\s._-]?vision|dv)\b/i.test(text);

  // Mutually exclusive resolution buckets (highest quality wins)
  const is4k = !isCam && raw4k;
  const is1080 = !isCam && !is4k && raw1080;
  const is720 = !isCam && !is4k && !is1080 && raw720;
  const isSd = !isCam && !is4k && !is1080 && !is720 && rawSd;

  let label = '';
  let rank = 1;
  if (isCam) { label = 'CAM/TS'; rank = 0; }
  else if (is4k) { label = '4K'; rank = 4; }
  else if (is1080) { label = '1080p'; rank = 3; }
  else if (is720) { label = '720p'; rank = 2; }
  else if (isSd) { label = 'SD'; rank = 1; }

  return { label, rank, isCam, is4k, is1080, is720, is3d, isSd, isHdr };
}

function parseStreamSeeders(stream) {
  const text = `${stream?.title || ''} ${stream?.description || ''} ${stream?.name || ''}`;
  const m = text.match(/(?:👤|👥|seeders?[:\s]*|seeds?[:\s]*|\bS[:\s]+)(\d+)/i);
  return m ? parseInt(m[1], 10) : 0;
}

function parseStreamLanguages(stream) {
  const text = `${stream?.name || ''} ${stream?.title || ''} ${stream?.description || ''}`;
  const langs = new Set();
  if (/🇪🇸|🇲🇽|\b(spanish|espanol|español|castellano|latino|lat|esp|spa|dual)\b/i.test(text)) langs.add('es');
  if (/🇲🇽|\b(latino|lat|latin)\b/i.test(text)) langs.add('lat');
  if (/🇬🇧|🇺🇸|\b(english|eng|en)\b/i.test(text)) langs.add('en');
  if (/🇮🇹|\b(italian|italiano|ita)\b/i.test(text)) langs.add('it');
  if (/🇫🇷|\b(french|francais|français|fre|fra|vff|vfq)\b/i.test(text)) langs.add('fr');
  if (/🇯🇵|\b(japanese|japones|japonés|jpn|jap)\b/i.test(text)) langs.add('ja');
  return langs;
}

function updateQualitySelectLabels(hdStreams) {
  const countAll = hdStreams.length;
  const count1080 = hdStreams.filter((s) => s._qual.is1080).length;
  const count4k = hdStreams.filter((s) => s._qual.is4k).length;
  const countHdr = hdStreams.filter((s) => s._qual.isHdr).length;

  if (!els.qualityFilterSelect) return;
  const labels = {
    '1080p': `🎬 1080p (${count1080})`,
    '4k': `💎 4K / UHD (${count4k})`,
    'hdr': `⚡ HDR / DV (${countHdr})`,
    'all': `✨ Todas 1080p+ (${countAll})`
  };
  for (const opt of els.qualityFilterSelect.options) {
    if (labels[opt.value]) opt.textContent = labels[opt.value];
  }
  els.qualityFilterSelect.value = state.activeQualityTab;
}

function sortAndClassifyStreams(streams) {
  const { maxBytes } = getConnectionBudgetInfo();
  const sortMode = els.streamSortSelect?.value || 'recommended';
  const priorityLang = els.priorityLangSelect?.value || '';

  // Always omit CAM/TS, 3D, SD/480p, and low-quality 720p
  const hdOnly = streams
    .map((s) => {
      const sizeBytes = parseStreamSizeBytes(s);
      const qual = parseStreamQuality(s);
      const seeders = parseStreamSeeders(s);
      const langs = parseStreamLanguages(s);
      const langMatch = priorityLang ? (langs.has(priorityLang) ? 1 : 0) : 0;

      let tier = 4;
      let fitLabel = '';
      let fitClass = '';

      if (sizeBytes > 0) {
        if (sizeBytes >= ONE_GB && sizeBytes <= maxBytes) {
          tier = 1;
          fitLabel = '⚡ Ideal';
          fitClass = 'fit-ideal';
        } else if (sizeBytes < ONE_GB) {
          tier = 2;
          fitLabel = '✅ Ligera';
          fitClass = 'fit-light';
        } else {
          tier = 3;
          fitLabel = '⚠ Pesada';
          fitClass = 'fit-heavy';
        }
      }
      return { ...s, _sizeBytes: sizeBytes, _qual: qual, _seeders: seeders, _langs: langs, _langMatch: langMatch, _tier: tier, _fitLabel: fitLabel, _fitClass: fitClass };
    })
    .filter((s) => !s._qual.isCam && !s._qual.is3d && !s._qual.isSd && !s._qual.is720);

  updateQualitySelectLabels(hdOnly);

  const profile = els.connectionProfileSelect?.value || 'auto';
  const enforceMaxSize = profile === 'slow' || profile === 'medium' || profile === 'fast';

  const qualityFiltered = hdOnly.filter((s) => {
    if (state.activeQualityTab === '1080p') return s._qual.is1080;
    if (state.activeQualityTab === '4k') return s._qual.is4k;
    if (state.activeQualityTab === 'hdr') return s._qual.isHdr;
    return true;
  });

  let enriched = enforceMaxSize
    ? qualityFiltered.filter((s) => !s._sizeBytes || s._sizeBytes <= maxBytes)
    : qualityFiltered;
  const hiddenBySizeCount = qualityFiltered.length - enriched.length;

  enriched.sort((a, b) => {
    if (sortMode === 'size-asc') {
      const diff = (a._sizeBytes || Infinity) - (b._sizeBytes || Infinity);
      if (diff !== 0) return diff;
      return b._langMatch - a._langMatch;
    }
    if (sortMode === 'size-desc') {
      const diff = (b._sizeBytes || 0) - (a._sizeBytes || 0);
      if (diff !== 0) return diff;
      return b._langMatch - a._langMatch;
    }
    if (priorityLang && a._langMatch !== b._langMatch) {
      return b._langMatch - a._langMatch;
    }
    if (sortMode === 'quality-seeders') {
      if (a._qual.rank !== b._qual.rank) return b._qual.rank - a._qual.rank;
      if (a._seeders !== b._seeders) return b._seeders - a._seeders;
      return (a._sizeBytes || Infinity) - (b._sizeBytes || Infinity);
    }
    if (sortMode === 'seeders') {
      if (a._seeders !== b._seeders) return b._seeders - a._seeders;
      return b._qual.rank - a._qual.rank;
    }
    if (a._tier !== b._tier) return a._tier - b._tier;
    if (a._tier === 2) return b._sizeBytes - a._sizeBytes;
    return (a._sizeBytes || Infinity) - (b._sizeBytes || Infinity);
  });

  return { enriched, totalHdCount: hdOnly.length, hiddenBySizeCount };
}

function playSelectedStream(s, displayTitle) {
  if (s.infoHash) {
    state.pendingFileIdx = Number.isInteger(s.fileIdx) ? s.fileIdx : null;
    state.pendingStartSec = 0;
    state.currentMediaContext = {
      title: displayTitle,
      poster: state.currentMeta?.poster || '',
      imdbId: state.currentMeta?.id || '',
      type: state.currentMeta?.type || 'movie'
    };
    addSource(s.infoHash);
  } else if (s.url) {
    const reqHeaders = s.behaviorHints?.proxyHeaders?.request || {};
    const ua = reqHeaders['User-Agent'] || reqHeaders['user-agent'] || '';
    const ref = reqHeaders['Referer'] || reqHeaders['referer'] || '';
    const isHlsOrProxied = s.url.includes('.m3u8') || Boolean(ua || ref);
    let playUrl = s.url;
    if (isHlsOrProxied) {
      playUrl = `/api/livetv/proxy?url=${encodeURIComponent(s.url)}`;
      if (ua) playUrl += `&ua=${encodeURIComponent(ua)}`;
      if (ref) playUrl += `&ref=${encodeURIComponent(ref)}`;
    }
    playDirectHlsOrVideo({
      title: displayTitle || s.name || 'Stream directo',
      subtitle: `${s._addonName || 'Add-on'} • Stream directo`,
      poster: state.currentMeta?.poster || '',
      streamUrl: playUrl,
      sourceLabel: `🧩 ${s._addonName || 'Add-on'}`,
      badge: s.url.includes('.m3u8') ? 'HLS Directo' : 'HTTP Directo',
      isLive: false
    });
  } else {
    showToast('Esta fuente no contiene un InfoHash ni URL reproducible.');
  }
}

function renderStreamsList() {
  const { enriched: streams, totalHdCount, hiddenBySizeCount } = sortAndClassifyStreams(state.lastLoadedStreams || []);
  const displayTitle = state.lastStreamDisplayTitle || state.currentMeta?.name || '';
  els.streamsList.innerHTML = '';
  els.streamsList.className = state.streamViewMode === 'cards' ? 'streams-grid' : 'streams-table-wrap';

  if (state.currentArchiveMovie?.archiveId) {
    const archiveBar = document.createElement('div');
    archiveBar.className = 'downloads-dir-bar';
    archiveBar.style.margin = '10px';
    archiveBar.innerHTML = `
      <div>
        <strong>🏛 Reproducción directa gratuita (Internet Archive · Dominio público)</strong>
        <div class="muted small">Streaming HTTP instantáneo sin esperar peers ni descargar torrent.</div>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="playArchiveDirectBtn">▶ Reproducir ahora</button>
    `;
    archiveBar.querySelector('#playArchiveDirectBtn')?.addEventListener('click', () => {
      playArchiveMovie(state.currentArchiveMovie);
    });
    els.streamsList.appendChild(archiveBar);
  }

  if (streams.length === 0) {
    if (state.currentArchiveMovie?.archiveId) return;
    const hadRaw = (state.lastLoadedStreams || []).length > 0;
    const emptyDiv = document.createElement('div');
    emptyDiv.className = 'streams-empty';
    if (hiddenBySizeCount > 0) {
      emptyDiv.innerHTML = `
        <div>Hay <strong>${hiddenBySizeCount}</strong> fuentes en ${state.activeQualityTab.toUpperCase()}, pero superan el límite de peso de tu perfil de conexión.</div>
        <button type="button" class="btn btn-primary btn-xs" id="showHeavyStreamsBtn" style="margin-top:8px">Mostrar sin límite de peso (${hiddenBySizeCount})</button>
      `;
      els.streamsList.appendChild(emptyDiv);
      emptyDiv.querySelector('#showHeavyStreamsBtn')?.addEventListener('click', () => {
        if (els.connectionProfileSelect) els.connectionProfileSelect.value = 'unlimited';
        getConnectionBudgetInfo();
        renderStreamsList();
      });
    } else if (totalHdCount > 0 && state.activeQualityTab !== 'all') {
      emptyDiv.innerHTML = `
        <div>No hay fuentes en <strong>${state.activeQualityTab.toUpperCase()}</strong>, pero hay ${totalHdCount} en otras calidades HD.</div>
        <button type="button" class="btn btn-primary btn-xs" id="showAllQualsBtn" style="margin-top:8px">Ver todas (${totalHdCount})</button>
      `;
      els.streamsList.appendChild(emptyDiv);
      emptyDiv.querySelector('#showAllQualsBtn')?.addEventListener('click', () => {
        state.activeQualityTab = 'all';
        renderStreamsList();
      });
    } else {
      emptyDiv.innerHTML = `<div>${hadRaw ? 'Todas las fuentes eran de baja calidad (CAM/720p) y fueron ocultadas.' : 'Tus complementos no devolvieron fuentes para este título.'}</div>`;
      els.streamsList.appendChild(emptyDiv);
    }
    return;
  }

  if (state.streamViewMode === 'table') {
    const table = document.createElement('table');
    table.className = 'streams-table';
    table.innerHTML = `
      <thead>
        <tr>
          <th class="col-qual">Calidad</th>
          <th class="col-name">Archivo / Fuente</th>
          <th class="col-size">Peso</th>
          <th class="col-seeds">Seeders</th>
          <th class="col-fit">Conexión</th>
          <th class="col-action"></th>
        </tr>
      </thead>
      <tbody></tbody>
    `;
    const tbody = table.querySelector('tbody');

    for (const s of streams) {
      const tr = document.createElement('tr');
      const firstLine = String(s.title || s.description || s.name || s.infoHash || '').split('\n')[0].trim();
      const qualText = s._qual.label ? `${s._qual.label}${s._qual.isHdr ? ' HDR' : ''}` : 'HD';
      const qualHtml = `<span class="qual-badge">${qualText}</span>`;
      const sizeHtml = s._sizeBytes ? `<span class="size-badge">${formatBytes(s._sizeBytes)}</span>` : '<span class="muted">—</span>';
      const seedHtml = s._seeders > 0 ? `<span class="seed-badge">👤 ${s._seeders}</span>` : '<span class="muted">—</span>';
      const fitHtml = s._fitLabel ? `<span class="fit-badge ${s._fitClass}">${s._fitLabel}</span>` : '<span class="muted">—</span>';
      const langBadge = s._langMatch ? `<span class="lang-badge">🌐 Idioma</span>` : '';

      tr.innerHTML = `
        <td class="col-qual">${qualHtml}</td>
        <td class="col-name">
          <div class="stream-row-title" title="${firstLine.replace(/"/g, '&quot;')}">${firstLine}</div>
          <div class="stream-row-sub">
            <span class="stream-addon-tag">${s._addonName}</span>
            ${langBadge}
          </div>
        </td>
        <td class="col-size">${sizeHtml}</td>
        <td class="col-seeds">${seedHtml}</td>
        <td class="col-fit">${fitHtml}</td>
        <td class="col-action"><button type="button" class="btn btn-primary btn-xs">▶</button></td>
      `;
      tr.addEventListener('click', () => playSelectedStream(s, displayTitle));
      tbody.appendChild(tr);
    }

    els.streamsList.appendChild(table);
    return;
  }

  for (const s of streams) {
    const card = document.createElement('div');
    card.className = 'stream-card';
    const qualHtml = s._qual.label ? `<span class="qual-badge">${s._qual.label}${s._qual.isHdr ? ' HDR' : ''}</span>` : '';
    const seedHtml = s._seeders > 0 ? `<span class="seed-badge">👤 ${s._seeders}</span>` : '';
    const langHtml = s._langMatch ? `<span class="lang-badge">🌐 Idioma</span>` : '';
    const sizeBadgeHtml = s._sizeBytes ? `<span class="size-badge">💾 ${formatBytes(s._sizeBytes)}</span>` : '';
    const fitBadgeHtml = s._fitLabel ? `<span class="fit-badge ${s._fitClass}">${s._fitLabel}</span>` : '';

    card.innerHTML = `
      <div class="stream-card-top">
        <span class="stream-name">${s.name || 'Stream'}</span>
        <span class="stream-addon-tag">${s._addonName}</span>
      </div>
      <div class="stream-badges">${qualHtml}${sizeBadgeHtml}${seedHtml}${langHtml}${fitBadgeHtml}</div>
      <div class="stream-title">${s.title || s.description || s.infoHash || s.url || ''}</div>
    `;
    card.addEventListener('click', () => playSelectedStream(s, displayTitle));
    els.streamsList.appendChild(card);
  }
}

els.connectionProfileSelect.addEventListener('change', () => {
  try {
    localStorage.setItem(STORAGE_KEYS.CONN_PROFILE, els.connectionProfileSelect.value);
  } catch { /* ignore */ }
  getConnectionBudgetInfo();
  scheduleCloudSync();
  if (state.lastLoadedStreams.length > 0) renderStreamsList();
});

els.streamSortSelect.addEventListener('change', () => {
  try {
    localStorage.setItem(STORAGE_KEYS.STREAM_SORT, els.streamSortSelect.value);
  } catch { /* ignore */ }
  scheduleCloudSync();
  if (state.lastLoadedStreams.length > 0) renderStreamsList();
});

els.priorityLangSelect.addEventListener('change', () => {
  try {
    localStorage.setItem(STORAGE_KEYS.PRIORITY_LANG, els.priorityLangSelect.value);
  } catch { /* ignore */ }
  scheduleCloudSync();
  if (state.lastLoadedStreams.length > 0) renderStreamsList();
});

els.qualityFilterSelect?.addEventListener('change', () => {
  state.activeQualityTab = els.qualityFilterSelect.value || '1080p';
  if (state.lastLoadedStreams.length > 0) renderStreamsList();
});

els.defaultQualitySelect?.addEventListener('change', () => {
  const q = els.defaultQualitySelect.value || '1080p';
  try { localStorage.setItem(STORAGE_KEYS.DEFAULT_QUALITY, q); } catch { /* ignore */ }
  state.activeQualityTab = q;
  if (els.qualityFilterSelect) els.qualityFilterSelect.value = q;
  if (els.userDefaultQualitySelect) els.userDefaultQualitySelect.value = q;
  scheduleCloudSync();
  showToast(`Calidad predeterminada guardada: ${q.toUpperCase()}`);
});

els.streamViewToggle?.querySelectorAll('.view-toggle-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.streamView || 'table';
    state.streamViewMode = mode;
    try { localStorage.setItem(STORAGE_KEYS.STREAM_VIEW, mode); } catch { /* ignore */ }
    els.streamViewToggle.querySelectorAll('.view-toggle-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.streamView === mode);
    });
    scheduleCloudSync();
    if (state.lastLoadedStreams.length > 0) renderStreamsList();
  });
});

async function loadStreamsForTarget(type, targetId, displayTitle) {
  state.lastStreamDisplayTitle = displayTitle;
  state.lastLoadedStreams = [];
  state.activeQualityTab = localStorage.getItem(STORAGE_KEYS.DEFAULT_QUALITY) || '1080p';
  if (els.qualityFilterSelect) els.qualityFilterSelect.value = state.activeQualityTab;
  getConnectionBudgetInfo();

  const streamAddons = state.addons.filter((a) => {
    const res = a.manifest?.resources || [];
    return res.some((r) => (typeof r === 'string' ? r === 'stream' : r?.name === 'stream'));
  });

  if (streamAddons.length === 0) {
    els.streamsList.innerHTML = `
      <div class="streams-empty">
        <div>No tienes complementos de streaming instalados todavía.</div>
        <button type="button" class="btn btn-primary btn-sm" id="goAddonsEmptyBtn">🧩 Configurar Add-ons</button>
      </div>
    `;
    document.getElementById('goAddonsEmptyBtn')?.addEventListener('click', () => switchView('addons'));
    return;
  }

  els.streamsList.innerHTML = renderTrocoLoader('Cargando fuentes');

  const results = await Promise.all(
    streamAddons.map(async (addon) => {
      try {
        const qs = new URLSearchParams({ baseUrl: addon.baseUrl, type, id: targetId });
        const r = await fetch(`/api/addon/streams?${qs.toString()}`);
        const data = await r.json();
        return (data.streams || []).map((s) => ({ ...s, _addonName: addon.manifest.name }));
      } catch {
        return [];
      }
    })
  );

  state.lastLoadedStreams = results.flat();
  renderStreamsList();
}

els.detailBackBtn.addEventListener('click', () => {
  if (state.previousView === 'category' && state.activeCategory) {
    switchView('category');
  } else if (state.previousView === 'library') {
    switchView('library');
  } else {
    switchView('discover');
  }
});

els.detailFavBtn.addEventListener('click', () => {
  const m = state.currentMeta;
  if (!m) return;
  const added = toggleInList(STORAGE_KEYS.FAVORITES, {
    id: m.id,
    type: m.type,
    name: m.name,
    poster: m.poster || '',
    year: m.releaseInfo || m.year || '',
    imdbRating: m.imdbRating || '',
    country: m.country || ''
  });
  updateDetailUserActionButtons();
  showToast(added ? `⭐ Añadida a Favoritos: ${m.name}` : `Quitada de Favoritos: ${m.name}`);
});

els.detailWatchlistBtn.addEventListener('click', () => {
  const m = state.currentMeta;
  if (!m) return;
  const added = toggleInList(STORAGE_KEYS.WATCHLIST, {
    id: m.id,
    type: m.type,
    name: m.name,
    poster: m.poster || '',
    year: m.releaseInfo || m.year || '',
    imdbRating: m.imdbRating || '',
    country: m.country || ''
  });
  updateDetailUserActionButtons();
  showToast(added ? `📌 Guardada en "Para ver": ${m.name}` : `Quitada de "Para ver": ${m.name}`);
});

els.detailWatchedBtn.addEventListener('click', () => {
  const m = state.currentMeta;
  if (!m) return;
  const added = toggleInList(STORAGE_KEYS.WATCHED, {
    id: m.id,
    type: m.type,
    name: m.name,
    poster: m.poster || '',
    year: m.releaseInfo || m.year || '',
    imdbRating: m.imdbRating || '',
    country: m.country || ''
  });
  updateDetailUserActionButtons();
  showToast(added ? `✓ Marcada como vista: ${m.name}` : `Desmarcada: ${m.name}`);
});

els.detailMagnetForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const val = els.detailMagnetInput.value.trim();
  if (!val) return;
  state.currentMediaContext = {
    title: els.streamsTargetLabel.textContent || state.currentMeta?.name || '',
    poster: state.currentMeta?.poster || ''
  };
  addSource(val);
  els.detailMagnetInput.value = '';
});

// --- Add-ons Manager (Stremio Protocol) ---
function loadAddonsFromStorage() {
  try {
    state.addons = JSON.parse(localStorage.getItem(STORAGE_KEYS.ADDONS) || '[]');
  } catch {
    state.addons = [];
  }
}

function saveAddonsToStorage() {
  try {
    localStorage.setItem(STORAGE_KEYS.ADDONS, JSON.stringify(state.addons));
  } catch {
    // ignore
  }
}

async function testAddonHealth(addon, statusEl, btnEl) {
  if (!statusEl || !btnEl) return;
  btnEl.disabled = true;
  btnEl.textContent = '⏳ Probando...';
  statusEl.className = 'addon-health-badge testing';
  statusEl.textContent = 'Conectando con el add-on...';

  const t0 = performance.now();
  try {
    const mRes = await fetch(`/api/addon/manifest?url=${encodeURIComponent(addon.baseUrl + '/manifest.json')}`);
    const mMs = Math.round(performance.now() - t0);
    if (!mRes.ok) {
      statusEl.className = 'addon-health-badge err';
      statusEl.textContent = `❌ Sin respuesta (HTTP ${mRes.status})`;
      return;
    }

    const resources = addon.manifest?.resources || [];
    const hasStream = resources.some((r) => (typeof r === 'string' ? r === 'stream' : r?.name === 'stream'));
    const hasCatalog = Array.isArray(addon.manifest?.catalogs) && addon.manifest.catalogs.length > 0;

    if (hasStream) {
      const qs = new URLSearchParams({ baseUrl: addon.baseUrl, type: 'movie', id: 'tt0133093' });
      const sRes = await fetch(`/api/addon/streams?${qs.toString()}`);
      const totalMs = Math.round(performance.now() - t0);
      if (sRes.ok) {
        const sData = await sRes.json();
        const count = Array.isArray(sData.streams) ? sData.streams.length : 0;
        if (count > 0) {
          statusEl.className = 'addon-health-badge ok';
          statusEl.textContent = `✅ En línea · ${totalMs} ms · ${count} fuentes de prueba`;
        } else {
          statusEl.className = 'addon-health-badge warn';
          statusEl.textContent = `⚠️ Manifiesto OK (${mMs} ms) · 0 fuentes en prueba`;
        }
        return;
      }
    } else if (hasCatalog) {
      const c = addon.manifest.catalogs[0];
      const qs = new URLSearchParams({ baseUrl: addon.baseUrl, type: c.type, id: c.id });
      const cRes = await fetch(`/api/addon/catalog?${qs.toString()}`);
      const totalMs = Math.round(performance.now() - t0);
      if (cRes.ok) {
        const cData = await cRes.json();
        const count = Array.isArray(cData.metas) ? cData.metas.length : 0;
        statusEl.className = count > 0 ? 'addon-health-badge ok' : 'addon-health-badge warn';
        statusEl.textContent = `${count > 0 ? '✅' : '⚠️'} En línea · ${totalMs} ms · ${count} títulos`;
        return;
      }
    }

    statusEl.className = 'addon-health-badge ok';
    statusEl.textContent = `✅ Manifiesto activo · ${mMs} ms`;
  } catch {
    statusEl.className = 'addon-health-badge err';
    statusEl.textContent = '❌ Error de red o tiempo agotado';
  } finally {
    btnEl.disabled = false;
    btnEl.textContent = '🩺 Probar';
  }
}

function renderInstalledAddons() {
  els.installedAddonsList.innerHTML = '';

  // Always show built-in Cinemeta card
  const builtIn = document.createElement('div');
  builtIn.className = 'addon-card';
  builtIn.innerHTML = `
    <div class="addon-card-info">
      <h3>Cinemeta <span class="section-badge">Integrado</span></h3>
      <p>Catálogo oficial de metadatos de películas y series de Stremio (portadas, búsqueda, temporadas y episodios).</p>
      <code>https://v3-cinemeta.strem.io/manifest.json</code>
    </div>
  `;
  els.installedAddonsList.appendChild(builtIn);

  if (state.addons.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'streams-empty';
    empty.textContent = 'Aún no has instalado complementos adicionales. Pega arriba la URL de un manifest.json compatible con Stremio.';
    els.installedAddonsList.appendChild(empty);
    return;
  }

  for (const addon of state.addons) {
    const card = document.createElement('div');
    card.className = 'addon-card';
    card.innerHTML = `
      <div class="addon-card-info">
        <h3>${addon.manifest.name} <span class="section-badge">v${addon.manifest.version || '1.0'}</span></h3>
        <p>${addon.manifest.description || 'Complemento compatible con Stremio'}</p>
        <code>${addon.baseUrl}/manifest.json</code>
        <div class="addon-health-badge hidden"></div>
      </div>
      <div class="addon-card-actions">
        <button type="button" class="btn btn-secondary btn-xs test-addon-btn">🩺 Probar</button>
        <button type="button" class="btn btn-danger btn-xs remove-addon-btn">Desinstalar</button>
      </div>
    `;
    const statusEl = card.querySelector('.addon-health-badge');
    const testBtn = card.querySelector('.test-addon-btn');
    testBtn.addEventListener('click', () => testAddonHealth(addon, statusEl, testBtn));

    card.querySelector('.remove-addon-btn').addEventListener('click', () => {
      state.addons = state.addons.filter((a) => a.baseUrl !== addon.baseUrl);
      saveAddonsToStorage();
      renderInstalledAddons();
      loadAddonCatalogSections();
      showToast(`Complemento eliminado: ${addon.manifest.name}`);
    });
    els.installedAddonsList.appendChild(card);
  }
}

async function installManifestUrl(url, silent = false) {
  const res = await fetch(`/api/addon/manifest?url=${encodeURIComponent(url)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'No se pudo instalar el complemento');

  state.addons = state.addons.filter((a) => a.baseUrl !== data.baseUrl);
  state.addons.push({ baseUrl: data.baseUrl, manifest: data.manifest });
  saveAddonsToStorage();
  renderInstalledAddons();
  loadAddonCatalogSections();
  if (!silent) showToast(`✅ Instalado: ${data.manifest.name}`);
  return data;
}

function parseLenientJson(rawText) {
  // Strip trailing commas before } or ] so minor manual edits don't break loading
  const cleaned = String(rawText || '').replace(/,\s*([}\]])/g, '$1');
  return JSON.parse(cleaned);
}

async function loadDefaultAddonsFromConfig(force = false) {
  try {
    const res = await fetch('/default-addons.json', { cache: 'no-store' });
    if (!res.ok) return;
    const rawText = await res.text();
    const cfg = parseLenientJson(rawText);
    const urls = Array.isArray(cfg?.manifests) ? cfg.manifests : [];

    const existingBases = new Set(state.addons.map((a) => a.baseUrl));
    let installedCount = 0;

    for (const u of urls) {
      if (!u || typeof u !== 'string') continue;
      const trimmed = u.trim();
      const baseGuess = trimmed.replace(/\/manifest\.json\/?$/i, '').replace(/\/+$/, '');
      if (!force && existingBases.has(baseGuess)) continue;
      try {
        await installManifestUrl(trimmed, true);
        installedCount++;
      } catch { /* ignore unreachable default */ }
    }
    if (force) {
      showToast(installedCount > 0
        ? `✅ Cargados ${installedCount} complemento(s) desde default-addons.json`
        : 'Todos los manifests válidos de default-addons.json ya estaban cargados');
    }
  } catch (err) {
    console.error('[default-addons.json]', err);
    if (force) showToast('❌ Error de formato JSON en default-addons.json');
  }
}

els.reloadDefaultAddonsBtn?.addEventListener('click', () => loadDefaultAddonsFromConfig(true));

els.exportAddonsBtn?.addEventListener('click', () => {
  const payload = {
    description: 'Configuración de manifests por defecto para trocoTV (puedes guardar este archivo como public/default-addons.json)',
    manifests: state.addons.map((a) => `${a.baseUrl}/manifest.json`)
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'default-addons.json';
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('Exportado default-addons.json');
});

els.importAddonsInput?.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const cfg = JSON.parse(await file.text());
    const urls = Array.isArray(cfg?.manifests) ? cfg.manifests : Array.isArray(cfg) ? cfg : [];
    let count = 0;
    for (const u of urls) {
      if (typeof u === 'string' && u.trim()) {
        try {
          await installManifestUrl(u.trim(), true);
          count++;
        } catch { /* skip invalid */ }
      }
    }
    showToast(`✅ Importados ${count} complemento(s)`);
  } catch {
    showToast('❌ Archivo JSON inválido');
  }
  e.target.value = '';
});

els.installAddonForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const url = els.addonUrlInput.value.trim();
  if (!url) return;

  try {
    showToast('Verificando manifest.json...');
    await installManifestUrl(url, false);
    els.addonUrlInput.value = '';
  } catch (err) {
    showToast(`❌ ${err.message}`);
  }
});

// --- WebVTT Parser & Progressive Subtitle Engine ---
function parseVttTimestamp(ts) {
  const parts = ts.trim().replace(',', '.').split(':');
  if (parts.length === 3) {
    return parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
  }
  if (parts.length === 2) {
    return parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
  }
  return NaN;
}

function convertSrtToVttClient(srtText) {
  const cleaned = srtText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${cleaned}`;
}

function parseVttBlocks(vttText, timeShift = 0) {
  const cues = [];
  const normalized = vttText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    const timingLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingLineIdx === -1) continue;

    const timingLine = lines[timingLineIdx];
    const [rawStart, rawEndRest] = timingLine.split('-->');
    if (!rawStart || !rawEndRest) continue;

    const rawEnd = rawEndRest.trim().split(/\s+/)[0];
    const start = parseVttTimestamp(rawStart) + timeShift;
    const end = parseVttTimestamp(rawEnd) + timeShift;
    const text = lines.slice(timingLineIdx + 1).join('\n').trim();

    if (Number.isFinite(start) && Number.isFinite(end) && end > start && text) {
      cues.push({ start: Math.max(0, start), end: Math.max(0.1, end), text });
    }
  }
  return cues;
}

function clearActiveSubtitles() {
  if (state.subAbortController) {
    state.subAbortController.abort();
    state.subAbortController = null;
  }
  if (els.videoPlayer.textTracks) {
    for (let i = 0; i < els.videoPlayer.textTracks.length; i++) {
      const tr = els.videoPlayer.textTracks[i];
      tr.mode = 'disabled';
      if (tr.cues) {
        while (tr.cues.length > 0) tr.removeCue(tr.cues[0]);
      }
    }
  }
  els.videoPlayer.querySelectorAll('track').forEach((t) => t.remove());
  state.activeTextTrack = null;
  state.activeRawCues = [];
}

function getOrCreateTextTrack(label = 'Subtítulos', lang = 'es') {
  clearActiveSubtitles();
  const track = els.videoPlayer.addTextTrack('subtitles', label, lang);
  track.mode = 'showing';
  state.activeTextTrack = track;
  return track;
}

function formatOffsetLabel(sec) {
  const rounded = Math.round(sec * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}s`;
}

function rebuildActiveTrackCues() {
  const track = state.activeTextTrack;
  if (!track) return;
  if (track.cues) {
    while (track.cues.length > 0) track.removeCue(track.cues[0]);
  }
  const CueCtor = window.VTTCue || window.TextTrackCue;
  if (!CueCtor) return;

  const off = state.subtitleOffsetSec || 0;
  for (const cueData of state.activeRawCues) {
    const s = cueData.start + off;
    const e = cueData.end + off;
    if (e > 0 && e > s) {
      try {
        track.addCue(new CueCtor(Math.max(0, s), Math.max(0.05, e), cueData.text));
      } catch { /* ignore */ }
    }
  }
}

function setSubtitleOffset(newOffsetSec, notify = true) {
  state.subtitleOffsetSec = Math.round(newOffsetSec * 10) / 10;
  els.subOffsetResetBtn.textContent = formatOffsetLabel(state.subtitleOffsetSec);
  rebuildActiveTrackCues();
  if (notify) {
    showToast(`Sincronización de subtítulos: ${formatOffsetLabel(state.subtitleOffsetSec)}`);
  }
}

function addCueToTrack(track, cueData) {
  if (!track || track !== state.activeTextTrack) return;
  state.activeRawCues.push(cueData);
  try {
    const CueCtor = window.VTTCue || window.TextTrackCue;
    const off = state.subtitleOffsetSec || 0;
    const s = cueData.start + off;
    const e = cueData.end + off;
    if (CueCtor && e > 0 && e > s) {
      track.addCue(new CueCtor(Math.max(0, s), Math.max(0.05, e), cueData.text));
    }
  } catch {
    // ignore
  }
}

async function activateSubtitleChoice(choice) {
  state.activeSubChoice = choice || '';
  clearActiveSubtitles();
  if (!choice) return;

  const isLocal = state.playbackSource === 'local' && state.localFilename;
  const t = state.currentTorrent;
  if (!isLocal && (!t || state.selectedFileIndex === null)) return;

  if (choice === 'local' && state.localSubVttText) {
    const track = getOrCreateTextTrack('Subtítulo local', 'es');
    const shift = state.isTranscoded ? -state.seekOffset : 0;
    const cues = parseVttBlocks(state.localSubVttText, shift);
    for (const c of cues) addCueToTrack(track, c);
    showToast(`Subtítulos locales activos (${cues.length} líneas)`);
    return;
  }

  if (choice.startsWith('opensub:')) {
    const subUrl = choice.slice('opensub:'.length);
    const track = getOrCreateTextTrack('OpenSubtitles', 'es');
    const controller = new AbortController();
    state.subAbortController = controller;
    try {
      showToast('Descargando subtítulo de OpenSubtitles...');
      const res = await fetch(`/api/opensubtitles/fetch?url=${encodeURIComponent(subUrl)}`, { signal: controller.signal });
      if (!res.ok) throw new Error('No se pudo descargar el subtítulo');
      const vttText = await res.text();
      const shift = state.isTranscoded ? -state.seekOffset : 0;
      const cues = parseVttBlocks(vttText, shift);
      for (const c of cues) addCueToTrack(track, c);
      showToast(`🌐 OpenSubtitles activo (${cues.length} líneas)`);
    } catch (err) {
      if (err.name !== 'AbortError') showToast(`❌ ${err.message}`);
    }
    return;
  }

  if (choice.startsWith('external:')) {
    const fileIdx = Number(choice.split(':')[1]);
    const track = getOrCreateTextTrack('Subtítulo externo', 'es');
    const controller = new AbortController();
    state.subAbortController = controller;
    try {
      const res = await fetch(`/api/torrents/${t.infoHash}/subtitles/${fileIdx}`, { signal: controller.signal });
      if (!res.ok) throw new Error('No se pudo descargar el subtítulo');
      const vttText = await res.text();
      const shift = state.isTranscoded ? -state.seekOffset : 0;
      const cues = parseVttBlocks(vttText, shift);
      for (const c of cues) addCueToTrack(track, c);
      showToast(`Subtítulos cargados (${cues.length} líneas)`);
    } catch (err) {
      if (err.name !== 'AbortError') showToast(`❌ ${err.message}`);
    }
    return;
  }

  if (choice.startsWith('embedded:')) {
    const subIdx = Number(choice.split(':')[1]);
    const subMeta = state.probe?.subtitleTracks?.[subIdx];
    const track = getOrCreateTextTrack(subMeta?.label || 'Subtítulo', subMeta?.language || 'es');
    const controller = new AbortController();
    state.subAbortController = controller;

    const startSec = state.isTranscoded ? state.seekOffset : 0;
    const url = state.playbackSource === 'local' && state.localFilename
      ? `/api/library/embedded-sub/${encodeURIComponent(state.localFilename)}/${subIdx}?start=${startSec}`
      : `/api/torrents/${t.infoHash}/embedded-sub/${state.selectedFileIndex}/${subIdx}?start=${startSec}`;
    showToast(`Cargando subtítulos: ${subMeta?.label || 'Pista ' + (subIdx + 1)}...`);

    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok || !res.body) throw new Error('Error al extraer subtítulos embebidos');

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let firstCueShown = false;

      while (true) {
        const { value, done } = await reader.read();
        if (done || controller.signal.aborted) break;

        buffer += decoder.decode(value, { stream: true });
        buffer = buffer.replace(/\r\n/g, '\n');
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';

        for (const block of parts) {
          for (const c of parseVttBlocks(block, 0)) {
            addCueToTrack(track, c);
            if (!firstCueShown) {
              firstCueShown = true;
              showToast(`💬 Subtítulos activos: ${subMeta?.label || 'Pista ' + (subIdx + 1)}`);
            }
          }
        }
      }

      if (buffer.trim() && !controller.signal.aborted) {
        for (const c of parseVttBlocks(buffer, 0)) addCueToTrack(track, c);
      }
    } catch (err) {
      if (err.name !== 'AbortError') console.error('Embedded subtitle stream error:', err);
    }
  }
}

// --- Torrent API & Player ---
async function addSource(source) {
  const trimmed = String(source || '').trim();
  if (!trimmed) return;

  try {
    showToast('Cargando torrent...');
    const res = await fetch('/api/torrents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: trimmed })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al cargar torrent');

    openTorrentView(data);
    refreshActiveTorrents();
  } catch (err) {
    showToast(`❌ ${err.message}`);
  }
}

async function uploadTorrentFile(file) {
  if (!file) return;
  const formData = new FormData();
  formData.append('torrent', file);

  try {
    showToast(`Subiendo ${file.name}...`);
    const res = await fetch('/api/torrents/upload', { method: 'POST', body: formData });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al procesar .torrent');

    state.currentMediaContext = null;
    openTorrentView(data);
    refreshActiveTorrents();
  } catch (err) {
    showToast(`❌ ${err.message}`);
  }
}

async function stopTorrentByHash(hash, { silent = false } = {}) {
  if (!hash) return;
  const isCurrent = state.currentHash === hash;
  if (isCurrent) {
    clearInterval(state.pollTimer);
    stopMedia();
    state.currentHash = null;
    state.currentTorrent = null;
    state.selectedFileIndex = null;
    els.probeOverlay?.classList.add('hidden');
    els.metadataLoading?.classList.add('hidden');
    els.navPlayerBtn.classList.add('hidden');
    if (window.location.pathname.startsWith('/es/')) {
      window.history.pushState({}, '', '/');
    }
    if (state.activeView === 'player') {
      switchView(state.previousView && state.previousView !== 'player' ? state.previousView : 'discover');
    }
  }
  try {
    await fetch(`/api/torrents/${hash}?deleteFiles=true`, { method: 'DELETE' });
    if (!silent) showToast('⏹ Streaming detenido y caché limpiada');
  } catch {
    if (!silent) showToast('Error al detener torrent');
  }
  await refreshActiveTorrents();
}

async function stopAndCancelCurrentStream() {
  if (state.playbackSource === 'torrent' && state.currentHash) {
    await stopTorrentByHash(state.currentHash);
    return;
  }
  clearInterval(state.pollTimer);
  stopMedia();
  state.playbackSource = 'torrent';
  state.localFilename = null;
  state.selectedFileIndex = null;
  els.probeOverlay?.classList.add('hidden');
  els.metadataLoading?.classList.add('hidden');
  els.navPlayerBtn.classList.add('hidden');
  showToast('⏹ Streaming detenido');
  if (state.activeView === 'player') {
    switchView(state.previousView && state.previousView !== 'player' ? state.previousView : 'discover');
  }
}

async function refreshActiveTorrents() {
  try {
    const res = await fetch('/api/torrents');
    const { torrents } = await res.json();
    if (!torrents || torrents.length === 0) {
      els.activeTorrentsBar.classList.add('hidden');
      return;
    }

    els.activeTorrentsBar.classList.remove('hidden');
    els.activeTorrentsBar.innerHTML = '';
    for (const t of torrents) {
      const wrap = document.createElement('div');
      wrap.className = `active-pill-group ${t.infoHash === state.currentHash && state.activeView === 'player' ? 'active' : ''}`;

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'active-pill-open';
      openBtn.textContent = `▶ ${t.name.slice(0, 32)}${t.name.length > 32 ? '…' : ''} (${(t.progress * 100).toFixed(0)}%)`;
      openBtn.addEventListener('click', () => openTorrentView(t));

      const stopBtn = document.createElement('button');
      stopBtn.type = 'button';
      stopBtn.className = 'active-pill-stop';
      stopBtn.title = 'Detener y eliminar este torrent';
      stopBtn.textContent = '⏹ ✕';
      stopBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        stopTorrentByHash(t.infoHash);
      });

      wrap.appendChild(openBtn);
      wrap.appendChild(stopBtn);
      els.activeTorrentsBar.appendChild(wrap);
    }

    if (torrents.length > 1) {
      const stopAllBtn = document.createElement('button');
      stopAllBtn.type = 'button';
      stopAllBtn.className = 'btn btn-danger btn-xs';
      stopAllBtn.textContent = '⏹ Detener todos';
      stopAllBtn.addEventListener('click', async () => {
        for (const t of torrents) {
          await stopTorrentByHash(t.infoHash, { silent: true });
        }
        showToast('⏹ Todos los streamings detenidos');
      });
      els.activeTorrentsBar.appendChild(stopAllBtn);
    }
  } catch {
    // ignore
  }
}

function openTorrentView(torrentData) {
  const isNewTorrent = state.playbackSource !== 'torrent' || state.currentHash !== torrentData.infoHash;
  state.playbackSource = 'torrent';
  state.localFilename = null;
  els.saveLocalBtn.classList.remove('hidden');
  state.currentHash = torrentData.infoHash;
  state.currentTorrent = torrentData;

  if (isNewTorrent) {
    state.selectedFileIndex = null;
    stopMedia();
    window.history.pushState({ hash: torrentData.infoHash }, '', `/es/${torrentData.infoHash}`);
  }

  els.navPlayerBtn.classList.remove('hidden');
  els.overlaySpeedPill.classList.remove('live-pill');
  els.overlayPeersPill.classList.remove('hidden');
  els.streamModeBadge.classList.remove('hidden');
  switchView('player');
  updateTorrentUI(torrentData);
  startPolling();
}

function startPolling() {
  clearInterval(state.pollTimer);
  state.pollTimer = setInterval(async () => {
    if (!state.currentHash) return;
    try {
      const res = await fetch(`/api/torrents/${state.currentHash}`);
      if (!res.ok) return;
      const data = await res.json();
      state.currentTorrent = data;
      updateTorrentUI(data);
      refreshActiveTorrents();
    } catch {
      // ignore
    }
  }, 1500);
}

function updateTorrentUI(t) {
  els.torrentName.textContent = t.name;
  els.torrentHashDisplay.textContent = t.infoHash;

  const pct = (t.progress * 100).toFixed(1);
  els.overallProgressBar.style.width = `${pct}%`;
  els.overallProgressText.textContent = `${pct}%`;
  els.statDownSpeed.textContent = `${formatBytes(t.downloadSpeed)}/s`;
  els.statUpSpeed.textContent = `${formatBytes(t.uploadSpeed)}/s`;
  els.statPeers.textContent = String(t.numPeers);
  els.statDownloaded.textContent = `${formatBytes(t.downloaded)} / ${formatBytes(t.length)}`;
  els.statEta.textContent = t.done ? 'Completado' : formatEta(t.timeRemaining);
  els.overlaySpeedPill.textContent = `⬇ ${formatBytes(t.downloadSpeed)}/s`;
  els.overlayPeersPill.textContent = `👥 ${t.numPeers}`;

  if (!t.ready) {
    els.metadataLoading.classList.remove('hidden');
    els.mediaStage.classList.add('hidden');
    els.loadingHashText.textContent = `InfoHash: ${t.infoHash}`;
    els.loadingPeersText.textContent = `Peers conectados: ${t.numPeers}`;
    els.fileList.innerHTML = '<div class="empty-files">Obteniendo metadatos de los peers...</div>';
    return;
  }

  els.metadataLoading.classList.add('hidden');
  els.mediaStage.classList.remove('hidden');
  renderFileList(t);

  if (state.selectedFileIndex === null && t.files.length > 0) {
    let target = null;
    if (state.pendingFileIdx !== null && t.files[state.pendingFileIdx]) {
      target = t.files[state.pendingFileIdx];
      state.pendingFileIdx = null;
    }
    if (!target) {
      const playlist = getOrderedVideoPlaylist(t);
      const hasEpisodes = playlist.some((v) => v._ep);
      if (hasEpisodes && playlist[0]) {
        target = playlist[0];
      } else {
        const videos = t.files.filter((f) => f.type === 'video').sort((a, b) => b.length - a.length);
        const audios = t.files.filter((f) => f.type === 'audio').sort((a, b) => b.length - a.length);
        target = videos[0] || audios[0] || t.files[0];
      }
    }
    selectFile(target.index);
  }
}

function renderFileList(t) {
  const query = state.fileFilter.trim().toLowerCase();
  const filtered = t.files
    .filter((f) => !query || f.path.toLowerCase().includes(query))
    .map((f) => ({ ...f, _ep: f.type === 'video' ? parseEpisodeInfo(f.name) : null }))
    .sort((a, b) => {
      if (a._ep && b._ep) {
        if (a._ep.season !== b._ep.season) return a._ep.season - b._ep.season;
        if (a._ep.episode !== b._ep.episode) return a._ep.episode - b._ep.episode;
      }
      if (a.type === 'video' && b.type !== 'video') return -1;
      if (a.type !== 'video' && b.type === 'video') return 1;
      return a.path.localeCompare(b.path, undefined, { numeric: true });
    });

  if (filtered.length === 0) {
    els.fileList.innerHTML = '<div class="empty-files">No hay archivos que coincidan.</div>';
    return;
  }

  els.fileList.innerHTML = '';
  for (const file of filtered) {
    const item = document.createElement('div');
    item.className = `file-item ${file.index === state.selectedFileIndex ? 'active' : ''}`;
    const pct = Math.round((file.progress || 0) * 100);
    const epBadge = file._ep ? `<span class="ep-badge">${file._ep.label}</span>` : '';
    item.innerHTML = `
      <span class="file-icon">${fileIcon(file.type)}</span>
      <div class="file-info">
        <div class="file-name" title="${file.path}">${epBadge}${file.name}</div>
        <div class="file-sub">
          <span>${formatBytes(file.length)}</span>
          <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct}%"></div></div>
          <span>${pct}%</span>
        </div>
      </div>
      <a class="file-dl" href="/api/torrents/${t.infoHash}/stream/${file.index}?download=1" download title="Descargar archivo">⬇</a>
    `;

    item.addEventListener('click', (e) => {
      if (e.target.closest('.file-dl')) return;
      if (file.type === 'subtitle' && state.selectedFileIndex !== null && t.files[state.selectedFileIndex]?.type === 'video') {
        const val = `external:${file.index}`;
        els.subtitleSelect.value = val;
        activateSubtitleChoice(val);
        return;
      }
      state.pendingStartSec = 0;
      selectFile(file.index);
    });

    els.fileList.appendChild(item);
  }
}

const IS_MOBILE_OR_SAFARI =
  /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent) ||
  (/Safari/i.test(navigator.userAgent) && !/Chrome|Chromium|Edg/i.test(navigator.userAgent));

function destroyHlsClient(stopServer = true) {
  if (state.hlsInstance) {
    try { state.hlsInstance.destroy(); } catch { /* ignore */ }
    state.hlsInstance = null;
  }
  if (stopServer && state.hlsSessionId) {
    const id = state.hlsSessionId;
    state.hlsSessionId = null;
    fetch(`/api/hls/${encodeURIComponent(id)}`, { method: 'DELETE', keepalive: true }).catch(() => {});
  }
}

function stopMedia() {
  destroyHlsClient(true);
  clearActiveSubtitles();
  state.probe = null;
  state.isTranscoded = false;
  state.videoMode = 'copy';
  state.audioTrackIndex = 0;
  state.seekOffset = 0;
  state.duration = 0;
  state.activeSubChoice = '';
  state.subtitleOffsetSec = 0;
  if (els.subOffsetResetBtn) els.subOffsetResetBtn.textContent = '0.0s';
  setSubtitlesEnabled(false);
  els.bigPlayBtn?.classList.add('hidden');

  els.videoPlayer.pause();
  els.videoPlayer.removeAttribute('src');
  els.videoPlayer.load();
  els.audioPlayer.pause();
  els.audioPlayer.removeAttribute('src');
  els.audioPlayer.load();
  els.videoPlayer.classList.add('hidden');
  els.videoTopOverlay.classList.add('hidden');
  els.videoBottomOverlay.classList.add('hidden');
  els.probeOverlay.classList.add('hidden');
  els.audioTrackControls.classList.add('hidden');
  els.audioWrapper.classList.add('hidden');
  els.imageWrapper.classList.add('hidden');
  els.textWrapper.classList.add('hidden');
  els.unsupportedWrapper.classList.add('hidden');
}

function getEffectiveCurrentTime() {
  if (state.isTranscoded) return state.seekOffset + (els.videoPlayer.currentTime || 0);
  return els.videoPlayer.currentTime || 0;
}

function getEffectiveDuration() {
  if (state.duration > 0) return state.duration;
  return Number.isFinite(els.videoPlayer.duration) ? els.videoPlayer.duration : 0;
}

async function startVideoPlayback({ startSec = 0, audioTrack = state.audioTrackIndex, videoMode = state.videoMode } = {}) {
  const isLocal = state.playbackSource === 'local' && state.localFilename;
  const t = state.currentTorrent;
  if (!isLocal && (!t || state.selectedFileIndex === null)) return;

  state.seekOffset = Math.max(0, Math.floor(startSec));
  state.audioTrackIndex = audioTrack;
  state.videoMode = videoMode;

  const dur = getEffectiveDuration();
  if (dur > 0) {
    els.seekRange.max = String(Math.floor(dur));
    els.seekRange.value = String(state.seekOffset);
    els.seekCurrentTime.textContent = formatTime(state.seekOffset);
    els.seekTotalTime.textContent = formatTime(dur);
  }

  // Use real-time HLS on mobile / Safari (iOS Safari cannot play chunked fMP4!)
  const useHls = state.isTranscoded && (IS_MOBILE_OR_SAFARI || videoMode === 'hls');

  if (useHls) {
    const prevId = state.hlsSessionId;
    destroyHlsClient(false);
    els.probeOverlay.classList.remove('hidden');
    els.probeOverlayText.textContent = 'Preparando stream HLS compatible con móvil...';
    els.streamModeBadge.textContent = 'HLS Móvil';

    try {
      const res = await fetch('/api/hls/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceType: isLocal ? 'local' : 'torrent',
          infoHash: state.currentHash,
          fileIndex: state.selectedFileIndex,
          filename: state.localFilename,
          audioTrack,
          start: state.seekOffset,
          previousSessionId: prevId
        })
      });
      const data = await res.json();
      if (!res.ok || !data.playlistUrl) throw new Error(data.error || 'Error iniciando HLS');
      state.hlsSessionId = data.sessionId;

      if (els.videoPlayer.canPlayType('application/vnd.apple.mpegurl')) {
        // Native HLS (iOS Safari / macOS Safari)
        els.videoPlayer.src = data.playlistUrl;
      } else if (window.Hls && window.Hls.isSupported()) {
        // Android Chrome / WebView / Desktop MSE — generous buffer & auto-recovery
        const hls = new window.Hls({
          enableWorker: true,
          lowLatencyMode: false,
          liveSyncDurationCount: 5,
          liveMaxLatencyDurationCount: 16,
          maxBufferLength: 60,
          maxMaxBufferLength: 120,
          backBufferLength: 30,
          maxBufferHole: 1.5,
          manifestLoadingTimeOut: 18000,
          levelLoadingTimeOut: 18000,
          fragLoadingTimeOut: 25000,
          manifestLoadingMaxRetry: 5,
          levelLoadingMaxRetry: 8,
          fragLoadingMaxRetry: 8,
          fragLoadingRetryDelay: 1200
        });
        let netRec = 0;
        let medRec = 0;
        hls.on(window.Hls.Events.ERROR, (_, errData) => {
          if (!errData?.fatal) return;
          if (errData.type === window.Hls.ErrorTypes.NETWORK_ERROR && netRec < 5) {
            netRec++;
            hls.startLoad();
          } else if (errData.type === window.Hls.ErrorTypes.MEDIA_ERROR && medRec < 3) {
            medRec++;
            hls.recoverMediaError();
          }
        });
        hls.loadSource(data.playlistUrl);
        hls.attachMedia(els.videoPlayer);
        state.hlsInstance = hls;
      } else {
        els.videoPlayer.src = data.playlistUrl;
      }

      els.videoPlayer.playbackRate = Number(els.speedSelect.value) || 1;
      els.videoPlayer.play().catch(() => {
        els.bigPlayBtn?.classList.remove('hidden');
      });
    } catch (err) {
      showToast(`❌ ${err.message}`);
    } finally {
      els.probeOverlay.classList.add('hidden');
    }

    if (state.activeSubChoice) activateSubtitleChoice(state.activeSubChoice);
    return;
  }

  destroyHlsClient(true);

  let src;
  if (state.isTranscoded) {
    const qs = new URLSearchParams({
      audioTrack: String(audioTrack),
      start: String(state.seekOffset),
      videoMode
    });
    src = isLocal
      ? `/api/library/transcode/${encodeURIComponent(state.localFilename)}?${qs.toString()}`
      : `/api/torrents/${t.infoHash}/transcode/${state.selectedFileIndex}?${qs.toString()}`;
    els.streamModeBadge.textContent = videoMode === 'h264' ? 'FFmpeg H.264 + AAC' : 'FFmpeg AAC';
  } else {
    src = isLocal
      ? `/api/library/stream/${encodeURIComponent(state.localFilename)}`
      : `/api/torrents/${t.infoHash}/stream/${state.selectedFileIndex}`;
    els.streamModeBadge.textContent = isLocal ? 'Local Directo' : 'Directo';
  }

  els.videoPlayer.src = src;
  els.videoPlayer.playbackRate = Number(els.speedSelect.value) || 1;
  if (!state.isTranscoded && startSec > 0) {
    els.videoPlayer.addEventListener('loadedmetadata', () => {
      els.videoPlayer.currentTime = startSec;
    }, { once: true });
  }
  els.videoPlayer.play().catch(() => {
    els.bigPlayBtn?.classList.remove('hidden');
  });

  if (state.activeSubChoice) {
    activateSubtitleChoice(state.activeSubChoice);
  }
}

// --- Language Display Preferences (Audio & Subtitles) ---
const LANG_CODE_MAP = {
  es: ['es', 'spa', 'esp', 'lat', 'castellano', 'spanish', 'espanol', 'español', 'es-la', 'es-es', 'es-419'],
  en: ['en', 'eng', 'english', 'ingles', 'inglés'],
  it: ['it', 'ita', 'italian', 'italiano'],
  fr: ['fr', 'fre', 'fra', 'french', 'frances', 'francés'],
  de: ['de', 'ger', 'deu', 'german', 'aleman', 'alemán'],
  pt: ['pt', 'por', 'pob', 'portuguese', 'portugues', 'portugués'],
  ja: ['ja', 'jpn', 'jap', 'japanese', 'japones', 'japonés'],
  ko: ['ko', 'kor', 'korean', 'coreano']
};

function getLangPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.LANG_PREFS);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        audio: Array.isArray(parsed.audio) ? parsed.audio : ['es', 'en'],
        subs: Array.isArray(parsed.subs) ? parsed.subs : ['es', 'en'],
        includeUnknown: parsed.includeUnknown !== false
      };
    }
  } catch { /* ignore */ }
  return { audio: ['es', 'en'], subs: ['es', 'en'], includeUnknown: true };
}

function saveLangPrefs(prefs) {
  try {
    localStorage.setItem(STORAGE_KEYS.LANG_PREFS, JSON.stringify(prefs));
  } catch { /* ignore */ }
}

function detectCanonicalLang(langCode, label = '') {
  const code = String(langCode || '').trim().toLowerCase();
  const full = `${code} ${String(label || '').toLowerCase()}`;
  for (const [canon, aliases] of Object.entries(LANG_CODE_MAP)) {
    if (aliases.includes(code)) return canon;
    if (aliases.some((a) => a.length >= 3 && new RegExp(`\\b${a}\\b`, 'i').test(full))) return canon;
  }
  return '';
}

function filterTracksByAllowedLangs(tracks, allowedLangs, includeUnknown) {
  if (!allowedLangs || allowedLangs.length === 0) return tracks; // empty = show all
  const matched = tracks.filter((tr) => {
    const canon = detectCanonicalLang(tr.language || tr.lang, `${tr.title || ''} ${tr.label || ''} ${tr.filename || ''}`);
    if (!canon) return includeUnknown;
    return allowedLangs.includes(canon);
  });
  // Graceful fallback: if nothing matches at all, show all tracks so user is never stuck
  return matched.length > 0 ? matched : tracks;
}

function syncLangSettingsUI() {
  const prefs = getLangPrefs();
  els.audioLangCheckboxes?.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.checked = prefs.audio.includes(cb.value);
  });
  els.subLangCheckboxes?.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.checked = prefs.subs.includes(cb.value);
  });
  if (els.includeUnknownLangCb) {
    els.includeUnknownLangCb.checked = prefs.includeUnknown;
  }
}

function onLangPrefsChanged() {
  const audio = [];
  els.audioLangCheckboxes?.querySelectorAll('input[type="checkbox"]:checked').forEach((cb) => audio.push(cb.value));
  const subs = [];
  els.subLangCheckboxes?.querySelectorAll('input[type="checkbox"]:checked').forEach((cb) => subs.push(cb.value));
  const includeUnknown = Boolean(els.includeUnknownLangCb?.checked);

  saveLangPrefs({ audio, subs, includeUnknown });

  // Refresh active player dropdowns live if a video is loaded
  if (state.probe) {
    populateAudioTracks(state.probe);
    populateSubtitles(state.currentTorrent || { files: [] }, state.probe);
  }
  showToast('Preferencias de idiomas actualizadas');
}

els.audioLangCheckboxes?.addEventListener('change', onLangPrefsChanged);
els.subLangCheckboxes?.addEventListener('change', onLangPrefsChanged);
els.includeUnknownLangCb?.addEventListener('change', onLangPrefsChanged);

els.audioLangAllBtn?.addEventListener('click', () => {
  els.audioLangCheckboxes.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = false; });
  onLangPrefsChanged();
});

els.subLangAllBtn?.addEventListener('click', () => {
  els.subLangCheckboxes.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = false; });
  onLangPrefsChanged();
});

function populateAudioTracks(probe) {
  els.audioTrackSelect.innerHTML = '';
  const allTracks = probe?.audioTracks || [];
  if (allTracks.length === 0) {
    els.audioTrackControls.classList.add('hidden');
    return;
  }
  const prefs = getLangPrefs();
  const tracks = filterTracksByAllowedLangs(allTracks, prefs.audio, prefs.includeUnknown);
  els.audioTrackControls.classList.remove('hidden');
  for (const tr of tracks) {
    const opt = document.createElement('option');
    opt.value = String(tr.index);
    opt.textContent = `🔊 ${tr.label}`;
    els.audioTrackSelect.appendChild(opt);
  }
  const hasCurrent = tracks.some((tr) => tr.index === state.audioTrackIndex);
  state.audioTrackIndex = hasCurrent ? state.audioTrackIndex : tracks[0].index;
  els.audioTrackSelect.value = String(state.audioTrackIndex);
}

function appendSubtitleActionOptions() {
  const actionsGrp = document.createElement('optgroup');
  actionsGrp.label = 'Más opciones';

  const searchOpt = document.createElement('option');
  searchOpt.value = '__search__';
  searchOpt.textContent = '🔍 Buscar subtítulos online...';
  actionsGrp.appendChild(searchOpt);

  const localOpt = document.createElement('option');
  localOpt.value = '__local__';
  localOpt.textContent = '📁 Cargar .srt / .vtt local...';
  actionsGrp.appendChild(localOpt);

  els.subtitleSelect.appendChild(actionsGrp);
}

function populateSubtitles(torrent, probe) {
  els.subtitleSelect.innerHTML = '<option value="">💬 Subtítulos: Off</option>';

  const prefs = getLangPrefs();
  const allEmbedded = (probe?.subtitleTracks || []).filter((s) => s.isText);
  const embeddedSubs = filterTracksByAllowedLangs(allEmbedded, prefs.subs, prefs.includeUnknown);
  if (embeddedSubs.length > 0) {
    const grp = document.createElement('optgroup');
    grp.label = embeddedSubs.length < allEmbedded.length
      ? `En el video (${embeddedSubs.length} de ${allEmbedded.length})`
      : 'En el video';
    for (const sub of embeddedSubs) {
      const opt = document.createElement('option');
      opt.value = `embedded:${sub.index}`;
      opt.textContent = `💬 ${sub.label}`;
      grp.appendChild(opt);
    }
    els.subtitleSelect.appendChild(grp);
  }

  const allExternalSubs = (torrent.files || []).filter((f) => f.type === 'subtitle');
  const filteredExternal = filterTracksByAllowedLangs(
    allExternalSubs.map((f) => ({ ...f, label: f.name })),
    prefs.subs,
    prefs.includeUnknown
  );
  if (filteredExternal.length > 0) {
    const grp = document.createElement('optgroup');
    grp.label = filteredExternal.length < allExternalSubs.length
      ? `En el torrent (${filteredExternal.length} de ${allExternalSubs.length})`
      : 'En el torrent';
    for (const sub of filteredExternal) {
      const opt = document.createElement('option');
      opt.value = `external:${sub.index}`;
      opt.textContent = `📄 ${sub.name}`;
      grp.appendChild(opt);
    }
    els.subtitleSelect.appendChild(grp);
  }

  appendSubtitleActionOptions();
}

async function selectFile(fileIndex) {
  const t = state.currentTorrent;
  if (!t || !t.files[fileIndex]) return;

  state.selectedFileIndex = fileIndex;
  const file = t.files[fileIndex];
  const streamUrl = `/api/torrents/${t.infoHash}/stream/${file.index}`;
  const downloadUrl = `${streamUrl}?download=1`;

  stopMedia();
  renderFileList(t);
  updateEpisodeNavButtons();
  updatePlayerWatchedButton();

  const displayTitle = state.currentMediaContext?.title || file.name;
  els.overlayTitle.textContent = displayTitle;
  els.overlaySubmeta.textContent = `${formatBytes(file.length)} • ${file.name}`;
  els.downloadCurrentBtn.href = downloadUrl;
  els.vlcPlaylistBtn.href = `/api/torrents/${t.infoHash}/playlist.m3u?fileIndex=${file.index}`;
  els.copyStreamBtn.dataset.url = `${window.location.origin}${streamUrl}`;

  if (file.type === 'video') {
    els.videoPlayer.classList.remove('hidden');
    els.videoTopOverlay.classList.remove('hidden');
    els.videoBottomOverlay.classList.remove('hidden');
    els.probeOverlay.classList.remove('hidden');
    els.probeOverlayText.textContent = 'Analizando pistas de audio y subtítulos...';

    try {
      const res = await fetch(`/api/torrents/${t.infoHash}/probe/${file.index}`);
      if (state.selectedFileIndex !== fileIndex) return;

      if (res.ok) {
        const probe = await res.json();
        state.probe = probe;
        state.duration = probe.duration || 0;
        state.isTranscoded = Boolean(probe.needsTranscode);
        state.audioTrackIndex = 0;

        populateAudioTracks(probe);
        populateSubtitles(t, probe);

        const vCodec = probe.video?.codec ? probe.video.codec.toUpperCase() : '';
        const resStr = probe.video?.height ? `${probe.video.height}p` : '';
        const aCount = probe.audioTracks?.length || 0;
        const sCount = (probe.subtitleTracks || []).filter((s) => s.isText).length;
        els.overlaySubmeta.textContent =
          `${formatBytes(file.length)} • ${[resStr, vCodec].filter(Boolean).join(' ')} • ${aCount} audio(s) • ${sCount} subtítulo(s)`;
      } else {
        state.isTranscoded = file.ext === '.mkv' || file.ext === '.avi' || file.ext === '.ts';
        populateSubtitles(t, null);
      }
    } catch {
      state.isTranscoded = file.ext === '.mkv' || file.ext === '.avi' || file.ext === '.ts';
      populateSubtitles(t, null);
    } finally {
      els.probeOverlay.classList.add('hidden');
    }

    const startAt = state.pendingStartSec || 0;
    state.pendingStartSec = 0;
    startVideoPlayback({ startSec: startAt, audioTrack: state.audioTrackIndex, videoMode: 'copy' });
  } else if (file.type === 'audio') {
    els.audioWrapper.classList.remove('hidden');
    els.audioTitle.textContent = file.name;
    els.audioPlayer.src = streamUrl;
    els.audioPlayer.play().catch(() => {});
  } else if (file.type === 'image') {
    els.imageWrapper.classList.remove('hidden');
    els.imagePreview.src = streamUrl;
  } else if (file.type === 'text' || file.type === 'subtitle') {
    els.textWrapper.classList.remove('hidden');
    els.textPreview.textContent = 'Cargando contenido...';
    try {
      const res = await fetch(streamUrl);
      els.textPreview.textContent = (await res.text()).slice(0, 200000);
    } catch {
      els.textPreview.textContent = 'No se pudo cargar el archivo de texto.';
    }
  } else {
    els.unsupportedWrapper.classList.remove('hidden');
    els.unsupportedTitle.textContent = file.name;
    els.unsupportedDownloadBtn.href = downloadUrl;
  }
}

// --- Cinematic Player Controls & Auto-Hide ---
function showPlayerControlsTemporarily() {
  els.mediaStage.classList.remove('controls-hidden');
  clearTimeout(state.controlsHideTimer);
  if (!els.videoPlayer.paused) {
    state.controlsHideTimer = setTimeout(() => {
      if (!els.videoPlayer.paused && !els.videoBottomOverlay.matches(':hover')) {
        els.mediaStage.classList.add('controls-hidden');
      }
    }, 3000);
  }
}

els.mediaStage.addEventListener('mousemove', showPlayerControlsTemporarily);
els.mediaStage.addEventListener('click', (e) => {
  if (e.target === els.videoPlayer) {
    togglePlayPause();
  }
});
els.mediaStage.addEventListener('dblclick', (e) => {
  if (e.target === els.videoPlayer) toggleFullscreen();
});

function togglePlayPause() {
  if (els.videoPlayer.paused) {
    els.videoPlayer.play().catch(() => {});
  } else {
    els.videoPlayer.pause();
  }
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    if (els.mediaStage.requestFullscreen) {
      els.mediaStage.requestFullscreen().then(() => {
        try { screen.orientation?.lock?.('landscape').catch(() => {}); } catch { /* ignore */ }
      }).catch(() => {
        if (typeof els.videoPlayer.webkitEnterFullscreen === 'function') {
          els.videoPlayer.webkitEnterFullscreen();
        }
      });
    } else if (typeof els.videoPlayer.webkitEnterFullscreen === 'function') {
      els.videoPlayer.webkitEnterFullscreen();
    }
  } else {
    document.exitFullscreen?.().finally(() => {
      try { screen.orientation?.unlock?.(); } catch { /* ignore */ }
    }).catch(() => {});
  }
}

document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) {
    try { screen.orientation?.unlock?.(); } catch { /* ignore */ }
  }
});

els.bigPlayBtn?.addEventListener('click', () => {
  els.bigPlayBtn.classList.add('hidden');
  els.videoPlayer.play().catch(() => {});
});

window.addEventListener('beforeunload', () => destroyHlsClient(true));

function seekToSeconds(targetSec) {
  const maxDur = getEffectiveDuration() || 999999;
  const clamped = Math.max(0, Math.min(maxDur, Math.floor(targetSec)));
  if (state.isTranscoded) {
    startVideoPlayback({ startSec: clamped });
  } else {
    els.videoPlayer.currentTime = clamped;
  }
}

els.prevEpisodeBtn.addEventListener('click', () => playRelativeEpisode(-1));
els.nextEpisodeBtn.addEventListener('click', () => playRelativeEpisode(1));
els.playPauseBtn.addEventListener('click', togglePlayPause);

els.videoPlayer.addEventListener('ended', () => {
  const playlist = getOrderedVideoPlaylist(state.currentTorrent);
  const pos = playlist.findIndex((f) => f.index === state.selectedFileIndex);
  if (pos !== -1 && pos < playlist.length - 1) {
    playRelativeEpisode(1);
  }
});
els.fullscreenBtn.addEventListener('click', toggleFullscreen);
els.skipBackBtn.addEventListener('click', () => seekToSeconds(getEffectiveCurrentTime() - 15));
els.skipForwardBtn.addEventListener('click', () => seekToSeconds(getEffectiveCurrentTime() + 15));
els.playerBackBtn.addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  switchView(state.previousView || 'discover');
});

els.muteBtn.addEventListener('click', () => {
  els.videoPlayer.muted = !els.videoPlayer.muted;
  els.muteBtn.textContent = els.videoPlayer.muted ? '🔇' : '🔊';
});

els.volumeRange.addEventListener('input', (e) => {
  els.videoPlayer.volume = Number(e.target.value);
  els.videoPlayer.muted = els.videoPlayer.volume === 0;
  els.muteBtn.textContent = els.videoPlayer.muted ? '🔇' : '🔊';
});

els.videoPlayer.addEventListener('play', () => {
  els.playPauseBtn.textContent = '⏸';
  els.bigPlayBtn?.classList.add('hidden');
  showPlayerControlsTemporarily();
});

els.videoPlayer.addEventListener('pause', () => {
  els.playPauseBtn.textContent = '▶';
  els.mediaStage.classList.remove('controls-hidden');
  clearTimeout(state.controlsHideTimer);
});

els.videoPlayer.addEventListener('loadedmetadata', () => {
  const dur = getEffectiveDuration();
  if (dur > 0) {
    els.seekRange.max = String(Math.floor(dur));
    els.seekTotalTime.textContent = formatTime(dur);
  }
});

els.videoPlayer.addEventListener('timeupdate', () => {
  const now = getEffectiveCurrentTime();
  const dur = getEffectiveDuration();

  if (!state.isSeekingSlider) {
    els.seekCurrentTime.textContent = formatTime(now);
    if (dur > 0) {
      els.seekRange.max = String(Math.floor(dur));
      els.seekRange.value = String(Math.min(Math.floor(dur), Math.floor(now)));
      els.seekTotalTime.textContent = formatTime(dur);
    }
  }

  // Auto-mark as watched when reaching 90%
  if (dur > 60 && now / dur >= 0.9) {
    const target = getCurrentPlayerWatchTarget();
    if (target && !isInList(STORAGE_KEYS.WATCHED, target.type, target.id)) {
      toggleInList(STORAGE_KEYS.WATCHED, target);
      updatePlayerWatchedButton();
    }
  }

  // Save Continue Watching every 5 seconds
  const ts = Date.now();
  if (state.currentHash && state.selectedFileIndex !== null && now > 5 && ts - state.lastHistorySaveAt > 5000) {
    state.lastHistorySaveAt = ts;
    const file = state.currentTorrent?.files?.[state.selectedFileIndex];
    saveHistoryItem({
      infoHash: state.currentHash,
      fileIndex: state.selectedFileIndex,
      title: state.currentMediaContext?.title || file?.name || state.currentTorrent?.name || 'Video',
      poster: state.currentMediaContext?.poster || '',
      fileSize: file?.length || 0,
      currentTime: Math.floor(now),
      duration: Math.floor(dur)
    });
  }
});

els.videoPlayer.addEventListener('error', () => {
  if (state.isTranscoded && state.videoMode === 'copy' && state.selectedFileIndex !== null) {
    showToast('Códec de video no soportado nativamente: transcodificando a H.264...');
    startVideoPlayback({
      startSec: getEffectiveCurrentTime(),
      audioTrack: state.audioTrackIndex,
      videoMode: 'h264'
    });
  }
});

els.seekRange.addEventListener('input', () => {
  state.isSeekingSlider = true;
  els.seekCurrentTime.textContent = formatTime(Number(els.seekRange.value));
});

els.seekRange.addEventListener('change', () => {
  state.isSeekingSlider = false;
  seekToSeconds(Number(els.seekRange.value) || 0);
});

els.audioTrackSelect.addEventListener('change', (e) => {
  const trackIdx = Number(e.target.value) || 0;
  const currentSec = getEffectiveCurrentTime();
  state.isTranscoded = true;
  showToast(`Cambiando pista de audio: ${e.target.selectedOptions[0]?.textContent || ''}`);
  startVideoPlayback({ startSec: currentSec, audioTrack: trackIdx });
});

// Subtitles & size
const SUB_SIZE_CLASSES = ['sub-sm', 'sub-md', 'sub-lg', 'sub-xl', 'sub-xxl'];
function applySubtitleSize(sizeClass) {
  const valid = SUB_SIZE_CLASSES.includes(sizeClass) ? sizeClass : 'sub-md';
  els.videoPlayer.classList.remove(...SUB_SIZE_CLASSES);
  els.videoPlayer.classList.add(valid);
  els.subtitleSizeSelect.value = valid;
  try {
    localStorage.setItem(STORAGE_KEYS.SUB_SIZE, valid);
  } catch {
    // ignore
  }
}

els.subtitleSizeSelect.addEventListener('change', (e) => applySubtitleSize(e.target.value));
els.subtitleSelect.addEventListener('change', (e) => {
  const val = e.target.value;
  if (val === '__search__') {
    els.subtitleSelect.value = state.activeSubChoice || '';
    openOpenSubModal();
    return;
  }
  if (val === '__local__') {
    els.subtitleSelect.value = state.activeSubChoice || '';
    els.localSubInput?.click();
    return;
  }
  if (!val) {
    setSubtitlesEnabled(false);
    return;
  }
  setSubtitlesEnabled(true);
  activateSubtitleChoice(val);
});

els.subOffsetMinusBtn.addEventListener('click', () => setSubtitleOffset(state.subtitleOffsetSec - 0.5));
els.subOffsetPlusBtn.addEventListener('click', () => setSubtitleOffset(state.subtitleOffsetSec + 0.5));
els.subOffsetResetBtn.addEventListener('click', () => setSubtitleOffset(0));

// --- OpenSubtitles Integration ---
function guessQueryFromFilename(rawName) {
  let clean = String(rawName || '')
    .replace(/\.[a-z0-9]{2,4}$/i, '')
    .replace(/[._]+/g, ' ');
  const ep = parseEpisodeInfo(rawName);
  // Strip everything from S01E01 or 1080p/720p/2160p/year onwards
  clean = clean.replace(/\b(S\d{1,2}E\d{1,3}|\d{1,2}x\d{1,3}|2160p|1080p|720p|480p|4k|web-?dl|webrip|bluray|brrip|h264|h265|x264|x265|hevc|av1|ddp\d|aac|dts|atmos)\b.*/i, '');
  clean = clean.replace(/\b(19\d{2}|20\d{2})\b.*/, '').trim();
  return { query: clean, season: ep?.season || null, episode: ep?.episode || null };
}

function setSubtitlesEnabled(enabled) {
  state.subtitlesEnabled = Boolean(enabled);
  els.activeSubTools?.classList.toggle('hidden', !state.subtitlesEnabled);
  els.subtitleControls?.classList.toggle('sub-active', state.subtitlesEnabled);

  if (!state.subtitlesEnabled) {
    state.activeSubChoice = '';
    if (els.subtitleSelect) els.subtitleSelect.value = '';
    clearActiveSubtitles();
  }
}

els.playerSettingsBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  els.playerSettingsPopover?.classList.toggle('hidden');
  els.playerSettingsBtn.classList.toggle('primary-play', !els.playerSettingsPopover?.classList.contains('hidden'));
});

document.addEventListener('click', (e) => {
  if (!els.playerSettingsPopover || els.playerSettingsPopover.classList.contains('hidden')) return;
  if (!els.playerSettingsPopover.contains(e.target) && e.target !== els.playerSettingsBtn) {
    els.playerSettingsPopover.classList.add('hidden');
    els.playerSettingsBtn?.classList.remove('primary-play');
  }
});

els.saveSubdlKeyBtn?.addEventListener('click', () => {
  const key = (els.subdlApiKeyInput?.value || '').trim();
  try {
    if (key) localStorage.setItem(STORAGE_KEYS.SUBDL_KEY, key);
    else localStorage.removeItem(STORAGE_KEYS.SUBDL_KEY);
  } catch { /* ignore */ }
  showToast(key ? '✅ SubDL API Key guardada' : 'SubDL API Key eliminada');
});

async function runOpenSubtitlesSearch() {
  const query = els.openSubQueryInput.value.trim();
  const season = els.openSubSeasonInput.value.trim();
  const episode = els.openSubEpisodeInput.value.trim();
  const lang = els.openSubLangSelect.value;

  const qs = new URLSearchParams();
  if (/^tt\d+/i.test(query)) {
    qs.set('imdbId', query);
  } else {
    qs.set('query', query);
  }
  if (season) {
    qs.set('type', 'series');
    qs.set('season', season);
    if (episode) qs.set('episode', episode);
  } else if (state.currentMediaContext?.type) {
    qs.set('type', state.currentMediaContext.type);
  }
  if (lang) qs.set('lang', lang);

  // Pass optional SubDL API key and any installed Stremio subtitle add-ons
  try {
    const subdlKey = localStorage.getItem(STORAGE_KEYS.SUBDL_KEY) || '';
    if (subdlKey) qs.set('subdlKey', subdlKey);
  } catch { /* ignore */ }

  const subAddonUrls = (state.addons || [])
    .filter((a) => (a.manifest?.resources || []).some((r) => (typeof r === 'string' ? r === 'subtitles' : r?.name === 'subtitles')))
    .map((a) => a.baseUrl);
  if (subAddonUrls.length > 0) {
    qs.set('addonUrls', subAddonUrls.join(','));
  }

  els.openSubResultsList.innerHTML = renderTrocoLoader('Buscando subtítulos');

  try {
    const res = await fetch(`/api/opensubtitles/search?${qs.toString()}`);
    const data = await res.json();
    const prefs = getLangPrefs();
    const rawSubs = data.subtitles || [];
    const subs = lang ? rawSubs : filterTracksByAllowedLangs(rawSubs, prefs.subs, false);
    els.openSubResultsList.innerHTML = '';

    if (subs.length === 0) {
      els.openSubResultsList.innerHTML = '<div class="streams-empty">No se encontraron subtítulos con esa búsqueda. Prueba cambiando el título o idioma.</div>';
      return;
    }

    for (const s of subs) {
      const card = document.createElement('div');
      card.className = 'tv-device-card';
      const srcTag = s.source || 'OpenSubtitles';
      card.innerHTML = `
        <div style="min-width:0;flex:1">
          <div class="tv-device-name">🌐 [${(s.lang || 'UND').toUpperCase()}] ${s.filename}</div>
          <div class="tv-device-sub"><span class="stream-addon-tag">${srcTag}</span> ${s.release || ''}</div>
        </div>
        <button type="button" class="btn btn-primary btn-xs">Usar</button>
      `;
      card.addEventListener('click', () => {
        setSubtitlesEnabled(true);
        const val = `opensub:${s.url}`;
        let grp = els.subtitleSelect.querySelector('optgroup[label="Subtítulos Online"]');
        if (!grp) {
          grp = document.createElement('optgroup');
          grp.label = 'Subtítulos Online';
          els.subtitleSelect.appendChild(grp);
        }
        let opt = Array.from(grp.children).find((o) => o.value === val);
        if (!opt) {
          opt = document.createElement('option');
          opt.value = val;
          opt.textContent = `🌐 [${srcTag}] ${s.filename.slice(0, 36)}`;
          grp.appendChild(opt);
        }
        els.subtitleSelect.value = val;
        els.openSubModal.classList.add('hidden');
        activateSubtitleChoice(val);
      });
      els.openSubResultsList.appendChild(card);
    }
  } catch (err) {
    els.openSubResultsList.innerHTML = `<div class="streams-empty">❌ ${err.message}</div>`;
  }
}

function openOpenSubModal() {
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  els.openSubModal.classList.remove('hidden');

  if (state.selectedEpisodeId && state.selectedEpisodeId.includes(':')) {
    const [imdb, s, e] = state.selectedEpisodeId.split(':');
    els.openSubQueryInput.value = imdb;
    els.openSubSeasonInput.value = s || '';
    els.openSubEpisodeInput.value = e || '';
  } else if (state.currentMediaContext?.imdbId) {
    els.openSubQueryInput.value = state.currentMediaContext.imdbId;
    els.openSubSeasonInput.value = '';
    els.openSubEpisodeInput.value = '';
  } else {
    const raw = els.overlayTitle.textContent || state.localFilename || '';
    const guessed = guessQueryFromFilename(raw);
    els.openSubQueryInput.value = guessed.query;
    els.openSubSeasonInput.value = guessed.season ? String(guessed.season) : '';
    els.openSubEpisodeInput.value = guessed.episode ? String(guessed.episode) : '';
  }

  if (els.openSubQueryInput.value.trim()) {
    runOpenSubtitlesSearch();
  }
}

els.closeOpenSubModalBtn.addEventListener('click', () => els.openSubModal.classList.add('hidden'));
els.openSubModal.addEventListener('click', (e) => {
  if (e.target === els.openSubModal) els.openSubModal.classList.add('hidden');
});
els.openSubSearchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  runOpenSubtitlesSearch();
});

els.subAutoSyncBtn.addEventListener('click', async () => {
  if (!state.activeSubChoice || state.activeRawCues.length === 0) {
    showToast('Activa primero un subtítulo para sincronizarlo.');
    return;
  }
  const isLocal = state.playbackSource === 'local' && state.localFilename;
  const qs = new URLSearchParams({
    sourceType: isLocal ? 'local' : 'torrent',
    audioTrack: String(state.audioTrackIndex || 0)
  });
  if (isLocal) {
    qs.set('filename', state.localFilename);
  } else if (state.currentHash) {
    qs.set('infoHash', state.currentHash);
    qs.set('fileIndex', String(state.selectedFileIndex || 0));
  }

  try {
    showToast('Analizando inicio de audio con FFmpeg...');
    const res = await fetch(`/api/audio-onset?${qs.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo analizar el audio');

    const firstAudioSec = Number(data.firstAudioSec) || 0;
    const firstCueStart = state.activeRawCues[0]?.start || 0;
    const rawDiff = firstAudioSec - (firstCueStart + (state.isTranscoded ? state.seekOffset : 0));
    const clamped = Math.max(-30, Math.min(30, Math.round(rawDiff * 2) / 2));

    setSubtitleOffset(clamped, false);
    showToast(`✨ Auto-Sync: ${formatOffsetLabel(clamped)} (ajusta fino con G / H si hace falta)`);
  } catch (err) {
    showToast(`❌ ${err.message}`);
  }
});

els.localSubInput.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  state.localSubVttText = file.name.toLowerCase().endsWith('.srt') ? convertSrtToVttClient(text) : text;

  let opt = els.subtitleSelect.querySelector('option[value="local"]');
  if (!opt) {
    opt = document.createElement('option');
    opt.value = 'local';
    els.subtitleSelect.appendChild(opt);
  }
  opt.textContent = `📁 ${file.name}`;
  els.subtitleSelect.value = 'local';
  setSubtitlesEnabled(true);
  activateSubtitleChoice('local');
  e.target.value = '';
});

els.speedSelect.addEventListener('change', (e) => {
  const rate = Number(e.target.value) || 1;
  els.videoPlayer.playbackRate = rate;
  els.audioPlayer.playbackRate = rate;
});

// Keyboard shortcuts when player is active
document.addEventListener('keydown', (e) => {
  if (state.activeView !== 'player') return;
  const tag = (e.target?.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

  if (e.code === 'Space') {
    e.preventDefault();
    togglePlayPause();
  } else if (e.code === 'ArrowLeft') {
    e.preventDefault();
    seekToSeconds(getEffectiveCurrentTime() - 15);
  } else if (e.code === 'ArrowRight') {
    e.preventDefault();
    seekToSeconds(getEffectiveCurrentTime() + 15);
  } else if (e.key === 'f' || e.key === 'F') {
    e.preventDefault();
    toggleFullscreen();
  } else if (e.key === 'm' || e.key === 'M') {
    e.preventDefault();
    els.muteBtn.click();
  } else if (e.key === 'g' || e.key === 'G') {
    e.preventDefault();
    setSubtitleOffset(state.subtitleOffsetSec - 0.5);
  } else if (e.key === 'h' || e.key === 'H') {
    e.preventDefault();
    setSubtitleOffset(state.subtitleOffsetSec + 0.5);
  }
});

// Torrent direct inputs & drag/drop
els.heroForm.addEventListener('submit', (e) => {
  e.preventDefault();
  state.currentMediaContext = null;
  addSource(els.heroSourceInput.value);
});

els.topFileInput.addEventListener('change', (e) => {
  if (e.target.files[0]) uploadTorrentFile(e.target.files[0]);
  e.target.value = '';
});

els.heroFileInput.addEventListener('change', (e) => {
  if (e.target.files[0]) uploadTorrentFile(e.target.files[0]);
  e.target.value = '';
});

els.dropZone.addEventListener('click', () => els.heroFileInput.click());
els.dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  els.dropZone.classList.add('dragover');
});
els.dropZone.addEventListener('dragleave', () => els.dropZone.classList.remove('dragover'));
els.dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  els.dropZone.classList.remove('dragover');
  const file = e.dataTransfer.files[0];
  if (file) uploadTorrentFile(file);
});

document.querySelectorAll('.chip[data-sample]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.currentMediaContext = null;
    addSource(btn.dataset.sample);
  });
});

// --- DLNA / UPnP Cast to TV (Samsung, LG, Sony, etc.) ---
async function scanDlnaDevices() {
  els.castDevicesList.innerHTML = renderTrocoLoader('Buscando televisores');
  els.castLanInfo.textContent = 'Escaneando tu red Wi-Fi (SSDP/UPnP)...';

  try {
    const res = await fetch('/api/dlna/devices');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error buscando TVs');

    els.castLanInfo.textContent = `Red local: http://${data.lanIp}:${data.port} (asegúrate de que la TV esté en el mismo Wi-Fi)`;
    if (els.castDirectUrlInput) {
      const lanOrigin = `http://${data.lanIp}:${data.port}`;
      if (state.playbackSource === 'local' && state.localFilename) {
        els.castDirectUrlInput.value = `${lanOrigin}/api/library/stream/${encodeURIComponent(state.localFilename)}`;
      } else if (state.currentHash && state.selectedFileIndex !== null) {
        els.castDirectUrlInput.value = `${lanOrigin}/api/torrents/${state.currentHash}/stream/${state.selectedFileIndex}`;
      } else {
        els.castDirectUrlInput.value = lanOrigin;
      }
    }
    const devices = data.devices || [];
    els.castDevicesList.innerHTML = '';

    if (devices.length === 0) {
      els.castDevicesList.innerHTML = `
        <div class="streams-empty">
          <div>No se detectaron TVs DLNA en este momento.</div>
          <div class="small">Verifica que tu TV Samsung esté encendida y conectada al mismo Wi-Fi que tu Mac, luego pulsa <strong>🔄 Buscar de nuevo</strong>.</div>
        </div>
      `;
      return;
    }

    for (const dev of devices) {
      const card = document.createElement('div');
      const isActive = state.castDevice?.controlUrl === dev.controlUrl;
      card.className = `tv-device-card ${isActive ? 'active' : ''}`;
      card.innerHTML = `
        <div>
          <div class="tv-device-name">📺 ${dev.name}</div>
          <div class="tv-device-sub">${[dev.manufacturer, dev.modelName, dev.host].filter(Boolean).join(' • ')}</div>
        </div>
        <button type="button" class="btn btn-primary btn-xs">${isActive ? 'Reenviar' : 'Enviar'}</button>
      `;
      card.addEventListener('click', () => castCurrentVideoToDevice(dev));
      els.castDevicesList.appendChild(card);
    }
  } catch (err) {
    els.castDevicesList.innerHTML = `<div class="streams-empty">❌ ${err.message}</div>`;
  }
}

async function castCurrentVideoToDevice(device) {
  const isLocal = state.playbackSource === 'local' && state.localFilename;
  if (!isLocal && (!state.currentHash || state.selectedFileIndex === null)) {
    showToast('Primero selecciona un video para transmitir.');
    return;
  }

  let externalSubIndex = null;
  if (state.activeSubChoice && state.activeSubChoice.startsWith('external:')) {
    externalSubIndex = Number(state.activeSubChoice.split(':')[1]);
  }

  const mode = els.castModeSelect.value || 'direct';
  const payload = {
    controlUrl: device.controlUrl,
    mode,
    sourceType: isLocal ? 'local' : 'torrent',
    infoHash: state.currentHash,
    fileIndex: state.selectedFileIndex,
    filename: state.localFilename,
    title: els.overlayTitle.textContent || 'LocalWebtor',
    audioTrack: state.audioTrackIndex || 0,
    start: Math.floor(getEffectiveCurrentTime()),
    externalSubIndex
  };

  try {
    showToast(`Enviando a ${device.name}...`);
    const res = await fetch('/api/dlna/cast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al transmitir');

    els.videoPlayer.pause();
    state.castDevice = device;
    els.tvRemotePanel.classList.remove('hidden');
    els.tvRemoteName.textContent = `📺 ${device.name}`;
    showToast(`✅ Reproduciendo en ${device.name}`);
    startCastStatusPolling();
  } catch (err) {
    showToast(`❌ ${err.message}`);
  }
}

function startCastStatusPolling() {
  clearInterval(state.castStatusTimer);
  if (!state.castDevice) return;
  const poll = async () => {
    if (!state.castDevice) return;
    try {
      const res = await fetch('/api/dlna/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ controlUrl: state.castDevice.controlUrl })
      });
      if (!res.ok) return;
      const st = await res.json();
      state.castPositionSec = st.positionSeconds || 0;
      els.tvRemoteTime.textContent = `${st.relTime} / ${st.trackDuration} (${st.state})`;
    } catch { /* ignore */ }
  };
  poll();
  state.castStatusTimer = setInterval(poll, 3000);
}

async function sendTvCommand(action, timeSeconds) {
  if (!state.castDevice) return;
  try {
    const res = await fetch('/api/dlna/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ controlUrl: state.castDevice.controlUrl, action, timeSeconds })
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      throw new Error(d.error || 'Error controlando TV');
    }
    if (action === 'stop') {
      clearInterval(state.castStatusTimer);
      state.castDevice = null;
      els.tvRemotePanel.classList.add('hidden');
      showToast('Transmisión detenida en la TV');
    }
  } catch (err) {
    showToast(`❌ ${err.message}`);
  }
}

function openCastModal() {
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  els.castModal.classList.remove('hidden');
  scanDlnaDevices();
}

els.castTvBtn.addEventListener('click', openCastModal);
els.overlayCastBtn.addEventListener('click', openCastModal);
els.closeCastModalBtn.addEventListener('click', () => els.castModal.classList.add('hidden'));
els.castModal.addEventListener('click', (e) => {
  if (e.target === els.castModal) els.castModal.classList.add('hidden');
});
els.rescanTvBtn.addEventListener('click', scanDlnaDevices);

els.castChromecastBtn?.addEventListener('click', async () => {
  if (els.videoPlayer.remote && typeof els.videoPlayer.remote.prompt === 'function') {
    try {
      await els.videoPlayer.remote.prompt();
      els.castModal.classList.add('hidden');
      return;
    } catch (err) {
      if (err?.name !== 'NotFoundError' && err?.name !== 'AbortError') {
        showToast('Usa el menú de Chrome/Edge (⋮ → Guardar y compartir → Enviar...) para Chromecast');
        return;
      }
    }
  }
  showToast('En Chrome/Edge: pulsa ⋮ → Enviar (Cast) para transmitir a Chromecast / Google TV');
});

els.castAirplayBtn?.addEventListener('click', () => {
  if (typeof els.videoPlayer.webkitShowPlaybackTargetPicker === 'function') {
    els.castModal.classList.add('hidden');
    els.videoPlayer.webkitShowPlaybackTargetPicker();
  } else {
    showToast('AirPlay nativo funciona abriendo trocoTV en Safari o en la app nativa de macOS');
  }
});

els.copyCastLanUrlBtn?.addEventListener('click', async () => {
  const url = els.castDirectUrlInput?.value;
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    showToast('Enlace de red local copiado');
  } catch {
    showToast(url);
  }
});

els.tvPlayBtn.addEventListener('click', () => sendTvCommand('play'));
els.tvPauseBtn.addEventListener('click', () => sendTvCommand('pause'));
els.tvStopBtn.addEventListener('click', () => sendTvCommand('stop'));
els.tvBackBtn.addEventListener('click', () => sendTvCommand('seek', Math.max(0, state.castPositionSec - 30)));
els.tvFwdBtn.addEventListener('click', () => sendTvCommand('seek', state.castPositionSec + 30));

els.saveLocalBtn.addEventListener('click', async () => {
  if (state.playbackSource !== 'torrent' || !state.currentHash || state.selectedFileIndex === null) return;
  try {
    const res = await fetch(`/api/torrents/${state.currentHash}/save/${state.selectedFileIndex}`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo guardar en local');
    if (data.alreadySaved) {
      showToast(`✅ Ya está guardado en torrent-player/downloads/${data.filename}`);
    } else if (data.alreadySaving) {
      showToast(`⏳ Ya se está guardando en downloads/ (${Math.round((data.job?.progress || 0) * 100)}%)`);
    } else {
      showToast('💾 Guardando en torrent-player/downloads/... Puedes ver el progreso en 📚 Biblioteca');
    }
  } catch (err) {
    showToast(`❌ ${err.message}`);
  }
});

els.playerWatchedBtn.addEventListener('click', () => {
  const target = getCurrentPlayerWatchTarget();
  if (!target) return;
  const nowWatched = toggleInList(STORAGE_KEYS.WATCHED, target);
  updatePlayerWatchedButton();
  showToast(nowWatched ? `✓ Marcada como vista: ${target.name}` : `Desmarcada: ${target.name}`);
});

els.copyStreamBtn.addEventListener('click', async () => {
  const url = els.copyStreamBtn.dataset.url;
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    showToast('URL de stream copiada al portapapeles');
  } catch {
    showToast(url);
  }
});

els.copyHashBtn.addEventListener('click', async () => {
  if (!state.currentHash) return;
  try {
    await navigator.clipboard.writeText(state.currentHash);
    showToast('InfoHash copiado');
  } catch {
    showToast(state.currentHash);
  }
});

els.fileFilterInput.addEventListener('input', (e) => {
  state.fileFilter = e.target.value;
  if (state.currentTorrent) renderFileList(state.currentTorrent);
});

els.removeTorrentBtn.addEventListener('click', () => stopAndCancelCurrentStream());
els.cancelMetadataBtn?.addEventListener('click', () => stopAndCancelCurrentStream());
els.cancelProbeBtn?.addEventListener('click', () => stopAndCancelCurrentStream());
els.overlayStopBtn?.addEventListener('click', () => stopAndCancelCurrentStream());

// --- Account, Auth (Email/Password + Google OAuth) & Cross-Device Cloud Sync ---
function collectSyncPayload() {
  let langPrefs = {};
  try { langPrefs = JSON.parse(localStorage.getItem(STORAGE_KEYS.LANG_PREFS) || '{}'); } catch { /* ignore */ }
  return {
    favorites: readList(STORAGE_KEYS.FAVORITES),
    watchlist: readList(STORAGE_KEYS.WATCHLIST),
    watched: readList(STORAGE_KEYS.WATCHED),
    history: loadHistory(),
    prefs: {
      defaultQuality: localStorage.getItem(STORAGE_KEYS.DEFAULT_QUALITY) || '1080p',
      streamView: localStorage.getItem(STORAGE_KEYS.STREAM_VIEW) || 'table',
      connProfile: localStorage.getItem(STORAGE_KEYS.CONN_PROFILE) || 'auto',
      streamSort: localStorage.getItem(STORAGE_KEYS.STREAM_SORT) || 'recommended',
      priorityLang: localStorage.getItem(STORAGE_KEYS.PRIORITY_LANG) || '',
      subSize: localStorage.getItem(STORAGE_KEYS.SUB_SIZE) || 'sub-md',
      langPrefs,
      m3uLists: loadSavedM3uLists(),
      favChannels: loadFavoriteChannels()
    }
  };
}

function applySyncedPayload(data) {
  if (!data || typeof data !== 'object') return;
  try {
    if (Array.isArray(data.favorites)) localStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(data.favorites));
    if (Array.isArray(data.watchlist)) localStorage.setItem(STORAGE_KEYS.WATCHLIST, JSON.stringify(data.watchlist));
    if (Array.isArray(data.watched)) localStorage.setItem(STORAGE_KEYS.WATCHED, JSON.stringify(data.watched));
    if (Array.isArray(data.history)) localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(data.history));
    const p = data.prefs || {};
    if (p.defaultQuality) {
      localStorage.setItem(STORAGE_KEYS.DEFAULT_QUALITY, p.defaultQuality);
      state.activeQualityTab = p.defaultQuality;
      if (els.qualityFilterSelect) els.qualityFilterSelect.value = p.defaultQuality;
      if (els.defaultQualitySelect) els.defaultQualitySelect.value = p.defaultQuality;
      if (els.userDefaultQualitySelect) els.userDefaultQualitySelect.value = p.defaultQuality;
    }
    if (p.streamView) {
      localStorage.setItem(STORAGE_KEYS.STREAM_VIEW, p.streamView);
      state.streamViewMode = p.streamView;
      els.streamViewToggle?.querySelectorAll('.view-toggle-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.streamView === p.streamView);
      });
    }
    if (p.connProfile) {
      localStorage.setItem(STORAGE_KEYS.CONN_PROFILE, p.connProfile);
      if (els.connectionProfileSelect) els.connectionProfileSelect.value = p.connProfile;
      if (els.userConnProfileSelect) els.userConnProfileSelect.value = p.connProfile;
    }
    if (p.streamSort) {
      localStorage.setItem(STORAGE_KEYS.STREAM_SORT, p.streamSort);
      if (els.streamSortSelect) els.streamSortSelect.value = p.streamSort;
    }
    if (typeof p.priorityLang === 'string') {
      localStorage.setItem(STORAGE_KEYS.PRIORITY_LANG, p.priorityLang);
      if (els.priorityLangSelect) els.priorityLangSelect.value = p.priorityLang;
      if (els.userPriorityLangSelect) els.userPriorityLangSelect.value = p.priorityLang;
    }
    if (p.subSize) {
      localStorage.setItem(STORAGE_KEYS.SUB_SIZE, p.subSize);
      applySubtitleSize(p.subSize);
    }
    if (p.langPrefs && typeof p.langPrefs === 'object' && Object.keys(p.langPrefs).length > 0) {
      localStorage.setItem(STORAGE_KEYS.LANG_PREFS, JSON.stringify(p.langPrefs));
      syncLangSettingsUI();
    }
    if (Array.isArray(p.m3uLists)) {
      localStorage.setItem(STORAGE_KEYS.M3U_LISTS, JSON.stringify(p.m3uLists));
      renderSavedM3uLists();
    }
    if (Array.isArray(p.favChannels)) {
      localStorage.setItem(STORAGE_KEYS.FAV_CHANNELS, JSON.stringify(p.favChannels));
      updateLiveTvFavPill();
    }
  } catch { /* ignore */ }
  getConnectionBudgetInfo();
  renderContinueWatching();
  if (state.activeView === 'library') renderLibraryView();
}

function scheduleCloudSync() {
  if (!state.user) return;
  clearTimeout(state.syncTimer);
  state.syncTimer = setTimeout(() => {
    pushCloudSync(false);
  }, 900);
}

async function pushCloudSync(notify = false) {
  if (!state.user) return;
  try {
    const payload = collectSyncPayload();
    const res = await fetch('/api/user/sync', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      if (els.syncStatusText) els.syncStatusText.textContent = `✅ Sincronizado a las ${new Date().toLocaleTimeString()}`;
      if (notify) showToast('✅ Preferencias y listas sincronizadas en la nube');
    }
  } catch {
    if (notify) showToast('⚠ No se pudo sincronizar ahora');
  }
}

async function pullCloudSync() {
  if (!state.user) return;
  try {
    const res = await fetch('/api/user/sync');
    if (!res.ok) return;
    const data = await res.json();
    const hasCloudData =
      (data.favorites && data.favorites.length > 0) ||
      (data.watchlist && data.watchlist.length > 0) ||
      (data.watched && data.watched.length > 0) ||
      (data.history && data.history.length > 0) ||
      (data.prefs && Object.keys(data.prefs).length > 0);
    if (hasCloudData) {
      applySyncedPayload(data);
    } else {
      // First login on this account: seed cloud from current local lists/prefs
      await pushCloudSync(false);
    }
  } catch { /* ignore */ }
}

function renderAuthUI() {
  applyAdminVisibility();
  if (state.user) {
    const firstName = (state.user.name || state.user.email || 'Cuenta').split(' ')[0];
    if (els.accountBtn) els.accountBtn.textContent = `👤 ${firstName}`;
    if (els.authGuestPane) els.authGuestPane.classList.add('hidden');
    if (els.authUserPane) els.authUserPane.classList.remove('hidden');
    if (els.userNameDisplay) els.userNameDisplay.textContent = state.user.name || 'Usuario';
    if (els.userEmailDisplay) els.userEmailDisplay.textContent = state.user.email || '';
    if (els.userAvatarBadge) els.userAvatarBadge.textContent = (state.user.name || state.user.email || 'U').charAt(0).toUpperCase();
    if (els.userRoleBadge) els.userRoleBadge.textContent = state.user.role === 'admin' ? '👑 Admin' : '👤 Usuario';
    if (els.userDefaultQualitySelect) els.userDefaultQualitySelect.value = localStorage.getItem(STORAGE_KEYS.DEFAULT_QUALITY) || '1080p';
    if (els.userConnProfileSelect) els.userConnProfileSelect.value = localStorage.getItem(STORAGE_KEYS.CONN_PROFILE) || 'auto';
    if (els.userPriorityLangSelect) els.userPriorityLangSelect.value = localStorage.getItem(STORAGE_KEYS.PRIORITY_LANG) || '';
  } else {
    if (els.accountBtn) els.accountBtn.textContent = '👤 Iniciar sesión';
    if (els.authGuestPane) els.authGuestPane.classList.remove('hidden');
    if (els.authUserPane) els.authUserPane.classList.add('hidden');
  }
}

async function initAuthAndSync() {
  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json();
    state.user = data.authenticated ? data.user : null;
    if (els.googleOAuthBtn && data.googleOAuthEnabled === false) {
      els.googleOAuthBtn.title = 'Configura GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en el servidor para activar Google OAuth';
    }
    renderAuthUI();
    if (state.user) {
      await pullCloudSync();
    }
  } catch {
    state.user = null;
    renderAuthUI();
  }
}

function setAuthTab(mode) {
  state.authMode = mode;
  document.querySelectorAll('.auth-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.authTab === mode);
  });
  if (els.authNameInput) {
    els.authNameInput.classList.toggle('hidden', mode !== 'register');
    els.authNameInput.required = mode === 'register';
  }
  if (els.authSubmitBtn) {
    els.authSubmitBtn.textContent = mode === 'register' ? 'Crear cuenta' : 'Iniciar sesión';
  }
  if (els.authErrorMsg) els.authErrorMsg.classList.add('hidden');
}

els.accountBtn?.addEventListener('click', () => {
  renderAuthUI();
  els.authModal?.classList.remove('hidden');
});

els.closeAuthModalBtn?.addEventListener('click', () => els.authModal?.classList.add('hidden'));
els.authModal?.addEventListener('click', (e) => {
  if (e.target === els.authModal) els.authModal.classList.add('hidden');
});

document.querySelectorAll('.auth-tab').forEach((btn) => {
  btn.addEventListener('click', () => setAuthTab(btn.dataset.authTab || 'login'));
});

els.authForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (els.authErrorMsg) els.authErrorMsg.classList.add('hidden');
  const email = els.authEmailInput.value.trim();
  const password = els.authPasswordInput.value;
  const name = els.authNameInput.value.trim();
  const endpoint = state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
  const body = state.authMode === 'register' ? { name, email, password } : { email, password };

  try {
    els.authSubmitBtn.disabled = true;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error de autenticación');
    state.user = data.user;
    els.authPasswordInput.value = '';
    renderAuthUI();
    await pullCloudSync();
    showToast(`¡Bienvenido, ${state.user.name}!`);
    els.authModal?.classList.add('hidden');
  } catch (err) {
    if (els.authErrorMsg) {
      els.authErrorMsg.textContent = err.message;
      els.authErrorMsg.classList.remove('hidden');
    }
  } finally {
    els.authSubmitBtn.disabled = false;
  }
});

els.userDefaultQualitySelect?.addEventListener('change', () => {
  const q = els.userDefaultQualitySelect.value || '1080p';
  try { localStorage.setItem(STORAGE_KEYS.DEFAULT_QUALITY, q); } catch { /* ignore */ }
  state.activeQualityTab = q;
  if (els.qualityFilterSelect) els.qualityFilterSelect.value = q;
  if (els.defaultQualitySelect) els.defaultQualitySelect.value = q;
  scheduleCloudSync();
});

els.userConnProfileSelect?.addEventListener('change', () => {
  const v = els.userConnProfileSelect.value || 'auto';
  try { localStorage.setItem(STORAGE_KEYS.CONN_PROFILE, v); } catch { /* ignore */ }
  if (els.connectionProfileSelect) els.connectionProfileSelect.value = v;
  getConnectionBudgetInfo();
  scheduleCloudSync();
});

els.userPriorityLangSelect?.addEventListener('change', () => {
  const v = els.userPriorityLangSelect.value || '';
  try { localStorage.setItem(STORAGE_KEYS.PRIORITY_LANG, v); } catch { /* ignore */ }
  if (els.priorityLangSelect) els.priorityLangSelect.value = v;
  scheduleCloudSync();
});

els.syncNowBtn?.addEventListener('click', () => pushCloudSync(true));

els.logoutBtn?.addEventListener('click', async () => {
  try { await fetch('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
  state.user = null;
  renderAuthUI();
  els.authModal?.classList.add('hidden');
  showToast('Sesión cerrada');
});

// --- Boot ---
async function init() {
  loadAddonsFromStorage();
  renderInstalledAddons();
  loadDefaultAddonsFromConfig(false).then(() => loadAddonCatalogSections());
  syncLangSettingsUI();

  try {
    applySubtitleSize(localStorage.getItem(STORAGE_KEYS.SUB_SIZE) || 'sub-md');
    els.connectionProfileSelect.value = localStorage.getItem(STORAGE_KEYS.CONN_PROFILE) || 'auto';
    els.streamSortSelect.value = localStorage.getItem(STORAGE_KEYS.STREAM_SORT) || 'recommended';
    els.priorityLangSelect.value = localStorage.getItem(STORAGE_KEYS.PRIORITY_LANG) || '';
    const defQual = localStorage.getItem(STORAGE_KEYS.DEFAULT_QUALITY) || '1080p';
    state.activeQualityTab = defQual;
    if (els.qualityFilterSelect) els.qualityFilterSelect.value = defQual;
    if (els.defaultQualitySelect) els.defaultQualitySelect.value = defQual;
    const savedView = localStorage.getItem(STORAGE_KEYS.STREAM_VIEW) || 'table';
    state.streamViewMode = savedView;
    els.streamViewToggle?.querySelectorAll('.view-toggle-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.streamView === savedView);
    });
    if (els.subdlApiKeyInput) els.subdlApiKeyInput.value = localStorage.getItem(STORAGE_KEYS.SUBDL_KEY) || '';
  } catch {
    applySubtitleSize('sub-md');
  }
  setSubtitlesEnabled(false);
  getConnectionBudgetInfo();
  applyAdminVisibility();

  await initAuthAndSync();
  await refreshActiveTorrents();

  const pathMatch = window.location.pathname.match(/\/(?:es\/)?([a-fA-F0-9]{40})$/);
  const params = new URLSearchParams(window.location.search);
  const authError = params.get('auth_error');
  if (authError) {
    showToast(`⚠ Error OAuth: ${authError}`);
    window.history.replaceState({}, '', '/');
  }
  const querySource = params.get('magnet') || params.get('hash');

  if (pathMatch) {
    addSource(pathMatch[1]);
  } else if (querySource) {
    addSource(querySource);
  } else {
    switchView('discover');
  }
}

init();
