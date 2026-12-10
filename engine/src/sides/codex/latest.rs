//! Codex's latest rate-limit record, read ahead of the scan (plan-usage::REQ-009/AC-03): the rollouts under the walk's
//! trees, newest modification first, each read backwards from its end to the last line that holds Codex's own rate-limit
//! record with an event time. A record is written into its rollout no later than the file's modification time, so once the
//! best event time found is at or past the next rollout's modification time, no rollout left can hold a later one, and
//! the read stops there. A cold rollout is passed over: Codex compresses only one untouched for seven days. The scan's
//! own reading, by the whole-file rule (token-stats.ts `latestCodexReading`), replaces this one when it lands.

use std::fs::File;
use std::io::{Read as _, Seek, SeekFrom};

use memchr::memmem;

use super::line;
use crate::json;
use crate::text;
use crate::walk;

/// How much of a rollout is read at a time, backwards from its end
const STEP: u64 = 256 * 1024;

/// A rollout with its modification time
struct Listed {
    path: String,
    mtime_ms: f64,
}

/// The latest record across the rollouts under `trees`: its event time and its `rate_limits` text; None when no plain
/// rollout holds one. `date_parse` is JavaScript's own `Date.parse`, as the parse reads event times with it.
pub(super) fn latest(trees: &[String], date_parse: &mut dyn FnMut(&[u16]) -> f64) -> Option<(f64, String)> {
    let mut listed = Vec::new();
    for tree in trees {
        list(tree, &mut listed);
    }
    // Newest first; a tie keeps the listing's order
    listed.sort_by(|a, b| b.mtime_ms.total_cmp(&a.mtime_ms));
    let mut best: Option<(f64, String)> = None;
    for f in &listed {
        if best.as_ref().is_some_and(|(at, _)| *at >= f.mtime_ms) {
            break;
        }
        if let Some((at, text)) = last_record(&f.path, date_parse) {
            if best.as_ref().is_none_or(|(held, _)| at > *held) {
                best = Some((at, text));
            }
        }
    }
    best
}

/// Every plain rollout below `dir` with its modification time; a directory that cannot be listed gives none. A cold
/// rollout is not looked at, not even for its modification time: on a long-used machine most rollouts are cold.
fn list(dir: &str, out: &mut Vec<Listed>) {
    let Some(entries) = walk::entries(dir) else { return };
    for entry in entries {
        if entry.kind == walk::Kind::Directory {
            list(&entry.path, out);
        } else if super::walk::is_rollout(&entry.name) && !entry.name.ends_with(".jsonl.zst") {
            if let Some(st) = walk::stat(&entry.path) {
                out.push(Listed { path: entry.path, mtime_ms: st.mtime_ms });
            }
        }
    }
}

/// The names a line must hold, as written, to be a record (`record`): Codex writes its rollouts with serde_json, which
/// escapes no letter or underscore, so a record always holds them as written
const NAMES: [&[u8]; 2] = [b"\"token_count\"", b"\"rate_limits\""];
/// How many bytes of a line's start are kept to find a name across two reads: one fewer than the longest name
const SEAM: usize = 12;

/// What is known of a line whose start is not read yet, its bytes not held: its length so far, which names it holds, and
/// its first bytes read so far, to find a name across the next read
#[derive(Default)]
struct Pending {
    len: usize,
    holds: [bool; 2],
    head: Vec<u8>,
}

impl Pending {
    /// Takes `part`, the bytes just before those seen so far
    fn take(&mut self, part: &[u8]) {
        let mut seam = part[part.len().saturating_sub(SEAM)..].to_vec();
        seam.extend_from_slice(&self.head);
        for (held, name) in self.holds.iter_mut().zip(NAMES) {
            *held = *held || memmem::find(part, name).is_some() || memmem::find(&seam, name).is_some();
        }
        self.len += part.len();
        let mut head = part[..part.len().min(SEAM)].to_vec();
        head.extend_from_slice(&self.head[..(SEAM - head.len()).min(self.head.len())]);
        self.head = head;
    }
}

/// The last line of a plain rollout that is an `event_msg` of type `token_count` holding Codex's own `rate_limits` with an
/// event time it can read: that time and the record's text. A last line with no line feed is still being written and is
/// not read, as the parse does not read it. None when no line holds one, or the file cannot be read. A line longer than
/// the line reader's limit (read.rs `LINE_MAX`) ends the read with none, as the parse fails such a file.
///
/// The file is read backwards a step at a time into one buffer, and a line is held only once it is whole and holds both
/// names a record holds (`NAMES`), read again from the file then when it spans more than one step: the lines on the way
/// back to a record are mostly the session's own, some of them megabytes long, and none of them is held or parsed.
fn last_record(path: &str, date_parse: &mut dyn FnMut(&[u16]) -> f64) -> Option<(f64, String)> {
    let max = crate::seams::line_max(path, crate::read::LINE_MAX);
    let mut file = File::open(path).ok()?;
    let mut end = file.seek(SeekFrom::End(0)).ok()?;
    let mut buf = vec![0u8; STEP.min(end) as usize];
    // The line whose start is not read yet, and the file offset its bytes end at
    let mut pending = Pending::default();
    let mut line_end = end;
    // Whether the pending line is cut short (no line feed seen yet: the file's own end)
    let mut at_file_end = true;
    loop {
        let start = end.saturating_sub(STEP);
        let chunk = &mut buf[..(end - start) as usize];
        file.seek(SeekFrom::Start(start)).ok()?;
        file.read_exact(chunk).ok()?;
        let mut cut = chunk.len();
        while let Some(i) = chunk[..cut].iter().rposition(|&b| b == b'\n') {
            let part = &chunk[i + 1..cut];
            let within = pending.len == 0;
            pending.take(part);
            if pending.len > max {
                return None;
            }
            let whole = !at_file_end;
            at_file_end = false;
            if whole && pending.holds.iter().all(|&held| held) {
                let found = if within {
                    record(part, date_parse)
                } else {
                    let line = read_range(&mut file, start + i as u64 + 1, line_end)?;
                    record(&line, date_parse)
                };
                if found.is_some() {
                    return found;
                }
            }
            pending = Pending::default();
            line_end = start + i as u64;
            cut = i;
        }
        let within = pending.len == 0;
        pending.take(&chunk[..cut]);
        if pending.len > max {
            return None;
        }
        if start == 0 {
            // The file's first line, when one line feed ends it
            if at_file_end || !pending.holds.iter().all(|&held| held) {
                return None;
            }
            return if within {
                record(&chunk[..cut], date_parse)
            } else {
                let line = read_range(&mut file, 0, line_end)?;
                record(&line, date_parse)
            };
        }
        end = start;
    }
}

/// The bytes of `file` from `from` to `to`
fn read_range(file: &mut File, from: u64, to: u64) -> Option<Vec<u8>> {
    let mut bytes = vec![0u8; (to - from) as usize];
    file.seek(SeekFrom::Start(from)).ok()?;
    file.read_exact(&mut bytes).ok()?;
    Some(bytes)
}

/// A line's record: Codex's own `rate_limits` on an `event_msg` of type `token_count`, with its event time
fn record(bytes: &[u8], date_parse: &mut dyn FnMut(&[u16]) -> f64) -> Option<(f64, String)> {
    if bytes.is_empty() {
        return None;
    }
    let decoded = text::line_text(bytes);
    let l = match line::read(&decoded) {
        Ok(json::Line::Object(l)) => l,
        _ => return None,
    };
    if !l.kind.is_some_and(|k| k.is("event_msg")) || !l.payload.kind.is_some_and(|k| k.is("token_count")) {
        return None;
    }
    let limits = l.payload.rate_limits.as_ref().filter(|r| r.codex)?;
    let at = l.timestamp.and_then(|t| text::time_value(&t.units(), date_parse))?;
    Some((at, limits.text.to_owned()))
}
