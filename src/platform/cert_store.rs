//! Trust of the server's CA (`rootCA.pem`) in Windows for the current user, toggled in the tray,
//! so browsers on this PC open the deck without a warning. Optional on purpose: whoever leaves it
//! off clicks through the browser warning instead. Windows itself asks before a root is added or
//! removed, so nothing changes without the user's confirmation.

use std::ffi::c_void;
use std::path::Path;

use anyhow::{Context, Result, anyhow};
use windows::Win32::Foundation::ERROR_CANCELLED;
use windows::Win32::Security::Cryptography::*;
use windows::core::{HRESULT, PCWSTR, w};

/// Trusted root certification authorities.
const ROOT: PCWSTR = w!("ROOT");
/// Intermediate certification authorities, where Windows' import wizard puts a CA by itself.
const INTERMEDIATE: PCWSTR = w!("CA");

fn der(pem_path: &Path) -> Option<Vec<u8>> {
    let pem = std::fs::read_to_string(pem_path).ok()?;
    let base64: String = pem.lines().filter(|l| !l.starts_with("-----")).collect();
    crate::http::files::decode_base64(&base64)
}

struct Store(HCERTSTORE);

impl Store {
    fn open(name: PCWSTR) -> Result<Self> {
        unsafe { CertOpenSystemStoreW(None, name) }.map(Store).context("Cannot open the certificate store")
    }

    /// The same certificate in this store; the caller frees or deletes it.
    fn find(&self, der: &[u8]) -> Option<*mut CERT_CONTEXT> {
        unsafe {
            let wanted = CertCreateCertificateContext(X509_ASN_ENCODING, der);
            if wanted.is_null() {
                return None;
            }
            let found = CertFindCertificateInStore(self.0, X509_ASN_ENCODING, 0, CERT_FIND_EXISTING, Some(wanted as *const c_void), None);
            let _ = CertFreeCertificateContext(Some(wanted));
            (!found.is_null()).then_some(found)
        }
    }

    fn contains(&self, der: &[u8]) -> bool {
        self.find(der).map(|c| unsafe { CertFreeCertificateContext(Some(c)) }).is_some()
    }

    fn remove(&self, der: &[u8]) -> Result<()> {
        match self.find(der) {
            // Frees the context too.
            Some(c) => unsafe { CertDeleteCertificateFromStore(c) }.map_err(Into::into),
            None => Ok(()),
        }
    }
}

impl Drop for Store {
    fn drop(&mut self) {
        let _ = unsafe { CertCloseStore(Some(self.0), 0) };
    }
}

pub fn available(pem_path: &Path) -> bool {
    der(pem_path).is_some()
}

pub fn is_trusted(pem_path: &Path) -> bool {
    der(pem_path).is_some_and(|der| Store::open(ROOT).is_ok_and(|s| s.contains(&der)))
}

/// Adds or removes the CA. Saying No in Windows' confirmation is no error.
pub fn set_trusted(pem_path: &Path, trust: bool) -> Result<()> {
    let der = der(pem_path).ok_or_else(|| anyhow!("{} is missing or invalid", pem_path.display()))?;
    let root = Store::open(ROOT)?;
    let result = if trust {
        unsafe { CertAddEncodedCertificateToStore(Some(root.0), X509_ASN_ENCODING, &der, CERT_STORE_ADD_USE_EXISTING, None) }.map_err(Into::into)
    } else {
        root.remove(&der)
    };
    match result {
        Err(e) if e.downcast_ref::<windows::core::Error>().is_some_and(|e| e.code() == HRESULT::from_win32(ERROR_CANCELLED.0)) => return Ok(()),
        Err(e) => return Err(e),
        Ok(()) => {}
    }
    // A copy among the intermediate CAs (Windows' import wizard on "automatic") does nothing useful.
    if let Ok(intermediate) = Store::open(INTERMEDIATE) {
        let _ = intermediate.remove(&der);
    }
    crate::log::info(if trust { "Certificate trusted on this PC" } else { "Certificate no longer trusted on this PC" });
    Ok(())
}
