use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::time::Duration;

const SSDP_ADDR: &str = "239.255.255.250:1900";
const AVTRANSPORT_URN: &str = "urn:schemas-upnp-org:service:AVTransport:1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DlnaDevice {
    pub id: String,
    pub name: String,
    pub manufacturer: String,
    pub model_name: String,
    pub host: String,
    pub location: String,
    #[serde(rename = "controlUrl")]
    pub control_url: String,
}

pub fn get_local_lan_ip() -> String {
    if let Ok(socket) = UdpSocket::bind("0.0.0.0:0") {
        if socket.connect("8.8.8.8:80").is_ok() {
            if let Ok(local_addr) = socket.local_addr() {
                if let IpAddr::V4(ip) = local_addr.ip() {
                    if !ip.is_loopback() {
                        return ip.to_string();
                    }
                }
            }
        }
    }
    "127.0.0.1".to_string()
}

fn escape_xml(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn extract_tag(xml: &str, tag: &str) -> String {
    let open = format!("<{}", tag);
    let close = format!("</{}>", tag);
    let lower = xml.to_lowercase();
    let Some(start_idx) = lower.find(&open.to_lowercase()) else {
        return String::new();
    };
    let Some(gt_rel) = xml[start_idx..].find('>') else {
        return String::new();
    };
    let content_start = start_idx + gt_rel + 1;
    let Some(end_rel) = lower[content_start..].find(&close.to_lowercase()) else {
        return String::new();
    };
    xml[content_start..content_start + end_rel].trim().to_string()
}

fn parse_device_xml(xml: &str, location: &str) -> Option<DlnaDevice> {
    let friendly = extract_tag(xml, "friendlyName");
    let manufacturer = extract_tag(xml, "manufacturer");
    let model = extract_tag(xml, "modelName");
    let udn = extract_tag(xml, "UDN");

    let mut control_url = None;
    for chunk in xml.split("<service>").skip(1) {
        let block = chunk.split("</service>").next().unwrap_or("");
        let stype = extract_tag(block, "serviceType");
        if stype.contains("AVTransport") {
            let raw_ctrl = extract_tag(block, "controlURL");
            if !raw_ctrl.is_empty() {
                if let Ok(base) = reqwest::Url::parse(location) {
                    if let Ok(joined) = base.join(&raw_ctrl) {
                        control_url = Some(joined.to_string());
                        break;
                    }
                }
            }
        }
    }

    let control_url = control_url?;
    let host = reqwest::Url::parse(location)
        .ok()
        .and_then(|u| u.host_str().map(|s| s.to_string()))
        .unwrap_or_default();

    Some(DlnaDevice {
        id: if udn.is_empty() { location.to_string() } else { udn },
        name: if friendly.is_empty() { "TV DLNA".to_string() } else { friendly },
        manufacturer,
        model_name: model,
        host,
        location: location.to_string(),
        control_url,
    })
}

pub async fn discover_devices(timeout_ms: u64) -> Vec<DlnaDevice> {
    let locations: HashSet<String> = tokio::task::spawn_blocking(move || {
        let mut locs = HashSet::new();
        let Ok(sock) = UdpSocket::bind(SocketAddr::from((Ipv4Addr::UNSPECIFIED, 0))) else {
            return locs;
        };
        let _ = sock.set_read_timeout(Some(Duration::from_millis(250)));

        for st in [
            "urn:schemas-upnp-org:device:MediaRenderer:1",
            "urn:schemas-upnp-org:service:AVTransport:1",
            "ssdp:all",
        ] {
            let msg = format!(
                "M-SEARCH * HTTP/1.1\r\nHOST: {}\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: {}\r\n\r\n",
                SSDP_ADDR, st
            );
            let _ = sock.send_to(msg.as_bytes(), SSDP_ADDR);
        }

        let deadline = std::time::Instant::now() + Duration::from_millis(timeout_ms);
        let mut buf = [0u8; 4096];
        while std::time::Instant::now() < deadline {
            if let Ok((n, _)) = sock.recv_from(&mut buf) {
                if let Ok(text) = std::str::from_utf8(&buf[..n]) {
                    for line in text.lines() {
                        if line.to_ascii_lowercase().starts_with("location:") {
                            let loc = line[9..].trim().to_string();
                            if !loc.is_empty() {
                                locs.insert(loc);
                            }
                        }
                    }
                }
            }
        }
        locs
    })
    .await
    .unwrap_or_default();

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .unwrap_or_default();

    let mut devices = Vec::new();
    let mut seen_ctrl = HashSet::new();
    for loc in locations {
        if let Ok(resp) = client.get(&loc).send().await {
            if resp.status().is_success() {
                if let Ok(xml) = resp.text().await {
                    if let Some(dev) = parse_device_xml(&xml, &loc) {
                        if seen_ctrl.insert(dev.control_url.clone()) {
                            devices.push(dev);
                        }
                    }
                }
            }
        }
    }
    devices
}

async fn soap_request(control_url: &str, action: &str, body_xml: &str) -> Result<String, String> {
    let envelope = format!(
        r#"<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
  <s:Body>
    <u:{action} xmlns:u="{urn}">
      {body}
    </u:{action}>
  </s:Body>
</s:Envelope>"#,
        action = action,
        urn = AVTRANSPORT_URN,
        body = body_xml
    );

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .post(control_url)
        .header("Content-Type", "text/xml; charset=\"utf-8\"")
        .header("SOAPACTION", format!("\"{}#{}\"", AVTRANSPORT_URN, action))
        .body(envelope)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        let desc = extract_tag(&text, "errorDescription");
        return Err(format!(
            "Error DLNA ({}): {}",
            action,
            if desc.is_empty() { status.to_string() } else { desc }
        ));
    }
    Ok(text)
}

pub async fn cast_uri(
    control_url: &str,
    stream_url: &str,
    title: &str,
    mime_type: &str,
    subtitle_url: Option<&str>,
) -> Result<(), String> {
    let _ = soap_request(control_url, "Stop", "<InstanceID>0</InstanceID>").await;

    let sub_nodes = subtitle_url
        .map(|s| {
            let esc = escape_xml(s);
            format!(
                r#"<res protocolInfo="http-get:*:text/srt:*">{esc}</res><sec:CaptionInfoEx sec:type="srt">{esc}</sec:CaptionInfoEx><sec:CaptionInfo sec:type="srt">{esc}</sec:CaptionInfo><pv:subtitleFileUri>{esc}</pv:subtitleFileUri><pv:subtitleFileType>SRT</pv:subtitleFileType>"#
            )
        })
        .unwrap_or_default();

    let didl = format!(
        r#"<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:sec="http://www.sec.co.kr/" xmlns:pv="http://www.pv.com/pvns/"><item id="0" parentID="-1" restricted="1"><dc:title>{title}</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo="http-get:*:{mime}:DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000">{url}</res>{subs}</item></DIDL-Lite>"#,
        title = escape_xml(title),
        mime = escape_xml(mime_type),
        url = escape_xml(stream_url),
        subs = sub_nodes
    );

    let set_body = format!(
        "<InstanceID>0</InstanceID><CurrentURI>{}</CurrentURI><CurrentURIMetaData>{}</CurrentURIMetaData>",
        escape_xml(stream_url),
        escape_xml(&didl)
    );
    soap_request(control_url, "SetAVTransportURI", &set_body).await?;
    soap_request(control_url, "Play", "<InstanceID>0</InstanceID><Speed>1</Speed>").await?;
    Ok(())
}

pub async fn control(control_url: &str, action: &str, time_seconds: Option<u64>) -> Result<(), String> {
    match action {
        "play" => {
            soap_request(control_url, "Play", "<InstanceID>0</InstanceID><Speed>1</Speed>").await?;
        }
        "pause" => {
            soap_request(control_url, "Pause", "<InstanceID>0</InstanceID>").await?;
        }
        "stop" => {
            soap_request(control_url, "Stop", "<InstanceID>0</InstanceID>").await?;
        }
        "seek" => {
            let s = time_seconds.unwrap_or(0);
            let hms = format!("{:02}:{:02}:{:02}", s / 3600, (s % 3600) / 60, s % 60);
            soap_request(
                control_url,
                "Seek",
                &format!("<InstanceID>0</InstanceID><Unit>REL_TIME</Unit><Target>{}</Target>", hms),
            )
            .await?;
        }
        _ => return Err("Acción DLNA no soportada".to_string()),
    }
    Ok(())
}

pub async fn get_status(control_url: &str) -> serde_json::Value {
    let pos_xml = soap_request(control_url, "GetPositionInfo", "<InstanceID>0</InstanceID>")
        .await
        .unwrap_or_default();
    let trans_xml = soap_request(control_url, "GetTransportInfo", "<InstanceID>0</InstanceID>")
        .await
        .unwrap_or_default();

    let rel_time = extract_tag(&pos_xml, "RelTime");
    let track_duration = extract_tag(&pos_xml, "TrackDuration");
    let state = extract_tag(&trans_xml, "CurrentTransportState");

    let parse_hms = |hms: &str| -> u64 {
        let p: Vec<u64> = hms.split(':').filter_map(|x| x.parse().ok()).collect();
        if p.len() == 3 {
            p[0] * 3600 + p[1] * 60 + p[2]
        } else {
            0
        }
    };

    serde_json::json!({
        "state": if state.is_empty() { "UNKNOWN" } else { &state },
        "relTime": if rel_time.is_empty() { "00:00:00" } else { &rel_time },
        "trackDuration": if track_duration.is_empty() { "00:00:00" } else { &track_duration },
        "positionSeconds": parse_hms(&rel_time),
        "durationSeconds": parse_hms(&track_duration)
    })
}
