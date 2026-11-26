'use strict';
/* Сжатие видео через ffmpeg (если он есть). Без ffmpeg файл сохраняется как есть. */

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

function findFfmpeg() {
    try {
        // eslint-disable-next-line global-require
        const p = require('ffmpeg-static');
        if (p && fs.existsSync(p)) return p;
    } catch (e) { /* пакет не установлен */ }
    const r = spawnSync('ffmpeg', ['-version'], { windowsHide: true });
    return r.status === 0 ? 'ffmpeg' : null;
}

function probe(ffmpeg, file) {
    const r = spawnSync(ffmpeg, ['-hide_banner', '-i', file], { windowsHide: true, encoding: 'utf8' });
    const t = r.stderr || '';
    const dim = /Video:.*?(\d{2,5})x(\d{2,5})/.exec(t);
    const fps = /(\d+(?:\.\d+)?)\s*fps/.exec(t);
    const dur = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(t);
    return {
        w: dim ? +dim[1] : 0,
        h: dim ? +dim[2] : 0,
        fps: fps ? parseFloat(fps[1]) : 30,
        seconds: dur ? (+dur[1]) * 3600 + (+dur[2]) * 60 + parseFloat(dur[3]) : 0,
        hasAudio: /Audio:/.test(t),
    };
}

/* 720p / 30 к/с, H.264 + AAC, moov в начале файла — видео начинает играть до полной загрузки */
function compress(ffmpeg, input, output) {
    return new Promise((resolve, reject) => {
        const info = probe(ffmpeg, input);
        const vf = "scale='if(gt(iw,ih),min(1280,iw),min(720,iw))':-2";
        const args = ['-hide_banner', '-y', '-i', input, '-map', '0:v:0', '-map', '0:a:0?', '-vf', vf];
        if (info.fps > 30.5) args.push('-r', '30');
        args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '27', '-pix_fmt', 'yuv420p',
            '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-movflags', '+faststart', output);
        const p = spawn(ffmpeg, args, { windowsHide: true });
        let err = '';
        p.stderr.on('data', (d) => { err = (err + d).slice(-3000); });
        p.on('error', reject);
        p.on('close', (code) => {
            // размеры берём у готового файла, а не у исходника
            if (code === 0 && fs.existsSync(output)) resolve({ info: probe(ffmpeg, output), size: fs.statSync(output).size });
            else reject(new Error('ffmpeg завершился с ошибкой: ' + err.split('\n').slice(-4).join(' ').trim()));
        });
    });
}

module.exports = { findFfmpeg, compress, probe, ext: (n) => path.extname(n).toLowerCase() };
