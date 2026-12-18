const file = document.querySelector('#file');
const preview = document.querySelector('#preview');
const run = document.querySelector('#run');
const strength = document.querySelector('#strength');
const resample = document.querySelector('#resample');
const audioFilter = document.querySelector('#audio-filter');
const status = document.querySelector('#status');
const download = document.querySelector('#download');
let inputUrl, outputUrl;
const AudioEngine = window.AudioContext || window.webkitAudioContext;
const supported = window.MediaRecorder && AudioEngine && HTMLCanvasElement.prototype.captureStream;

if (!supported) status.textContent = '此浏览器不支持视频导出，请试试更新版 Safari 或 Chrome。';

function clearOutput() {
  if (outputUrl) URL.revokeObjectURL(outputUrl);
  outputUrl = undefined;
  download.hidden = true;
}

file.onchange = () => {
  preview.pause();
  clearOutput();
  if (inputUrl) URL.revokeObjectURL(inputUrl);
  run.disabled = true;
  preview.hidden = true;
  preview.removeAttribute('src');
  if (!file.files[0]) return;
  inputUrl = URL.createObjectURL(file.files[0]);
  preview.hidden = false;
  if (supported) status.textContent = '正在读取视频…';
  preview.src = inputUrl;
  preview.load();
};

preview.onloadedmetadata = () => {
  if (!supported) return;
  run.disabled = !preview.videoWidth || !Number.isFinite(preview.duration) || preview.duration > 180;
  status.textContent = run.disabled ? '请选择不超过 3 分钟的可播放视频。' : '';
};
preview.onerror = () => {
  if (file.files[0]) status.textContent = '无法读取此视频，请试试 H.264 编码的 MP4。';
};

run.onclick = async () => {
  if (file.disabled) return;
  clearOutput();
  run.disabled = file.disabled = strength.disabled = resample.disabled = audioFilter.disabled = true;
  preview.pause();
  preview.controls = false;
  status.textContent = '正在准备视频…';
  let audio, video, stream, recorder, frame, timer;
  try {
    audio = new AudioEngine();
    video = document.createElement('video');
    video.playsInline = true;
    video.src = inputUrl;
    video.style.cssText = 'position:absolute;width:1px;height:1px;opacity:.01;pointer-events:none';
    preview.after(video);
    const source = audio.createMediaElementSource(video);
    const sound = audio.createMediaStreamDestination();
    if (audioFilter.checked) {
      const filter = audio.createBiquadFilter();
      filter.type = 'highshelf';
      filter.frequency.value = 3600;
      filter.gain.value = -3;
      source.connect(filter);
      filter.connect(sound);
    } else {
      source.connect(sound);
    }
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1280 / Math.max(preview.videoWidth, preview.videoHeight));
    canvas.width = Math.max(2, Math.floor(preview.videoWidth * scale / 2) * 2);
    canvas.height = Math.max(2, Math.floor(preview.videoHeight * scale / 2) * 2);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const amplitude = Number(strength.value);

    const smallerCanvas = resample.checked ? document.createElement('canvas') : null;
    if (smallerCanvas) {
      smallerCanvas.width = Math.max(1, Math.round(canvas.width * 0.85));
      smallerCanvas.height = Math.max(1, Math.round(canvas.height * 0.85));
    }
    const smallerContext = smallerCanvas?.getContext('2d');

    function draw() {
      if (video.readyState >= 2) {
        if (smallerContext) {
          smallerContext.drawImage(video, 0, 0, smallerCanvas.width, smallerCanvas.height);
          ctx.drawImage(smallerCanvas, 0, 0, canvas.width, canvas.height);
        } else {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        }
        if (amplitude) {
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
          for (let i = 0; i < pixels.data.length; i += 4) {
            const offset = Math.floor(Math.random() * (2 * amplitude + 1)) - amplitude;
            pixels.data[i] += offset;
            pixels.data[i + 1] += offset;
            pixels.data[i + 2] += offset;
          }
          ctx.putImageData(pixels, 0, 0);
        }
        status.textContent = '正在处理… ' + Math.min(99, Math.floor(video.currentTime / preview.duration * 100)) + '%';
      }
    }

    stream = canvas.captureStream(24);
    sound.stream.getAudioTracks().forEach(track => stream.addTrack(track));
    const mimeType = ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type));
    recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 5000000 } : undefined);
    const chunks = [];
    const result = new Promise((resolve, reject) => {
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType }));
      recorder.onerror = () => reject(new Error('录制失败'));
      video.onerror = () => reject(new Error('播放失败'));
      video.onended = () => { if (recorder.state !== 'inactive') recorder.stop(); };
      timer = setTimeout(() => reject(new Error('处理超时，请保持页面在前台')), (preview.duration + 25) * 1000);
    });
    recorder.start();
    const playback = video.play().then(() => {
      draw();
      frame = setInterval(draw, 1000 / 24);
    });
    const [blob] = await Promise.all([result, playback, audio.resume()]);
    if (!blob.size) throw new Error('导出文件为空');
    const extension = blob.type.includes('mp4') ? 'mp4' : 'webm';
    outputUrl = URL.createObjectURL(blob);
    download.href = outputUrl;
    download.download = 'blankai-video.' + extension;
    download.hidden = false;
    const changes = [
      scale < 1 && '缩小分辨率',
      amplitude > 0 && '像素扰动',
      resample.checked && '画面重新采样',
      audioFilter.checked && '音色调整',
      '画面和音轨重编码',
    ].filter(Boolean);
    status.textContent = '已导出 ' + extension.toUpperCase() + '。处理项：' + changes.join('、') + '。暗水印未检测。';
  } catch (error) {
    status.textContent = error.name === 'NotAllowedError'
      ? '浏览器阻止了播放。请用 Safari 或 Chrome 直接打开此页，再点处理。'
      : '处理失败：' + error.message;
  } finally {
    clearTimeout(timer);
    clearInterval(frame);
    if (video) {
      video.pause();
      video.remove();
    }
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    if (stream) stream.getTracks().forEach(track => track.stop());
    if (audio) await audio.close().catch(() => {});
    preview.controls = true;
    run.disabled = file.disabled = strength.disabled = resample.disabled = audioFilter.disabled = false;
  }
};
