//! Stable local database identity, independent of administrative transfer enablement.
use anyhow::Result;
use uuid::Uuid;

pub async fn postgres(pool: &sqlx::PgPool) -> Result<Uuid> {
    sqlx::query(
        "INSERT INTO beeteam_installation(singleton,id) VALUES(true,$1) ON CONFLICT DO NOTHING",
    )
    .bind(Uuid::now_v7())
    .execute(pool)
    .await?;
    Ok(sqlx::query_scalar("SELECT id FROM beeteam_installation")
        .fetch_one(pool)
        .await?)
}
pub async fn sqlite(pool: &sqlx::SqlitePool) -> Result<Uuid> {
    sqlx::query("INSERT OR IGNORE INTO beeteam_installation(singleton,id) VALUES(1,$1)")
        .bind(Uuid::now_v7().to_string())
        .execute(pool)
        .await?;
    let id: String = sqlx::query_scalar("SELECT id FROM beeteam_installation")
        .fetch_one(pool)
        .await?;
    Ok(Uuid::parse_str(&id)?)
}
