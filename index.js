const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawn, execFileSync } = require('child_process');

const songsDirectory = path.join(__dirname, 'songs');
const supportedExtensions = new Set(['.mp3', '.wav', '.m4a', '.aac', '.aiff']);
const songs = fs.existsSync(songsDirectory)
	? fs.readdirSync(songsDirectory)
			.filter((file) => supportedExtensions.has(path.extname(file).toLowerCase()))
			.sort()
			.map((file) => ({ name: file, filePath: path.join(songsDirectory, file) }))
			.filter((song) => getDuration(song.filePath) > 0)
	  : [];

let selectedIndex = 0;
let player = null;
let progressTimer = null;
let duration = 0;
let position = 0;
let isPaused = false;
let startedAt = 0;
let playingIndex = null;
let playbackError = '';

function getDuration(filePath) {
	try {
		const details = execFileSync('afinfo', [filePath], { encoding: 'utf8' });
		const match = details.match(/estimated duration:\s*([\d.]+) sec/);
		return match ? Number(match[1]) : 0;
	} catch {
		return 0;
	}
}

function formatTime(seconds) {
	const minutes = Math.floor(seconds / 60);
	const remainingSeconds = Math.floor(seconds % 60).toString().padStart(2, '0');
	return `${minutes}:${remainingSeconds}`;
}

function progressBar() {
	const percent = duration ? Math.min(100, (position / duration) * 100) : 0;
	const width = 30;
	const filled = Math.round((percent / 100) * width);
	return `[${'='.repeat(filled)}${'-'.repeat(width - filled)}] ${percent.toFixed(0)}%`;
}

function redraw() {
	readline.cursorTo(process.stdout, 0, 0);
	readline.clearScreenDown(process.stdout);

	console.log('Simple Music Player');
	console.log('-------------------');
	console.log(songs.length ? 'UP/DOWN select | ENTER play | SPACE pause/resume | Q quit' : 'Add audio files to a songs folder next to index.js.');
	console.log();

	songs.forEach((song, index) => {
		const marker = index === selectedIndex ? '>' : ' ';
		console.log(`${marker} ${song.name}`);
	});

	if (songs.length) {
		const state = player ? (isPaused ? 'Paused' : 'Playing') : 'Stopped';
		const displayedSong = songs[playingIndex ?? selectedIndex];
		console.log(`\n${state}: ${displayedSong.name}`);
		console.log(`${formatTime(position)} / ${formatTime(duration)}  ${progressBar()}`);
		if (playbackError) console.log(`Error: ${playbackError}`);
	}
}

function stopPlayback() {
	if (progressTimer) {
		clearInterval(progressTimer);
		progressTimer = null;
	}
	if (player) {
		player.kill('SIGTERM');
		player = null;
	}
	position = 0;
	duration = 0;
	isPaused = false;
	playingIndex = null;
}

function playSelected() {
	stopPlayback();
	const song = songs[selectedIndex];
	playbackError = '';
	duration = getDuration(song.filePath);
	startedAt = Date.now();
	const currentPlayer = spawn('afplay', [song.filePath], { stdio: ['ignore', 'ignore', 'pipe'] });
	player = currentPlayer;
	playingIndex = selectedIndex;
	let errorOutput = '';

	currentPlayer.stderr.on('data', (chunk) => {
		errorOutput += chunk.toString();
	});
	currentPlayer.on('error', (error) => {
		if (player === currentPlayer) playbackError = error.message;
	});

	currentPlayer.on('close', () => {
		if (player === currentPlayer) {
			if (currentPlayer.exitCode !== 0) {
				playbackError = errorOutput.trim() || 'Unable to play this file.';
			}
			position = duration;
			player = null;
			playingIndex = null;
			clearInterval(progressTimer);
			progressTimer = null;
			redraw();
		}
	});

	progressTimer = setInterval(() => {
		if (!isPaused) {
			position = Math.min(duration, (Date.now() - startedAt) / 1000);
			redraw();
		}
	}, 250);
	redraw();
}

function togglePause() {
	if (!player) return;
	if (isPaused) {
		player.kill('SIGCONT');
		startedAt = Date.now() - position * 1000;
		isPaused = false;
	} else {
		position = Math.min(duration, (Date.now() - startedAt) / 1000);
		player.kill('SIGSTOP');
		isPaused = true;
	}
	redraw();
}

function quit() {
	stopPlayback();
	if (process.stdin.isTTY) process.stdin.setRawMode(false);
	process.stdin.pause();
	readline.cursorTo(process.stdout, 0, 0);
	readline.clearScreenDown(process.stdout);
	console.log('Goodbye!');
}

redraw();

if (songs.length && process.stdin.isTTY) {
	process.stdin.setRawMode(true);
	process.stdin.resume();
	process.stdin.setEncoding('utf8');
	process.stdin.on('data', (key) => {
		if (key === '\u0003' || key.toLowerCase() === 'q') return quit();
		if (key === '\u001b[A') selectedIndex = (selectedIndex - 1 + songs.length) % songs.length;
		if (key === '\u001b[B') selectedIndex = (selectedIndex + 1) % songs.length;
		if (key === '\r' || key === '\n') playSelected();
		if (key === ' ') togglePause();
		redraw();
	});
}
