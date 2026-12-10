//! The write-back of Codex's sign-in after a refresh (plan-usage::REQ-012/AC-04), as Codex's own `persist_tokens` and
//! file store do it (`openai/codex` at `e03a0405`, `codex-rs/login/src/auth/manager.rs` and `storage.rs`): an exclusive
//! lock on `auth.lock` in Codex's directory, created if absent, held over a fresh read of `auth.json` and its
//! replacement by a new file readable by its owner alone, synced and renamed over it. What replaces it is made by the
//! caller from the text it read; here it is written only while `auth.json` still holds exactly that text, so a change
//! Codex made meanwhile is never written over.

use std::fs::{self, File, OpenOptions};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};

/// Under the lock, replaces `auth.json` in `home` by `replacement` when it holds `expected` byte for byte: true when
/// written, false when it holds anything else or is gone, in which case nothing is written
pub(crate) fn replace_sign_in(home: &Path, expected: &[u8], replacement: &[u8]) -> io::Result<bool> {
    let lock = OpenOptions::new().read(true).write(true).create(true).truncate(false).open(home.join("auth.lock"))?;
    lock.lock()?;
    let file = home.join("auth.json");
    let current = match fs::read(&file) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e),
    };
    if current != expected {
        return Ok(false);
    }
    let temporary = home.join(format!(".auth.json.tmp-{}", std::process::id()));
    let written = write_private(&temporary, replacement).and_then(|()| fs::rename(&temporary, &file));
    if written.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    // The lock is released as `lock` is dropped, after the rename
    written.map(|()| true)
}

fn write_private(path: &PathBuf, text: &[u8]) -> io::Result<()> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut out: File = match options.open(path) {
        // A file left by a run of this process id that ended mid-write
        Err(e) if e.kind() == ErrorKind::AlreadyExists => {
            fs::remove_file(path)?;
            options.open(path)?
        }
        opened => opened?,
    };
    out.write_all(text)?;
    out.sync_all()
}
