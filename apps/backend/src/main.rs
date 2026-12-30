mod admin;
mod config;
mod history;
mod incidents;
mod model;
mod monitor;
mod public;

use std::{
    path::{Path, PathBuf},
    sync::Arc,
};

use base64::{Engine, engine::general_purpose::STANDARD};
use chrono::Utc;
use config::Config;
use history::HistoryStore;
use incidents::IncidentStore;
use model::{Category, Service, ServiceStatus, Snapshot};
use tokio::sync::{Mutex, RwLock, watch};

struct Checks {
    categories: Vec<Category>,
    history: HistoryStore,
}

pub struct AppState {
    checks: RwLock<Checks>,
    incidents: IncidentStore,
    updates: watch::Sender<Arc<Snapshot>>,
    publishing: Mutex<()>,
}

impl AppState {
    async fn snapshot(&self) -> Snapshot {
        let incidents = self.incidents.list().await;
        snapshot(&*self.checks.read().await, incidents)
    }

    async fn publish(&self) {
        let _publishing = self.publishing.lock().await;
        self.updates.send_replace(Arc::new(self.snapshot().await));
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::from_default_env()
                .add_directive("methanium_status=info".parse()?),
        )
        .init();
    let config_path = std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .unwrap_or_else(|| "config.toml".into());
    let config = Arc::new(Config::load(&config_path)?);
    let state_dir = PathBuf::from(&config.state_dir);
    tokio::fs::create_dir_all(&state_dir).await?;

    let checks = Checks {
        categories: load_categories(&config)?,
        history: HistoryStore::load(state_dir.join("history.json")).await?,
    };
    let incidents = IncidentStore::load(state_dir.join("incidents.json")).await?;
    let (updates, _) = watch::channel(Arc::new(snapshot(&checks, incidents.list().await)));
    let state = Arc::new(AppState {
        checks: RwLock::new(checks),
        incidents,
        updates,
        publishing: Mutex::new(()),
    });

    tokio::spawn(monitor::run(Arc::clone(&config), Arc::clone(&state)));

    let admin_address = (config.admin_address, config.admin_port).into();
    let admin = admin::serve(
        admin_address,
        PathBuf::from(&config.frontend_dir),
        Arc::clone(&state),
    );
    let public = public::serve(
        (config.public_address, config.public_port).into(),
        PathBuf::from(&config.frontend_dir),
        state,
    );
    tokio::try_join!(admin, public)?;
    Ok(())
}

fn snapshot(checks: &Checks, incidents: Vec<model::Incident>) -> Snapshot {
    let generated_at = Utc::now();
    let mut categories = checks.categories.clone();
    for service in categories
        .iter_mut()
        .flat_map(|category| &mut category.services)
    {
        service.history = checks.history.view(&service.id, generated_at.date_naive());
    }
    Snapshot {
        categories,
        incidents,
        generated_at,
    }
}

fn load_categories(config: &Config) -> Result<Vec<Category>, std::io::Error> {
    config
        .categories
        .iter()
        .map(|category| {
            Ok(Category {
                id: category.id.clone(),
                name: category.name.clone(),
                logo: logo_data_url(Path::new(&category.logo))?,
                services: category
                    .services
                    .iter()
                    .map(|service| Service {
                        id: service.id.clone(),
                        name: service.name.clone(),
                        url: service.url.clone(),
                        check_http3: service.check_http3,
                        status: ServiceStatus::Unknown,
                        status_code: None,
                        latency_ms: None,
                        error: None,
                        checked_at: None,
                        history: model::History::default(),
                    })
                    .collect(),
            })
        })
        .collect()
}

fn logo_data_url(path: &Path) -> Result<String, std::io::Error> {
    let media_type = match path.extension().and_then(|value| value.to_str()) {
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("jpg" | "jpeg") => "image/jpeg",
        _ => "application/octet-stream",
    };
    Ok(format!(
        "data:{media_type};base64,{}",
        STANDARD.encode(std::fs::read(path)?)
    ))
}
