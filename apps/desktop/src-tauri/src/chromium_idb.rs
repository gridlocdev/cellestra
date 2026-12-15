//! Reads the records of an IndexedDB database as Chromium keeps it: LevelDB with its own key order, and values in V8's
//! serialization format. Only what the Electron version stored is understood: objects of strings, numbers and bytes.

use rusty_leveldb::{Cmp, DB, LdbIterator, Options};
use serde_json::{Map, Number, Value, json};
use std::cmp::Ordering;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::rc::Rc;

use base64::Engine;
use base64::prelude::BASE64_STANDARD;

/// Within a store, the records and the list of the blobs that hold their larger values.
const RECORDS: u64 = 1;
const BLOBS: u64 = 3;
/// How deep a value may nest before it can't be one of ours.
const MAX_DEPTH: u32 = 16;

/// Reads bytes from the front. Every call is None once they run out.
#[derive(Clone, Copy)]
struct Bytes<'a>(&'a [u8]);

impl<'a> Bytes<'a> {
    fn take(&mut self, count: usize) -> Option<&'a [u8]> {
        let (taken, rest) = self.0.split_at_checked(count)?;
        self.0 = rest;
        Some(taken)
    }

    fn byte(&mut self) -> Option<u8> {
        self.take(1).map(|b| b[0])
    }

    /// A fixed number of bytes, the lowest first.
    fn number(&mut self, count: usize) -> Option<u64> {
        Some(self.take(count)?.iter().rev().fold(0, |n, b| n << 8 | u64::from(*b)))
    }

    fn varint(&mut self) -> Option<u64> {
        let mut found = 0;
        for shift in (0..64).step_by(7) {
            let b = self.byte()?;
            found |= u64::from(b & 0x7f) << shift;
            if b < 0x80 {
                return Some(found);
            }
        }
        None
    }

    fn length(&mut self) -> Option<usize> {
        usize::try_from(self.varint()?).ok()
    }
}

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct Prefix {
    database: u64,
    store: u64,
    index: u64,
}

/// A key starts with the numbers of its database, store and index; the first byte says how long each is.
fn split_key(key: &[u8]) -> Option<(Prefix, &[u8])> {
    let mut bytes = Bytes(key);
    let lengths = usize::from(bytes.byte()?);
    let database = bytes.number((lengths >> 5) + 1)?;
    let store = bytes.number((lengths >> 2 & 7) + 1)?;
    let index = bytes.number((lengths & 3) + 1)?;
    Some((Prefix { database, store, index }, bytes.0))
}

/// The text of a string key, as UTF-16 with the high byte first, which orders as the bytes do.
fn string_key(key: &[u8]) -> Option<&[u8]> {
    let mut bytes = Bytes(key);
    if bytes.byte()? != 1 {
        return None;
    }
    let length = bytes.length()?.checked_mul(2)?;
    bytes.take(length)
}

/// The order Chromium keeps its keys in. Every key of the old app's stores is a string.
struct KeyOrder;

impl Cmp for KeyOrder {
    fn cmp(&self, a: &[u8], b: &[u8]) -> Ordering {
        let (Some((at, a_key)), Some((bt, b_key))) = (split_key(a), split_key(b)) else { return a.cmp(b) };
        at.cmp(&bt).then_with(|| match (string_key(a_key), string_key(b_key)) {
            (Some(x), Some(y)) if at.store != 0 => x.cmp(y),
            _ => a_key.cmp(b_key),
        })
    }

    fn find_shortest_sep(&self, from: &[u8], _to: &[u8]) -> Vec<u8> {
        from.into()
    }

    fn find_short_succ(&self, key: &[u8]) -> Vec<u8> {
        key.into()
    }

    fn id(&self) -> &'static str {
        "idb_cmp1"
    }
}

/// Every record in the database at `folder` (a copy: opening it writes to it) that can be read. `blobs` is the folder
/// beside it with the larger values.
pub fn read_records(folder: &Path, blobs: &Path) -> Result<Vec<Value>, String> {
    let options =
        Options { create_if_missing: false, cmp: Rc::new(Box::new(KeyOrder)), ..Options::default() };
    let mut db = DB::open(folder, options).map_err(|e| e.to_string())?;
    let mut entries = db.new_iter().map_err(|e| e.to_string())?;
    let mut values = Vec::new();
    let mut lists = HashMap::new();
    while let Some((key, value)) = entries.next() {
        let Some((at, own)) = split_key(&key).filter(|(at, _)| at.database != 0 && at.store != 0) else {
            continue;
        };
        match at.index {
            RECORDS => values.push((at, own.to_vec(), value.to_vec())),
            BLOBS => {
                lists.insert((at.database, at.store, own.to_vec()), value.to_vec());
            }
            _ => {}
        }
    }
    let records = values.iter().filter_map(|(at, own, value)| {
        let list = lists.get(&(at.database, at.store, own.clone()));
        let record = record(value, |n| {
            let number = *blob_numbers(list?)?.get(n)?;
            std::fs::read(blob_file(blobs, at.database, number)).ok()
        });
        if record.is_none() {
            eprintln!("Skipped a record of the last version that could not be read.");
        }
        record
    });
    Ok(records.collect())
}

fn blob_file(folder: &Path, database: u64, number: u64) -> PathBuf {
    folder
        .join(format!("{database:x}"))
        .join(format!("{:02x}", number >> 8 & 0xff))
        .join(format!("{number:x}"))
}

/// The numbers of a record's blobs. Files and file handles are left out: the old app stored none.
fn blob_numbers(list: &[u8]) -> Option<Vec<u64>> {
    let mut bytes = Bytes(list);
    let mut numbers = Vec::new();
    while !bytes.0.is_empty() {
        if bytes.byte()? != 0 {
            return None;
        }
        numbers.push(bytes.varint()?);
        let kind = bytes.length()?.checked_mul(2)?;
        bytes.take(kind)?;
        bytes.varint()?;
    }
    Some(numbers)
}

/// A stored value: its version, then V8's format, perhaps compressed or kept in a blob.
fn record(stored: &[u8], blob: impl Fn(usize) -> Option<Vec<u8>>) -> Option<Value> {
    let mut bytes = Bytes(stored);
    bytes.varint()?;
    let mut value = bytes.0.to_vec();
    if let Some(wrapped) = value.strip_prefix(&[0xff, 0x11, 0x01]) {
        let mut bytes = Bytes(wrapped);
        bytes.varint()?;
        value = blob(bytes.length()?)?;
    }
    if let Some(compressed) = value.strip_prefix(&[0xff, 0x11, 0x02]) {
        value = snap::raw::Decoder::new().decompress_vec(compressed).ok()?;
    }
    deserialize(&value)
}

/// V8's serialization format, as JSON. Bytes become `{ "$bytes": "<base64>" }`, and `undefined` is left out.
fn deserialize(value: &[u8]) -> Option<Value> {
    let mut bytes = Bytes(value);
    // Blink's version and V8's, each after 0xff; between them may be where the trailer is.
    while bytes.0.first() == Some(&0xff) {
        bytes.byte()?;
        bytes.varint()?;
        if bytes.0.first() == Some(&0xfe) {
            bytes.take(1 + 8 + 4)?;
        }
    }
    read_value(&mut bytes, 0)?
}

/// The outer None is a value this can't read; the inner one is `undefined`.
#[allow(clippy::option_option)]
fn read_value(bytes: &mut Bytes, depth: u32) -> Option<Option<Value>> {
    if depth > MAX_DEPTH {
        return None;
    }
    let tag = loop {
        match bytes.byte()? {
            0 => {} // padding
            tag => break tag,
        }
    };
    Some(Some(match tag {
        b'_' => return Some(None),
        b'0' => Value::Null,
        b'T' => Value::Bool(true),
        b'F' => Value::Bool(false),
        b'I' => {
            let n = bytes.varint()?;
            // The lowest bit is the sign.
            json!((n >> 1).cast_signed() ^ -(n & 1).cast_signed())
        }
        b'U' => json!(bytes.varint()?),
        b'N' => Value::Number(Number::from_f64(f64::from_bits(bytes.number(8)?))?),
        b'"' => {
            let length = bytes.length()?;
            Value::String(bytes.take(length)?.iter().map(|b| char::from(*b)).collect())
        }
        b'c' => {
            let length = bytes.length()?;
            let units: Vec<u16> =
                bytes.take(length)?.as_chunks().0.iter().map(|c| u16::from_le_bytes(*c)).collect();
            Value::String(String::from_utf16(&units).ok()?)
        }
        b'S' => {
            let length = bytes.length()?;
            Value::String(String::from_utf8(bytes.take(length)?.into()).ok()?)
        }
        b'B' => {
            let length = bytes.length()?;
            let buffer = bytes.take(length)?;
            json!({ "$bytes": BASE64_STANDARD.encode(view(bytes, buffer)?) })
        }
        b'o' => read_object(bytes, depth)?,
        _ => return None,
    }))
}

/// The part of `buffer` that the view after it shows, or all of it.
fn view<'a>(bytes: &mut Bytes, buffer: &'a [u8]) -> Option<&'a [u8]> {
    if bytes.0.first() != Some(&b'V') {
        return Some(buffer);
    }
    bytes.take(2)?; // the tag, and which kind of array it is
    let (start, length) = (bytes.length()?, bytes.length()?);
    bytes.varint()?; // flags
    buffer.get(start..start.checked_add(length)?)
}

fn read_object(bytes: &mut Bytes, depth: u32) -> Option<Value> {
    let mut object = Map::new();
    loop {
        if bytes.0.first() == Some(&b'{') {
            bytes.byte()?;
            return (bytes.length()? >= object.len()).then_some(Value::Object(object));
        }
        let Some(Value::String(name)) = read_value(bytes, depth + 1)? else { return None };
        if let Some(value) = read_value(bytes, depth + 1)? {
            object.insert(name, value);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_each_kind_of_value() {
        let one = |bytes: &[u8]| deserialize(&[&[0xff, 0x15, 0xff, 0x0f], bytes].concat());
        assert_eq!(one(b"I\x03"), Some(json!(-2)));
        assert_eq!(one(b"U\xac\x02"), Some(json!(300)));
        assert_eq!(one(b"N\0\0\0\0\0\0\xf8\x3f"), Some(json!(1.5)));
        assert_eq!(one(b"\0c\x04\x3c\xd8\x89\xdf"), Some(json!("🎉")));
        assert_eq!(one(b"\"\x02\xe9!"), Some(json!("é!")));
        assert_eq!(one(b"o\"\x01aT\"\x01b_\"\x01c0{\x03"), Some(json!({ "a": true, "c": null })));
        assert_eq!(one(b"B\x04abcdVB\x01\x02\0"), Some(json!({ "$bytes": "YmM=" })));
    }

    #[test]
    fn damaged_values_are_nothing_and_never_a_panic() {
        for bad in [
            &b""[..],
            b"\xff",
            b"o",
            b"o\"\x05a",
            b"\"\xff\xff\xff\xff\xff\xff\xff\xff\xff\x01",
            b"?",
            b"B\x02a",
        ] {
            assert_eq!(deserialize(bad), None);
            assert_eq!(record(bad, |_| None), None);
        }
        assert_eq!(deserialize(&b"o\"\x01a".repeat(40)), None);
        assert_eq!(record(b"\x01\xff\x11\x02nonsense", |_| None), None);
        assert_eq!(record(b"\x01\xff\x11\x01\x05\x00", |_| None), None);
    }

    #[test]
    fn keys_are_ordered_by_store_then_text() {
        // Store 1, records, "b" and "aa": the length in front doesn't count.
        let b = [0, 1, 1, 1, 1, 1, 0, b'b'];
        let aa = [0, 1, 1, 1, 1, 2, 0, b'a', 0, b'a'];
        let other_store = [0, 1, 2, 1, 1, 1, 0, b'a'];
        assert_eq!(KeyOrder.cmp(&aa, &b), Ordering::Less);
        assert_eq!(KeyOrder.cmp(&other_store, &b), Ordering::Greater);
        assert_eq!(KeyOrder.cmp(&b, &b), Ordering::Equal);
        assert_eq!(KeyOrder.cmp(&[], &b), Ordering::Less);
    }
}
