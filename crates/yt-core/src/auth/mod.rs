pub mod client;
pub mod session;
pub mod signer;

pub use client::AuthClient;
#[cfg(feature = "os-keyring")]
pub use session::KeyringSessionStore;
pub use session::{
    AccountSessionVault, CachingSessionStore, FileSessionStore, GoogleSession,
    InMemorySessionStore, MultiAccountSessionStore, SessionStore,
};
pub use signer::{build_auth_headers, sapisidhash, YOUTUBE_ORIGIN, YOUTUBE_WEB_CLIENT_VERSION};
