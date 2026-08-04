// ==========================================
// 1. DOM Element References & State
// ==========================================
const canvas = document.getElementById('visualizerCanvas');
const ctx = canvas ? canvas.getContext('2d') : null;
const threeContainer = document.getElementById('threeContainer');
const fileInput = document.getElementById('audioFile');
const audioPlayer = document.getElementById('audioPlayer');
const controlCard = document.getElementById('controlCard');
const playlistUI = document.getElementById('playlist');
const dropOverlay = document.getElementById('dropOverlay');
const toggleUiBtn = document.getElementById('toggleUiBtn');
const clearDbBtn = document.getElementById('clearDbBtn');
const morphContainer = document.getElementById('morphContainer');
const autoCycleBtn = document.getElementById('autoCycleBtn');

const albumArtImg = document.getElementById('albumArtImg');
const albumArtPlaceholder = document.getElementById('albumArtPlaceholder');
const ambientBackdrop = document.getElementById('ambientBackdrop');

const shuffleBtn = document.getElementById('shuffleBtn');
const repeatBtn = document.getElementById('repeatBtn');
const bassGain = document.getElementById('bassGain');
const midGain = document.getElementById('midGain');
const trebleGain = document.getElementById('trebleGain');

if (canvas) {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}

let audioCtx, elementSource, micSource, micStream, analyser, micGainNode;
let bassFilter, midFilter, trebleFilter;

let currentMode = 'bars';
let isMicActive = false;

// Microphone Recording State
let mediaRecorder = null;
let recordedAudioChunks = [];
let isMicRecording = false;

// Auto-Cycle State
let isAutoCycleActive = false;
let autoCycleInterval = null;
const availableModes = ['bars', 'circle', 'wave', '3d'];

let playlist = []; 
let currentTrackIndex = 0;
let isShuffleActive = false;
let repeatMode = 'off';

let db = null;

let scene, camera, renderer, controls;
let particleMesh, originalPositions, currentGeometry, particleMaterial;
let coreMesh, coreMaterial;
let currentMorphShape = 'sphere';

let rgbHue = 0; 
let activeTheme = 'cyberpunk';
let circleRotation = 0; 

// Dynamic Volume OSD State
let volumeOSDTimer = null;
let volumeOSDElement = null;

// General OSD Notification Popup State
let notificationOSDTimer = null;
let notificationOSDElement = null;

// Seekbar UI Elements
let seekbarContainer = null;
let seekbarFill = null;
let timeDisplay = null;

const themes = {
    cyberpunk: { color1: '#ff0055', color2: '#00f2fe' },
    synthwave: { color1: '#ff7700', color2: '#a100ff' },
    matrix:    { color1: '#00ff66', color2: '#003311' },
    neon:      { color1: '#ffe600', color2: '#ff00aa' },
    dynamic:   null
};

// ==========================================
// 2. IndexedDB Database Setup
// ==========================================
function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('AudioVisualizerDB', 2);

        request.onupgradeneeded = (e) => {
            const dbInstance = e.target.result;
            if (!dbInstance.objectStoreNames.contains('songs')) {
                dbInstance.createObjectStore('songs', { keyPath: 'id', autoIncrement: true });
            }
        };

        request.onsuccess = (e) => {
            db = e.target.result;
            resolve(db);
        };

        request.onerror = (e) => reject(e.target.error);
    });
}

function saveSongToDB(file, albumArtBlob) {
    return new Promise((resolve, reject) => {
        if (!db) return resolve(null);
        const transaction = db.transaction(['songs'], 'readwrite');
        const store = transaction.objectStore('songs');
        const songRecord = {
            name: file.name.replace(/\.[^/.]+$/, ""),
            fileBlob: file,
            albumArtBlob: albumArtBlob || null,
            type: file.type,
            addedAt: Date.now()
        };
        const request = store.add(songRecord);
        request.onsuccess = (e) => resolve(e.target.result);
        request.onerror = (e) => reject(e.target.error);
    });
}

function deleteSongFromDB(id) {
    return new Promise((resolve, reject) => {
        if (!db || !id) return resolve();
        const transaction = db.transaction(['songs'], 'readwrite');
        const store = transaction.objectStore('songs');
        const request = store.delete(id);
        request.onsuccess = () => resolve();
        request.onerror = (e) => reject(e.target.error);
    });
}

function loadSongsFromDB() {
    if (!db) return;
    const transaction = db.transaction(['songs'], 'readonly');
    const store = transaction.objectStore('songs');
    const request = store.getAll();

    request.onsuccess = () => {
        const records = request.result;
        if (records && records.length > 0) {
            records.forEach(record => {
                const blobUrl = URL.createObjectURL(record.fileBlob);
                let artUrl = null;
                if (record.albumArtBlob) {
                    artUrl = URL.createObjectURL(record.albumArtBlob);
                }
                playlist.push({
                    id: record.id,
                    name: record.name,
                    url: blobUrl,
                    albumArtUrl: artUrl
                });
            });
            renderPlaylist();
        }
    };
}

async function clearSongsFromDB() {
    if (!db) return;
    
    playlist.forEach(track => {
        if (track.url) URL.revokeObjectURL(track.url);
        if (track.albumArtUrl) URL.revokeObjectURL(track.albumArtUrl);
    });

    const transaction = db.transaction(['songs'], 'readwrite');
    const store = transaction.objectStore('songs');
    store.clear();
    
    playlist = [];
    currentTrackIndex = 0;
    renderPlaylist();
    updateAlbumArtDisplay(null);
    
    if (audioPlayer) {
        audioPlayer.pause();
        audioPlayer.src = '';
    }
    
    showNotificationOSD('🗑️ Cleared all songs from playlist');
}

if (clearDbBtn) clearDbBtn.addEventListener('click', clearSongsFromDB);

// ==========================================
// 3. Mode, Theme, Morph, Auto-Cycle & Seekbar
// ==========================================
function setColorTheme(themeKey, e) {
    activeTheme = themeKey;
    document.querySelectorAll('.theme-btn').forEach(btn => btn.classList.remove('active'));
    if (e && e.target) {
        e.target.classList.add('active');
    } else {
        document.querySelectorAll('.theme-btn').forEach(btn => {
            if (btn.dataset.theme === themeKey) btn.classList.add('active');
        });
    }
}

function cycleColorTheme() {
    const themeKeys = Object.keys(themes);
    const currentIndex = themeKeys.indexOf(activeTheme);
    const nextIndex = (currentIndex + 1) % themeKeys.length;
    const nextTheme = themeKeys[nextIndex];
    
    setColorTheme(nextTheme);
    showNotificationOSD(`🎨 Color Theme: ${nextTheme.toUpperCase()}`);
}

function setMode(mode, e) {
    currentMode = mode;
    
    document.querySelectorAll('.mode-btn').forEach(btn => {
        btn.classList.remove('active');
        if (btn.getAttribute('onclick') && btn.getAttribute('onclick').includes(`'${mode}'`)) {
            btn.classList.add('active');
        }
    });

    if (e && e.target && e.target.classList.contains('mode-btn')) {
        e.target.classList.add('active');
    }

    if (currentMode === '3d') {
        if (threeContainer) threeContainer.style.display = 'block';
        if (canvas) canvas.style.display = 'none';
        if (morphContainer) morphContainer.style.display = 'flex';
        if (!scene) initThreeJS();
    } else {
        if (threeContainer) threeContainer.style.display = 'none';
        if (canvas) canvas.style.display = 'block';
        if (morphContainer) morphContainer.style.display = 'none';
    }
}

function toggleAutoCycle() {
    isAutoCycleActive = !isAutoCycleActive;
    
    if (autoCycleBtn) {
        if (isAutoCycleActive) {
            autoCycleBtn.classList.add('active');
            autoCycleBtn.innerText = 'Auto-Cycle: ON ♻️';
            showNotificationOSD('♻️ Auto-Cycle Enabled (Changes every 12s)');
            
            autoCycleInterval = setInterval(() => {
                const currentIndex = availableModes.indexOf(currentMode);
                const nextIndex = (currentIndex + 1) % availableModes.length;
                const nextMode = availableModes[nextIndex];
                
                setMode(nextMode);
                showNotificationOSD(`♻️ Auto-Cycle: ${nextMode.toUpperCase()}`);
            }, 12000);
        } else {
            autoCycleBtn.classList.remove('active');
            autoCycleBtn.innerText = 'Auto-Cycle: OFF ♻️';
            showNotificationOSD('⏹️ Auto-Cycle Disabled');
            
            if (autoCycleInterval) clearInterval(autoCycleInterval);
        }
    } else {
        showNotificationOSD(isAutoCycleActive ? '♻️ Auto-Cycle: ON' : '⏹️ Auto-Cycle: OFF');
    }
}

function setMorphShape(shape, e) {
    currentMorphShape = shape;
    document.querySelectorAll('.morph-btn').forEach(btn => btn.classList.remove('active'));
    if (e && e.target) {
        e.target.classList.add('active');
    } else {
        document.querySelectorAll('.morph-btn').forEach(btn => {
            if (btn.dataset.shape === shape) btn.classList.add('active');
        });
    }
    update3DGeometry();
}

function initSeekbarUI() {
    if (document.getElementById('customSeekbarContainer')) return;

    seekbarContainer = document.createElement('div');
    seekbarContainer.id = 'customSeekbarContainer';
    seekbarContainer.style.position = 'fixed';
    seekbarContainer.style.bottom = '0';
    seekbarContainer.style.left = '0';
    seekbarContainer.style.width = '100%';
    seekbarContainer.style.height = '8px';
    seekbarContainer.style.background = 'rgba(20, 20, 30, 0.6)';
    seekbarContainer.style.cursor = 'pointer';
    seekbarContainer.style.zIndex = '99998';
    seekbarContainer.style.transition = 'height 0.2s ease';

    seekbarFill = document.createElement('div');
    seekbarFill.style.width = '0%';
    seekbarFill.style.height = '100%';
    seekbarFill.style.background = 'linear-gradient(90deg, #ff0055, #00f2fe)';
    seekbarFill.style.boxShadow = '0 0 10px #00f2fe';
    seekbarContainer.appendChild(seekbarFill);

    timeDisplay = document.createElement('div');
    timeDisplay.id = 'timeDisplayOSD';
    timeDisplay.style.position = 'fixed';
    timeDisplay.style.top = '20px';
    timeDisplay.style.left = '20px';
    timeDisplay.style.color = '#00f2fe';
    timeDisplay.style.fontFamily = 'sans-serif';
    timeDisplay.style.fontSize = '0.85rem';
    timeDisplay.style.background = 'rgba(10, 10, 15, 0.8)';
    timeDisplay.style.border = '1px solid rgba(0, 242, 254, 0.3)';
    timeDisplay.style.padding = '6px 12px';
    timeDisplay.style.borderRadius = '8px';
    timeDisplay.style.zIndex = '99998';
    timeDisplay.style.backdropFilter = 'blur(5px)';
    timeDisplay.style.boxShadow = '0 0 10px rgba(0, 242, 254, 0.15)';
    timeDisplay.innerText = '0:00 / 0:00';

    document.body.appendChild(seekbarContainer);
    document.body.appendChild(timeDisplay);

    seekbarContainer.addEventListener('mouseover', () => { seekbarContainer.style.height = '14px'; });
    seekbarContainer.addEventListener('mouseout', () => { seekbarContainer.style.height = '8px'; });

    seekbarContainer.addEventListener('click', (e) => {
        if (!audioPlayer || !audioPlayer.duration) return;
        const rect = seekbarContainer.getBoundingClientRect();
        const clickX = e.clientX - rect.left;
        const width = rect.width;
        const percentage = clickX / width;
        audioPlayer.currentTime = percentage * audioPlayer.duration;
    });
}

function formatTime(seconds) {
    if (isNaN(seconds)) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function updateSeekbar() {
    if (!audioPlayer || !seekbarFill || !timeDisplay) return;
    const current = audioPlayer.currentTime;
    const duration = audioPlayer.duration || 0;
    const percent = duration > 0 ? (current / duration) * 100 : 0;
    
    seekbarFill.style.width = `${percent}%`;
    timeDisplay.innerText = `⏱️ ${formatTime(current)} / ${formatTime(duration)}`;
}

function showNotificationOSD(message) {
    if (!notificationOSDElement) {
        notificationOSDElement = document.createElement('div');
        notificationOSDElement.id = 'notificationOSD';
        notificationOSDElement.style.position = 'fixed';
        notificationOSDElement.style.top = '50%';
        notificationOSDElement.style.left = '50%';
        notificationOSDElement.style.transform = 'translate(-50%, -50%)';
        notificationOSDElement.style.background = 'rgba(10, 10, 15, 0.9)';
        notificationOSDElement.style.border = '1px solid #ff0055';
        notificationOSDElement.style.color = '#fff';
        notificationOSDElement.style.padding = '14px 24px';
        notificationOSDElement.style.borderRadius = '10px';
        notificationOSDElement.style.fontFamily = 'sans-serif';
        notificationOSDElement.style.fontSize = '1.1rem';
        notificationOSDElement.style.fontWeight = 'bold';
        notificationOSDElement.style.zIndex = '999999';
        notificationOSDElement.style.backdropFilter = 'blur(6px)';
        notificationOSDElement.style.boxShadow = '0 0 25px rgba(255, 0, 85, 0.4)';
        notificationOSDElement.style.transition = 'opacity 0.25s ease';
        notificationOSDElement.style.pointerEvents = 'none';
        document.body.appendChild(notificationOSDElement);
    }

    notificationOSDElement.innerHTML = message;
    notificationOSDElement.style.opacity = '1';

    if (notificationOSDTimer) clearTimeout(notificationOSDTimer);
    notificationOSDTimer = setTimeout(() => {
        if (notificationOSDElement) notificationOSDElement.style.opacity = '0';
    }, 1200);
}

function showVolumeOSD(volumeValue) {
    if (!volumeOSDElement) {
        volumeOSDElement = document.createElement('div');
        volumeOSDElement.id = 'volumeOSD';
        volumeOSDElement.style.position = 'fixed';
        volumeOSDElement.style.top = '20px';
        volumeOSDElement.style.right = '20px';
        volumeOSDElement.style.background = 'rgba(10, 10, 15, 0.85)';
        volumeOSDElement.style.border = '1px solid #00f2fe';
        volumeOSDElement.style.color = '#00f2fe';
        volumeOSDElement.style.padding = '10px 18px';
        volumeOSDElement.style.borderRadius = '8px';
        volumeOSDElement.style.fontFamily = 'sans-serif';
        volumeOSDElement.style.fontSize = '0.9rem';
        volumeOSDElement.style.zIndex = '99999';
        volumeOSDElement.style.backdropFilter = 'blur(5px)';
        volumeOSDElement.style.boxShadow = '0 0 15px rgba(0, 242, 254, 0.3)';
        volumeOSDElement.style.transition = 'opacity 0.3s ease';
        document.body.appendChild(volumeOSDElement);
    }

    const percent = Math.round(volumeValue * 100);
    const barsCount = 10;
    const filledBars = Math.round((percent / 100) * barsCount);
    const barString = '█'.repeat(filledBars) + '░'.repeat(barsCount - filledBars);

    volumeOSDElement.innerHTML = `🔊 Volume: ${percent}% <br><span style="letter-spacing: 2px; font-size: 0.8rem; color: #ff0055;">[${barString}]</span>`;
    volumeOSDElement.style.opacity = '1';

    if (volumeOSDTimer) clearTimeout(volumeOSDTimer);
    volumeOSDTimer = setTimeout(() => {
        if (volumeOSDElement) volumeOSDElement.style.opacity = '0';
    }, 1500);
}

window.addEventListener('resize', () => {
    if (canvas) {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    }
    if (renderer && camera) {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    }
});

if (toggleUiBtn) {
    toggleUiBtn.addEventListener('click', () => {
        if (controlCard) controlCard.classList.toggle('hidden');
    });
}

function SimplexNoise3D(x, y, z, time) {
    return Math.sin(x * 0.05 + time * 2) * Math.cos(y * 0.05 + time * 1.5) * Math.sin(z * 0.05 + time);
}

// ==========================================
// 4. Three.js Initialization & Geometry
// ==========================================
function initThreeJS() {
    if (typeof THREE === 'undefined') return;

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 0, 110);

    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    
    if (threeContainer) {
        threeContainer.innerHTML = '';
        threeContainer.appendChild(renderer.domElement);
    }

    if (typeof THREE.OrbitControls !== 'undefined') {
        controls = new THREE.OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.05;
    }

    particleMaterial = new THREE.PointsMaterial({
        color: 0x00f2fe,
        size: 1.6,
        transparent: true,
        opacity: 0.95,
        blending: THREE.NormalBlending
    });

    coreMaterial = new THREE.MeshBasicMaterial({
        color: 0x00f2fe,
        wireframe: true,
        transparent: true,
        opacity: 0.3,
        blending: THREE.NormalBlending
    });

    update3DGeometry();
}

function update3DGeometry() {
    if (!scene) return;

    if (particleMesh) scene.remove(particleMesh);
    if (coreMesh) scene.remove(coreMesh);

    if (currentMorphShape === 'sphere') {
        currentGeometry = new THREE.IcosahedronGeometry(42, 6);
        coreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(25, 4), coreMaterial);
    } else if (currentMorphShape === 'torus') {
        currentGeometry = new THREE.TorusGeometry(32, 12, 24, 100);
        coreMesh = new THREE.Mesh(new THREE.TorusGeometry(20, 8, 16, 50), coreMaterial);
    } else if (currentMorphShape === 'plane') {
        currentGeometry = new THREE.PlaneGeometry(90, 90, 40, 40);
        coreMesh = new THREE.Mesh(new THREE.PlaneGeometry(50, 50, 20, 20), coreMaterial);
    }

    originalPositions = new Float32Array(currentGeometry.attributes.position.array);
    particleMesh = new THREE.Points(currentGeometry, particleMaterial);
    scene.add(particleMesh);
    scene.add(coreMesh);
}

// ==========================================
// 5. Drag-and-Drop & Hotkeys
// ==========================================
window.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (dropOverlay) dropOverlay.classList.add('active');
});

window.addEventListener('dragleave', (e) => {
    if (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) {
        if (dropOverlay) dropOverlay.classList.remove('active');
    }
});

window.addEventListener('drop', (e) => {
    e.preventDefault();
    if (dropOverlay) dropOverlay.classList.remove('active');
    const files = Array.from(e.dataTransfer.files).filter(file => file.type.startsWith('audio/'));
    if (files.length > 0) addFilesToPlaylist(files);
});

// Helper function to toggle the Playlist Songs list modal
function togglePlaylistModal() {
    let modal = document.getElementById('playlistModal');
    if (modal) {
        modal.remove();
        return;
    }

    modal = document.createElement('div');
    modal.id = 'playlistModal';
    modal.style.position = 'fixed';
    modal.style.top = '0';
    modal.style.left = '0';
    modal.style.width = '100vw';
    modal.style.height = '100vh';
    modal.style.backgroundColor = 'rgba(5, 5, 8, 0.85)';
    modal.style.backdropFilter = 'blur(8px)';
    modal.style.zIndex = '999999';
    modal.style.display = 'flex';
    modal.style.justifyContent = 'center';
    modal.style.alignItems = 'center';
    modal.style.fontFamily = 'sans-serif';
    modal.style.color = '#fff';

    let listItemsHTML = '';
    if (playlist.length === 0) {
        listItemsHTML = '<div style="text-align: center; color: rgba(255,255,255,0.5); padding: 20px;">No music loaded yet. Press <strong>Z</strong> to add songs or <strong>U</strong> to record live mic!</div>';
    } else {
        listItemsHTML = '<ul style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px;">';
        playlist.forEach((track, index) => {
            const isActive = index === currentTrackIndex;
            const activeStyle = isActive ? 'background: rgba(0, 242, 254, 0.15); border-color: #00f2fe; color: #00f2fe;' : 'background: rgba(255, 255, 255, 0.03); border-color: rgba(255, 255, 255, 0.08); color: #fff;';
            listItemsHTML += `
                <li class="modal-track-item" data-index="${index}" style="display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; border-radius: 8px; border: 1px solid; ${activeStyle} cursor: pointer; transition: all 0.2s ease;">
                    <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; font-size: 0.95rem;">
                        ${isActive ? '▶️ ' : '🎵 '} ${index + 1}. ${track.name}
                    </span>
                    <button class="modal-delete-btn" data-index="${index}" style="background: transparent; border: none; color: #ff0055; font-size: 0.85rem; cursor: pointer; padding: 4px 8px; opacity: 0.8;" title="Remove song">❌</button>
                </li>
            `;
        });
        listItemsHTML += '</ul>';
    }

    modal.innerHTML = `
        <div style="background: rgba(15, 15, 25, 0.95); border: 1px solid #ff0055; padding: 30px; border-radius: 14px; max-width: 600px; width: 90%; max-height: 80vh; overflow-y: auto; box-shadow: 0 0 30px rgba(255, 0, 85, 0.3);">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 10px;">
                <h2 style="margin: 0; color: #ff0055; font-size: 1.4rem;">🎶 Music Playlist Manager</h2>
                <button id="closePlaylistModal" style="background: transparent; border: none; color: #00f2fe; font-size: 1.2rem; cursor: pointer; font-weight: bold;">✕</button>
            </div>
            
            <div style="max-height: 50vh; overflow-y: auto; padding-right: 4px;">
                ${listItemsHTML}
            </div>
            
            <div style="margin-top: 20px; display: flex; justify-content: space-between; align-items: center; font-size: 0.85rem; color: rgba(255,255,255,0.5);">
                <span>Total Tracks: ${playlist.length}</span>
                <span>Press <strong style="color: #ff0055;">V</strong> or <strong>0</strong> to close</span>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    document.getElementById('closePlaylistModal').addEventListener('click', () => modal.remove());
    modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.remove();
    });

    modal.querySelectorAll('.modal-track-item').forEach(item => {
        item.addEventListener('click', (e) => {
            if (e.target.classList.contains('modal-delete-btn')) return;
            const idx = parseInt(item.getAttribute('data-index'));
            loadAndPlayTrack(idx);
            modal.remove();
            showNotificationOSD(`🎵 Playing: ${playlist[idx].name}`);
        });
    });

    modal.querySelectorAll('.modal-delete-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = parseInt(btn.getAttribute('data-index'));
            removeSingleTrack(idx);
            modal.remove();
            togglePlaylistModal();
        });
    });
}

// Helper function to toggle the keyboard shortcuts overlay menu
function toggleKeyboardShortcutsModal() {
    let modal = document.getElementById('keyboardShortcutsModal');
    if (modal) {
        modal.remove();
        return;
    }

    modal = document.createElement('div');
    modal.id = 'keyboardShortcutsModal';
    modal.style.position = 'fixed';
    modal.style.top = '0';
    modal.style.left = '0';
    modal.style.width = '100vw';
    modal.style.height = '100vh';
    modal.style.backgroundColor = 'rgba(5, 5, 8, 0.85)';
    modal.style.backdropFilter = 'blur(8px)';
    modal.style.zIndex = '999999';
    modal.style.display = 'flex';
    modal.style.justifyContent = 'center';
    modal.style.alignItems = 'center';
    modal.style.fontFamily = 'sans-serif';
    modal.style.color = '#fff';

    modal.innerHTML = `
        <div style="background: rgba(15, 15, 25, 0.95); border: 1px solid #00f2fe; padding: 30px; border-radius: 14px; max-width: 650px; width: 90%; max-height: 85vh; overflow-y: auto; box-shadow: 0 0 30px rgba(0, 242, 254, 0.3);">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 10px;">
                <h2 style="margin: 0; color: #00f2fe; font-size: 1.4rem;">⌨️ Keyboard Shortcuts Summary</h2>
                <button id="closeShortcutsModal" style="background: transparent; border: none; color: #ff0055; font-size: 1.2rem; cursor: pointer; font-weight: bold;">✕</button>
            </div>
            
            <div style="display: grid; grid-template-columns: 1fr; gap: 15px; font-size: 0.95rem;">
                <div>
                    <h3 style="color: #ff0055; font-size: 1rem; margin: 0 0 6px 0;">📂 File & Playlist Management</h3>
                    <ul style="margin: 0; padding-left: 20px; line-height: 1.6;">
                        <li><strong>Z</strong> — Open Add Songs (File Picker dialog)</li>
                        <li><strong>V</strong> — Toggle Music Playlist List Menu</li>
                        <li><strong>Backspace / Delete</strong> — Remove current track from playlist</li>
                        <li><strong>Shift + Delete</strong> — Clear all songs from database/playlist</li>
                    </ul>
                </div>

                <div>
                    <h3 style="color: #ff0055; font-size: 1rem; margin: 0 0 6px 0;">🎧 Playback Controls</h3>
                    <ul style="margin: 0; padding-left: 20px; line-height: 1.6;">
                        <li><strong>Spacebar</strong> — Toggle Play / Pause</li>
                        <li><strong>S</strong> — Stop playback and reset to beginning</li>
                        <li><strong>N</strong> — Play Next track</li>
                        <li><strong>P</strong> — Play Previous track</li>
                        <li><strong>R</strong> — Toggle Shuffle (ON / OFF)</li>
                        <li><strong>L</strong> — Cycle Repeat modes (OFF / ALL / ONE)</li>
                    </ul>
                </div>

                <div>
                    <h3 style="color: #ff0055; font-size: 1rem; margin: 0 0 6px 0;">📊 Visualizer & Display Modes</h3>
                    <ul style="margin: 0; padding-left: 20px; line-height: 1.6;">
                        <li><strong>0</strong> — Toggle Keyboard Shortcuts Menu</li>
                        <li><strong>A</strong> — Toggle Auto-Cycle modes</li>
                        <li><strong>3</strong> — 3D Sphere / Particles Mode</li>
                        <li><strong>M</strong> — Bars Preset (MisterDj)</li>
                        <li><strong>C</strong> — Round Preset (Circle)</li>
                        <li><strong>B</strong> — Big Line Preset (Wave)</li>
                        <li><strong>D</strong> — Morph 3D Shape (Sphere ➔ Torus ➔ Plane)</li>
                        <li><strong>X</strong> — Cycle Color Themes</li>
                        <li><strong>U</strong> — Toggle Live Microphone & Record to Playlist</li>
                        <li><strong>H</strong> — Hide / Show Control Panel UI</li>
                        <li><strong>F</strong> — Toggle Fullscreen</li>
                    </ul>
                </div>

                <div>
                    <h3 style="color: #ff0055; font-size: 1rem; margin: 0 0 6px 0;">🔊 Audio Navigation & Volume</h3>
                    <ul style="margin: 0; padding-left: 20px; line-height: 1.6;">
                        <li><strong>Arrow Up / Down</strong> — Increase / Decrease Volume (±5%)</li>
                        <li><strong>Arrow Right / Left</strong> — Skip Forward / Backward (±5 seconds)</li>
                    </ul>
                </div>

                <div>
                    <h3 style="color: #ff0055; font-size: 1rem; margin: 0 0 6px 0;">⚙️ System</h3>
                    <ul style="margin: 0; padding-left: 20px; line-height: 1.6;">
                        <li><strong>Q</strong> — Close Visualizer tab</li>
                    </ul>
                </div>
            </div>
            
            <div style="margin-top: 20px; text-align: center; color: rgba(255,255,255,0.5); font-size: 0.85rem;">
                Press <strong style="color: #00f2fe;">0</strong> or click ✕ to close this window.
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    document.getElementById('closeShortcutsModal').addEventListener('click', () => modal.remove());
    modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.remove();
    });
}

window.addEventListener('keydown', (e) => {
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    
    const key = e.key.toLowerCase();
    
    // Toggle Shortcuts Menu with '0' key
    if (key === '0') {
        e.preventDefault();
        toggleKeyboardShortcutsModal();
        return;
    }

    // Toggle Playlist Songs List Modal with 'V' key
    if (key === 'v') {
        e.preventDefault();
        togglePlaylistModal();
        return;
    }

    // Add song shortcut with 'Z' key (Opens file picker)
    if (key === 'z') {
        e.preventDefault();
        if (fileInput) {
            fileInput.click();
            showNotificationOSD('📂 Add Songs Dialog');
        }
        return;
    }

    // Toggle Live Microphone & Recording with 'U' key
    if (key === 'u') {
        e.preventDefault();
        toggleMicrophone();
        return;
    }
    
    // Delete current track with Backspace or Delete key
    if (key === 'backspace' || key === 'delete') {
        if (playlist.length > 0 && currentTrackIndex >= 0 && currentTrackIndex < playlist.length) {
            e.preventDefault();
            const trackToRemove = playlist[currentTrackIndex];
            if (trackToRemove.id) deleteSongFromDB(trackToRemove.id);
            if (trackToRemove.url) URL.revokeObjectURL(trackToRemove.url);
            if (trackToRemove.albumArtUrl) URL.revokeObjectURL(trackToRemove.albumArtUrl);

            playlist.splice(currentTrackIndex, 1);

            if (playlist.length === 0) {
                currentTrackIndex = 0;
                updateAlbumArtDisplay(null);
                if (audioPlayer) { audioPlayer.pause(); audioPlayer.src = ''; }
            } else {
                if (currentTrackIndex >= playlist.length) currentTrackIndex = playlist.length - 1;
                loadAndPlayTrack(currentTrackIndex);
            }
            renderPlaylist();
            showNotificationOSD('🗑️ Removed current song');
        }
    }

    // Clear all songs with Shift + Delete (Supports either Left or Right Shift)
    if (e.shiftKey && (e.key === 'Delete' || e.code === 'Delete')) {
        e.preventDefault();
        clearSongsFromDB();
    }

    // A key features restored (Toggle Auto-Cycle)
    if (key === 'a') {
        toggleAutoCycle();
    }

    if (key === '3') {
        setMode('3d');
        showNotificationOSD('🌐 Mode: 3D Sphere/Particles');
    }
    if (key === 'd') {
        if (currentMorphShape === 'sphere') {
            setMorphShape('torus');
            showNotificationOSD('🔄 Morph: Torus');
        } else if (currentMorphShape === 'torus') {
            setMorphShape('plane');
            showNotificationOSD('🔄 Morph: Plane');
        } else {
            setMorphShape('sphere');
            showNotificationOSD('🔄 Morph: Sphere');
        }
    }
    if (key === 'm') {
        setMode('bars'); 
        showNotificationOSD('📊 Preset: MisterDj');
    }
    if (key === 'c') {
        setMode('circle');
        showNotificationOSD('⭕ Preset: Round');
    }
    if (key === 'b') {
        setMode('wave'); 
        showNotificationOSD('📈 Preset: Big Line');
    }
    if (key === 'x') {
        cycleColorTheme();
    }
    if (key === 'h' && controlCard) {
        controlCard.classList.toggle('hidden');
        showNotificationOSD(controlCard.classList.contains('hidden') ? '🙈 UI Hidden (Press H to restore)' : '👁️ UI Visible');
    }
    if (key === 'f') {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen();
            showNotificationOSD('⛶ Fullscreen On');
        } else {
            document.exitFullscreen();
            showNotificationOSD('⛶ Fullscreen Off');
        }
    }
    if (key === 'n') {
        playNext();
        if (playlist.length > 0) {
            showNotificationOSD(`⏭️ Next: ${playlist[currentTrackIndex].name}`);
        }
    }
    if (key === 'p') {
        playPrevious();
        if (playlist.length > 0) {
            showNotificationOSD(`⏮️ Previous: ${playlist[currentTrackIndex].name}`);
        }
    }
    if (key === 'r') {
        toggleShuffle();
        showNotificationOSD(isShuffleActive ? '🔀 Shuffle: ON' : '➡️ Shuffle: OFF');
    }
    if (key === 'l') {
        toggleRepeat();
        let statusText = 'Repeat: OFF';
        if (repeatMode === 'all') statusText = '🔁 Repeat: ALL';
        if (repeatMode === 'one') statusText = '🂂 Repeat: ONE';
        showNotificationOSD(statusText);
    }
    if (e.code === 'Space' || key === ' ') {
        e.preventDefault();
        if (audioPlayer) {
            if (audioPlayer.paused) {
                audioPlayer.play().catch(err => console.warn(err));
                showNotificationOSD('▶️ Playing');
            } else {
                audioPlayer.pause();
                showNotificationOSD('⏸️ Paused');
            }
        }
    }
    if (key === 's') {
        if (audioPlayer) {
            audioPlayer.pause();
            audioPlayer.currentTime = 0;
            showNotificationOSD('⏹️ Stopped');
        }
    }
    if (key === 'q') {
        window.close();
        document.body.innerHTML = '<div style="display:flex;justify-content:center;align-items:center;height:100vh;background:#050508;color:#00f2fe;font-family:sans-serif;font-size:1.5rem;">Visualizer closed. You can safely close this tab.</div>';
    }

    if (audioPlayer) {
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            audioPlayer.volume = Math.min(1, audioPlayer.volume + 0.05);
            showVolumeOSD(audioPlayer.volume);
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            audioPlayer.volume = Math.max(0, audioPlayer.volume - 0.05);
            showVolumeOSD(audioPlayer.volume);
        } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            audioPlayer.currentTime = Math.min(audioPlayer.duration || 0, audioPlayer.currentTime + 5);
            showNotificationOSD('⏩ +5s');
        } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            audioPlayer.currentTime = Math.max(0, audioPlayer.currentTime - 5);
            showNotificationOSD('⏪ -5s');
        }
    }
});

// ==========================================
// 6. Web Audio API & Mic Recording Setup
// ==========================================
function setupAudioContext() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.75;

        micGainNode = audioCtx.createGain();
        micGainNode.gain.value = 1.5;

        bassFilter = audioCtx.createBiquadFilter();
        bassFilter.type = 'lowshelf';
        bassFilter.frequency.value = 250;

        midFilter = audioCtx.createBiquadFilter();
        midFilter.type = 'peaking';
        midFilter.frequency.value = 1500;

        trebleFilter = audioCtx.createBiquadFilter();
        trebleFilter.type = 'highshelf';
        trebleFilter.frequency.value = 4000;

        bassFilter.connect(midFilter);
        midFilter.connect(trebleFilter);
        trebleFilter.connect(analyser);

        if (audioPlayer) {
            elementSource = audioCtx.createMediaElementSource(audioPlayer);
            elementSource.connect(bassFilter);
            analyser.connect(audioCtx.destination);
        }
    }
}

if (bassGain) bassGain.addEventListener('input', (e) => { if (bassFilter) bassFilter.gain.value = parseFloat(e.target.value); });
if (midGain) midGain.addEventListener('input', (e) => { if (midFilter) midFilter.gain.value = parseFloat(e.target.value); });
if (trebleGain) trebleGain.addEventListener('input', (e) => { if (trebleFilter) trebleFilter.gain.value = parseFloat(e.target.value); });

async function toggleMicrophone() {
    setupAudioContext();
    if (audioCtx && audioCtx.state === 'suspended') await audioCtx.resume();

    const micBtn = document.getElementById('micBtn');

    if (!isMicActive) {
        try {
            micStream = await navigator.mediaDevices.getUserMedia({ 
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false } 
            });

            if (audioPlayer) audioPlayer.pause();

            micSource = audioCtx.createMediaStreamSource(micStream);
            micSource.connect(micGainNode);
            micGainNode.connect(bassFilter);

            // Initialize MediaRecorder for recording live audio
            recordedAudioChunks = [];
            try {
                mediaRecorder = new MediaRecorder(micStream);
            } catch (err) {
                console.warn('MediaRecorder unsupported or format error:', err);
            }

            if (mediaRecorder) {
                mediaRecorder.ondataavailable = (event) => {
                    if (event.data && event.data.size > 0) {
                        recordedAudioChunks.push(event.data);
                    }
                };

                mediaRecorder.onstop = async () => {
                    const audioBlob = new Blob(recordedAudioChunks, { type: 'audio/webm' });
                    if (audioBlob.size > 0) {
                        const dateStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
                        const recordedFileName = `Live Recording ${dateStr}.webm`;
                        
                        const recordedFile = new File([audioBlob], recordedFileName, { type: 'audio/webm' });
                        const wasEmpty = playlist.length === 0;

                        const dbId = await saveSongToDB(recordedFile, null);
                        const blobUrl = URL.createObjectURL(recordedFile);

                        playlist.push({
                            id: dbId,
                            name: recordedFileName.replace(/\.[^/.]+$/, ""),
                            url: blobUrl,
                            albumArtUrl: null
                        });

                        renderPlaylist();
                        if (wasEmpty) {
                            loadAndPlayTrack(0);
                        }
                        showNotificationOSD(`💾 Saved Recording to Playlist! (${playlist.length} tracks)`);
                    }
                };

                mediaRecorder.start();
                isMicRecording = true;
            }

            isMicActive = true;
            if (micBtn) {
                micBtn.innerText = 'Stop Mic & Save 🛑';
                micBtn.classList.add('active');
            }
            showNotificationOSD('🎙️ Live Mic Active & Recording...');
        } catch (err) {
            console.error('Microphone activation failed:', err);
            alert('Unable to access microphone.');
        }
    } else {
        // Stop recorder first so onstop fires and saves to playlist
        if (mediaRecorder && isMicRecording) {
            try {
                mediaRecorder.stop();
            } catch (err) {
                console.warn(err);
            }
            isMicRecording = false;
        }

        if (micStream) micStream.getTracks().forEach(track => track.stop());
        if (micSource) micSource.disconnect();

        isMicActive = false;
        if (micBtn) {
            micBtn.innerText = 'Live Mic 🎙️';
            micBtn.classList.remove('active');
        }
        showNotificationOSD('🛑 Microphone Stopped & Saved');
    }
}

const micBtnEl = document.getElementById('micBtn');
if (micBtnEl) micBtnEl.onclick = toggleMicrophone;

// ==========================================
// 7. Playlist, Album Art & Ambient Backdrop
// ==========================================
function toggleShuffle() {
    isShuffleActive = !isShuffleActive;
    if (shuffleBtn) shuffleBtn.classList.toggle('active', isShuffleActive);
}

function toggleRepeat() {
    if (repeatMode === 'off') {
        repeatMode = 'all';
        if (repeatBtn) { repeatBtn.innerText = '🔁'; repeatBtn.classList.add('active'); }
    } else if (repeatMode === 'all') {
        repeatMode = 'one';
        if (repeatBtn) { repeatBtn.innerText = '🔂'; repeatBtn.classList.add('active'); }
    } else {
        repeatMode = 'off';
        if (repeatBtn) { repeatBtn.innerText = '➡️'; repeatBtn.classList.remove('active'); }
    }
}

function extractAlbumArt(file) {
    return new Promise((resolve) => {
        if (typeof window.jsmediatags === 'undefined') {
            return resolve(null);
        }

        window.jsmediatags.read(file, {
            onSuccess: function(tag) {
                const picture = tag.tags.picture;
                if (picture) {
                    let base64String = "";
                    for (let i = 0; i < picture.data.length; i++) {
                        base64String += String.fromCharCode(picture.data[i]);
                    }
                    const base64 = window.btoa(base64String);
                    const artBlob = dataURItoBlob(`data:${picture.format};base64,${base64}`);
                    resolve(artBlob);
                } else {
                    resolve(null);
                }
            },
            onError: function(error) {
                console.warn("ID3 tag read error:", error);
                resolve(null);
            }
        });
    });
}

function dataURItoBlob(dataURI) {
    const byteString = atob(dataURI.split(',')[1]);
    const mimeString = dataURI.split(',')[0].split(':')[1].split(';')[0];
    const ab = new ArrayBuffer(byteString.length);
    const ia = new Uint8Array(ab);
    for (let i = 0; i < byteString.length; i++) {
        ia[i] = byteString.charCodeAt(i);
    }
    return new Blob([ab], { type: mimeString });
}

function updateAlbumArtDisplay(artUrl) {
    if (!albumArtImg || !albumArtPlaceholder || !ambientBackdrop) return;
    
    if (artUrl) {
        albumArtImg.src = artUrl;
        albumArtImg.style.display = 'block';
        albumArtPlaceholder.style.display = 'none';

        ambientBackdrop.style.backgroundImage = `url('${artUrl}')`;
        ambientBackdrop.classList.add('active');
    } else {
        albumArtImg.src = '';
        albumArtImg.style.display = 'none';
        albumArtPlaceholder.style.display = 'block';

        ambientBackdrop.style.backgroundImage = 'none';
        ambientBackdrop.classList.remove('active');
    }
}

async function addFilesToPlaylist(files) {
    const wasEmpty = playlist.length === 0;

    for (const file of files) {
        const artBlob = await extractAlbumArt(file);
        const dbId = await saveSongToDB(file, artBlob);
        
        let artUrl = artBlob ? URL.createObjectURL(artBlob) : null;
        playlist.push({ 
            id: dbId,
            name: file.name.replace(/\.[^/.]+$/, ""), 
            url: URL.createObjectURL(file),
            albumArtUrl: artUrl
        });
    }

    renderPlaylist();
    if (wasEmpty) loadAndPlayTrack(0);
}

if (fileInput) {
    fileInput.addEventListener('change', function () {
        const files = Array.from(this.files);
        if (files.length > 0) addFilesToPlaylist(files);
    });
}

function removeSingleTrack(index, e) {
    if (e) e.stopPropagation();

    const trackToRemove = playlist[index];
    if (!trackToRemove) return;

    if (trackToRemove.id) deleteSongFromDB(trackToRemove.id);
    if (trackToRemove.url) URL.revokeObjectURL(trackToRemove.url);
    if (trackToRemove.albumArtUrl) URL.revokeObjectURL(trackToRemove.albumArtUrl);

    const isCurrentTrack = (index === currentTrackIndex);
    playlist.splice(index, 1);

    if (playlist.length === 0) {
        currentTrackIndex = 0;
        updateAlbumArtDisplay(null);
        if (audioPlayer) { audioPlayer.pause(); audioPlayer.src = ''; }
    } else if (isCurrentTrack) {
        if (currentTrackIndex >= playlist.length) currentTrackIndex = 0;
        loadAndPlayTrack(currentTrackIndex);
    } else if (index < currentTrackIndex) {
        currentTrackIndex--;
    }

    renderPlaylist();
}

function renderPlaylist() {
    if (!playlistUI) return;
    playlistUI.innerHTML = '';

    if (playlist.length === 0) {
        const li = document.createElement('li');
        li.innerText = 'Load audio files above or press U to record live mic...';
        li.style.cursor = 'default';
        playlistUI.appendChild(li);
        return;
    }

    playlist.forEach((track, index) => {
        const li = document.createElement('li');
        li.style.display = 'flex';
        li.style.justifyContent = 'space-between';
        li.style.alignItems = 'center';

        const trackTitle = document.createElement('span');
        trackTitle.innerText = `🎵 ${index + 1}. ${track.name}`;
        trackTitle.style.overflow = 'hidden';
        trackTitle.style.textOverflow = 'ellipsis';
        trackTitle.style.whiteSpace = 'nowrap';
        trackTitle.style.flex = '1';

        const deleteBtn = document.createElement('button');
        deleteBtn.innerHTML = '❌';
        deleteBtn.title = 'Remove song';
        deleteBtn.style.background = 'transparent';
        deleteBtn.style.border = 'none';
        deleteBtn.style.cursor = 'pointer';
        deleteBtn.style.fontSize = '0.75rem';
        deleteBtn.style.marginLeft = '8px';
        deleteBtn.style.opacity = '0.7';

        deleteBtn.addEventListener('click', (e) => removeSingleTrack(index, e));

        if (index === currentTrackIndex && audioPlayer && audioPlayer.src) {
            li.classList.add('active-track');
        }

        li.appendChild(trackTitle);
        li.appendChild(deleteBtn);
        li.addEventListener('click', () => loadAndPlayTrack(index));
        playlistUI.appendChild(li);
    });
}

function loadAndPlayTrack(index) {
    if (playlist.length === 0 || !audioPlayer) return;
    currentTrackIndex = index;
    const track = playlist[currentTrackIndex];
    
    audioPlayer.src = track.url;
    updateAlbumArtDisplay(track.albumArtUrl);

    renderPlaylist();
    setupAudioContext();
    audioPlayer.play().catch(err => console.warn(err));
}

function playNext() {
    if (playlist.length === 0) return;
    if (isShuffleActive && playlist.length > 1) {
        let randomIndex;
        do { randomIndex = Math.floor(Math.random() * playlist.length); } while (randomIndex === currentTrackIndex);
        currentTrackIndex = randomIndex;
    } else {
        currentTrackIndex = (currentTrackIndex + 1) % playlist.length;
    }
    loadAndPlayTrack(currentTrackIndex);
}

function playPrevious() {
    if (playlist.length === 0) return;
    currentTrackIndex = (currentTrackIndex - 1 + playlist.length) % playlist.length;
    loadAndPlayTrack(currentTrackIndex);
}

if (audioPlayer) {
    audioPlayer.addEventListener('ended', () => {
        if (repeatMode === 'one') {
            loadAndPlayTrack(currentTrackIndex);
        } else if (repeatMode === 'all' || (repeatMode === 'off' && (currentTrackIndex < playlist.length - 1 || isShuffleActive))) {
            playNext();
        }
    });

    audioPlayer.addEventListener('play', () => {
        setupAudioContext();
        if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
        renderPlaylist();
    });

    audioPlayer.addEventListener('timeupdate', updateSeekbar);
}

// ==========================================
// 8. Main Render Loop
// ==========================================
function animate() {
    requestAnimationFrame(animate);

    rgbHue = (rgbHue + 1.2) % 360;

    const bufferLength = analyser ? analyser.frequencyBinCount : 0;
    const dataArray = analyser ? new Uint8Array(bufferLength) : null;
    
    if (analyser && dataArray) {
        analyser.getByteFrequencyData(dataArray);
    }

    if (currentMode === '3d') {
        updateAlive3DSphere(bufferLength, dataArray);
    } else if (ctx && canvas) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (dataArray) {
            if (currentMode === 'bars') drawBars(bufferLength, dataArray);
            else if (currentMode === 'circle') drawCircle(bufferLength, dataArray);
            else if (currentMode === 'wave') drawWave(bufferLength, dataArray);
        }
    }
}

function updateAlive3DSphere(bufferLength, dataArray) {
    if (!particleMesh || !renderer || !scene) return;
    if (controls) controls.update();

    const time = Date.now() * 0.0025; 
    let bassAvg = 0;
    let totalVolume = 0;

    if (dataArray) {
        for (let b = 0; b < 10; b++) bassAvg += dataArray[b];
        bassAvg /= 10;

        for (let i = 0; i < bufferLength; i++) totalVolume += dataArray[i];
        totalVolume /= bufferLength;
    }

    const audioEnergy = (totalVolume / 255) * 1.2;
    const bassPulse = 1 + (bassAvg / 255) * 0.5;

    if (particleMaterial) {
        particleMaterial.size = 1.4 + (bassAvg / 255) * 1.8;
    }

    let currentColor = new THREE.Color();
    if (activeTheme === 'dynamic') {
        currentColor.setHSL(rgbHue / 360, 1.0, 0.5);
    } else {
        const theme = themes[activeTheme] || themes.cyberpunk;
        currentColor.set(theme.color2);
    }

    particleMesh.material.color.copy(currentColor);
    if (coreMaterial) coreMaterial.color.copy(currentColor);

    if (dataArray && currentGeometry) {
        const positions = currentGeometry.attributes.position.array;

        for (let i = 0; i < positions.length; i += 3) {
            const ox = originalPositions[i];
            const oy = originalPositions[i + 1];
            const oz = originalPositions[i + 2];

            const index = Math.floor((i / 3) % bufferLength);
            const freqValue = dataArray[index] / 255;

            const primaryNoise = SimplexNoise3D(ox, oy, oz, time) * 10;
            const displacement = (freqValue * 22) + primaryNoise;

            positions[i]     = ox * bassPulse + (ox / 42) * displacement;
            positions[i + 1] = oy * bassPulse + (oy / 42) * displacement;
            positions[i + 2] = oz * bassPulse + (oz / 42) * displacement;
        }

        currentGeometry.attributes.position.needsUpdate = true;
    }

    particleMesh.rotation.x += 0.003 + audioEnergy * 0.008;
    particleMesh.rotation.y += 0.005 + audioEnergy * 0.012;

    if (coreMesh) {
        coreMesh.rotation.x -= 0.003;
        coreMesh.rotation.y -= 0.005;
        coreMesh.scale.set(bassPulse * 1.05, bassPulse * 1.05, bassPulse * 1.05);
    }

    renderer.render(scene, camera);
}

// 2D Renderers
function drawBars(bufferLength, dataArray) {
    const barWidth = (canvas.width / bufferLength) * 1.3;
    let x = 0;

    for (let i = 0; i < bufferLength; i++) {
        const barHeight = Math.min(canvas.height, (dataArray[i] / 255) * (canvas.height * 0.45));
        const percent = i / bufferLength;

        if (activeTheme === 'dynamic') {
            ctx.fillStyle = `hsl(${(rgbHue + percent * 360) % 360}, 100%, 55%)`;
        } else {
            const theme = themes[activeTheme] || themes.cyberpunk;
            const gradient = ctx.createLinearGradient(0, canvas.height, 0, canvas.height - barHeight);
            gradient.addColorStop(0, theme.color1);
            gradient.addColorStop(1, theme.color2);
            ctx.fillStyle = gradient;
        }

        ctx.fillRect(x, canvas.height - barHeight, Math.max(1, barWidth - 3), barHeight);
        x += barWidth;
    }
}

function drawCircle(bufferLength, dataArray) {
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;

    let bassAvg = 0;
    const bassRange = Math.min(16, bufferLength);
    for (let b = 0; b < bassRange; b++) {
        bassAvg += dataArray[b];
    }
    bassAvg /= bassRange;

    const baseRadius = Math.min(canvas.width, canvas.height) * 0.15;
    const pulseRadius = baseRadius + ((bassAvg / 255) * 60);

    circleRotation += 0.005 + ((bassAvg / 255) * 0.015);

    let mainColor = (activeTheme === 'dynamic') 
        ? `hsl(${rgbHue}, 100%, 50%)` 
        : (themes[activeTheme] || themes.cyberpunk).color2;

    ctx.save();
    ctx.beginPath();
    ctx.arc(centerX, centerY, Math.max(10, pulseRadius), 0, Math.PI * 2);
    ctx.shadowBlur = 30;
    ctx.shadowColor = mainColor;
    ctx.strokeStyle = mainColor;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();

    const count = Math.min(bufferLength, 128);
    for (let i = 0; i < count; i++) {
        const value = dataArray[i] / 255;
        const barHeight = value * (Math.min(canvas.width, canvas.height) * 0.35);

        const angle = (i / count) * (Math.PI * 2) + circleRotation;
        const percent = i / count;

        const xStart = centerX + Math.cos(angle) * pulseRadius;
        const yStart = centerY + Math.sin(angle) * pulseRadius;
        const xEnd = centerX + Math.cos(angle) * (pulseRadius + barHeight);
        const yEnd = centerY + Math.sin(angle) * (pulseRadius + barHeight);

        let strokeColor;
        if (activeTheme === 'dynamic') {
            strokeColor = `hsl(${(rgbHue + percent * 360) % 360}, 100%, 60%)`;
        } else {
            const theme = themes[activeTheme] || themes.cyberpunk;
            strokeColor = (i % 2 === 0) ? theme.color1 : theme.color2;
        }

        ctx.save();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = Math.max(2, (canvas.width / count) * 0.8);
        ctx.lineCap = 'round';
        ctx.shadowBlur = 15;
        ctx.shadowColor = strokeColor;
        ctx.beginPath();
        ctx.moveTo(xStart, yStart);
        ctx.lineTo(xEnd, yEnd);
        ctx.stroke();
        ctx.restore();
    }
}

function drawWave(bufferLength, dataArray) {
    ctx.beginPath();
    ctx.lineWidth = 6;

    if (activeTheme === 'dynamic') {
        ctx.strokeStyle = `hsl(${rgbHue}, 100%, 55%)`;
    } else {
        const theme = themes[activeTheme] || themes.cyberpunk;
        const gradient = ctx.createLinearGradient(0, 0, canvas.width, 0);
        gradient.addColorStop(0, theme.color1);
        gradient.addColorStop(1, theme.color2);
        ctx.strokeStyle = gradient;
    }

    const sliceWidth = canvas.width / bufferLength;
    let x = 0;

    for (let i = 0; i < bufferLength; i++) {
        const v = (dataArray[i] / 128.0);
        const y = (v * canvas.height) / 4 + canvas.height / 2;

        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);

        x += sliceWidth;
    }

    ctx.lineTo(canvas.width, canvas.height / 2);
    ctx.stroke();
}

// App Startup
window.addEventListener('DOMContentLoaded', async () => {
    initSeekbarUI();
    try {
        await initDB();
        loadSongsFromDB();
    } catch (err) {
        console.warn('Database initialization failed:', err);
    }
    animate();
});