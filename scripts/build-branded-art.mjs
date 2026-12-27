// Caption locations in the original 1024 × 1536 cards and full-resolution dossiers.
// Each cast member has independently composed art, including the two cards in a dossier.
import sharp from 'sharp';

const club = 'DEGEN KILLERS CLUB';
const imprint = club + '   |   FULL TILT HQ';
const cards = {
  '3eys': [[1403, 1418], [1401, 1417]],
  andu: [[1394, 1417], [1401, 1417]],
  greatlegs: [[1401, 1421], [1400, 1418]],
  highsmokezz: [[1418, 1434], [1440, 1455]],
  'john-wick': [[1395, 1410], [1396, 1411]],
  kass: [[1402, 1417], [1398, 1414]],
  leda: [[1402, 1420], [1400, 1420]],
  'noah-buddy': [[1416, 1430], [1401, 1416]],
  sam: [[1404, 1421], [1400, 1417]],
  squeaky: [[1429, 1443], [1451, 1465]],
  taytrash: [[1402, 1422], [1401, 1419]],
  wescoastin: [[1414, 1429], [1402, 1418]],
};

// Header, footer and miniature caption bounds, inclusive.
const dossiers = {
  '3eys': [[158,171],[1191,1206],[843,852],[843,852]],
  andu: [[155,168],[1196,1210],[840,849],[840,849]],
  greatlegs: [[161,174],[1210,1224],[894,903],[896,905]],
  'john-wick': [[166,175],[1213,1223],[822,829],[823,830]],
  kass: [[162,174],[1211,1224],[841,849],[842,850]],
  leda: [[156,168],[1167,1181],[841,850],[841,850]],
  'noah-buddy': [[161,173],[1209,1222],[842,849],[842,849]],
  sam: [[158,171],[1190,1205],[840,849],[840,849]],
  squeaky: [[160,173],[1210,1224],[895,904],[895,904]],
  taytrash: [[155,169],[1190,1206],[841,850],[841,849]],
  wescoastin: [[162,173],[1210,1222],[841,848],[841,848]],
};

function caption(width, height, text, size, color = '#e6ddce', family = 'sans-serif') {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <text x="50%" y="50%" dy=".35em" text-anchor="middle" font-family="${family}"
      font-size="${size}" letter-spacing="${size * .12}" fill="${color}">${text}</text></svg>`);
}

export async function brandCard(source, output, id, type) {
  const input = sharp(source);
  const { width, height } = await input.metadata();
  const profile = type === 'profile';
  const scale = profile ? 1 : height / 1536;
  const regions = [];
  function region(left, right, [first, last], text) {
    const x = Math.round(left * width);
    const y = Math.floor((first - 3) * scale);
    const w = Math.round(right * width) - x;
    const h = Math.ceil((last + 4) * scale) - y;
    regions.push({ x, y, w, h, text, size: Math.max(3, Math.round((last - first + 1) * scale * 1.15)) });
  }
  if (profile) {
    const [head, foot, left, right] = dossiers[id];
    region(.245, .765, head, imprint);
    region(.250, .755, foot, imprint);
    region(.086, .277, left, club);
    region(.405, .603, right, club);
  } else {
    const singleLine = id === 'highsmokezz' || id === 'squeaky';
    region(singleLine ? .205 : .265, singleLine ? .795 : .735,
      cards[id][type === 'killer' ? 1 : 0], singleLine ? imprint : club);
  }
  // Stretch an adjoining row of paper grain through the old lettering, then typeset the new imprint.
  const patches = [];
  for (const { x, y, w, h, text, size } of regions) {
    const row = await sharp(source).extract({ left: x, top: y, width: w, height: 1 })
      .removeAlpha().raw().toBuffer();
    // Keep spade tips and foil glints in the sample from streaking across the imprint.
    for (let i = 0; i < row.length; i += 3) {
      if (Math.max(row[i], row[i + 1], row[i + 2]) > 24) row.fill(8, i, i + 3);
    }
    const grain = await sharp(row, { raw: { width: w, height: 1, channels: 3 } })
      .resize(w, h, { fit: 'fill' }).png().toBuffer();
    const patch = await sharp(grain).composite([{ input: caption(w, h, text, size) }]).png().toBuffer();
    patches.push({ input: patch, left: x, top: y });
  }
  const result = input.composite(patches);
  if (output.toLowerCase().endsWith('.png')) await result.png().toFile(output);
  else await result.webp({ quality: 92, effort: 4 }).toFile(output);
}

export const castIds = Object.keys(cards);

export const standardDownloads = {
  '3EYS NORMAL.PNG': ['3eys', 'suspect'],
  'aNDu NORMAL.PNG': ['andu', 'suspect'],
  'GREATLEGS NORMAL.PNG': ['greatlegs', 'suspect'],
  'HIGHSMOKEZZ NORMAL.PNG': ['highsmokezz', 'suspect'],
  'JOHN WICK NORMAL.PNG': ['john-wick', 'suspect'],
  'KASS NORMAL.PNG': ['kass', 'suspect'],
  'LEDA KILLER.PNG': ['leda', 'killer'],
  'LEDA NORMAL.PNG': ['leda', 'suspect'],
  'NOAH BUDDY NORMAL .PNG': ['noah-buddy', 'suspect'],
  'SAM NORMAL.PNG': ['sam', 'suspect'],
  'SQUEAKY NORMAL.PNG': ['squeaky', 'suspect'],
  'TAYTRASH NORMAL.PNG': ['taytrash', 'suspect'],
};
