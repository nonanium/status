use std::{collections::BTreeMap, io::ErrorKind, path::PathBuf};

use chrono::{Days, NaiveDate};
use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;

use crate::model::{Day, History, ServiceStatus};

const VISIBLE_DAYS: u64 = 90;

#[derive(Deserialize, Serialize)]
struct Record {
    since: NaiveDate,
    last: NaiveDate,
    // Fully operational days before `last` are omitted.
    days: Vec<Day>,
}

pub struct HistoryStore {
    path: PathBuf,
    records: BTreeMap<String, Record>,
}

impl HistoryStore {
    pub async fn load(path: PathBuf) -> std::io::Result<Self> {
        let records: BTreeMap<String, Record> = match tokio::fs::read(&path).await {
            Ok(contents) => serde_json::from_slice(&contents).map_err(|error| {
                std::io::Error::other(format!("failed to parse {}: {error}", path.display()))
            })?,
            Err(error) if error.kind() == ErrorKind::NotFound => BTreeMap::new(),
            Err(error) => return Err(error),
        };
        Ok(Self { path, records })
    }

    pub fn view(&self, id: &str, today: NaiveDate) -> History {
        let Some(record) = self.records.get(id) else {
            return History::default();
        };
        let first = today - Days::new(VISIBLE_DAYS - 1);
        let start = record.days.partition_point(|day| day.date < first);
        let mut days: Vec<_> = record.days[start..]
            .iter()
            .take_while(|day| day.date <= today)
            .filter(|day| !day.is_clean())
            .cloned()
            .collect();
        if record.last < today {
            days.extend(
                first
                    .max(record.last + Days::new(1))
                    .iter_days()
                    .take_while(|date| *date <= today)
                    .map(Day::empty),
            );
        }
        History {
            since: Some(record.since),
            days,
        }
    }

    pub fn record(&mut self, id: &str, today: NaiveDate, status: ServiceStatus) {
        let record = self.records.entry(id.to_owned()).or_insert_with(|| Record {
            since: today,
            last: today,
            days: vec![Day::empty(today)],
        });
        record.advance(today);
        if let Some(day) = record.days.last_mut() {
            day.checks += 1;
            day.failed += u32::from(status != ServiceStatus::Online);
        }
    }

    pub async fn persist(&self) -> std::io::Result<()> {
        let temporary = self.path.with_extension("json.tmp");
        let mut file = tokio::fs::File::create(&temporary).await?;
        file.write_all(&serde_json::to_vec(&self.records)?).await?;
        file.sync_all().await?;
        drop(file);
        tokio::fs::rename(temporary, &self.path).await
    }
}

impl Record {
    fn advance(&mut self, today: NaiveDate) {
        if self.last >= today {
            return;
        }
        self.days.retain(|day| !day.is_clean());
        self.days.extend(
            self.last
                .iter_days()
                .skip(1)
                .take_while(|date| *date <= today)
                .map(Day::empty),
        );
        self.last = today;
    }
}
