const file = document.querySelector('#file');
const preview = document.querySelector('#preview');
const run = document.querySelector('#run');
const save = document.querySelector('#save');
const status = document.querySelector('#status');
const noise = document.querySelector('#noise');
const resample = document.querySelector('#resample');
let inputUrl, outputUrl;

file.onchange = () => {
  if (inputUrl) URL.revokeObjectURL(inputUrl);
  if (outputUrl) URL.revokeObjectURL(outputUrl);
  save.hidden = preview.hidden = run.disabled = true;
  status.textContent = '';
  if (!file.files[0]) return;
  inputUrl = URL.createObjectURL(file.files[0]);
  preview.src = inputUrl;
};
preview.onload = () => { preview.hidden = run.disabled = false; };
preview.onerror = () => { status.textContent = '无法读取图片，请试试 JPG 或 PNG。'; };

function scanPng(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 8 || view.getUint32(0) !== 0x89504e47 ||
      view.getUint32(4) !== 0x0d0a1a0a) throw new Error('导出文件不是有效的 PNG');
  const tagged = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'caBX']);
  const found = [];
  for (let offset = 8; offset + 12 <= view.byteLength;) {
    const size = view.getUint32(offset);
    if (size > view.byteLength - offset - 12) throw new Error('PNG 复扫失败');
    const name = String.fromCharCode(...new Uint8Array(buffer, offset + 4, 4));
    if (tagged.has(name)) found.push(name);
    if (name === 'IEND') return found;
    offset += size + 12;
  }
  throw new Error('PNG 文件不完整');
}

run.onclick = async () => {
  run.disabled = file.disabled = noise.disabled = resample.disabled = true;
  save.hidden = true;
  if (outputUrl) URL.revokeObjectURL(outputUrl);
  status.textContent = '正在处理…';
  try {
    const canvas = document.createElement('canvas');
    const { naturalWidth: width, naturalHeight: height } = preview;
    const scale = Math.min(1, 4096 / Math.max(width, height), Math.sqrt(12000000 / (width * height)));
    canvas.width = Math.max(1, Math.floor(width * scale));
    canvas.height = Math.max(1, Math.floor(height * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (resample.checked) {
      const smaller = document.createElement('canvas');
      smaller.width = Math.max(1, Math.round(canvas.width * .85));
      smaller.height = Math.max(1, Math.round(canvas.height * .85));
      smaller.getContext('2d').drawImage(preview, 0, 0, smaller.width, smaller.height);
      context.drawImage(smaller, 0, 0, canvas.width, canvas.height);
    } else {
      context.drawImage(preview, 0, 0, canvas.width, canvas.height);
    }
    const amplitude = Number(noise.value);
    if (amplitude) {
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < pixels.data.length; i += 4) {
        if (!pixels.data[i + 3]) continue;
        const offset = Math.floor(Math.random() * (2 * amplitude + 1)) - amplitude;
        pixels.data[i] += offset;
        pixels.data[i + 1] += offset;
        pixels.data[i + 2] += offset;
      }
      context.putImageData(pixels, 0, 0);
    }
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG 导出失败');
    const remaining = scanPng(await blob.arrayBuffer());
    outputUrl = URL.createObjectURL(blob);
    save.href = outputUrl;
    save.download = file.files[0].name.replace(/\.[^.]+$/, '') + '-processed.png';
    save.hidden = false;
    const effects = [scale < 1 && '缩小尺寸', resample.checked && '画面重新采样',
      amplitude > 0 && '像素扰动'].filter(Boolean);
    const scan = remaining.length ? '复扫发现：' + remaining.join('、') :
      'PNG 复扫未发现 EXIF、文本或 C2PA 数据块。';
    status.textContent = scan + (effects.length ? '画面处理：' + effects.join('、') + '。' : '') +
      '暗水印和平台匹配未检测。';
  } catch (error) {
    status.textContent = '处理失败：' + error.message;
  } finally {
    run.disabled = file.disabled = noise.disabled = resample.disabled = false;
  }
};
