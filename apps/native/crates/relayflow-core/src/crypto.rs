use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use rsa::pkcs8::DecodePublicKey;
use rsa::rand_core::OsRng;
use rsa::{Oaep, RsaPublicKey};
use sha2::Sha256;

use crate::error::CoreError;

/// Encrypts a UTF-8 password using RSA-OAEP (SHA-256) and returns base64 ciphertext,
/// matching `CryptoService.decryptPassword` in `@chat-app/gateway`.
pub fn encrypt_password(public_key_pem: &str, password: &str) -> Result<String, CoreError> {
    let public_key = RsaPublicKey::from_public_key_pem(public_key_pem)
        .map_err(|err| CoreError::Crypto(format!("invalid SPKI PEM public key: {err}")))?;

    let padding = Oaep::new::<Sha256>();
    let ciphertext = public_key
        .encrypt(&mut OsRng, padding, password.as_bytes())
        .map_err(|err| CoreError::Crypto(format!("RSA-OAEP encryption failed: {err}")))?;

    Ok(BASE64.encode(ciphertext))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rsa::pkcs8::EncodePublicKey;
    use rsa::RsaPrivateKey;

    #[test]
    fn rsa_oaep_sha256_round_trip() {
        let mut rng = OsRng;
        let private_key = RsaPrivateKey::new(&mut rng, 2048).expect("generate 2048-bit key");
        let pem = private_key
            .to_public_key()
            .to_public_key_pem(rsa::pkcs8::LineEnding::LF)
            .expect("encode SPKI PEM");

        let secret = "Sup3rSecret!Password";
        let encrypted_b64 = encrypt_password(&pem, secret).expect("encrypt password");
        let raw_ciphertext = BASE64.decode(encrypted_b64).expect("valid base64");

        let decrypted = private_key
            .decrypt(Oaep::new::<Sha256>(), &raw_ciphertext)
            .expect("decrypt password");

        assert_eq!(String::from_utf8(decrypted).expect("utf-8"), secret);
    }
}
