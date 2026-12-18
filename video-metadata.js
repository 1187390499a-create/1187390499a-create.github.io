const metadataFile = document.querySelector('#file');
const metadataRun = document.querySelector('#metadata-run');
const metadataSelection = document.querySelector('#metadata-selection');
const metadataStatus = document.querySelector('#metadata-status');
const metadataDownload = document.querySelector('#metadata-download');
let metadataUrl;

function scanVideoMetadata(buffer) {
  const view = new DataView(buffer);
  const boxes = [];
  const containers = new Set(['moov', 'trak', 'udta', 'meta']);
  const names = new Map([
    ['ilst', '文件标签'], ['©xyz', '位置信息'], ['loci', '位置信息'],
    ['XMP_', 'XMP'], ['xml ', 'XML 元数据'],
  ]);
  const uuidNames = new Map([
    ['d8fec3d61b0e483c92975828877ec481', 'C2PA'],
    ['be7acfcb97a942e89c71999491e3afac', 'XMP'],
  ]);
  let hasVideoContainer = false;
  let hasMedia = false;

  function scan(start, end, depth) {
    if (depth > 12) throw new Error('文件结构嵌套过深');
    for (let offset = start; offset < end;) {
      if (end - offset < 8) throw new Error('文件结构不完整');
      let size = view.getUint32(offset);
      let header = 8;
      const type = String.fromCharCode(...new Uint8Array(buffer, offset + 4, 4));
      if (size === 1) {
        if (end - offset < 16) throw new Error('文件结构不完整');
        size = Number(view.getBigUint64(offset + 8));
        header = 16;
      } else if (size === 0) {
        size = end - offset;
      }
      if (!Number.isSafeInteger(size) || size < header || size > end - offset) {
        throw new Error('文件结构不完整');
      }
      if (depth === 0 && type === 'moov') hasVideoContainer = true;
      if (depth === 0 && type === 'mdat') hasMedia = true;
      let name = names.get(type);
      if (type === 'uuid' && size >= header + 16) {
        const id = Array.from(new Uint8Array(buffer, offset + header, 16),
          byte => byte.toString(16).padStart(2, '0')).join('');
        name = uuidNames.get(id);
      }
      if (name) {
        boxes.push({ offset, size, header, name });
      } else if (containers.has(type)) {
        // QuickTime may omit the four FullBox version/flags bytes in meta.
        const payload = offset + header;
        const prefix = type === 'meta' && size >= header + 4 && view.getUint32(payload) === 0 ? 4 : 0;
        scan(payload + prefix, offset + size, depth + 1);
      }
      offset += size;
    }
  }

  scan(0, buffer.byteLength, 0);
  if (!hasVideoContainer || !hasMedia) throw new Error('请选择完整的 MP4 或 MOV 文件');
  return boxes;
}

function cleanVideoMetadata(buffer) {
  const boxes = scanVideoMetadata(buffer);
  const bytes = new Uint8Array(buffer);
  for (const { offset, size, header } of boxes) {
    // Keep box sizes and track offsets intact while erasing the entire payload.
    bytes.set([102, 114, 101, 101], offset + 4);
    bytes.fill(0, offset + header, offset + size);
  }
  if (scanVideoMetadata(buffer).length) throw new Error('复扫发现待清理的元数据');
  return [...new Set(boxes.map(box => box.name))];
}

metadataFile.addEventListener('change', () => {
  if (metadataUrl) URL.revokeObjectURL(metadataUrl);
  metadataDownload.hidden = true;
  const selected = metadataFile.files[0];
  metadataSelection.textContent = selected ? selected.name : '';
  metadataStatus.textContent = '';
  metadataRun.disabled = !selected;
});

metadataRun.onclick = async () => {
  const selected = metadataFile.files[0];
  if (!selected || metadataFile.disabled) return;
  if (metadataUrl) URL.revokeObjectURL(metadataUrl);
  metadataDownload.hidden = true;
  metadataRun.disabled = metadataFile.disabled = true;
  metadataStatus.textContent = '正在检查文件…';
  try {
    if (selected.size > 150 * 1024 * 1024) throw new Error('请选择不超过 150 MB 的视频');
    const buffer = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('无法读取所选视频，请先下载到本机再选取'));
      reader.readAsArrayBuffer(selected);
    });
    const removed = cleanVideoMetadata(buffer);
    const extension = /\.mov$/i.test(selected.name) ? 'mov' : 'mp4';
    metadataUrl = URL.createObjectURL(new Blob([buffer], {
      type: extension === 'mov' ? 'video/quicktime' : 'video/mp4',
    }));
    metadataDownload.href = metadataUrl;
    metadataDownload.download = selected.name.replace(/\.[^.]+$/, '') + '-clean.' + extension;
    metadataDownload.hidden = false;
    metadataStatus.textContent = removed.length
      ? '已清理并复扫：' + removed.join('、') + '。原画面和音轨未重编码。'
      : '未发现此工具支持的元数据。原画面和音轨未重编码。';
  } catch (error) {
    metadataStatus.textContent = '处理失败：' + error.message;
  } finally {
    metadataRun.disabled = metadataFile.disabled = false;
  }
};
