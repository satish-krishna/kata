//! Every live run's events, kept by the backend so a session opened later shows the whole run.

use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;

/// One event of a run with its position in the run.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HistoryEntry {
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub seq: u64,
    #[cfg_attr(feature = "ts", ts(type = "import(\"./kata-events\").KataEvent"))]
    pub event: Value,
}

/// How many ended runs keep their history. A page that learned of a run just before it ended still reads
/// the whole run; past these, nothing asks for it: a page follows only the runs the backend names live.
pub const KEPT_ENDED: usize = 8;

#[derive(Default)]
pub struct RunHistory {
    runs: Mutex<HashMap<u64, Vec<Value>>>,
    /// The ended runs whose history is still kept, oldest first.
    ended: Mutex<VecDeque<u64>>,
}

impl RunHistory {
    /// Append one event to the run's history. The answer is the event's
    /// position in the run, counted from 0: the number the relayed event carries.
    pub fn push(&self, run_id: u64, event: &Value) -> u64 {
        let mut runs = self.runs.lock().unwrap();
        let list = runs.entry(run_id).or_default();
        list.push(event.clone());
        list.len() as u64 - 1
    }

    /// Every event of the run, from its start, in the order they were pushed, each with its position.
    pub fn replay(&self, run_id: u64) -> Vec<HistoryEntry> {
        let runs = self.runs.lock().unwrap();
        runs.get(&run_id)
            .map(|v| {
                v.iter()
                    .enumerate()
                    .map(|(seq, e)| HistoryEntry {
                        seq: seq as u64,
                        event: e.clone(),
                    })
                    .collect()
            })
            .unwrap_or_default()
    }

    /// The run ended and its reader took its last replay. Its history is kept for the latest
    /// [`KEPT_ENDED`] ended runs, then dropped.
    pub fn finish(&self, run_id: u64) {
        let mut ended = self.ended.lock().unwrap();
        if ended.contains(&run_id) {
            return;
        }
        ended.push_back(run_id);
        let mut runs = self.runs.lock().unwrap();
        while ended.len() > KEPT_ENDED {
            if let Some(old) = ended.pop_front() {
                runs.remove(&old);
            }
        }
    }
}

/// The id of a run's transcript: the stem of the path in its first `transcript: <path>` log event.
pub fn transcript_run_id(events: &[Value]) -> Option<String> {
    events.iter().find_map(|e| {
        if e["type"] != "log" {
            return None;
        }
        let path = e["message"].as_str()?.strip_prefix("transcript: ")?.trim();
        let file = path.rsplit(['\\', '/']).next()?;
        let stem = file.rsplit_once('.').map_or(file, |(stem, _)| stem);
        (!stem.is_empty()).then(|| stem.to_string())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn replay_returns_every_event_from_the_start_in_order() {
        let h = RunHistory::default();
        let events = vec![
            json!({"type": "run.started"}),
            json!({"type": "assistant.text", "text": "a"}),
            json!({"type": "assistant.text", "text": "b"}),
        ];
        for e in &events {
            h.push(1, e);
        }
        let replayed: Vec<Value> = h.replay(1).into_iter().map(|e| e.event).collect();
        assert_eq!(replayed, events);
        assert!(h.replay(2).is_empty());
    }

    #[test]
    fn every_event_gets_its_position_in_its_own_run() {
        let h = RunHistory::default();
        let seqs: Vec<u64> = (0..3)
            .map(|n| h.push(1, &json!({"type": "turn", "n": n})))
            .collect();
        assert_eq!(seqs, vec![0, 1, 2]);
        assert_eq!(h.push(2, &json!({"type": "run.started"})), 0);
        assert_eq!(h.push(1, &json!({"type": "turn", "n": 3})), 3);
        let entries = h.replay(1);
        assert_eq!(
            entries.iter().map(|e| e.seq).collect::<Vec<_>>(),
            vec![0, 1, 2, 3]
        );
        assert_eq!(entries[2].event, json!({"type": "turn", "n": 2}));
    }

    #[test]
    fn the_transcript_of_a_run_is_the_stem_of_its_first_transcript_log() {
        let events = vec![
            json!({"type": "log", "level": "warn", "message": "other"}),
            json!({"type": "log", "level": "warn", "message": r"transcript: C:\Users\x\.kata\runs\abc-1.jsonl"}),
        ];
        assert_eq!(transcript_run_id(&events), Some("abc-1".to_string()));
        assert_eq!(transcript_run_id(&events[..1]), None);
    }

    #[test]
    fn an_ended_run_is_dropped_once_newer_ended_runs_push_it_out() {
        let h = RunHistory::default();
        let total = KEPT_ENDED as u64 + 2;
        // Run 0 stays live throughout.
        h.push(0, &json!({"type": "run.started"}));
        for id in 1..=total {
            h.push(id, &json!({"type": "run.started"}));
            h.push(id, &json!({"type": "run.completed"}));
            h.finish(id);
        }
        // The two oldest ended runs are gone; the latest KEPT_ENDED still replay in full.
        assert!(h.replay(1).is_empty());
        assert!(h.replay(2).is_empty());
        for id in 3..=total {
            assert_eq!(h.replay(id).len(), 2, "run {id}");
        }
        // A live run is never dropped, however many runs end.
        assert_eq!(h.replay(0).len(), 1);
    }
}
