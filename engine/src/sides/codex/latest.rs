//! Codex's latest rate-limit record, read ahead of the scan (plan-usage::REQ-009/AC-03): the rollouts under the walk's
//! trees, newest modification first, each read backwards from its end to the last line that holds Codex's own rate-limit
//! record with an event time. A record is written into its rollout no later than the file's modification time, so once the
//! best event time found is at or past the next rollout's modification time, no rollout left can hold a later one, and
//! the read stops there. A cold rollout is passed over: Codex compresses only one untouched for seven days. The scan's
//! own reading, by the whole-file rule (token-stats.ts `latestCodexReading`), replaces this one when it lands.

use std::fs::File;
use std::io::{Read as _, Seek, SeekFrom};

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
        if f.path.ends_with(".jsonl.zst") {
            continue;
        }
        if let Some((at, text)) = last_record(&f.path, date_parse) {
            if best.as_ref().is_none_or(|(held, _)| at > *held) {
                best = Some((at, text));
            }
        }
    }
    best
}

/// Every rollout below `dir` with its modification time; a directory that cannot be listed gives none
fn list(dir: &str, out: &mut Vec<Listed>) {
    let Some(entries) = walk::entries(dir) else { return };
    for entry in entries {
        if entry.kind == walk::Kind::Directory {
            list(&entry.path, out);
        } else if super::walk::is_rollout(&entry.name) {
            if let Some(st) = walk::stat(&entry.path) {
                out.push(Listed { path: entry.path, mtime_ms: st.mtime_ms });
            }
        }
    }
}

/// The last line of a plain rollout that is an `event_msg` of type `token_count` holding Codex's own `rate_limits` with an
/// event time it can read: that time and the record's text. A last line with no line feed is still being written and is
/// not read, as the parse does not read it. None when no line holds one, or the file cannot be read. A line longer than
/// the line reader's limit (read.rs `LINE_MAX`) ends the read with none, as the parse fails such a file, before more of
/// it is held: so that one such line costs this read its own file and never the process.
fn last_record(path: &str, date_parse: &mut dyn FnMut(&[u16]) -> f64) -> Option<(f64, String)> {
    let max = crate::seams::line_max(path, crate::read::LINE_MAX);
    let mut file = File::open(path).ok()?;
    let mut end = file.seek(SeekFrom::End(0)).ok()?;
    // The bytes from `end` to the next line feed, which end a line whose start is not read yet: the chunks they came in,
    // the latest read first, so that each byte is copied once more only when its line is whole
    let mut held: Vec<Vec<u8>> = Vec::new();
    let mut held_len = 0usize;
    // Whether the bytes after the last line feed seen are a line cut short (none seen yet: the file's own end)
    let mut at_file_end = true;
    // A line made of `head` and the bytes held after it, in file order
    let joined = |head: &[u8], held: &mut Vec<Vec<u8>>| -> Vec<u8> {
        let mut line = head.to_vec();
        for part in held.drain(..).rev() {
            line.extend_from_slice(&part);
        }
        line
    };
    loop {
        let start = end.saturating_sub(STEP);
        let mut chunk = vec![0u8; (end - start) as usize];
        file.seek(SeekFrom::Start(start)).ok()?;
        file.read_exact(&mut chunk).ok()?;
        // Whole lines are those after a line feed; the part before the first one waits for the next chunk, unless this
        // chunk starts the file
        let mut cut = chunk.len();
        while let Some(i) = chunk[..cut].iter().rposition(|&b| b == b'\n') {
            let whole = !at_file_end;
            at_file_end = false;
            if cut - (i + 1) + held_len > max {
                return None;
            }
            let found = if held.is_empty() {
                if whole { record(&chunk[i + 1..cut], date_parse) } else { None }
            } else {
                let line = joined(&chunk[i + 1..cut], &mut held);
                held_len = 0;
                if whole { record(&line, date_parse) } else { None }
            };
            cut = i;
            if found.is_some() {
                return found;
            }
        }
        if cut + held_len > max {
            return None;
        }
        if start == 0 {
            // The file's first line, when one line feed ends it
            if at_file_end {
                return None;
            }
            let line = joined(&chunk[..cut], &mut held);
            return record(&line, date_parse);
        }
        chunk.truncate(cut);
        held_len += cut;
        held.push(chunk);
        end = start;
    }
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
