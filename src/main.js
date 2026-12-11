import './style.css';

const audio = document.querySelector('#audio');
const picker = document.querySelector('#file-picker');
const tracks = [];
let current = -1;
let repeat = false;
let shuffle = false;
let activeCollection = 'all';
let databasePromise;

const time = (seconds) => {
  if (!Number.isFinite(seconds)) return '0:00';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
};

function updateSeekProgress() {
  const seek = document.querySelector('#seek');
  const progress = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0;
  seek.style.setProperty('--progress', `${progress}%`);
}

function database() {
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('sonora-library', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('tracks', { keyPath: 'id' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return databasePromise;
}

async function saveTrack(track) {
  const db = await database();
  const { url, ...record } = track;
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

async function restoreLibrary() {
  try {
    const db = await database();
    const records = await new Promise((resolve, reject) => {
      const request = db.transaction('tracks').objectStore('tracks').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    records.sort((a, b) => a.addedAt - b.addedAt);
    for (const record of records) tracks.push({ ...record, url: URL.createObjectURL(record.blob) });
    renderTracks();
  } catch (error) {
    console.error('Không thể khôi phục thư viện Sonora:', error);
  }
}

function renderTracks() {
  const list = document.querySelector('#track-list');
  const visibleTracks = tracks.map((track, index) => ({ track, index }))
    .filter(({ track }) => activeCollection !== 'favorites' || track.favorite);
  document.querySelector('#favorites-count').textContent = tracks.filter(track => track.favorite).length;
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
  list.innerHTML = visibleTracks.map(({ track, index: i }) => `<div class="track-row" data-index="${i}" role="button" tabindex="0"><span class="track-number">${i === current ? icon('music', 'icon icon-small') : String(i + 1).padStart(2, '0')}</span><span class="track-thumb">${icon('music')}</span><span class="track-info"><b>${escapeHtml(track.title)}</b><small>${escapeHtml(track.artist)}</small></span><span class="track-album">Trên máy Mac</span><span class="track-duration">${time(track.duration)}</span><button class="track-remove" data-remove="${i}" title="Xóa khỏi thư viện" aria-label="Xóa ${escapeHtml(track.title)}">${icon('close', 'icon icon-small')}</button></div>`).join('');
  list.querySelectorAll('.track-row').forEach(row => {
    const playRow = () => play(Number(row.dataset.index));
    row.addEventListener('click', event => { if (!event.target.closest('.track-remove')) playRow(); });
    row.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); playRow(); } });
  });
  list.querySelectorAll('.track-remove').forEach(button => button.addEventListener('click', event => {
    event.stopPropagation();
    removeTrack(Number(button.dataset.remove));
  }));
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function icon(name, className = 'icon') {
  return `<svg class="${className}" aria-hidden="true"><use href="#icon-${name}" /></svg>`;
}

function play(index) {
  if (!tracks.length) { picker.click(); return; }
  current = (index + tracks.length) % tracks.length;
  const track = tracks[current];
  audio.src = track.url;
  audio.play().catch(error => console.warn('Không phát được tệp âm thanh:', error));
  document.querySelector('#now-title').textContent = track.title;
  document.querySelector('#now-artist').textContent = track.artist;
  document.querySelector('#player-art').innerHTML = icon('music');
  updateFavoriteButton();
  document.querySelector('#play-toggle').innerHTML = icon('pause', 'icon icon-small');
  document.querySelector('#play-toggle').title = 'Tạm dừng';
  renderTracks();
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

function toggleFavorite() {
  if (current < 0) return;
  tracks[current].favorite = !tracks[current].favorite;
  saveTrack(tracks[current]).catch(error => console.error('Không lưu được trạng thái yêu thích:', error));
  updateFavoriteButton();
  renderTracks();
}

function nextTrack() {
  if (current < 0) return;
  if (shuffle && tracks.length > 1) {
    const options = tracks.map((_, index) => index).filter(index => index !== current);
    play(options[Math.floor(Math.random() * options.length)]);
    return;
  }
  play(current + 1);
}

async function importFiles(files) {
  let firstNewTrack = -1;
  for (const file of files) {
    if (!file.type.startsWith('audio/') && !/\.(mp3|m4a|wav|flac|aac|ogg)$/i.test(file.name)) continue;
    const id = `${file.name}:${file.size}:${file.lastModified}`;
    if (tracks.some(track => track.id === id)) continue;
    const track = {
      id,
      title: file.name.replace(/\.[^.]+$/, ''),
      artist: 'Tệp nhạc trên thiết bị',
      blob: file,
      url: URL.createObjectURL(file),
      duration: 0,
      favorite: false,
      addedAt: Date.now()
    };
    tracks.push(track);
    if (firstNewTrack < 0) firstNewTrack = tracks.length - 1;
    try { await saveTrack(track); }
    catch (error) { console.error('Không lưu được tệp vào thư viện:', error); }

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
}

async function removeTrack(index) {
  const [track] = tracks.splice(index, 1);
  if (!track) return;
  URL.revokeObjectURL(track.url);
  deleteSavedTrack(track.id).catch(error => console.error('Không xóa được bài hát khỏi thư viện:', error));
  if (current === index) {
    audio.pause();
    audio.removeAttribute('src');
    current = -1;
    document.querySelector('#now-title').textContent = 'Chưa phát nhạc';
    document.querySelector('#now-artist').textContent = 'Thêm tệp nhạc của bạn';
    updateFavoriteButton();
    document.querySelector('#play-toggle').innerHTML = icon('play', 'icon icon-small');
    document.querySelector('#elapsed').textContent = '0:00';
    document.querySelector('#duration').textContent = '0:00';
    document.querySelector('#seek').value = 0;
    updateSeekProgress();
  } else if (current > index) current -= 1;
  renderTracks();
}

document.querySelectorAll('#add-music,#import-button,#open-files').forEach(button => button.addEventListener('click', () => picker.click()));
picker.addEventListener('change', async () => {
  await importFiles([...picker.files]);
  picker.value = '';
});

document.querySelector('#play-toggle').addEventListener('click', () => {
  if (current < 0) return picker.click();
  if (audio.paused) { audio.play(); document.querySelector('#play-toggle').innerHTML = icon('pause', 'icon icon-small'); }
  else { audio.pause(); document.querySelector('#play-toggle').innerHTML = icon('play', 'icon icon-small'); }
});
document.querySelector('#previous').addEventListener('click', () => current >= 0 && play(current - 1));
document.querySelector('#next').addEventListener('click', nextTrack);
document.querySelector('#shuffle-toggle').addEventListener('click', event => {
  shuffle = !shuffle;
  event.currentTarget.classList.toggle('is-active', shuffle);
  event.currentTarget.title = shuffle ? 'Tắt phát ngẫu nhiên' : 'Phát ngẫu nhiên';
  event.currentTarget.setAttribute('aria-label', shuffle ? 'Tắt phát ngẫu nhiên' : 'Bật phát ngẫu nhiên');
});
document.querySelector('#favorite-toggle').addEventListener('click', toggleFavorite);
document.querySelector('#repeat').addEventListener('click', (event) => { repeat = !repeat; event.currentTarget.style.color = repeat ? '#c7e58b' : ''; audio.loop = repeat; });
document.querySelector('#volume').addEventListener('input', event => { audio.volume = Number(event.target.value) / 100; });
audio.volume = Number(document.querySelector('#volume').value) / 100;
document.querySelector('#seek').addEventListener('input', event => { if (audio.duration) audio.currentTime = audio.duration * Number(event.target.value) / 100; updateSeekProgress(); });
audio.addEventListener('timeupdate', () => { document.querySelector('#elapsed').textContent = time(audio.currentTime); document.querySelector('#seek').value = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0; updateSeekProgress(); });
audio.addEventListener('loadedmetadata', () => { document.querySelector('#duration').textContent = time(audio.duration); updateSeekProgress(); });
audio.addEventListener('ended', () => {
  if (repeat || current < 0) return;
  if (shuffle || current < tracks.length - 1) nextTrack();
  else document.querySelector('#play-toggle').innerHTML = icon('play', 'icon icon-small');
});
document.querySelector('#search').addEventListener('input', event => {
  const query = event.target.value.trim().toLocaleLowerCase('vi');
  document.querySelectorAll('.track-row').forEach(row => { row.hidden = !row.textContent.toLocaleLowerCase('vi').includes(query); });
});
document.querySelectorAll('.nav-item').forEach(item => item.addEventListener('click', () => {
  if (item.dataset.view === 'library' || item.dataset.view === 'favorites') setCollection(item.dataset.view === 'library' ? 'all' : 'favorites');
  else {
    document.querySelectorAll('.nav-item').forEach(nav => nav.classList.toggle('active', nav === item));
  }
  if (item.dataset.view === 'search') document.querySelector('#search').focus();
  if (item.dataset.view === 'library') document.querySelector('#track-list').scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (item.dataset.view === 'home') document.querySelector('.welcome-row').scrollIntoView({ behavior: 'smooth' });
}));
document.querySelectorAll('.mood-card').forEach(card => card.addEventListener('click', () => { document.querySelector('.hero-tag').innerHTML = '<span class="pulse"></span> TUYỂN TẬP DÀNH CHO BẠN'; document.querySelector('.hero h2').innerHTML = `${card.querySelector('b').textContent}<br /><em>theo nhịp riêng.</em>`; }));
document.querySelector('#play-featured').addEventListener('click', () => tracks.length ? play(0) : picker.click());
document.querySelector('#search').addEventListener('keydown', event => { if (event.key === 'Escape') { event.currentTarget.value = ''; event.currentTarget.dispatchEvent(new Event('input')); } });
window.addEventListener('keydown', event => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); document.querySelector('#search').focus(); } });
renderTracks();
restoreLibrary();
