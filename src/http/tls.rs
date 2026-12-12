//! HTTPS out of the box: on first start the server creates its own certificate authority
//! (`rootCA.pem` + `rootCA-key.pem`) and on every start a new server certificate from it for
//! the PC's current addresses, so IP changes only need a restart. Devices trust the CA once
//! (GUIDE.md, served at `/rootCA.crt`). The CA only signs local addresses (name constraints),
//! so a stolen CA key can't impersonate other websites.
//! A certificate without our CA key next to it (e.g. from mkcert via tls-setup.ps1) is the
//! user's own and is used as it is.

use std::net::{IpAddr, Ipv4Addr, ToSocketAddrs};

use anyhow::{Context, Result};
use rcgen::{
    BasicConstraints, CertificateParams, CidrSubnet, DistinguishedName, DnType, ExtendedKeyUsagePurpose, GeneralSubtree, IsCa, Issuer, KeyPair,
    KeyUsagePurpose, NameConstraints, PKCS_ECDSA_P256_SHA256, SerialNumber,
};
use time::{Duration, OffsetDateTime};

use crate::config::Paths;

const CA_YEARS: i64 = 20;
/// Apple refuses server certificates valid for longer than 398 days.
const CERT_DAYS: i64 = 397;
/// Networks the CA may sign addresses in: private ranges, CGNAT/Tailscale and loopback.
const NETWORKS: [([u8; 4], u8); 5] = [([10, 0, 0, 0], 8), ([172, 16, 0, 0], 12), ([192, 168, 0, 0], 16), ([100, 64, 0, 0], 10), ([127, 0, 0, 0], 8)];
/// `local` covers every mDNS name such as `desktop-pc.local`.
const DNS_NAMES: [&str; 2] = ["localhost", "local"];

/// Creates what is missing. Errors leave the server on plain HTTP (or the old certificate).
pub fn ensure(paths: &Paths) {
    let ca_key = paths.data_dir.join(CA_KEY_FILE);
    let own = ca_key.exists();
    if !own && paths.cert.exists() && paths.key.exists() {
        return;
    }
    if let Err(e) = issue(paths, &ca_key) {
        crate::log::error(&format!("Could not create the HTTPS certificate: {e:#}"));
    }
}

/// Never served; `/rootCA.crt` only reads `rootCA.pem`.
pub const CA_KEY_FILE: &str = "rootCA-key.pem";

fn issue(paths: &Paths, ca_key_path: &std::path::Path) -> Result<()> {
    let ca_key = if ca_key_path.exists() {
        KeyPair::from_pem(&std::fs::read_to_string(ca_key_path)?).context("rootCA-key.pem is invalid")?
    } else {
        let key = KeyPair::generate_for(&PKCS_ECDSA_P256_SHA256)?;
        std::fs::write(ca_key_path, key.serialize_pem())?;
        key
    };
    if !paths.root_ca.exists() {
        std::fs::write(&paths.root_ca, ca_params(&ca_key)?.self_signed(&ca_key)?.pem())?;
        crate::log::info("Created the certificate authority for HTTPS");
    }
    // Same name and key as the stored CA certificate, which is all a signature needs.
    let issuer = Issuer::new(ca_params(&ca_key)?, ca_key);

    let names = local_names();
    let mut params = CertificateParams::new(names.clone())?;
    params.distinguished_name = name("RustyTouchDeck");
    params.serial_number = Some(serial());
    params.not_before = OffsetDateTime::now_utc() - Duration::days(1);
    params.not_after = OffsetDateTime::now_utc() + Duration::days(CERT_DAYS);
    params.key_usages = vec![KeyUsagePurpose::DigitalSignature];
    params.extended_key_usages = vec![ExtendedKeyUsagePurpose::ServerAuth];
    params.use_authority_key_identifier_extension = true;
    let key = KeyPair::generate_for(&PKCS_ECDSA_P256_SHA256)?;
    let cert = params.signed_by(&key, &issuer)?;
    std::fs::write(&paths.key, key.serialize_pem())?;
    std::fs::write(&paths.cert, cert.pem())?;
    crate::log::info(&format!("HTTPS certificate for {}", names.join(", ")));
    Ok(())
}

fn ca_params(key: &KeyPair) -> Result<CertificateParams> {
    let mut params = CertificateParams::default();
    // Unique per PC, so phones that trust several of them don't mix them up; derived from the
    // key, so the server certificates issued later carry exactly this name.
    params.distinguished_name = name(&format!("RustyTouchDeck CA {:08x}", fnv(key.public_key_raw()) as u32));
    params.serial_number = Some(serial());
    params.is_ca = IsCa::Ca(BasicConstraints::Constrained(0));
    params.key_usages = vec![KeyUsagePurpose::KeyCertSign, KeyUsagePurpose::CrlSign, KeyUsagePurpose::DigitalSignature];
    let now = OffsetDateTime::now_utc();
    params.not_before = now - Duration::days(1);
    params.not_after = now + Duration::days(365 * CA_YEARS);
    let mut permitted: Vec<GeneralSubtree> = DNS_NAMES.iter().map(|n| GeneralSubtree::DnsName(n.to_string())).collect();
    permitted.extend(NETWORKS.iter().map(|(ip, prefix)| GeneralSubtree::IpAddress(CidrSubnet::from_v4_prefix(*ip, *prefix))));
    params.name_constraints = Some(NameConstraints { permitted_subtrees: permitted, excluded_subtrees: Vec::new() });
    Ok(params)
}

fn name(common_name: &str) -> DistinguishedName {
    let mut dn = DistinguishedName::new();
    dn.push(DnType::OrganizationName, "RustyTouchDeck");
    dn.push(DnType::CommonName, common_name);
    dn
}

fn serial() -> SerialNumber {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).expect("Random source unavailable");
    // Positive number in DER.
    bytes[0] &= 0x7f;
    SerialNumber::from(bytes.to_vec())
}

fn fnv(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |h, b| (h ^ *b as u64).wrapping_mul(0x0100_0000_01b3))
}

/// Addresses devices may use: the PC's IPv4 addresses inside `NETWORKS` (others would make the
/// whole certificate invalid under the CA's constraints), `<pc>.local` and localhost.
fn local_names() -> Vec<String> {
    let host = std::env::var("COMPUTERNAME").unwrap_or_default().to_lowercase();
    let mut ips: Vec<Ipv4Addr> = (host.as_str(), 0)
        .to_socket_addrs()
        .into_iter()
        .flatten()
        .filter_map(|a| match a.ip() {
            IpAddr::V4(ip) => Some(ip),
            IpAddr::V6(_) => None,
        })
        .chain(crate::platform::lan_ip().and_then(|ip| ip.parse().ok()))
        .chain([Ipv4Addr::LOCALHOST])
        .filter(|ip| allowed(*ip))
        .collect();
    ips.sort();
    ips.dedup();
    let mut names: Vec<String> = ips.iter().map(Ipv4Addr::to_string).collect();
    if !host.is_empty() && host.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        names.push(format!("{host}.local"));
    }
    names.push("localhost".into());
    names
}

fn allowed(ip: Ipv4Addr) -> bool {
    let ip = u32::from(ip);
    NETWORKS.iter().any(|(net, prefix)| {
        let mask = u32::MAX.checked_shl(32 - *prefix as u32).unwrap_or(0);
        ip & mask == u32::from_be_bytes(*net) & mask
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn networks() {
        for ok in ["192.168.178.24", "10.1.2.3", "172.31.0.1", "100.100.1.1", "127.0.0.1"] {
            assert!(allowed(ok.parse().unwrap()), "{ok}");
        }
        for bad in ["8.8.8.8", "172.32.0.1", "169.254.1.1", "100.128.0.1", "192.169.0.1"] {
            assert!(!allowed(bad.parse().unwrap()), "{bad}");
        }
    }

    #[test]
    fn creates_once_and_renews_server_certificate() {
        let dir = std::env::temp_dir().join(format!("rtd-tls-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let paths = test_paths(&dir);
        ensure(&paths);
        let ca = std::fs::read(&paths.root_ca).unwrap();
        let cert = std::fs::read(&paths.cert).unwrap();
        assert!(dir.join(CA_KEY_FILE).exists() && paths.key.exists());
        ensure(&paths);
        assert_eq!(std::fs::read(&paths.root_ca).unwrap(), ca, "the CA stays");
        assert_ne!(std::fs::read(&paths.cert).unwrap(), cert, "a new server certificate");

        // Without our CA key the certificate is the user's own and stays untouched.
        std::fs::remove_file(dir.join(CA_KEY_FILE)).unwrap();
        let cert = std::fs::read(&paths.cert).unwrap();
        ensure(&paths);
        assert_eq!(std::fs::read(&paths.cert).unwrap(), cert);
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn test_paths(dir: &std::path::Path) -> Paths {
        Paths {
            data_dir: dir.to_path_buf(),
            config: dir.join("config.toml"),
            layouts: dir.join("layouts"),
            legacy_layout: dir.join("layout.json"),
            sessions: dir.join("sessions.json"),
            images: dir.join("images"),
            sounds: dir.join("sounds"),
            log: dir.join("log"),
            cert: dir.join("cert.pem"),
            key: dir.join("key.pem"),
            root_ca: dir.join("rootCA.pem"),
        }
    }
}
