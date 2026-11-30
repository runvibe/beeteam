use std::net::{IpAddr, Ipv4Addr, SocketAddr};

use anyhow::{anyhow, Result};

// A full 256 KiB Markdown note can expand to six bytes per scalar in JSON.
pub const DEFAULT_BODY_LIMIT_BYTES: usize = 2 * 1024 * 1024;
pub const DEFAULT_MCP_PATH: &str = "/mcp";

#[derive(Clone, Debug)]
pub enum CorsConfig {
    Permissive,
    Restricted(Vec<String>),
}

impl CorsConfig {
    fn from_env() -> Self {
        match std::env::var("APP_CORS_ALLOW_ORIGINS") {
            Ok(value) => {
                let origins = parse_csv_env(&value);
                if origins.iter().any(|origin| origin == "*") {
                    return CorsConfig::Permissive;
                }
                CorsConfig::Restricted(origins)
            }
            Err(_) => CorsConfig::Permissive,
        }
    }
}

#[derive(Clone, Debug)]
pub struct McpConfig {
    pub enabled: bool,
    pub path: String,
    pub cors: CorsConfig,
}

impl McpConfig {
    fn from_env() -> Self {
        let enabled = cfg!(feature = "mcp") && parse_env_bool("MCP_ENABLED").unwrap_or(true);
        let path = std::env::var("MCP_PATH")
            .ok()
            .map(|value| normalize_path(&value))
            .unwrap_or_else(|| DEFAULT_MCP_PATH.to_string());
        let cors = match std::env::var("MCP_ALLOWED_ORIGINS") {
            Ok(value) => {
                let origins = parse_csv_env(&value);
                if origins.iter().any(|origin| origin == "*") {
                    CorsConfig::Permissive
                } else {
                    CorsConfig::Restricted(origins)
                }
            }
            Err(_) => CorsConfig::Permissive,
        };

        Self {
            enabled,
            path,
            cors,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum DatabaseDriver {
    Postgres,
    #[default]
    Sqlite,
}
impl DatabaseDriver {
    pub fn parse(driver: &str, url: &str) -> Result<Self> {
        let normalized = driver.trim().to_ascii_lowercase();
        let driver = if normalized.is_empty() {
            "sqlite"
        } else {
            &normalized
        };
        match driver {
            "postgres" if url.starts_with("postgres://") || url.starts_with("postgresql://") => {
                Ok(Self::Postgres)
            }
            "sqlite" if url.starts_with("sqlite:") => Ok(Self::Sqlite),
            "postgres" | "sqlite" => Err(anyhow!(
                "DATABASE_DRIVER and DATABASE_URL scheme do not match"
            )),
            _ => Err(anyhow!("DATABASE_DRIVER must be postgres or sqlite")),
        }
    }
}

#[derive(Clone, Debug)]
pub struct AppConfig {
    pub database_url: String,
    pub database_driver: DatabaseDriver,
    pub host: IpAddr,
    pub port: u16,
    pub cors: CorsConfig,
    pub body_limit_bytes: usize,
    pub otel_enabled: bool,
    pub mcp: McpConfig,
}

impl AppConfig {
    pub fn from_env() -> Result<Self> {
        let explicit_url = std::env::var("DATABASE_URL").ok();
        let configured_driver = std::env::var("DATABASE_DRIVER").ok();
        let driver = configured_driver
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| {
                if explicit_url.as_deref().is_some_and(|url| {
                    url.starts_with("postgres://") || url.starts_with("postgresql://")
                }) {
                    "postgres"
                } else {
                    "sqlite"
                }
            });
        let database_url = match explicit_url {
            Some(url) => url,
            None if driver.trim().eq_ignore_ascii_case("sqlite") => {
                let home = std::env::home_dir().ok_or_else(|| {
                    anyhow!("Cannot resolve user home; set DATABASE_URL explicitly")
                })?;
                default_sqlite_url(&home)?
            }
            None => {
                return Err(anyhow!(
                    "DATABASE_URL is required for an explicit non-SQLite driver"
                ))
            }
        };
        let database_driver = DatabaseDriver::parse(driver, &database_url)?;

        let host = std::env::var("APP_HOST")
            .ok()
            .and_then(|value| value.parse::<IpAddr>().ok())
            .unwrap_or(IpAddr::V4(Ipv4Addr::LOCALHOST));

        let port = std::env::var("APP_PORT")
            .ok()
            .and_then(|value| value.parse::<u16>().ok())
            .unwrap_or(59865);

        let cors = CorsConfig::from_env();
        let body_limit_bytes = std::env::var("APP_BODY_LIMIT_BYTES")
            .ok()
            .and_then(|value| value.parse::<usize>().ok())
            .filter(|value| *value > 0)
            .unwrap_or(DEFAULT_BODY_LIMIT_BYTES);
        let otel_enabled = otel_enabled_from_env();
        let mcp = McpConfig::from_env();

        Ok(Self {
            database_url,
            database_driver,
            host,
            port,
            cors,
            body_limit_bytes,
            otel_enabled,
            mcp,
        })
    }

    pub fn listen_addr(&self) -> Result<SocketAddr> {
        Ok(SocketAddr::new(self.host, self.port))
    }

    pub fn mcp_endpoint_url(&self) -> Option<String> {
        #[cfg(feature = "mcp")]
        {
            self.mcp
                .enabled
                .then(|| format!("http://{}:{}{}", self.host, self.port, self.mcp.path))
        }

        #[cfg(not(feature = "mcp"))]
        {
            None
        }
    }
}

/// Resolve only: creating directories belongs to the persistence adapter.
fn default_sqlite_url(home: &std::path::Path) -> Result<String> {
    let path = home.join(".beeteam").join("beeteam.sql");
    let file = url::Url::from_file_path(&path)
        .map_err(|_| anyhow!("User home must be an absolute filesystem path"))?;
    let encoded = if let Some(host) = file.host_str() {
        format!("//{host}{}", file.path())
    } else if cfg!(windows) {
        file.path().trim_start_matches('/').to_string()
    } else {
        file.path().to_string()
    };
    Ok(format!("sqlite://{encoded}"))
}

pub fn otel_enabled_from_env() -> bool {
    parse_env_bool("OTEL_ENABLED").unwrap_or(false)
}

fn parse_env_bool(key: &str) -> Option<bool> {
    let value = std::env::var(key).ok()?;
    match value.trim().to_ascii_lowercase().as_str() {
        "1" | "true" | "yes" | "on" => Some(true),
        "0" | "false" | "no" | "off" => Some(false),
        _ => None,
    }
}

fn parse_csv_env(value: &str) -> Vec<String> {
    value
        .split(',')
        .filter_map(|entry| {
            let trimmed = entry.trim();
            (!trimmed.is_empty()).then(|| trimmed.to_string())
        })
        .collect()
}

fn normalize_path(value: &str) -> String {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return DEFAULT_MCP_PATH.to_string();
    }

    let with_prefix = if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        format!("/{trimmed}")
    };

    if with_prefix.len() > 1 && with_prefix.ends_with('/') {
        with_prefix.trim_end_matches('/').to_string()
    } else {
        with_prefix
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{LazyLock, Mutex};

    use super::{otel_enabled_from_env, AppConfig, CorsConfig, DEFAULT_MCP_PATH};

    static ENV_LOCK: LazyLock<Mutex<()>> = LazyLock::new(|| Mutex::new(()));

    #[test]
    fn listen_address_defaults_and_explicit_port_feed_mcp_endpoint() {
        let _guard = ENV_LOCK.lock().unwrap();
        let _url = EnvVarGuard::set("DATABASE_URL", "postgres://localhost/test");
        let _driver = EnvVarGuard::unset("DATABASE_DRIVER");
        let _host = EnvVarGuard::unset("APP_HOST");
        let _port = EnvVarGuard::unset("APP_PORT");
        let _mcp = EnvVarGuard::set("MCP_ENABLED", "true");
        let _path = EnvVarGuard::set("MCP_PATH", "/mcp");
        let config = AppConfig::from_env().unwrap();
        assert_eq!(config.listen_addr().unwrap().to_string(), "127.0.0.1:59865");
        #[cfg(feature = "mcp")]
        assert_eq!(
            config.mcp_endpoint_url().as_deref(),
            Some("http://127.0.0.1:59865/mcp")
        );
        let _port = EnvVarGuard::set("APP_PORT", "23456");
        let config = AppConfig::from_env().unwrap();
        assert_eq!(config.listen_addr().unwrap().to_string(), "127.0.0.1:23456");
        #[cfg(feature = "mcp")]
        assert_eq!(
            config.mcp_endpoint_url().as_deref(),
            Some("http://127.0.0.1:23456/mcp")
        );
    }

    #[test]
    fn database_driver_defaults_and_matching_sqlite_are_accepted() {
        let _guard = ENV_LOCK.lock().unwrap();
        let _url = EnvVarGuard::set("DATABASE_URL", "postgres://localhost/test");
        let _driver = EnvVarGuard::unset("DATABASE_DRIVER");
        assert_eq!(
            AppConfig::from_env().unwrap().database_driver,
            super::DatabaseDriver::Postgres
        );
        {
            let _driver = EnvVarGuard::set("DATABASE_DRIVER", " SQLite ");
            let _url = EnvVarGuard::set("DATABASE_URL", "sqlite::memory:");
            assert_eq!(
                AppConfig::from_env().unwrap().database_driver,
                super::DatabaseDriver::Sqlite
            );
        }
        let _driver = EnvVarGuard::set("DATABASE_DRIVER", "postgres");
        let _url = EnvVarGuard::set("DATABASE_URL", "sqlite::memory:");
        assert!(AppConfig::from_env().is_err());
    }

    #[test]
    fn rejects_unknown_database_driver_and_mismatched_url() {
        let _guard = ENV_LOCK.lock().unwrap();
        let _url = EnvVarGuard::set("DATABASE_URL", "postgres://localhost/test");
        {
            let _driver = EnvVarGuard::set("DATABASE_DRIVER", "mysql");
            assert!(AppConfig::from_env().is_err());
        }
        let _driver = EnvVarGuard::set("DATABASE_DRIVER", "sqlite");
        assert!(AppConfig::from_env().is_err());
    }

    #[test]
    fn otel_is_disabled_by_default() {
        let _guard = ENV_LOCK.lock().expect("env lock");
        let _env_guard = EnvVarGuard::unset("OTEL_ENABLED");

        assert!(!otel_enabled_from_env());
    }

    #[test]
    fn otel_can_be_disabled_via_env() {
        let _guard = ENV_LOCK.lock().expect("env lock");
        let _env_guard = EnvVarGuard::set("OTEL_ENABLED", "false");

        assert!(!otel_enabled_from_env());
    }

    #[test]
    fn invalid_enable_value_keeps_otel_disabled() {
        let _guard = ENV_LOCK.lock().expect("env lock");
        let _env_guard = EnvVarGuard::set("OTEL_ENABLED", "maybe");

        assert!(!otel_enabled_from_env());
    }

    #[test]
    fn mcp_defaults_are_applied() {
        let _guard = ENV_LOCK.lock().expect("env lock");
        let _database_url = EnvVarGuard::set("DATABASE_URL", "postgres://localhost/template");
        let _mcp_enabled = EnvVarGuard::unset("MCP_ENABLED");
        let _mcp_path = EnvVarGuard::unset("MCP_PATH");
        let _mcp_allowed_origins = EnvVarGuard::unset("MCP_ALLOWED_ORIGINS");
        let _app_host = EnvVarGuard::unset("APP_HOST");

        let config = AppConfig::from_env().expect("config should parse");

        assert_eq!(config.mcp.enabled, cfg!(feature = "mcp"));
        assert_eq!(config.mcp.path, DEFAULT_MCP_PATH);
        assert!(matches!(config.mcp.cors, CorsConfig::Permissive));
    }

    #[test]
    fn mcp_path_and_allowed_origins_are_normalized() {
        let _guard = ENV_LOCK.lock().expect("env lock");
        let _database_url = EnvVarGuard::set("DATABASE_URL", "postgres://localhost/template");
        let _mcp_path = EnvVarGuard::set("MCP_PATH", " custom/mcp/ ");
        let _mcp_allowed_origins = EnvVarGuard::set(
            "MCP_ALLOWED_ORIGINS",
            " http://localhost:6274 , http://127.0.0.1:6274 ",
        );

        let config = AppConfig::from_env().expect("config should parse");

        assert_eq!(config.mcp.path, "/custom/mcp");
        match config.mcp.cors {
            CorsConfig::Restricted(origins) => assert_eq!(
                origins,
                vec![
                    "http://localhost:6274".to_string(),
                    "http://127.0.0.1:6274".to_string()
                ]
            ),
            CorsConfig::Permissive => panic!("expected restricted MCP origins"),
        }
    }

    #[test]
    fn mcp_wildcard_enables_permissive_cors() {
        let _guard = ENV_LOCK.lock().expect("env lock");
        let _database_url = EnvVarGuard::set("DATABASE_URL", "postgres://localhost/template");
        let _mcp_allowed_origins = EnvVarGuard::set("MCP_ALLOWED_ORIGINS", "*");

        let config = AppConfig::from_env().expect("config should parse");

        assert!(matches!(config.mcp.cors, CorsConfig::Permissive));
    }

    #[test]
    #[cfg(not(feature = "mcp"))]
    fn mcp_endpoint_url_is_absent_without_mcp_feature() {
        let _guard = ENV_LOCK.lock().expect("env lock");
        let _database_url = EnvVarGuard::set("DATABASE_URL", "postgres://localhost/template");
        let _mcp_enabled = EnvVarGuard::set("MCP_ENABLED", "true");
        let _app_host = EnvVarGuard::set("APP_HOST", "0.0.0.0");
        let _app_port = EnvVarGuard::set("APP_PORT", "3000");
        let _mcp_path = EnvVarGuard::set("MCP_PATH", "/custom-mcp");

        let config = AppConfig::from_env().expect("config should parse");

        assert_eq!(config.mcp_endpoint_url(), None);
    }

    #[test]
    #[cfg(feature = "mcp")]
    fn mcp_endpoint_url_is_reported_when_enabled() {
        let _guard = ENV_LOCK.lock().expect("env lock");
        let _database_url = EnvVarGuard::set("DATABASE_URL", "postgres://localhost/template");
        let _mcp_enabled = EnvVarGuard::set("MCP_ENABLED", "true");
        let _app_host = EnvVarGuard::set("APP_HOST", "0.0.0.0");
        let _app_port = EnvVarGuard::set("APP_PORT", "3000");
        let _mcp_path = EnvVarGuard::set("MCP_PATH", "/custom-mcp");

        let config = AppConfig::from_env().expect("config should parse");

        assert_eq!(
            config.mcp_endpoint_url().as_deref(),
            Some("http://0.0.0.0:3000/custom-mcp")
        );
    }

    #[test]
    fn sqlite_driver_default_and_explicit_runtime_overrides() {
        let _guard = ENV_LOCK.lock().unwrap();
        assert_eq!(
            super::DatabaseDriver::default(),
            super::DatabaseDriver::Sqlite
        );
        assert_eq!(
            super::DatabaseDriver::parse("", "sqlite::memory:").unwrap(),
            super::DatabaseDriver::Sqlite
        );
        let _url = EnvVarGuard::set("DATABASE_URL", "sqlite::memory:");
        let _driver = EnvVarGuard::unset("DATABASE_DRIVER");
        let _mcp = EnvVarGuard::set("MCP_ENABLED", "false");
        let _otel = EnvVarGuard::set("OTEL_ENABLED", "true");
        let _host = EnvVarGuard::set("APP_HOST", "0.0.0.0");
        let _port = EnvVarGuard::set("APP_PORT", "23456");
        let config = AppConfig::from_env().unwrap();
        assert_eq!(config.database_driver, super::DatabaseDriver::Sqlite);
        assert_eq!(config.database_url, "sqlite::memory:");
        assert!(!config.mcp.enabled);
        assert!(config.otel_enabled);
        assert_eq!(config.listen_addr().unwrap().to_string(), "0.0.0.0:23456");
    }

    #[test]
    fn no_environment_uses_home_database_without_creating_files() {
        let _guard = ENV_LOCK.lock().unwrap();
        let home = tempfile::tempdir().unwrap();
        let home_path = home.path().join("space ? # ü");
        let home_text = home_path.to_str().unwrap();
        let _home = EnvVarGuard::set(
            if cfg!(windows) { "USERPROFILE" } else { "HOME" },
            home_text,
        );
        let _vars: Vec<_> = [
            "DATABASE_URL",
            "DATABASE_DRIVER",
            "APP_HOST",
            "APP_PORT",
            "MCP_ENABLED",
            "OTEL_ENABLED",
        ]
        .into_iter()
        .map(EnvVarGuard::unset)
        .collect();
        let config = AppConfig::from_env().unwrap();
        assert_eq!(config.database_driver, super::DatabaseDriver::Sqlite);
        assert_eq!(config.listen_addr().unwrap().to_string(), "127.0.0.1:59865");
        assert!(!config.otel_enabled);
        assert_eq!(config.mcp.enabled, cfg!(feature = "mcp"));
        let options: sqlx::sqlite::SqliteConnectOptions = config.database_url.parse().unwrap();
        assert_eq!(
            options.get_filename(),
            home_path.join(".beeteam").join("beeteam.sql")
        );
        assert!(!home_path.exists());
        let _driver = EnvVarGuard::set("DATABASE_DRIVER", "postgres");
        assert!(AppConfig::from_env()
            .unwrap_err()
            .to_string()
            .contains("DATABASE_URL"));
    }

    struct EnvVarGuard {
        key: &'static str,
        original: Option<String>,
    }

    impl EnvVarGuard {
        fn set(key: &'static str, value: &str) -> Self {
            let original = std::env::var(key).ok();
            std::env::set_var(key, value);
            Self { key, original }
        }

        fn unset(key: &'static str) -> Self {
            let original = std::env::var(key).ok();
            std::env::remove_var(key);
            Self { key, original }
        }
    }

    impl Drop for EnvVarGuard {
        fn drop(&mut self) {
            if let Some(value) = self.original.as_ref() {
                std::env::set_var(self.key, value);
            } else {
                std::env::remove_var(self.key);
            }
        }
    }
}
