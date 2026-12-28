import dgram from 'dgram';
import os from 'os';

const SSDP_ADDR = '239.255.255.250';
const SSDP_PORT = 1900;
const AVTRANSPORT_URN = 'urn:schemas-upnp-org:service:AVTransport:1';

export function getLocalLanIp() {
  const ifaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, addrs] of Object.entries(ifaces)) {
    for (const addr of addrs || []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        candidates.push({ name, address: addr.address });
      }
    }
  }

  // Prefer en0 / Wi-Fi / 192.168.x.x
  const preferred =
    candidates.find((c) => c.name === 'en0') ||
    candidates.find((c) => c.address.startsWith('192.168.')) ||
    candidates.find((c) => c.address.startsWith('10.')) ||
    candidates[0];

  return preferred ? preferred.address : '127.0.0.1';
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function extractXmlTag(xml, tagName) {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, 'i');
  const m = xml.match(re);
  return m ? m[1].trim() : '';
}

function parseDeviceDescription(xml, locationUrl) {
  const friendlyName = extractXmlTag(xml, 'friendlyName') || 'TV DLNA';
  const manufacturer = extractXmlTag(xml, 'manufacturer') || '';
  const modelName = extractXmlTag(xml, 'modelName') || '';
  const udn = extractXmlTag(xml, 'UDN') || locationUrl;

  // Locate AVTransport service block
  const serviceBlocks = xml.match(/<service>[\s\S]*?<\/service>/gi) || [];
  let controlUrl = null;

  for (const block of serviceBlocks) {
    const serviceType = extractXmlTag(block, 'serviceType');
    if (serviceType.includes('AVTransport')) {
      const rawControl = extractXmlTag(block, 'controlURL');
      if (rawControl) {
        controlUrl = new URL(rawControl, locationUrl).toString();
        break;
      }
    }
  }

  if (!controlUrl) return null;

  let host = '';
  try {
    host = new URL(locationUrl).hostname;
  } catch { /* ignore */ }

  return {
    id: udn,
    name: friendlyName,
    manufacturer,
    modelName,
    host,
    location: locationUrl,
    controlUrl
  };
}

export function discoverDlnaDevices(timeoutMs = 2800) {
  return new Promise((resolve) => {
    const locations = new Set();
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

    socket.on('error', () => {
      try { socket.close(); } catch { /* ignore */ }
      resolve([]);
    });

    socket.on('message', (msg) => {
      const text = msg.toString('utf8');
      const locMatch = text.match(/^LOCATION:\s*(.+)$/im);
      if (locMatch && locMatch[1]) {
        locations.add(locMatch[1].trim());
      }
    });

    socket.bind(() => {
      const targets = [
        'urn:schemas-upnp-org:device:MediaRenderer:1',
        'urn:schemas-upnp-org:service:AVTransport:1'
      ];

      for (const st of targets) {
        const packet = Buffer.from(
          [
            'M-SEARCH * HTTP/1.1',
            `HOST: ${SSDP_ADDR}:${SSDP_PORT}`,
            'MAN: "ssdp:discover"',
            'MX: 2',
            `ST: ${st}`,
            '',
            ''
          ].join('\r\n')
        );
        socket.send(packet, 0, packet.length, SSDP_PORT, SSDP_ADDR, () => {});
      }
    });

    setTimeout(async () => {
      try { socket.close(); } catch { /* ignore */ }

      const devices = [];
      const seenControlUrls = new Set();

      await Promise.all(
        Array.from(locations).map(async (loc) => {
          try {
            const res = await fetch(loc, { signal: AbortSignal.timeout(3000) });
            if (!res.ok) return;
            const xml = await res.text();
            const parsed = parseDeviceDescription(xml, loc);
            if (parsed && !seenControlUrls.has(parsed.controlUrl)) {
              seenControlUrls.add(parsed.controlUrl);
              devices.push(parsed);
            }
          } catch {
            // ignore unreachable device
          }
        })
      );

      resolve(devices);
    }, timeoutMs);
  });
}

async function soapRequest(controlUrl, action, bodyXml) {
  const envelope = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
  <s:Body>
    <u:${action} xmlns:u="${AVTRANSPORT_URN}">
      ${bodyXml}
    </u:${action}>
  </s:Body>
</s:Envelope>`;

  const res = await fetch(controlUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset="utf-8"',
      SOAPACTION: `"${AVTRANSPORT_URN}#${action}"`
    },
    body: envelope,
    signal: AbortSignal.timeout(8000)
  });

  const text = await res.text();
  if (!res.ok) {
    const errDesc = extractXmlTag(text, 'errorDescription') || `HTTP ${res.status}`;
    throw new Error(`Error DLNA (${action}): ${errDesc}`);
  }
  return text;
}

function buildDidlMetadata({ title, streamUrl, mimeType, subtitleUrl }) {
  const safeTitle = escapeXml(title || 'LocalWebtor Stream');
  const safeUrl = escapeXml(streamUrl);
  const safeMime = escapeXml(mimeType || 'video/mp4');
  const protocolInfo = `http-get:*:${safeMime}:DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000`;

  let subNodes = '';
  if (subtitleUrl) {
    const safeSub = escapeXml(subtitleUrl);
    subNodes = `
      <res protocolInfo="http-get:*:text/srt:*">${safeSub}</res>
      <sec:CaptionInfoEx sec:type="srt">${safeSub}</sec:CaptionInfoEx>
      <sec:CaptionInfo sec:type="srt">${safeSub}</sec:CaptionInfo>`;
  }

  return `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:sec="http://www.sec.co.kr/">
  <item id="0" parentID="-1" restricted="1">
    <dc:title>${safeTitle}</dc:title>
    <upnp:class>object.item.videoItem</upnp:class>
    <res protocolInfo="${protocolInfo}">${safeUrl}</res>${subNodes}
  </item>
</DIDL-Lite>`;
}

export async function dlnaCast({ controlUrl, streamUrl, title, mimeType, subtitleUrl }) {
  // Stop any previous playback cleanly (ignore errors if idle)
  try {
    await soapRequest(controlUrl, 'Stop', '<InstanceID>0</InstanceID>');
  } catch { /* ignore */ }

  const didl = buildDidlMetadata({ title, streamUrl, mimeType, subtitleUrl });
  await soapRequest(
    controlUrl,
    'SetAVTransportURI',
    `<InstanceID>0</InstanceID>
     <CurrentURI>${escapeXml(streamUrl)}</CurrentURI>
     <CurrentURIMetaData>${escapeXml(didl)}</CurrentURIMetaData>`
  );

  await soapRequest(
    controlUrl,
    'Play',
    '<InstanceID>0</InstanceID><Speed>1</Speed>'
  );
}

export async function dlnaPlay(controlUrl) {
  await soapRequest(controlUrl, 'Play', '<InstanceID>0</InstanceID><Speed>1</Speed>');
}

export async function dlnaPause(controlUrl) {
  await soapRequest(controlUrl, 'Pause', '<InstanceID>0</InstanceID>');
}

export async function dlnaStop(controlUrl) {
  await soapRequest(controlUrl, 'Stop', '<InstanceID>0</InstanceID>');
}

function formatHms(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(sec)}`;
}

function parseHms(hms) {
  const parts = String(hms || '').split(':').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 0;
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

export async function dlnaSeek(controlUrl, targetSeconds) {
  await soapRequest(
    controlUrl,
    'Seek',
    `<InstanceID>0</InstanceID><Unit>REL_TIME</Unit><Target>${formatHms(targetSeconds)}</Target>`
  );
}

export async function dlnaGetStatus(controlUrl) {
  const [posXml, transXml] = await Promise.all([
    soapRequest(controlUrl, 'GetPositionInfo', '<InstanceID>0</InstanceID>').catch(() => ''),
    soapRequest(controlUrl, 'GetTransportInfo', '<InstanceID>0</InstanceID>').catch(() => '')
  ]);

  const relTime = extractXmlTag(posXml, 'RelTime') || '00:00:00';
  const trackDuration = extractXmlTag(posXml, 'TrackDuration') || '00:00:00';
  const transportState = extractXmlTag(transXml, 'CurrentTransportState') || 'UNKNOWN';

  return {
    state: transportState,
    relTime,
    trackDuration,
    positionSeconds: parseHms(relTime),
    durationSeconds: parseHms(trackDuration)
  };
}
