import './style.css';

const audio = document.querySelector('#audio');
const picker = document.querySelector('#file-picker');
const tracks = [];
let current = -1;
let repeat = false;

const time = (seconds) => {
  if (!Number.isFinite(seconds)) return '0:00';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
};

function renderTracks() {
  const list = document.querySelector('#track-list');
  if (!tracks.length) {
    list.innerHTML = '<div class="empty-state"><div class="empty-note">♫</div><div><b>Thư viện đang chờ giai điệu đầu tiên</b><p>Chọn một tệp MP3, M4A, WAV hoặc FLAC từ máy để bắt đầu.</p></div><button id="empty-import" class="mini-import">Chọn nhạc <span>＋</span></button></div>';
    document.querySelector('#empty-import').onclick = () => picker.click();
    return;
  }
  list.innerHTML = tracks.map((track, i) => `<button class="track-row" data-index="${i}"><span class="track-number">${i === current ? '♫' : String(i + 1).padStart(2, '0')}</span><span class="track-thumb">${['✳', '◉', '☼', '♫'][i % 4]}</span><span class="track-info"><b>${escapeHtml(track.title)}</b><small>${escapeHtml(track.artist)}</small></span><span class="track-album">On this Mac</span><span class="track-duration">${time(track.duration)}</span></button>`).join('');
  list.querySelectorAll('.track-row').forEach(row => row.addEventListener('click', () => play(Number(row.dataset.index))));
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function play(index) {
  if (!tracks.length) { picker.click(); return; }
  current = (index + tracks.length) % tracks.length;
  const track = tracks[current];
  audio.src = track.url;
  audio.play().catch(() => {});
  document.querySelector('#now-title').textContent = track.title;
  document.querySelector('#now-artist').textContent = track.artist;
  document.querySelector('#player-art').textContent = ['✳', '◉', '☼', '♫'][current % 4];
  document.querySelector('#play-toggle').textContent = 'Ⅱ';
  document.querySelector('#play-toggle').title = 'Tạm dừng';
  renderTracks();
}

document.querySelectorAll('#add-music,#import-button,#open-files,#empty-import').forEach(button => button?.addEventListener('click', () => picker.click()));
picker.addEventListener('change', () => {
  for (const file of picker.files) {
    const url = URL.createObjectURL(file);
    const title = file.name.replace(/\.[^.]+$/, '');
    const track = { title, artist: 'Tệp nhạc trên thiết bị', url, duration: 0 };
    tracks.push(track);
    const probe = new Audio();
    probe.src = url;
    probe.addEventListener('loadedmetadata', () => { track.duration = probe.duration; renderTracks(); }, { once: true });
  }
  if (tracks.length && current < 0) play(0);
  renderTracks();
  picker.value = '';
});

document.querySelector('#play-toggle').addEventListener('click', () => {
  if (current < 0) return picker.click();
  if (audio.paused) { audio.play(); document.querySelector('#play-toggle').textContent = 'Ⅱ'; }
  else { audio.pause(); document.querySelector('#play-toggle').textContent = '▶'; }
});
document.querySelector('#previous').addEventListener('click', () => current >= 0 && play(current - 1));
document.querySelector('#next').addEventListener('click', () => current >= 0 && play(current + 1));
document.querySelector('#repeat').addEventListener('click', (event) => { repeat = !repeat; event.currentTarget.style.color = repeat ? '#c7e58b' : ''; audio.loop = repeat; });
document.querySelector('#volume').addEventListener('input', event => { audio.volume = Number(event.target.value) / 100; });
document.querySelector('#seek').addEventListener('input', event => { if (audio.duration) audio.currentTime = audio.duration * Number(event.target.value) / 100; });
audio.addEventListener('timeupdate', () => { document.querySelector('#elapsed').textContent = time(audio.currentTime); document.querySelector('#seek').value = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0; });
audio.addEventListener('loadedmetadata', () => { document.querySelector('#duration').textContent = time(audio.duration); });
audio.addEventListener('ended', () => { if (!repeat && current >= 0 && current < tracks.length - 1) play(current + 1); else if (!repeat && current === tracks.length - 1) document.querySelector('#play-toggle').textContent = '▶'; });
document.querySelector('#search').addEventListener('input', event => {
  const query = event.target.value.trim().toLocaleLowerCase('vi');
  document.querySelectorAll('.track-row').forEach(row => { row.hidden = !row.textContent.toLocaleLowerCase('vi').includes(query); });
});
document.querySelectorAll('.nav-item').forEach(item => item.addEventListener('click', () => {
  document.querySelectorAll('.nav-item').forEach(nav => nav.classList.remove('active'));
  item.classList.add('active');
  if (item.dataset.view === 'search') document.querySelector('#search').focus();
  if (item.dataset.view === 'library') document.querySelector('#track-list').scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (item.dataset.view === 'home') document.querySelector('.welcome-row').scrollIntoView({ behavior: 'smooth' });
}));
document.querySelectorAll('.mood-card').forEach(card => card.addEventListener('click', () => { document.querySelector('.hero-tag').innerHTML = '<span class="pulse"></span> TUYỂN TẬP DÀNH CHO BẠN'; document.querySelector('.hero h2').innerHTML = `${card.querySelector('b').textContent}<br /><em>theo nhịp riêng.</em>`; }));
document.querySelector('#play-featured').addEventListener('click', () => tracks.length ? play(0) : picker.click());
document.querySelector('#search').addEventListener('keydown', event => { if (event.key === 'Escape') { event.currentTarget.value = ''; event.currentTarget.dispatchEvent(new Event('input')); } });
window.addEventListener('keydown', event => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); document.querySelector('#search').focus(); } });
renderTracks();
