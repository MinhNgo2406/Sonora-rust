import './style.css';
import { parseBlob } from 'music-metadata';
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';

const audio = document.querySelector('#audio');
const picker = document.querySelector('#file-picker');
const tracks = [];
const playlists = [];
const queue = [];
try {
  const savedQueue = JSON.parse(localStorage.getItem('sonora-queue') || '[]');
  if (Array.isArray(savedQueue)) queue.push(...savedQueue.filter(id => typeof id === 'string'));
} catch {}
let current = -1;
let playbackContext = null;
let queueResumeTrackId = null;
let repeatMode = 'off';
let shuffle = false;
let activeCollection = 'all';
let sortMode = 'recent';
let searchQuery = '';
let menuTrackIndex = -1;
let databasePromise;
let lastPositionWrite = 0;
let toastTimer;
let lastNonZeroVolume = 75;

try {
  sortMode = localStorage.getItem('sonora-track-sort') || sortMode;
  const savedRepeatMode = localStorage.getItem('sonora-repeat');
  repeatMode = savedRepeatMode === 'true' ? 'one' : savedRepeatMode === 'all' || savedRepeatMode === 'one' ? savedRepeatMode : 'off';
  shuffle = localStorage.getItem('sonora-shuffle') === 'true';
} catch {}

const time = (seconds) => {
  if (!Number.isFinite(seconds)) return '0:00';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
};

function updateWelcomeMessage() {
  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 11 ? 'buổi sáng' : hour < 13 ? 'buổi trưa' : hour < 18 ? 'buổi chiều' : 'buổi tối';
  const weekday = new Intl.DateTimeFormat('vi-VN', { weekday: 'long' }).format(now);
  const day = new Intl.DateTimeFormat('vi-VN', { day: 'numeric' }).format(now);
  const month = new Intl.DateTimeFormat('vi-VN', { month: 'long' }).format(now);
  document.querySelector('#today-label').textContent = `${weekday}, ${day} ${month}`.toLocaleUpperCase('vi-VN');
  document.querySelector('#welcome-greeting').textContent = `Chào ${greeting}, Minh`;
}

function updateSeekProgress() {
  const seek = document.querySelector('#seek');
  const progress = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0;
  seek.style.setProperty('--progress', `${progress}%`);
}

function updateMuteButton() {
  const button = document.querySelector('#mute-toggle');
  const muted = audio.muted || audio.volume === 0;
  const label = muted ? 'Bật tiếng' : 'Tắt tiếng';
  button.innerHTML = icon(muted ? 'volume-muted' : 'volume');
  button.title = label;
  button.setAttribute('aria-label', label);
  button.classList.toggle('is-muted', muted);
}

function database() {
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('sonora-library', 2);
      request.onupgradeneeded = () => {
        const stores = request.result.objectStoreNames;
        if (!stores.contains('tracks')) request.result.createObjectStore('tracks', { keyPath: 'id' });
        if (!stores.contains('playlists')) request.result.createObjectStore('playlists', { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return databasePromise;
}

async function saveTrack(track) {
  const db = await database();
  const { url, artworkUrl, ...record } = track;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('tracks', 'readwrite');
    transaction.objectStore('tracks').put(record);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

async function deleteSavedTrack(id) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('tracks', 'readwrite');
    transaction.objectStore('tracks').delete(id);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

async function readAll(storeName) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction(storeName).objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function savePlaylist(playlist) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('playlists', 'readwrite');
    transaction.objectStore('playlists').put(playlist);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

async function deleteSavedPlaylist(id) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('playlists', 'readwrite');
    transaction.objectStore('playlists').delete(id);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

async function restoreLibrary() {
  try {
    const [records, savedPlaylists] = await Promise.all([readAll('tracks'), readAll('playlists')]);
    records.sort((a, b) => a.addedAt - b.addedAt);
    for (const record of records) tracks.push({
      ...record,
      url: URL.createObjectURL(record.blob),
      artworkUrl: record.artwork ? URL.createObjectURL(record.artwork) : null
    });
    const availableTrackIds = new Set(tracks.map(track => track.id));
    queue.splice(0, queue.length, ...queue.filter(id => availableTrackIds.has(id)));
    savedPlaylists.sort((a, b) => a.createdAt - b.createdAt);
    playlists.push(...savedPlaylists);
    restoreLastSession();
    renderQueue();
    renderPlaylistList();
    renderTracks();
  } catch (error) {
    console.error('Không thể khôi phục thư viện Sonora:', error);
  }
}

function restoreLastSession() {
  let lastTrackId;
  let position = 0;
  try {
    lastTrackId = localStorage.getItem('sonora-last-track');
    position = Number(localStorage.getItem('sonora-last-position')) || 0;
  } catch { return; }
  const index = tracks.findIndex(track => track.id === lastTrackId);
  if (index < 0) return;
  current = index;
  const track = tracks[index];
  if (queue.length) queueResumeTrackId = track.id;
  document.querySelector('#now-title').textContent = track.title;
  document.querySelector('#now-artist').textContent = track.artist;
  updatePlayerArtwork();
  updateFavoriteButton();
  const playButton = document.querySelector('#play-toggle');
  playButton.innerHTML = icon('play', 'icon icon-small');
  playButton.title = 'Tiếp tục phát';
  audio.src = track.url;
  audio.addEventListener('loadedmetadata', () => {
    if (tracks[current] !== track) return;
    audio.currentTime = Math.min(position, Math.max(0, audio.duration - 1));
  }, { once: true });
}

function savePlaybackPosition() {
  if (current < 0) return;
  try {
    localStorage.setItem('sonora-last-track', tracks[current].id);
    localStorage.setItem('sonora-last-position', String(Math.floor(audio.currentTime || 0)));
  } catch {}
}

function updateRepeatButton() {
  const button = document.querySelector('#repeat');
  button.innerHTML = `${icon('repeat')}${repeatMode === 'one' ? '<span class="repeat-one-badge">1</span>' : ''}`;
  button.classList.toggle('is-active', repeatMode !== 'off');
  button.title = repeatMode === 'one' ? 'Lặp một bài · nhấn để lặp danh sách' : repeatMode === 'all' ? 'Lặp danh sách · nhấn để tắt lặp' : 'Lặp lại · nhấn để bật';
  button.setAttribute('aria-label', button.title);
  audio.loop = repeatMode === 'one';
}

function selectedPlaylist() {
  if (!activeCollection.startsWith('playlist:')) return null;
  return playlists.find(playlist => playlist.id === activeCollection.slice('playlist:'.length)) ?? null;
}

function renderPlaylistList() {
  const list = document.querySelector('#playlist-list');
  if (!playlists.length) {
    list.innerHTML = '<div class="playlist-empty">Chưa có playlist nào</div>';
    return;
  }
  list.innerHTML = playlists.map(playlist => {
    const selected = activeCollection === `playlist:${playlist.id}`;
    const count = playlist.trackIds.length;
    return `<div class="playlist-entry"><button class="collection${selected ? ' active' : ''}" data-open-playlist="${escapeHtml(playlist.id)}"><span class="collection-cover"><svg class="icon"><use href="#icon-music" /></svg></span><span class="collection-copy"><b>${escapeHtml(playlist.name)}</b><small>Playlist · ${count} ${count === 1 ? 'bài' : 'bài'}</small></span></button><button class="playlist-delete" data-delete-playlist="${escapeHtml(playlist.id)}" title="Xóa playlist" aria-label="Xóa playlist ${escapeHtml(playlist.name)}">${icon('close', 'icon icon-small')}</button></div>`;
  }).join('');
  list.querySelectorAll('[data-open-playlist]').forEach(button => button.addEventListener('click', () => setCollection(`playlist:${button.dataset.openPlaylist}`)));
  list.querySelectorAll('[data-delete-playlist]').forEach(button => button.addEventListener('click', event => {
    event.stopPropagation();
    removePlaylist(button.dataset.deletePlaylist);
  }));
}

function renderTracks() {
  const list = document.querySelector('#track-list');
  const playlist = selectedPlaylist();
  const visibleTracks = tracks.map((track, index) => ({ track, index }))
    .filter(({ track }) => {
      if (activeCollection === 'favorites') return track.favorite;
      if (playlist) return playlist.trackIds.includes(track.id);
      return true;
    })
    .filter(({ track }) => !searchQuery || normalizeSearch(`${track.title} ${track.artist} ${track.album}`).includes(searchQuery));
  if (!playlist) {
    const compareText = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), 'vi', { sensitivity: 'base', numeric: true });
    visibleTracks.sort((a, b) => {
      if (sortMode === 'title') return compareText(a.track.title, b.track.title);
      if (sortMode === 'artist') return compareText(a.track.artist, b.track.artist) || compareText(a.track.title, b.track.title);
      if (sortMode === 'album') return compareText(a.track.album, b.track.album) || compareText(a.track.title, b.track.title);
      if (sortMode === 'duration') return (a.track.duration || 0) - (b.track.duration || 0);
      if (sortMode === 'added') return (b.track.addedAt || 0) - (a.track.addedAt || 0);
      return (b.track.lastPlayedAt || b.track.addedAt || 0) - (a.track.lastPlayedAt || a.track.addedAt || 0);
    });
  }
  document.querySelector('#favorites-count').textContent = tracks.filter(track => track.favorite).length;
  document.querySelector('#track-heading').textContent = playlist?.name ?? (activeCollection === 'favorites' ? 'Yêu thích' : 'Nghe gần đây');
  document.querySelector('#track-subtitle').textContent = playlist ? `${playlist.trackIds.length} bài trong playlist` : activeCollection === 'favorites' ? 'Những bài hát bạn đã lưu' : 'Tiếp tục nơi bạn vừa dừng lại';
  document.querySelector('#open-library').onclick = () => setCollection('all');
  document.querySelector('#open-library').hidden = activeCollection === 'all';
  document.querySelector('#sort-control').hidden = Boolean(playlist);
  document.querySelector('#sort-tracks').value = sortMode;
  renderPlaylistList();
  if (searchQuery && !visibleTracks.length) {
    list.innerHTML = `<div class="empty-state search-empty"><div class="empty-note">${icon('search')}</div><div><b>Không tìm thấy bài hát phù hợp</b><p>Thử tên bài, nghệ sĩ hoặc album khác.</p></div><button id="clear-search" class="mini-import">Xóa tìm kiếm ${icon('close', 'icon icon-small')}</button></div>`;
    document.querySelector('#clear-search').onclick = clearSearch;
    return;
  }
  if (playlist && !visibleTracks.length) {
    list.innerHTML = `<div class="empty-state"><div class="empty-note">${icon('music')}</div><div><b>Playlist này chưa có bài hát</b><p>Chọn một bài trong thư viện rồi dùng nút danh sách phát để thêm vào đây.</p></div><button id="empty-add-current" class="mini-import" ${current < 0 ? 'disabled' : ''}>Thêm bài đang phát ${icon('plus', 'icon icon-small')}</button></div>`;
    document.querySelector('#empty-add-current').onclick = () => renderPlaylistMenu(true);
    return;
  }
  if (!visibleTracks.length && activeCollection === 'favorites') {
    list.innerHTML = `<div class="empty-state"><div class="empty-note">${icon('heart')}</div><div><b>Chưa có bài yêu thích</b><p>Chạm vào trái tim ở thanh phát để lưu bài hát tại đây.</p></div><button id="empty-library" class="mini-import">Mở thư viện ${icon('external', 'icon icon-small')}</button></div>`;
    document.querySelector('#empty-library').onclick = () => setCollection('all');
    return;
  }
  if (!tracks.length) {
    list.innerHTML = `<div class="empty-state"><div class="empty-note">${icon('music')}</div><div><b>Thư viện đang chờ giai điệu đầu tiên</b><p>Chọn một tệp MP3, M4A, WAV hoặc FLAC từ máy để bắt đầu.</p></div><button id="empty-import" class="mini-import">Chọn nhạc ${icon('plus', 'icon icon-small')}</button></div>`;
    document.querySelector('#empty-import').onclick = () => picker.click();
    return;
  }
  list.innerHTML = visibleTracks.map(({ track, index: i }) => `<div class="track-row${playlist ? ' playlist-track-row' : ''}" data-index="${i}" data-track-id="${escapeHtml(track.id)}" role="button" tabindex="0" draggable="${Boolean(playlist)}"><span class="track-number">${i === current ? icon('music', 'icon icon-small') : String(i + 1).padStart(2, '0')}</span><span class="track-thumb">${track.artworkUrl ? `<img src="${track.artworkUrl}" alt="" />` : icon('music')}</span><span class="track-info"><b>${escapeHtml(track.title)}</b><small>${escapeHtml(track.artist)}</small></span><span class="track-album">${escapeHtml(track.album || 'Trên máy Mac')}</span><span class="track-duration">${time(track.duration)}</span><button class="track-favorite${track.favorite ? ' is-favorite' : ''}" data-favorite-track="${i}" title="${track.favorite ? 'Bỏ yêu thích' : 'Thêm vào yêu thích'}" aria-label="${track.favorite ? 'Bỏ yêu thích' : 'Thêm vào yêu thích'}: ${escapeHtml(track.title)}">${icon('heart', 'icon icon-small')}</button><button class="track-enqueue" data-enqueue="${i}" title="Thêm vào hàng đợi" aria-label="Thêm ${escapeHtml(track.title)} vào hàng đợi">${icon('queue', 'icon icon-small')}</button><button class="track-playlist" data-playlist-add="${i}" title="Thêm vào playlist" aria-label="Thêm ${escapeHtml(track.title)} vào playlist">${icon('plus', 'icon icon-small')}</button><button class="track-remove" data-remove="${i}" title="${playlist ? 'Xóa khỏi playlist' : 'Xóa khỏi thư viện'}" aria-label="${playlist ? 'Xóa khỏi playlist' : 'Xóa khỏi thư viện'}: ${escapeHtml(track.title)}">${icon('close', 'icon icon-small')}</button></div>`).join('');
  list.querySelectorAll('.track-row').forEach(row => {
    const playRow = () => {
      playbackContext = visibleTracks.map(({ track }) => track.id);
      play(Number(row.dataset.index));
    };
    row.addEventListener('click', event => { if (!event.target.closest('.track-remove,.track-enqueue,.track-playlist,.track-favorite')) playRow(); });
    row.addEventListener('keydown', event => {
      if (event.target !== row) return;
      if (event.altKey && playlist && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault();
        movePlaylistTrack(playlist.id, row.dataset.trackId, event.key === 'ArrowUp' ? -1 : 1);
      } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); playRow(); }
    });
    if (playlist) {
      row.addEventListener('dragstart', event => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', row.dataset.trackId);
        row.classList.add('is-dragging');
      });
      row.addEventListener('dragend', () => row.classList.remove('is-dragging'));
      row.addEventListener('dragover', event => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; row.classList.add('drop-target'); });
      row.addEventListener('dragleave', () => row.classList.remove('drop-target'));
      row.addEventListener('drop', event => {
        event.preventDefault();
        row.classList.remove('drop-target');
        const movingId = event.dataTransfer.getData('text/plain');
        const after = event.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2;
        reorderPlaylist(playlist.id, movingId, row.dataset.trackId, after);
      });
    }
  });
  list.querySelectorAll('.track-remove').forEach(button => button.addEventListener('click', event => {
    event.stopPropagation();
    if (playlist) removeFromPlaylist(playlist.id, tracks[Number(button.dataset.remove)].id);
    else removeTrack(Number(button.dataset.remove));
  }));
  list.querySelectorAll('.track-enqueue').forEach(button => button.addEventListener('click', event => {
    event.stopPropagation();
    addToQueue(Number(button.dataset.enqueue));
  }));
  list.querySelectorAll('.track-favorite').forEach(button => button.addEventListener('click', event => {
    event.stopPropagation();
    toggleTrackFavorite(Number(button.dataset.favoriteTrack));
  }));
  list.querySelectorAll('.track-playlist').forEach(button => button.addEventListener('click', event => {
    event.stopPropagation();
    document.querySelector('#queue-panel').hidden = true;
    renderPlaylistMenu(true, Number(button.dataset.playlistAdd));
  }));
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function normalizeSearch(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('vi').trim();
}

function clearSearch() {
  searchQuery = '';
  document.querySelector('#search').value = '';
  renderTracks();
}

function icon(name, className = 'icon') {
  return `<svg class="${className}" aria-hidden="true"><use href="#icon-${name}" /></svg>`;
}

function showToast(message) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.hidden = false;
  toast.classList.remove('toast-visible');
  requestAnimationFrame(() => toast.classList.add('toast-visible'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('toast-visible');
    setTimeout(() => { toast.hidden = true; }, 220);
  }, 2800);
}

function play(index, { fromQueue = false } = {}) {
  if (!tracks.length) { picker.click(); return; }
  current = (index + tracks.length) % tracks.length;
  const track = tracks[current];
  track.lastPlayedAt = Date.now();
  saveTrack(track).catch(error => console.warn('Không lưu được lịch sử phát:', error));
  if (!fromQueue && queueResumeTrackId) queueResumeTrackId = queue.length ? track.id : null;
  else if (queue.length && !fromQueue) queueResumeTrackId = track.id;
  try {
    localStorage.setItem('sonora-last-track', track.id);
    localStorage.setItem('sonora-last-position', '0');
  } catch {}
  audio.src = track.url;
  startPlayback(track);
  document.querySelector('#now-title').textContent = track.title;
  document.querySelector('#now-artist').textContent = track.artist;
  updatePlayerArtwork();
  updateFavoriteButton();
  renderTracks();
}

function setPlaybackButton(playing) {
  const button = document.querySelector('#play-toggle');
  button.innerHTML = icon(playing ? 'pause' : 'play', 'icon icon-small');
  button.title = playing ? 'Tạm dừng' : 'Phát';
  button.setAttribute('aria-label', button.title);
}

function startPlayback(track = tracks[current]) {
  if (!track) return;
  audio.play().then(() => {
    if (tracks[current] === track) setPlaybackButton(true);
  }).catch(error => {
    console.warn('Không phát được tệp âm thanh:', error);
    if (tracks[current] === track) {
      setPlaybackButton(false);
      showToast(`Không thể phát “${track.title}”. Hãy kiểm tra định dạng hoặc tệp nhạc.`);
    }
  });
}

function updatePlayerArtwork() {
  const artwork = document.querySelector('#player-art');
  const track = tracks[current];
  artwork.innerHTML = track?.artworkUrl
    ? `<img src="${track.artworkUrl}" alt="Ảnh bìa ${escapeHtml(track.album || track.title)}" />`
    : icon('music');
}

async function readTrackMetadata(file, track) {
  try {
    const metadata = await parseBlob(file);
    const common = metadata.common;
    track.title = common.title?.trim() || track.title;
    track.artist = common.artist?.trim() || track.artist;
    track.album = common.album?.trim() || '';
    const picture = common.picture?.find(item => item.data?.byteLength && item.data.byteLength <= 8 * 1024 * 1024);
    if (picture) {
      track.artwork = new Blob([picture.data], { type: picture.format || 'image/jpeg' });
      track.artworkUrl = URL.createObjectURL(track.artwork);
    }
    if (!track.duration && Number.isFinite(metadata.format.duration)) track.duration = metadata.format.duration;
    await saveTrack(track);
    if (tracks[current] === track) updatePlayerArtwork();
    renderTracks();
  } catch (error) {
    console.info(`Không đọc được metadata từ ${file.name}:`, error.message);
  }
}

function updateFavoriteButton() {
  const button = document.querySelector('#favorite-toggle');
  const isFavorite = current >= 0 && Boolean(tracks[current]?.favorite);
  button.innerHTML = icon('heart');
  button.classList.toggle('is-favorite', isFavorite);
  button.title = isFavorite ? 'Xóa khỏi yêu thích' : 'Thêm vào yêu thích';
  button.setAttribute('aria-label', button.title);
}

function setCollection(collection) {
  activeCollection = collection;
  document.querySelectorAll('.nav-item').forEach(item => item.classList.toggle('active', item.dataset.view === (collection === 'all' ? 'library' : collection)));
  renderTracks();
  document.querySelector('#track-list').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function createPlaylist(name) {
  const cleanName = name.trim();
  if (!cleanName) return;
  const playlist = {
    id: globalThis.crypto?.randomUUID?.() ?? `playlist-${Date.now()}`,
    name: cleanName,
    trackIds: [],
    createdAt: Date.now()
  };
  playlists.push(playlist);
  await savePlaylist(playlist);
  setCollection(`playlist:${playlist.id}`);
}

async function removePlaylist(id) {
  const index = playlists.findIndex(playlist => playlist.id === id);
  if (index < 0) return;
  playlists.splice(index, 1);
  await deleteSavedPlaylist(id);
  if (activeCollection === `playlist:${id}`) activeCollection = 'all';
  renderTracks();
}

async function addToPlaylist(playlistId, trackIndex = menuTrackIndex >= 0 ? menuTrackIndex : current) {
  const playlist = playlists.find(item => item.id === playlistId);
  const track = tracks[trackIndex];
  if (!playlist || !track || playlist.trackIds.includes(track.id)) return;
  playlist.trackIds.push(track.id);
  await savePlaylist(playlist);
  renderTracks();
  renderPlaylistMenu(true, trackIndex);
}

async function removeFromPlaylist(playlistId, trackId) {
  const playlist = playlists.find(item => item.id === playlistId);
  if (!playlist) return;
  playlist.trackIds = playlist.trackIds.filter(id => id !== trackId);
  await savePlaylist(playlist);
  renderTracks();
}

async function movePlaylistTrack(playlistId, trackId, offset) {
  const playlist = playlists.find(item => item.id === playlistId);
  if (!playlist) return;
  const from = playlist.trackIds.indexOf(trackId);
  const to = Math.max(0, Math.min(playlist.trackIds.length - 1, from + offset));
  if (from < 0 || from === to) return;
  playlist.trackIds.splice(to, 0, playlist.trackIds.splice(from, 1)[0]);
  await savePlaylist(playlist);
  renderTracks();
  document.querySelector(`[data-track-id="${CSS.escape(trackId)}"]`)?.focus();
}

async function reorderPlaylist(playlistId, movingId, targetId, after) {
  if (!movingId || movingId === targetId) return;
  const playlist = playlists.find(item => item.id === playlistId);
  if (!playlist) return;
  const from = playlist.trackIds.indexOf(movingId);
  const target = playlist.trackIds.indexOf(targetId);
  if (from < 0 || target < 0) return;
  playlist.trackIds.splice(from, 1);
  const targetAfterRemoval = playlist.trackIds.indexOf(targetId);
  playlist.trackIds.splice(targetAfterRemoval + (after ? 1 : 0), 0, movingId);
  await savePlaylist(playlist);
  renderTracks();
}

function renderPlaylistMenu(open = false, trackIndex = current) {
  const menu = document.querySelector('#playlist-menu');
  const options = document.querySelector('#playlist-options');
  if (open) menuTrackIndex = trackIndex;
  const selectedTrack = tracks[menuTrackIndex];
  document.querySelector('#playlist-menu-title').textContent = selectedTrack ? `Thêm “${selectedTrack.title}” vào playlist` : 'Thêm vào playlist';
  if (!selectedTrack) {
    options.innerHTML = '<p class="playlist-menu-hint">Chọn một bài hát trong thư viện để thêm vào playlist.</p>';
  } else if (!playlists.length) {
    options.innerHTML = '<p class="playlist-menu-hint">Tạo playlist đầu tiên để lưu bài hát này.</p>';
  } else {
    options.innerHTML = playlists.map(playlist => {
      const added = playlist.trackIds.includes(selectedTrack.id);
      return `<button class="playlist-option" data-add-to-playlist="${escapeHtml(playlist.id)}" ${added ? 'disabled' : ''}><span>${escapeHtml(playlist.name)}</span><span>${added ? 'Đã thêm' : icon('plus', 'icon icon-small')}</span></button>`;
    }).join('');
    options.querySelectorAll('[data-add-to-playlist]').forEach(button => button.addEventListener('click', () => addToPlaylist(button.dataset.addToPlaylist, menuTrackIndex)));
  }
  menu.hidden = !open;
}

function openPlaylistDialog() {
  document.querySelector('#playlist-name').value = '';
  document.querySelector('#playlist-dialog').showModal();
  document.querySelector('#playlist-name').focus();
}

function toggleFavorite() {
  if (current < 0) return;
  tracks[current].favorite = !tracks[current].favorite;
  saveTrack(tracks[current]).catch(error => console.error('Không lưu được trạng thái yêu thích:', error));
  updateFavoriteButton();
  renderTracks();
}

function toggleTrackFavorite(index) {
  const track = tracks[index];
  if (!track) return;
  track.favorite = !track.favorite;
  saveTrack(track).catch(error => console.error('Không lưu được trạng thái yêu thích:', error));
  if (index === current) updateFavoriteButton();
  renderTracks();
}

function nextTrack({ ended = false } = {}) {
  if (current < 0) return;
  while (queue.length) {
    const queuedTrackId = queue.shift();
    const queuedIndex = tracks.findIndex(track => track.id === queuedTrackId);
    if (queuedIndex >= 0) {
      renderQueue();
      play(queuedIndex, { fromQueue: true });
      return;
    }
  }
  let referenceId = tracks[current]?.id;
  const contextTracks = playbackContext?.map(id => tracks.findIndex(track => track.id === id)).filter(index => index >= 0) ?? null;
  if (queueResumeTrackId) {
    referenceId = queueResumeTrackId;
    queueResumeTrackId = null;
  }
  if (contextTracks?.length) {
    const position = contextTracks.findIndex(index => tracks[index].id === referenceId);
    if (shuffle && contextTracks.length > 1) {
      const options = contextTracks.filter(index => tracks[index].id !== referenceId);
      play(options[Math.floor(Math.random() * options.length)]);
      return;
    }
    if (ended && position === contextTracks.length - 1) {
      if (repeatMode === 'all') { play(contextTracks[0]); return; }
      setPlaybackButton(false);
      try { localStorage.setItem('sonora-last-position', '0'); } catch {}
      return;
    }
    play(contextTracks[(position + 1 + contextTracks.length) % contextTracks.length]);
    return;
  }
  if (shuffle && tracks.length > 1) {
    const referenceIndex = tracks.findIndex(track => track.id === referenceId);
    const options = tracks.map((_, index) => index).filter(index => index !== referenceIndex);
    play(options[Math.floor(Math.random() * options.length)]);
    return;
  }
  const referenceIndex = tracks.findIndex(track => track.id === referenceId);
  const nextIndex = referenceIndex >= 0 ? referenceIndex + 1 : current + 1;
  if (ended && nextIndex >= tracks.length) {
    if (repeatMode === 'all') { play(0); return; }
    setPlaybackButton(false);
    try { localStorage.setItem('sonora-last-position', '0'); } catch {}
    return;
  }
  play(nextIndex);
}

function previousTrack() {
  if (current < 0) return;
  const contextTracks = playbackContext?.map(id => tracks.findIndex(track => track.id === id)).filter(index => index >= 0) ?? null;
  if (contextTracks?.length) {
    const position = contextTracks.findIndex(index => index === current);
    if (position < 0 && queueResumeTrackId) {
      const resumeIndex = tracks.findIndex(track => track.id === queueResumeTrackId);
      if (resumeIndex >= 0) { play(resumeIndex); return; }
    }
    play(contextTracks[position > 0 ? position - 1 : contextTracks.length - 1]);
    return;
  }
  play(current - 1);
}

function addToQueue(trackIndex) {
  const track = tracks[trackIndex];
  if (!track) return;
  if (!queue.length) queueResumeTrackId = current >= 0 ? tracks[current].id : null;
  queue.push(track.id);
  renderQueue();
}

function renderQueue() {
  const panel = document.querySelector('#queue-panel');
  const items = document.querySelector('#queue-items');
  try { localStorage.setItem('sonora-queue', JSON.stringify(queue)); } catch {}
  document.querySelector('#queue-count').textContent = queue.length;
  if (!queue.length) {
    items.innerHTML = '<p class="playlist-menu-hint">Hàng đợi đang trống. Dùng biểu tượng hàng đợi cạnh mỗi bài hát để thêm nhạc.</p>';
    return;
  }
  items.innerHTML = queue.map((trackId, index) => {
    const track = tracks.find(item => item.id === trackId);
    return track ? `<div class="queue-item"><button class="queue-play" data-play-queued="${index}" aria-label="Phát ${escapeHtml(track.title)}"><span class="queue-art">${track.artworkUrl ? `<img src="${track.artworkUrl}" alt="" />` : icon('music', 'icon icon-small')}</span><span><b>${escapeHtml(track.title)}</b><small>${escapeHtml(track.artist)}</small></span></button><button class="queue-remove" data-remove-queued="${index}" title="Bỏ khỏi hàng đợi" aria-label="Bỏ ${escapeHtml(track.title)} khỏi hàng đợi">${icon('close', 'icon icon-small')}</button></div>` : '';
  }).join('');
  items.querySelectorAll('[data-play-queued]').forEach(button => button.addEventListener('click', () => {
    const index = Number(button.dataset.playQueued);
    const [trackId] = queue.splice(index, 1);
    const trackIndex = tracks.findIndex(track => track.id === trackId);
    renderQueue();
    if (trackIndex >= 0) play(trackIndex, { fromQueue: true });
  }));
  items.querySelectorAll('[data-remove-queued]').forEach(button => button.addEventListener('click', () => {
    queue.splice(Number(button.dataset.removeQueued), 1);
    if (!queue.length) queueResumeTrackId = null;
    renderQueue();
  }));
}

async function importFiles(files) {
  let firstNewTrack = -1;
  let addedCount = 0;
  let duplicateCount = 0;
  let unsupportedCount = 0;
  for (const file of files) {
    if (!file.type.startsWith('audio/') && !/\.(mp3|m4a|wav|flac|aac|ogg)$/i.test(file.name)) { unsupportedCount += 1; continue; }
    const id = `${file.name}:${file.size}:${file.lastModified}`;
    if (tracks.some(track => track.id === id)) { duplicateCount += 1; continue; }
    const track = {
      id,
      title: file.name.replace(/\.[^.]+$/, ''),
      artist: 'Tệp nhạc trên thiết bị',
      album: '',
      blob: file,
      url: URL.createObjectURL(file),
      artwork: null,
      artworkUrl: null,
      duration: 0,
      favorite: false,
      addedAt: Date.now()
    };
    tracks.push(track);
    addedCount += 1;
    if (firstNewTrack < 0) firstNewTrack = tracks.length - 1;
    try { await saveTrack(track); }
    catch (error) { console.error('Không lưu được tệp vào thư viện:', error); }
    readTrackMetadata(file, track);

    const probe = new Audio();
    probe.src = track.url;
    probe.addEventListener('loadedmetadata', () => {
      track.duration = probe.duration;
      saveTrack(track).catch(error => console.error('Không lưu được thời lượng bài hát:', error));
      renderTracks();
    }, { once: true });
  }
  if (tracks.length && current < 0 && firstNewTrack >= 0) play(firstNewTrack);
  renderTracks();
  if (addedCount) {
    const summary = [`Đã thêm ${addedCount} ${addedCount === 1 ? 'bài hát' : 'bài hát'}`];
    if (duplicateCount) summary.push(`${duplicateCount} tệp trùng đã bỏ qua`);
    if (unsupportedCount) summary.push(`${unsupportedCount} tệp không hỗ trợ đã bỏ qua`);
    showToast(summary.join(' · '));
  } else if (duplicateCount || unsupportedCount) {
    const summary = [];
    if (duplicateCount) summary.push(`${duplicateCount} tệp đã có trong thư viện`);
    if (unsupportedCount) summary.push(`${unsupportedCount} tệp không hỗ trợ`);
    showToast(summary.join(' · '));
  }
}

async function removeTrack(index) {
  const [track] = tracks.splice(index, 1);
  if (!track) return;
  playbackContext = playbackContext?.filter(id => id !== track.id) ?? null;
  if (queueResumeTrackId === track.id) queueResumeTrackId = null;
  for (let queuedIndex = queue.length - 1; queuedIndex >= 0; queuedIndex -= 1) {
    if (queue[queuedIndex] === track.id) queue.splice(queuedIndex, 1);
  }
  renderQueue();
  URL.revokeObjectURL(track.url);
  if (track.artworkUrl) URL.revokeObjectURL(track.artworkUrl);
  deleteSavedTrack(track.id).catch(error => console.error('Không xóa được bài hát khỏi thư viện:', error));
  for (const playlist of playlists) {
    const originalCount = playlist.trackIds.length;
    playlist.trackIds = playlist.trackIds.filter(id => id !== track.id);
    if (playlist.trackIds.length !== originalCount) savePlaylist(playlist).catch(error => console.error('Không cập nhật được playlist:', error));
  }
  if (current === index) {
    audio.pause();
    audio.removeAttribute('src');
    current = -1;
    try { localStorage.removeItem('sonora-last-track'); localStorage.removeItem('sonora-last-position'); } catch {}
    document.querySelector('#now-title').textContent = 'Chưa phát nhạc';
    document.querySelector('#now-artist').textContent = 'Thêm tệp nhạc của bạn';
    updatePlayerArtwork();
    updateFavoriteButton();
    setPlaybackButton(false);
    document.querySelector('#elapsed').textContent = '0:00';
    document.querySelector('#duration').textContent = '0:00';
    document.querySelector('#seek').value = 0;
    updateSeekProgress();
  } else if (current > index) current -= 1;
  renderTracks();
}

document.querySelectorAll('#import-button,#open-files').forEach(button => button.addEventListener('click', () => picker.click()));
document.querySelector('#create-playlist').addEventListener('click', openPlaylistDialog);
document.querySelector('#menu-create-playlist').addEventListener('click', () => {
  document.querySelector('#playlist-menu').hidden = true;
  openPlaylistDialog();
});
document.querySelector('#cancel-playlist').addEventListener('click', () => document.querySelector('#playlist-dialog').close());
document.querySelector('#playlist-form').addEventListener('submit', async event => {
  event.preventDefault();
  try {
    await createPlaylist(document.querySelector('#playlist-name').value);
    document.querySelector('#playlist-dialog').close();
    document.querySelector('#playlist-menu').hidden = true;
  } catch (error) {
    console.error('Không tạo được playlist:', error);
  }
});
document.querySelector('#playlist-menu-toggle').addEventListener('click', () => {
  const menu = document.querySelector('#playlist-menu');
  renderPlaylistMenu(menu.hidden);
});
document.querySelector('#queue-toggle').addEventListener('click', () => {
  const panel = document.querySelector('#queue-panel');
  document.querySelector('#playlist-menu').hidden = true;
  if (panel.hidden) { renderQueue(); panel.hidden = false; }
  else panel.hidden = true;
});
document.querySelector('#clear-queue').addEventListener('click', () => {
  queue.length = 0;
  queueResumeTrackId = null;
  renderQueue();
});
document.querySelector('#open-library').addEventListener('click', () => setCollection('all'));
document.querySelector('#sort-tracks').addEventListener('change', event => {
  sortMode = event.currentTarget.value;
  try { localStorage.setItem('sonora-track-sort', sortMode); } catch {}
  renderTracks();
});
document.addEventListener('click', event => {
  if (!event.target.closest('.player-right')) {
    document.querySelector('#playlist-menu').hidden = true;
    document.querySelector('#queue-panel').hidden = true;
  }
});
picker.addEventListener('change', async () => {
  await importFiles([...picker.files]);
  picker.value = '';
});

document.querySelector('#play-toggle').addEventListener('click', () => {
  if (current < 0) return picker.click();
  if (audio.paused) startPlayback();
  else { audio.pause(); setPlaybackButton(false); }
});
document.querySelector('#previous').addEventListener('click', previousTrack);
document.querySelector('#next').addEventListener('click', nextTrack);
document.querySelector('#shuffle-toggle').addEventListener('click', event => {
  shuffle = !shuffle;
  try { localStorage.setItem('sonora-shuffle', String(shuffle)); } catch {}
  event.currentTarget.classList.toggle('is-active', shuffle);
  event.currentTarget.title = shuffle ? 'Tắt phát ngẫu nhiên' : 'Phát ngẫu nhiên';
  event.currentTarget.setAttribute('aria-label', shuffle ? 'Tắt phát ngẫu nhiên' : 'Bật phát ngẫu nhiên');
});
document.querySelector('#favorite-toggle').addEventListener('click', toggleFavorite);
document.querySelector('#repeat').addEventListener('click', () => {
  repeatMode = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
  try { localStorage.setItem('sonora-repeat', repeatMode); } catch {}
  updateRepeatButton();
});
const volumeControl = document.querySelector('#volume');
try {
  const savedVolume = Number(localStorage.getItem('sonora-volume'));
  if (localStorage.getItem('sonora-volume') !== null && Number.isFinite(savedVolume)) volumeControl.value = String(Math.max(0, Math.min(100, savedVolume)));
  const savedLastVolume = Number(localStorage.getItem('sonora-last-volume'));
  if (savedLastVolume > 0 && Number.isFinite(savedLastVolume)) lastNonZeroVolume = Math.min(100, savedLastVolume);
} catch {}
document.querySelector('#shuffle-toggle').classList.toggle('is-active', shuffle);
document.querySelector('#shuffle-toggle').title = shuffle ? 'Tắt phát ngẫu nhiên' : 'Phát ngẫu nhiên';
document.querySelector('#shuffle-toggle').setAttribute('aria-label', shuffle ? 'Tắt phát ngẫu nhiên' : 'Bật phát ngẫu nhiên');
updateRepeatButton();
volumeControl.addEventListener('input', event => {
  audio.volume = Number(event.target.value) / 100;
  if (audio.volume > 0) audio.muted = false;
  try {
    localStorage.setItem('sonora-volume', event.target.value);
    localStorage.setItem('sonora-muted', String(audio.muted));
    if (audio.volume > 0) {
      lastNonZeroVolume = Number(event.target.value);
      localStorage.setItem('sonora-last-volume', event.target.value);
    }
  } catch {}
  updateMuteButton();
});
audio.volume = Number(volumeControl.value) / 100;
try { audio.muted = localStorage.getItem('sonora-muted') === 'true'; } catch {}
updateMuteButton();
document.querySelector('#mute-toggle').addEventListener('click', () => {
  if (audio.muted || audio.volume === 0) {
    audio.muted = false;
    if (audio.volume === 0) {
      volumeControl.value = String(lastNonZeroVolume);
      audio.volume = lastNonZeroVolume / 100;
    }
  } else audio.muted = true;
  try { localStorage.setItem('sonora-muted', String(audio.muted)); } catch {}
  updateMuteButton();
});
document.querySelector('#seek').addEventListener('input', event => {
  if (audio.duration) audio.currentTime = audio.duration * Number(event.target.value) / 100;
  updateSeekProgress();
  savePlaybackPosition();
});
audio.addEventListener('timeupdate', () => {
  document.querySelector('#elapsed').textContent = time(audio.currentTime);
  document.querySelector('#seek').value = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0;
  updateSeekProgress();
  if (Date.now() - lastPositionWrite > 2500) { lastPositionWrite = Date.now(); savePlaybackPosition(); }
});
audio.addEventListener('pause', savePlaybackPosition);
window.addEventListener('pagehide', savePlaybackPosition);
audio.addEventListener('loadedmetadata', () => { document.querySelector('#duration').textContent = time(audio.duration); updateSeekProgress(); });
audio.addEventListener('ended', () => {
  if (repeatMode === 'one' || current < 0) return;
  nextTrack({ ended: true });
});
document.querySelector('#search').addEventListener('input', event => {
  searchQuery = normalizeSearch(event.target.value);
  renderTracks();
});
document.querySelectorAll('.nav-item').forEach(item => item.addEventListener('click', () => {
  if (item.dataset.view === 'library' || item.dataset.view === 'favorites') setCollection(item.dataset.view === 'library' ? 'all' : 'favorites');
  else {
    if (item.dataset.view === 'home') {
      activeCollection = 'all';
      renderTracks();
    }
    document.querySelectorAll('.nav-item').forEach(nav => nav.classList.toggle('active', nav === item));
  }
  if (item.dataset.view === 'search') document.querySelector('#search').focus();
  if (item.dataset.view === 'library') document.querySelector('#track-list').scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (item.dataset.view === 'home') document.querySelector('.welcome-row').scrollIntoView({ behavior: 'smooth' });
}));
document.querySelectorAll('.mood-card').forEach(card => card.addEventListener('click', () => { document.querySelector('.hero-tag').innerHTML = '<span class="pulse"></span> TUYỂN TẬP DÀNH CHO BẠN'; document.querySelector('.hero h2').innerHTML = `${card.querySelector('b').textContent}<br /><em>theo nhịp riêng.</em>`; }));
document.querySelector('#play-featured').addEventListener('click', () => tracks.length ? play(0) : picker.click());
document.querySelector('#search').addEventListener('keydown', event => { if (event.key === 'Escape') { event.currentTarget.value = ''; event.currentTarget.dispatchEvent(new Event('input')); } });
window.addEventListener('keydown', event => {
  const target = event.target;
  const interactiveTarget = target instanceof HTMLElement && (target.isContentEditable || target.closest('button,a,[role="button"],input,textarea,select,[contenteditable="true"]'));
  if (interactiveTarget || document.querySelector('#playlist-dialog').open || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.code === 'Space') {
    event.preventDefault();
    document.querySelector('#play-toggle').click();
  } else if (event.key.toLowerCase() === 'n') nextTrack();
  else if (event.key.toLowerCase() === 'p') previousTrack();
  else if (event.key.toLowerCase() === 'm') document.querySelector('#mute-toggle').click();
  else if (event.key === 'ArrowRight' && current >= 0 && audio.duration) audio.currentTime = Math.min(audio.duration, audio.currentTime + 5);
  else if (event.key === 'ArrowLeft' && current >= 0 && audio.duration) audio.currentTime = Math.max(0, audio.currentTime - 5);
});
updateWelcomeMessage();
renderTracks();
restoreLibrary();
invoke('app_version').then(version => {
  document.querySelector('#build-version').textContent = `BUILD ${version}`;
}).catch(error => console.warn('Không đọc được phiên bản từ Rust:', error));
listen('sonora-menu-action', event => {
  switch (event.payload) {
    case 'import-music': picker.click(); break;
    case 'new-playlist': openPlaylistDialog(); break;
    case 'focus-search': document.querySelector('#search').focus(); break;
    case 'previous-track': previousTrack(); break;
    case 'toggle-playback': document.querySelector('#play-toggle').click(); break;
    case 'next-track': nextTrack(); break;
    case 'toggle-shuffle': document.querySelector('#shuffle-toggle').click(); break;
    case 'cycle-repeat': document.querySelector('#repeat').click(); break;
    case 'toggle-mute': document.querySelector('#mute-toggle').click(); break;
  }
}).catch(error => console.warn('Không đăng ký được lệnh menu Sonora:', error));
